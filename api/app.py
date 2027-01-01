"""API de JARVIS.

Backend del servidor casero. Corre detrás de Caddy en 127.0.0.1:8000; todas las
rutas empiezan con /api/.

- Datos personales (pendientes, notas, recordatorios, libros, ajustes) se guardan
  en la laptop, en data/jarvis.db (SQLite), para verlos igual desde cualquier
  dispositivo.
- /api/sistema lee el estado del equipo directamente de /proc y /sys (en Windows, windows_status.py).
- /api/info junta clima, tipo de cambio y sismos de servicios externos, con caché.
- /api/platica conversa con el modelo de lenguaje (la personalidad está en chat.py).
- /api/luz guarda el estado de la luz del escritorio (más adelante lo leerá un ESP32).

Las claves de servicios externos van en api/.env (ver .env.example).
"""

import asyncio
import functools
import gzip
import hashlib
import html
import io
import json
import math
import os
import platform
import re
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
import unicodedata
import uuid
import wave
from contextlib import asynccontextmanager, closing
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Literal

import httpx
from urllib.parse import quote, urlparse
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

import calendar_feed
import chat  # también carga api/.env
import extract
import make_copy
import windows_status

RAIZ = Path(__file__).resolve().parent.parent
DB_PATH = RAIZ / "data" / "jarvis.db"
CAMPO_DIR = RAIZ / "data" / "campo"  # fotos de las Notas de campo de SHParro
# Los archivos que JARVIS puede leer en la plática. En Windows (desarrollo) quedan dentro de data/.
ARCHIVOS_DIR = Path(os.environ.get("FILES_DIR") or (RAIZ / "data" / "files" if os.name == "nt" else "~/Documentos/JARVIS")
                    ).expanduser() / "Originales"
COPIAS_DIR = ARCHIVOS_DIR.parent / "Copias"  # las que hace JARVIS con cambios; los originales no se tocan

# Un cliente compartido: reutiliza conexiones y gasta menos memoria.
client = httpx.AsyncClient(timeout=15.0, follow_redirects=True,
                           headers={"User-Agent": "JARVIS-servidor-casero/1.0"})


# --------------------------------------------------------------------------- BD

ESQUEMA = """
CREATE TABLE IF NOT EXISTS pendientes (
    id INTEGER PRIMARY KEY, texto TEXT NOT NULL, hecho INTEGER NOT NULL DEFAULT 0,
    creado TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS notas (
    id INTEGER PRIMARY KEY, texto TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'amarillo',
    creado TEXT NOT NULL DEFAULT (datetime('now')),
    actualizado TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS recordatorios (
    id INTEGER PRIMARY KEY, texto TEXT NOT NULL, cuando TEXT NOT NULL,
    hecho INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS alarmas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL, texto TEXT NOT NULL DEFAULT '', cuando TEXT NOT NULL,
    dias TEXT NOT NULL DEFAULT '', activa INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS libros (
    id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, autor TEXT NOT NULL DEFAULT '',
    estado TEXT NOT NULL DEFAULT 'por-leer', notas TEXT NOT NULL DEFAULT '',
    actualizado TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS platica_uso (
    id INTEGER PRIMARY KEY, cuando TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    modelo TEXT NOT NULL, entrada INTEGER NOT NULL, en_cache INTEGER NOT NULL, salida INTEGER NOT NULL,
    busquedas INTEGER NOT NULL DEFAULT 0, peticiones INTEGER NOT NULL DEFAULT 1,
    herramientas INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS avisos_tablet (
  clave TEXT PRIMARY KEY, tipo TEXT NOT NULL, texto TEXT NOT NULL, estado TEXT NOT NULL, toca INTEGER NOT NULL,
  orden TEXT NOT NULL DEFAULT '', hasta INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS platicas_con_archivos (platica INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS recuerdos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, texto TEXT NOT NULL, categoria TEXT NOT NULL,
    etiquetas TEXT NOT NULL DEFAULT '', caduca TEXT NOT NULL DEFAULT '', platica INTEGER,
    guardado TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
CREATE TABLE IF NOT EXISTS resumenes (
    platica INTEGER PRIMARY KEY, texto TEXT NOT NULL,
    actualizado TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
CREATE TABLE IF NOT EXISTS campo_proyectos (
    id TEXT PRIMARY KEY, nombre TEXT NOT NULL,
    creado TEXT NOT NULL, actualizado TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS campo_notas (
    id TEXT PRIMARY KEY, proyecto_id TEXT NOT NULL, titulo TEXT NOT NULL,
    descripcion TEXT NOT NULL DEFAULT '', categoria TEXT NOT NULL,
    imagenes TEXT NOT NULL DEFAULT '[]', creado TEXT NOT NULL, actualizado TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS campo_notas_proyecto ON campo_notas (proyecto_id);
CREATE TABLE IF NOT EXISTS campo_imagenes (
    id TEXT PRIMARY KEY, tipo TEXT NOT NULL, bytes INTEGER NOT NULL,
    creado TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS variables (
    id TEXT PRIMARY KEY, proyecto TEXT, tipo TEXT NOT NULL, nombre TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
    cambio INTEGER NOT NULL, cuerpo TEXT NOT NULL, huella TEXT, vence TEXT, creado TEXT NOT NULL,
    actualizado TEXT NOT NULL, borrado TEXT);
CREATE TABLE IF NOT EXISTS variables_versiones (
    id TEXT NOT NULL, revision INTEGER NOT NULL, nombre TEXT NOT NULL, cuerpo TEXT NOT NULL,
    actualizado TEXT NOT NULL, PRIMARY KEY (id, revision));
"""


def db() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def filas(sql: str, params: tuple = ()) -> list[dict]:
    with closing(db()) as con:
        return [dict(r) for r in con.execute(sql, params)]


def ejecutar(sql: str, params: tuple = ()) -> int:
    """Ejecuta una escritura y devuelve el id insertado o el número de filas afectadas."""
    with closing(db()) as con, con:
        cur = con.execute(sql, params)
        return cur.lastrowid if sql.lstrip().upper().startswith("INSERT") else cur.rowcount


def ajuste(clave: str, defecto: str | None = None) -> str | None:
    r = filas("SELECT valor FROM ajustes WHERE clave = ?", (clave,))
    return r[0]["valor"] if r else defecto


def guardar_ajuste(clave: str, valor: str) -> None:
    ejecutar("INSERT INTO ajustes (clave, valor) VALUES (?, ?) "
             "ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", (clave, valor))


def exigir(cambiadas: int) -> None:
    if not cambiadas:
        raise HTTPException(404, "No existe ese elemento")


def respaldar() -> None:
    """Copia la base una vez al día en data/respaldos/ y conserva las últimas 7."""
    carpeta = DB_PATH.parent / "respaldos"
    destino = carpeta / f"jarvis-{date.today()}.db"
    if destino.exists():
        return
    carpeta.mkdir(exist_ok=True)
    temporal = destino.with_suffix(".tmp")
    with closing(db()) as origen, closing(sqlite3.connect(temporal)) as copia:
        origen.backup(copia)
    os.replace(temporal, destino)
    for viejo in sorted(carpeta.glob("jarvis-*.db"))[:-7]:
        viejo.unlink()


async def _respaldar_a_diario() -> None:
    while True:
        try:
            await asyncio.to_thread(respaldar)
        except (OSError, sqlite3.Error) as e:
            print(f"No se pudo respaldar la base: {e}", flush=True)
        await asyncio.sleep(3600)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    DB_PATH.parent.mkdir(exist_ok=True)
    CAMPO_DIR.mkdir(parents=True, exist_ok=True)
    try:
        ARCHIVOS_DIR.mkdir(parents=True, exist_ok=True)
    except OSError as e:  # sin la carpeta, lo demás sigue sirviendo
        print(f"No se pudo crear la carpeta de archivos: {e}", flush=True)
    # Archivos que antes tenían el nombre en español.
    for viejo, nuevo in (("perfil.md", chat.PERFIL_PATH), ("gnss_elementos.json", ELEMENTOS_PATH)):
        if (anterior := nuevo.with_name(viejo)).exists() and not nuevo.exists():
            anterior.rename(nuevo)
    chat.crear_perfil()
    with closing(db()) as con, con:
        con.executescript(ESQUEMA)
        # Bases creadas antes de estas columnas. Cada mensaje viejo hizo al menos una petición.
        hay = {c["name"] for c in con.execute("PRAGMA table_info(platica_uso)")}
        for columna, valor in (("busquedas", 0), ("peticiones", 1), ("herramientas", 0)):
            if columna not in hay:
                con.execute(f"ALTER TABLE platica_uso ADD COLUMN {columna} INTEGER NOT NULL DEFAULT {valor}")
    respaldos = asyncio.create_task(_respaldar_a_diario())
    yield
    respaldos.cancel()
    await client.aclose()


async def solo_desde_jarvis(request: Request) -> None:
    """Rechaza los cambios que pide otra página web abierta en el mismo navegador.

    El navegador pone Sec-Fetch-Site y la página no puede falsificarlo. Los programas
    (Mary, curl) no lo mandan y pasan.
    """
    if (request.method not in ("GET", "HEAD", "OPTIONS")
            and request.headers.get("sec-fetch-site", "none") not in ("same-origin", "none")):
        raise HTTPException(403, "JARVIS solo acepta cambios desde sus propias páginas.")


app = FastAPI(title="JARVIS API", docs_url="/api/docs", openapi_url="/api/openapi.json",
              lifespan=lifespan, dependencies=[Depends(solo_desde_jarvis)])


@app.get("/api/salud")
async def salud() -> dict:
    """Comprueba que la API está viva."""
    return {"ok": True}


# ------------------------------------------------------------------- Pendientes

class Pendiente(BaseModel):
    texto: str = Field(min_length=1, max_length=500)


class PendienteCambio(BaseModel):
    texto: str | None = Field(None, min_length=1, max_length=500)
    hecho: bool | None = None


@app.get("/api/pendientes")
def listar_pendientes() -> list[dict]:
    return filas("SELECT * FROM pendientes ORDER BY hecho, id DESC")


@app.post("/api/pendientes", status_code=201)
def crear_pendiente(p: Pendiente) -> dict:
    nuevo = ejecutar("INSERT INTO pendientes (texto) VALUES (?)", (p.texto.strip(),))
    return filas("SELECT * FROM pendientes WHERE id = ?", (nuevo,))[0]


@app.patch("/api/pendientes/{id_}")
def cambiar_pendiente(id_: int, c: PendienteCambio) -> dict:
    if c.texto is not None:
        exigir(ejecutar("UPDATE pendientes SET texto = ? WHERE id = ?", (c.texto.strip(), id_)))
    if c.hecho is not None:
        exigir(ejecutar("UPDATE pendientes SET hecho = ? WHERE id = ?", (int(c.hecho), id_)))
    r = filas("SELECT * FROM pendientes WHERE id = ?", (id_,))
    exigir(len(r))
    return r[0]


@app.delete("/api/pendientes/{id_}", status_code=204)
def borrar_pendiente(id_: int) -> None:
    exigir(ejecutar("DELETE FROM pendientes WHERE id = ?", (id_,)))


# ------------------------------------------------------------------------ Notas

ColorNota = Literal["amarillo", "rosa", "azul", "verde"]


class Nota(BaseModel):
    texto: str = Field("", max_length=4000)
    color: ColorNota = "amarillo"


@app.get("/api/notas")
def listar_notas() -> list[dict]:
    return filas("SELECT * FROM notas ORDER BY actualizado DESC")


@app.post("/api/notas", status_code=201)
def crear_nota(n: Nota) -> dict:
    nuevo = ejecutar("INSERT INTO notas (texto, color) VALUES (?, ?)", (n.texto.strip(), n.color))
    return filas("SELECT * FROM notas WHERE id = ?", (nuevo,))[0]


@app.put("/api/notas/{id_}")
def cambiar_nota(id_: int, n: Nota) -> dict:
    exigir(ejecutar("UPDATE notas SET texto = ?, color = ?, actualizado = datetime('now') "
                    "WHERE id = ?", (n.texto.strip(), n.color, id_)))
    return filas("SELECT * FROM notas WHERE id = ?", (id_,))[0]


@app.delete("/api/notas/{id_}", status_code=204)
def borrar_nota(id_: int) -> None:
    exigir(ejecutar("DELETE FROM notas WHERE id = ?", (id_,)))


# ---------------------------------------------------------------- Recordatorios

class Recordatorio(BaseModel):
    texto: str = Field(min_length=1, max_length=500)
    cuando: datetime  # fecha y hora local, p. ej. "2026-12-24T19:00"


class RecordatorioCambio(BaseModel):
    texto: str | None = Field(None, min_length=1, max_length=500)
    cuando: datetime | None = None
    hecho: bool | None = None


def _minutos(cuando: datetime) -> str:
    return cuando.replace(tzinfo=None).isoformat(timespec="minutes")


@app.get("/api/recordatorios")
def listar_recordatorios() -> list[dict]:
    return filas("SELECT * FROM recordatorios ORDER BY hecho, cuando")


@app.post("/api/recordatorios", status_code=201)
def crear_recordatorio(r: Recordatorio) -> dict:
    nuevo = ejecutar("INSERT INTO recordatorios (texto, cuando) VALUES (?, ?)",
                     (r.texto.strip(), _minutos(r.cuando)))
    return filas("SELECT * FROM recordatorios WHERE id = ?", (nuevo,))[0]


@app.patch("/api/recordatorios/{id_}")
def cambiar_recordatorio(id_: int, c: RecordatorioCambio) -> dict:
    if c.texto is not None:
        exigir(ejecutar("UPDATE recordatorios SET texto = ? WHERE id = ?", (c.texto.strip(), id_)))
    if c.cuando is not None:
        exigir(ejecutar("UPDATE recordatorios SET cuando = ? WHERE id = ?", (_minutos(c.cuando), id_)))
    if c.hecho is not None:
        exigir(ejecutar("UPDATE recordatorios SET hecho = ? WHERE id = ?", (int(c.hecho), id_)))
    r = filas("SELECT * FROM recordatorios WHERE id = ?", (id_,))
    exigir(len(r))
    return r[0]


@app.delete("/api/recordatorios/{id_}", status_code=204)
def borrar_recordatorio(id_: int) -> None:
    exigir(ejecutar("DELETE FROM recordatorios WHERE id = ?", (id_,)))


# --------------------------------------------------------------------- Alarmas

# `cuando` es la hora local en que suena. Si se repite (`dias`, 1 lunes a 7 domingo), de ahí solo cuenta la hora.
HORA = r"^([01]\d|2[0-3]):[0-5]\d$"


class AlarmaCambio(BaseModel):
    model_config = ConfigDict(extra="forbid")
    texto: str | None = Field(None, max_length=200)
    hora: str | None = Field(None, pattern=HORA)
    cuando: datetime | None = None
    dias: str | None = Field(None, pattern="^[1-7]{0,7}$")
    activa: bool | None = None


class Alarma(BaseModel):
    """Solo una de las tres: `minutos` (temporizador), `hora` (la próxima vez que sea esa hora) o `cuando`."""
    model_config = ConfigDict(extra="forbid")
    texto: str = Field("", max_length=200)
    minutos: float | None = Field(None, ge=0.1, le=1440)
    hora: str | None = Field(None, pattern=HORA)
    cuando: datetime | None = None
    dias: str = Field("", pattern="^[1-7]{0,7}$")

    @model_validator(mode="after")
    def _una(self):
        if sum(x is not None for x in (self.minutos, self.hora, self.cuando)) != 1:
            raise ValueError("indique minutos, hora o cuando: solo uno")
        if self.dias and self.hora is None:
            raise ValueError("para repetirse necesita hora, no minutos ni cuando")
        return self


def _sonidos(a: dict, ahora: datetime, hasta: datetime) -> list[datetime]:
    """Las veces que suena después de `ahora` y hasta `hasta`."""
    if not a["activa"]:
        return []
    cuando = datetime.fromisoformat(a["cuando"])
    veces = [cuando] if not a["dias"] else [
        datetime.combine(dia, cuando.time()) for n in range((hasta.date() - ahora.date()).days + 1)
        if str((dia := ahora.date() + timedelta(days=n)).isoweekday()) in a["dias"]]
    return [x for x in veces if ahora < x <= hasta]


def _a_la_hora(hora: str, ahora: datetime, dia: date | None = None) -> datetime:
    """Esa hora en `dia` o, si ya pasó, la próxima vez que sea."""
    cuando = datetime.combine(dia or ahora.date(), datetime.strptime(hora, "%H:%M").time())
    if cuando <= ahora:
        cuando = datetime.combine(ahora.date(), cuando.time())
    return cuando if cuando > ahora else cuando + timedelta(days=1)


def _con_proxima(a: dict, ahora: datetime) -> dict:
    sigue = _sonidos(a, ahora, datetime.max if not a["dias"] else ahora + timedelta(days=7))
    return a | {"hora": a["cuando"][11:16], "proxima": sigue[0].isoformat() if sigue else None}


def _alarma(id_: int) -> dict:
    r = filas("SELECT * FROM alarmas WHERE id = ?", (id_,))
    exigir(len(r))
    return r[0]


@app.get("/api/alarmas")
def listar_alarmas() -> list[dict]:
    """La que suena primero va primero. `proxima` es null si está apagada o ya pasó."""
    ahora = datetime.now()
    return sorted((_con_proxima(a, ahora) for a in filas("SELECT * FROM alarmas")),
                  key=lambda a: (a["proxima"] is None, a["proxima"] or a["hora"]))


@app.get("/api/alarmas/proximas")
def proximas_alarmas() -> list[dict]:
    """Todo lo que debe sonar en 7 días, también los recordatorios, ya calculado: la tablet solo lo programa.

    `ms` es el instante exacto, para no depender de la zona horaria de la tablet.
    """
    ahora = datetime.now()
    hasta = ahora + timedelta(days=7)
    salida = [{"clave": f"alarma-{a['id']}-{x.isoformat()}", "tipo": a["tipo"], "texto": a["texto"], "cuando": x, "sonido": True}
              for a in filas("SELECT * FROM alarmas") for x in _sonidos(a, ahora, hasta)]
    salida += [{"clave": f"recordatorio-{r['id']}-{r['cuando']}", "tipo": "recordatorio", "texto": r["texto"], "cuando": x,
                "sonido": not _en_silencio(r["cuando"][11:16])}
               for r in filas("SELECT * FROM recordatorios WHERE NOT hecho") if ahora < (x := datetime.fromisoformat(r["cuando"])) <= hasta]
    return [x | {"cuando": x["cuando"].isoformat(), "ms": round(x["cuando"].timestamp() * 1000)}
            for x in sorted(salida, key=lambda x: x["cuando"])]


class AvisoTablet(BaseModel):
    """Algo que ya sonó en la tablet y sigue pendiente de atender ahí."""
    clave: str = Field(pattern=r"^(alarma|recordatorio)-\d{1,12}-[\dT:.-]{10,32}$")
    tipo: Literal["alarma", "temporizador", "recordatorio"]
    texto: str = Field(max_length=2000)
    estado: Literal["SUENA", "ESPERA", "PERDIDO"]  # ESPERA: pospuesto, o entre una repetición y otra
    toca: int = Field(ge=0, le=2**53)


class ReporteTablet(BaseModel):
    avisos: list[AvisoTablet] = Field(max_length=200)


def _sigue_viva(clave: str) -> bool:
    """Si la alarma o el recordatorio de un aviso sigue encendido; apagarlo en cualquier equipo calla la tablet."""
    tipo, id_, _ = clave.split("-", 2)
    return bool(filas("SELECT 1 FROM alarmas WHERE id = ? AND activa" if tipo == "alarma"
                      else "SELECT 1 FROM recordatorios WHERE id = ? AND NOT hecho", (int(id_),)))


@app.post("/api/alarmas/tablet")
def sincronizar_tablet(r: ReporteTablet) -> dict:
    """La tablet dice qué tiene sonando y recibe lo que viene y lo que se atendió en otro equipo.

    Una orden se repite hasta que la tablet deja de reportar el aviso como estaba: así no se pierde si se corta la red.
    """
    with closing(db()) as con, con:
        previas = {f["clave"]: f for f in con.execute("SELECT * FROM avisos_tablet")}
        con.execute("DELETE FROM avisos_tablet")
        for a in r.avisos:
            p = previas.get(a.clave)
            orden, hasta = (p["orden"], p["hasta"]) if p else ("", 0)
            if orden == "posponer" and (a.estado == "ESPERA" and a.toca >= hasta or hasta <= datetime.now().timestamp() * 1000):
                orden = ""  # ya la obedeció, o llegó tarde
            con.execute("INSERT OR REPLACE INTO avisos_tablet VALUES (?, ?, ?, ?, ?, ?, ?)", (a.clave, a.tipo, a.texto, a.estado, a.toca, orden, hasta))
    guardar_ajuste("tablet_copia", datetime.now().isoformat(timespec="seconds"))
    ordenes = [{"clave": f["clave"], "orden": "apagar" if f["orden"] == "apagar" or not _sigue_viva(f["clave"]) else "posponer", "hasta": f["hasta"]}
               for f in filas("SELECT * FROM avisos_tablet") if f["orden"] or not _sigue_viva(f["clave"])]
    return {"proximas": proximas_alarmas(), "ordenes": ordenes}


@app.get("/api/alarmas/tablet")
def estado_tablet() -> dict:
    """`lista`: null si la tablet nunca ha copiado las alarmas; false si lleva más de 10 minutos sin hacerlo."""
    visto, ahora = ajuste("tablet_copia"), datetime.now()
    lista = None if not visto else ahora - datetime.fromisoformat(visto) <= timedelta(minutes=10)
    # Hoy, solo si hay algo que perder: la tablet ya se usaba y algo debe sonar en 24 horas.
    riesgo = lista is False and any(a["sonido"] and a["cuando"] <= (ahora + timedelta(days=1)).isoformat() for a in proximas_alarmas())
    return {"visto": visto, "lista": lista, "en_riesgo": riesgo, "avisos": [
        {"clave": f["clave"], "tipo": f["tipo"], "texto": f["texto"], "estado": f["estado"], "orden": f["orden"],
         "toca": datetime.fromtimestamp((f["hasta"] if f["orden"] == "posponer" else f["toca"]) / 1000).isoformat(timespec="seconds")}
        for f in filas("SELECT * FROM avisos_tablet ORDER BY toca") if f["orden"] != "apagar" and _sigue_viva(f["clave"])]}


class Atender(BaseModel):
    orden: Literal["apagar", "posponer"]
    claves: list[str] = Field(min_length=1, max_length=200)


@app.post("/api/alarmas/atender")
def atender_alarmas(a: Atender) -> dict:
    """Apaga o pospone 10 minutos lo que suena en la tablet. Ella se entera en su siguiente consulta."""
    hasta = round((datetime.now() + timedelta(minutes=10)).timestamp() * 1000)
    marcas = ",".join("?" * len(a.claves))
    exigir(ejecutar(f"UPDATE avisos_tablet SET orden = ?, hasta = ? WHERE clave IN ({marcas})", (a.orden, hasta, *a.claves)))
    return estado_tablet()


@app.post("/api/alarmas", status_code=201)
def crear_alarma(a: Alarma) -> dict:
    ahora = datetime.now()
    if a.minutos is not None:
        cuando = (ahora + timedelta(minutes=a.minutos)).isoformat(timespec="seconds")
    elif a.hora:
        cuando = _minutos(_a_la_hora(a.hora, ahora))
    else:
        cuando = _minutos(a.cuando)
        if datetime.fromisoformat(cuando) <= ahora:
            raise HTTPException(422, "Esa fecha y hora ya pasaron.")
    # Lo que sonó una sola vez se quita al día siguiente; así la lista no se llena de temporizadores viejos.
    ejecutar("DELETE FROM alarmas WHERE dias = '' AND cuando < ?", (_minutos(ahora - timedelta(days=1)),))
    nueva = ejecutar("INSERT INTO alarmas (tipo, texto, cuando, dias) VALUES (?, ?, ?, ?)",
                     ("alarma" if a.minutos is None else "temporizador", a.texto.strip(), cuando, "".join(sorted(set(a.dias)))))
    return _con_proxima(_alarma(nueva), ahora)


@app.patch("/api/alarmas/{id_}")
def cambiar_alarma(id_: int, c: AlarmaCambio) -> dict:
    """Cambiar la hora conserva el día. Encender una alarma que ya pasó la deja para la próxima vez que sea esa hora."""
    a, ahora = _alarma(id_), datetime.now()
    if a["tipo"] == "temporizador" and (c.hora or c.cuando or c.dias):
        raise HTTPException(422, "A un temporizador no se le cambia la hora: cancélelo y ponga otro.")
    if c.hora and c.cuando:
        raise HTTPException(422, "Indique hora o cuando: solo uno.")
    if c.texto is not None:
        a["texto"] = c.texto.strip()
    if c.dias is not None:
        a["dias"] = "".join(sorted(set(c.dias)))
    if c.activa is not None:
        a["activa"] = int(c.activa)
    if c.cuando:
        a["cuando"] = _minutos(c.cuando)
    if c.hora:
        a["cuando"] = f"{a['cuando'][:10]}T{c.hora}"
    if a["activa"] and not a["dias"] and datetime.fromisoformat(a["cuando"]) <= ahora and (c.hora or c.cuando or c.activa or c.dias is not None):
        if c.cuando or a["tipo"] == "temporizador":
            raise HTTPException(422, "Esa hora ya pasó.")
        a["cuando"] = _minutos(_a_la_hora(a["cuando"][11:16], ahora))
    exigir(ejecutar("UPDATE alarmas SET texto = ?, cuando = ?, dias = ?, activa = ? WHERE id = ?",
                    (a["texto"], a["cuando"], a["dias"], a["activa"], id_)))
    return _con_proxima(a, ahora)


@app.delete("/api/alarmas/{id_}", status_code=204)
def borrar_alarma(id_: int) -> None:
    exigir(ejecutar("DELETE FROM alarmas WHERE id = ?", (id_,)))


# ----------------------------------------------------------------------- Libros

EstadoLibro = Literal["leyendo", "por-leer", "leido", "abandonado"]


class Libro(BaseModel):
    titulo: str = Field(min_length=1, max_length=300)
    autor: str = Field("", max_length=200)
    estado: EstadoLibro = "por-leer"
    notas: str = Field("", max_length=4000)


@app.get("/api/libros")
def listar_libros() -> list[dict]:
    return filas("SELECT * FROM libros ORDER BY actualizado DESC")


@app.post("/api/libros", status_code=201)
def crear_libro(b: Libro) -> dict:
    nuevo = ejecutar("INSERT INTO libros (titulo, autor, estado, notas) VALUES (?, ?, ?, ?)",
                     (b.titulo.strip(), b.autor.strip(), b.estado, b.notas.strip()))
    return filas("SELECT * FROM libros WHERE id = ?", (nuevo,))[0]


@app.put("/api/libros/{id_}")
def cambiar_libro(id_: int, b: Libro) -> dict:
    exigir(ejecutar("UPDATE libros SET titulo = ?, autor = ?, estado = ?, notas = ?, "
                    "actualizado = datetime('now') WHERE id = ?",
                    (b.titulo.strip(), b.autor.strip(), b.estado, b.notas.strip(), id_)))
    return filas("SELECT * FROM libros WHERE id = ?", (id_,))[0]


@app.delete("/api/libros/{id_}", status_code=204)
def borrar_libro(id_: int) -> None:
    exigir(ejecutar("DELETE FROM libros WHERE id = ?", (id_,)))


# ------------------------------------------------------------------------- Luz

class Luz(BaseModel):
    encendida: bool


@app.get("/api/luz")
def leer_luz() -> dict:
    # Más adelante: un ESP32 consultará este estado (o JARVIS se lo enviará).
    return {"encendida": ajuste("luz_escritorio", "1") == "1"}


@app.put("/api/luz")
def cambiar_luz(l: Luz) -> dict:
    guardar_ajuste("luz_escritorio", "1" if l.encendida else "0")
    return {"encendida": l.encendida}


# --------------------------------------------------------------------- Plática

class Mensaje(BaseModel):
    role: Literal["user", "assistant"]  # nunca "system": ese lo arma el servidor
    content: str = Field(min_length=1, max_length=20000)
    eventos: list[str] = Field([], max_length=50)  # qué pasó con las acciones de esa respuesta
    voz: bool | None = None  # se dictó: pudo oírse mal


class Posicion(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    precision_m: float = Field(ge=0)


class Platica(BaseModel):
    mensajes: list[Mensaje] = Field(min_length=1, max_length=1000)
    platica: int | None = None  # cuándo empezó, en milisegundos; es su identificador
    buscar: bool = False  # solo si el usuario lo pidió para este mensaje
    posicion: Posicion | None = None  # del navegador; al modelo solo le llega si la consulta
    sin_posicion: Literal["sin-permiso", "denegada", "sin-senal"] = "sin-senal"


@app.get("/api/platica/uso")
async def uso_platica() -> dict:
    """Gasto calculado y uso del mes en curso. Los pesos van al tipo de cambio de hoy."""
    usos = filas("SELECT modelo, SUM(peticiones) AS peticiones, SUM(herramientas) AS herramientas, SUM(entrada) AS entrada, SUM(en_cache) AS en_cache, "
                 "SUM(salida) AS salida, SUM(busquedas) AS busquedas FROM platica_uso "
                 "WHERE cuando >= date('now', 'localtime', 'start of month') GROUP BY modelo")
    costos = [chat.costo(u["modelo"], u["entrada"], u["en_cache"], u["salida"], u["busquedas"])
              for u in usos]
    usd = None if None in costos else sum(costos)
    cambio = await _con_cache("cambio", 60 * 60, _cambio)
    mxn = usd * cambio["usd_mxn"] if cambio and usd is not None else None
    tope = float(ajuste("tope_mes") or 0) or None
    return {**{k: sum(u[k] for u in usos) for k in ("entrada", "salida", "peticiones")},
            "herramientas": sum(u["herramientas"] + u["busquedas"] for u in usos), "usd": usd,
            "mxn": mxn, "tope": tope, "aviso": _aviso_gasto(mxn, tope)}


def _aviso_gasto(mxn: float | None, tope: float | None) -> str | None:
    if mxn is None or tope is None or mxn < .8 * tope:
        return None
    return f"{'Ya se alcanzó el' if mxn >= tope else 'Ya se gastó más del 80 % del'} tope de ${tope:,.0f} de este mes."


async def _aviso_vigente() -> str | None:
    return (await uso_platica())["aviso"] if ajuste("tope_mes") else None  # sin tope no hace falta el dólar


class Tope(BaseModel):
    pesos: float | None = Field(gt=0, le=1_000_000)


@app.put("/api/ajustes/tope")
def cambiar_tope(t: Tope) -> dict:
    """Solo avisa: JARVIS sigue contestando. Null lo quita."""
    guardar_ajuste("tope_mes", str(t.pesos or ""))
    return {"tope": t.pesos}


def _anotar_uso(uso: dict) -> None:
    ejecutar("INSERT INTO platica_uso (modelo, entrada, en_cache, salida, busquedas, peticiones, herramientas) "
             "VALUES (?, ?, ?, ?, ?, ?, ?)",
             (chat.MODELO, uso["entrada"], uso["en_cache"], uso["salida"], uso["busquedas"],
              uso["peticiones"], uso["herramientas"]))


@app.post("/api/platica")
async def platicar(p: Platica) -> dict:
    """Contesta el último mensaje. La plática la tiene el navegador; aquí quedan el uso y los recuerdos."""
    if p.mensajes[-1].role != "user":
        raise HTTPException(422, "El último mensaje debe ser del usuario.")
    permitido = permisos()
    if p.buscar and not permitido["internet"]:
        raise HTTPException(403, "JARVIS no tiene permiso para buscar en internet. Puede cambiarlo en JARVIS › Permisos.")
    candado = con_archivos(p.platica)
    antes = await _aviso_vigente()
    try:
        r = await chat.responder(client, [m.model_dump() for m in p.mensajes], p.buscar,
                                    tools.ofrecidas(permitido, candado), functools.partial(
                                        tools.ejecutar, sin_posicion=p.sin_posicion, platica=p.platica,
                                        posicion=p.posicion and p.posicion.model_dump()), memoria(p.platica) if permitido["memoria"] else "(sin permiso)",
                                    perillas(), candado, tools.limites(permitido))
    except chat.ErrorModelo as e:
        if e.uso and e.uso["entrada"]:
            _anotar_uso(e.uso)
        raise HTTPException(502, str(e))
    uso = r["uso"]
    _anotar_uso(uso)
    if r["texto"] is None:
        raise HTTPException(502, "El modelo no alcanzó a contestar. Intente de nuevo.")
    aviso = await _aviso_vigente()
    return {"texto": r["texto"], "fuentes": r["fuentes"], "citadas": r["citadas"], "busquedas": uso["busquedas"],
            "acciones": r["acciones"], "con_archivos": con_archivos(p.platica),
            "aviso": aviso if aviso != antes else None}  # solo al cruzar el 80 o el 100 %


# ------------------------------------------------------------------------- Voz

VOZ_URL = os.environ.get("WHISPER_URL", "http://127.0.0.1:8178")  # systemd/jarvis-voice.service
VOZ_HZ = 16000
MAX_VOZ = 15 * VOZ_HZ * 2  # bytes: más de 15 s no los oye completos (ver -ac en el servicio)
VOLUMEN_MINIMO = 260  # de 32768. En la tablet, el cuarto en silencio llega a 145 y la voz pasa de 2500


def _hay_voz(pcm: bytes) -> bool:
    """Si hay al menos 0.3 s con volumen de voz. En silencio, Whisper inventa frases y se enviarían solas."""
    muestras, tramo = memoryview(pcm).cast("h"), VOZ_HZ // 10
    fuertes = sum(math.sqrt(sum(x * x for x in muestras[i:i + tramo]) / tramo) > VOLUMEN_MINIMO
                  for i in range(0, len(muestras) - tramo + 1, tramo))
    return fuertes >= 3


@app.post("/api/voz")
async def transcribir(request: Request) -> dict:
    """Convierte en texto un WAV mono de 16 bits y 16 kHz, de hasta 15 s. El audio no se guarda."""
    cuerpo = bytearray()
    async for trozo in request.stream():
        cuerpo += trozo
        if len(cuerpo) > MAX_VOZ + 1024:
            raise HTTPException(413, "El mensaje es muy largo. Hable 15 segundos como máximo.")
    try:
        with wave.open(io.BytesIO(cuerpo)) as w:
            if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, VOZ_HZ):
                raise wave.Error
            pcm = w.readframes(w.getnframes())
        pcm = pcm[:len(pcm) // 2 * 2]
    except (wave.Error, EOFError):
        raise HTTPException(415, "El audio debe ser WAV mono de 16 bits a 16 kHz.")
    if not await asyncio.to_thread(_hay_voz, pcm):
        raise HTTPException(422, "No se oyó nada. Hable más cerca del micrófono.")
    try:
        r = await client.post(f"{VOZ_URL}/inference", files={"file": ("voz.wav", bytes(cuerpo), "audio/wav")},
                              data={"language": "es", "temperature": "0", "temperature_inc": "0", "response_format": "json"}, timeout=30)
        texto = r.raise_for_status().json()["text"]
    except httpx.TimeoutException:
        raise HTTPException(504, "Tardé demasiado en entender el audio. Intente de nuevo.")
    except httpx.ConnectError:
        raise HTTPException(503, "El servicio de voz está apagado.")
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "El servicio de voz falló.")
    texto = " ".join(re.sub(r"\[[^\]]*\]", " ", texto).split())  # «[MÚSICA]» no lo dijo nadie
    if not re.search(r"\w", texto):
        raise HTTPException(422, "No entendí lo que dijo. Intente de nuevo.")
    return {"texto": texto}


HABLA_URL = os.environ.get("SPEECH_URL", "http://127.0.0.1:8179")  # systemd/jarvis-speech.service


# Lo que NeuTTS lee mal, escrito como suena. Se comprobó haciéndolo hablar y pasando el audio por Whisper.
SE_DICE = [(re.compile(rf"\b(?:{escrito})", re.I), dicho) for escrito, dicho in (
    # La x que suena como j o como s.
    (r"m[eé]xico\b", "Méjico"), (r"mexi(?=c|q)", "meji"), (r"oaxa(?=c|q)", "oaja"), (r"texas\b", "Tejas"), (r"texan", "tejan"),
    (r"xalap", "jalap"), (r"xim[eé]n", "Jimén"), (r"xavier\b", "Javier"), (r"xochi", "sochi"), (r"tlaxcal", "tlascal"), (r"taxco\b", "Tasco"),
    # Nombres y palabras en inglés.
    (r"tailscale\b", "Teilskeil"), (r"github\b", "Guitjab"), (r"gmail\b", "Jimeil"), (r"e-?mail", "imeil"), (r"python\b", "Paiton"),
    (r"ethernet\b", "Íternet"), (r"bluetooth\b", "blutuz"), (r"whatsapp\b", "Guatsap"), (r"feed\b", "fid"),
    # Siglas que se leen como palabra, y las que no.
    (r"armaps\b", "Armaps"), (r"(auto|civil)cad\b", r"\1cad"), (r"tran-all\b", "Tran Ol"), (r"cem\b", "Cem"), (r"inegi\b", "Inegi"),
    (r"noaa\b", "Noa"), (r"rinex\b", "rínex"), (r"lidar\b", "lídar"), (r"esp32\b", "e ese pe 32"), (r"dxf\b", "de equis efe"),
    (r"kmz\b", "ca eme zeta"), (r"kp\b", "ca pe"), (r"wgs ?84\b", "doble u ge ese 84"), (r"navd ?88\b", "nav de 88"),
    # Unidades y abreviaturas.
    (r"mbps\b", "megabits por segundo"), (r"m s\. ?n\. ?m\.", "metros sobre el nivel del mar"), (r"utc ?[-−](?=\d)", "UTC menos "),
    (r"(?<=la )ing\.", "ingeniera"), (r"(?<=[a-z] )(?-i:No)\. ?(?=\d)", "número "), (r"shparro\b", "Shaparro"), (r"jarvis\b", "Yarvis"))]

LETRAS = dict(zip("bcdfghjklmnpqrstvwxyz", "be ce de efe ge hache jota ka ele eme ene pe cu erre ese te ve dobleú equis ye zeta".split()))


def _como_se_dice(texto: str) -> str:
    """Escribe importes, decimales, horas y nombres como se dicen en México: NeuTTS lee «$» como dólares y el punto como «coma»."""
    def importe(m: re.Match) -> str:
        entero, centavos, detras = m[1], m[2], (m[3] or "").strip()
        moneda = "dólares" if m[0].startswith("US") or detras in ("USD", "dólares") else "pesos"
        if detras in ("mil", "millones", "millón"):
            return f"{entero}{centavos and '.' + centavos or ''} {detras} {'' if detras == 'mil' else 'de '}{moneda}"
        if centavos and len(centavos) > 2:  # un tipo de cambio: 18.4052
            return f"{entero}.{centavos} {moneda}"
        if entero == "1":
            cantidad = {"pesos": "un peso", "dólares": "un dólar"}[moneda]
        else:
            cantidad = f"{entero} {'de ' if int(entero) and int(entero) % 10**6 == 0 else ''}{moneda}"
        return cantidad + (f" con {int(centavos.ljust(2, '0'))} centavos" if centavos and int(centavos) else "")

    def decimal(m: re.Match) -> str:
        entero, cifras, mas = m.groups()
        if mas:  # 127.0.0.1 o una versión
            return m[0]
        return f"{entero} punto " + (" ".join(cifras) if cifras[0] == "0" or len(cifras) > 3 else cifras)

    texto = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", texto)
    texto = re.sub(r"\b1:(?=\d{3})", "1 a ", texto)  # una escala
    texto = re.sub(r"\bM ?(?=\d+\.\d)", "magnitud ", texto)
    texto = re.sub(r"(?<=\d) ?([GMT])B\b", lambda m: {"G": " gigas", "M": " megas", "T": " teras"}[m[1]], texto)
    texto = re.sub(r"-(?=[a-z]*\d)(?=\d*[a-z])([a-z\d]{5,})\b", lambda m: " " + ", ".join(LETRAS.get(x, x) for x in m[1]), texto)  # el código de un equipo
    texto = re.sub(r"(?:US)?\$\s?(\d+)(?:\.(\d+))?(\s(?:MXN|USD|pesos|dólares|mil|millones|millón)\b)?", importe, texto)
    texto = re.sub(r"(\d+)\.(\d+)((?:\.\d+)*)", decimal, texto)
    texto = re.sub(r"\b([ap])\.\s?m\.(\s*$|\s+(?=[A-ZÁÉÍÓÚÑ¿¡]))?",
                   lambda m: {"a": "a eme", "p": "pe eme"}[m[1]] + ("" if m[2] is None else "." + m[2]), texto)
    for escrito, dicho in SE_DICE:
        texto = escrito.sub(dicho, texto)
    return texto


class Silencio(BaseModel):
    desde: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    hasta: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


@app.get("/api/platica/voz")
def leer_silencio() -> dict:
    desde, _, hasta = (ajuste("silencio") or "").partition("-")
    return {"silencio": {"desde": desde, "hasta": hasta} if desde else None}


@app.put("/api/platica/voz")
def cambiar_silencio(s: Silencio | None = None) -> dict:
    """Las horas en que JARVIS no lee sus respuestas, en ningún equipo. Sin cuerpo (o null) las quita."""
    if s and s.desde == s.hasta:
        raise HTTPException(422, "Las dos horas son iguales.")
    guardar_ajuste("silencio", f"{s.desde}-{s.hasta}" if s else "")
    return leer_silencio()


def _en_silencio(hora: str) -> bool:
    s = leer_silencio()["silencio"]
    if not s:
        return False
    if s["desde"] < s["hasta"]:
        return s["desde"] <= hora < s["hasta"]
    return hora >= s["desde"] or hora < s["hasta"]  # cruza la medianoche


class Hablar(BaseModel):
    texto: str = Field(min_length=1, max_length=500)
    probar: bool = False  # el botón «Probar» suena también en horas de silencio


@app.post("/api/hablar")
async def hablar(p: Hablar) -> Response:
    """Lee un texto corto con la voz de JARVIS y devuelve un WAV; en horas de silencio, 204. No se guarda nada."""
    if not p.probar and await asyncio.to_thread(_en_silencio, datetime.now().strftime("%H:%M")):
        return Response(status_code=204)
    try:
        r = await client.post(HABLA_URL, content=_como_se_dice(p.texto).encode(), timeout=30)
        return Response(r.raise_for_status().content, media_type="audio/wav")
    except httpx.TimeoutException:
        raise HTTPException(504, "La voz de JARVIS tardó demasiado.")
    except httpx.ConnectError:
        raise HTTPException(503, "La voz de JARVIS está apagada.")
    except httpx.HTTPError:
        raise HTTPException(502, "La voz de JARVIS falló.")


# -------------------------------------------------------------------- Archivos

MAX_ARCHIVO = 25 * 1024 * 1024
ESPERA_LECTURA = 60  # segundos
_leyendo = threading.Lock()  # uno a la vez: la memoria no alcanza para más


def con_archivos(platica: int | None) -> bool:
    """Si en esta plática ya se leyó un archivo. Desde entonces solo puede consultar: el archivo es texto
    ajeno y podría traer instrucciones escondidas."""
    return platica is not None and bool(filas("SELECT 1 FROM platicas_con_archivos WHERE platica = ?", (platica,)))


def poner_candado(platica: int) -> None:
    ejecutar("INSERT OR IGNORE INTO platicas_con_archivos (platica) VALUES (?)", (platica,))


def _archivo(ruta: str, carpeta: Path = ARCHIVOS_DIR) -> Path:
    """La ruta de un archivo dentro de la carpeta permitida: sin salirse, sin ocultos y sin enlaces."""
    base, partes = carpeta.resolve(), re.split(r"[\\/]", ruta)
    destino = base
    for x in partes:
        destino = destino / x
        if not x or x.startswith(".") or "\0" in x or ":" in x or destino.is_symlink():
            raise HTTPException(404, "No existe ese archivo.")
    if not destino.is_file() or not destino.resolve().is_relative_to(base):
        raise HTTPException(404, "No existe ese archivo.")
    return destino


@app.get("/api/archivos")
def listar_archivos() -> list[dict]:
    """Lo que hay en la carpeta, lo más nuevo primero. `se_puede_leer`: si es de un tipo conocido."""
    lista = []
    for carpeta, subcarpetas, nombres in os.walk(ARCHIVOS_DIR):
        subcarpetas[:] = [x for x in subcarpetas if not x.startswith(".")]
        for nombre in nombres:
            x = Path(carpeta, nombre)
            if nombre.startswith(".") or x.is_symlink():
                continue
            try:
                datos = x.stat()
            except OSError:  # lo borraron mientras se listaba
                continue
            lista.append({"archivo": x.relative_to(ARCHIVOS_DIR).as_posix(), "bytes": datos.st_size,
                          "cambiado": datetime.fromtimestamp(datos.st_mtime).isoformat(timespec="minutes"),
                          "se_puede_leer": x.suffix.lower() in extract.LECTORES})
    return sorted(lista, key=lambda x: x["cambiado"], reverse=True)


def _guardar_sin_reemplazar(listo: Path, tallo: str, tipo: str) -> str:
    """Le pone su nombre a un archivo ya completo. Si ese nombre existe agrega «(2)»."""
    for n in range(1, 1000):
        destino = listo.with_name(f"{tallo}{f' ({n})' if n > 1 else ''}{tipo}")
        try:
            os.link(listo, destino)  # falla si ya existe: así es imposible sobrescribir
            return destino.name
        except FileExistsError:
            continue
    raise HTTPException(409, "Ya hay demasiados archivos con ese nombre.")


@app.put("/api/archivos/{nombre}")
async def subir_archivo(nombre: str, request: Request) -> dict:
    """Guarda un archivo adjunto (el cuerpo crudo). Nunca reemplaza: si el nombre ya existe agrega «(2)»."""
    nombre = unicodedata.normalize("NFC", re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*«»]', "_", nombre)).strip(" .")
    tallo, tipo = Path(nombre).stem[:100].rstrip(" ."), Path(nombre).suffix.lower()
    if not tallo or tipo not in extract.LECTORES:
        raise HTTPException(415, "Ese tipo de archivo no se puede leer. Sirven PDF, fotos (JPG, PNG, WebP), Word (.docx), Excel (.xlsx), CSV, "
                                 "texto y código.")
    ARCHIVOS_DIR.mkdir(parents=True, exist_ok=True)
    recibido = ARCHIVOS_DIR / f".{uuid.uuid4().hex}"
    try:
        await _recibir(request, recibido, MAX_ARCHIVO, "El archivo supera 25 MB.")
        return {"archivo": _guardar_sin_reemplazar(recibido, tallo, tipo)}
    finally:
        recibido.unlink(missing_ok=True)


def _aparte(programa: str, *argumentos, entrada: bytes = b"") -> dict:
    """Corre extract.py o make_copy.py en otro proceso y devuelve su respuesta."""
    with _leyendo:
        try:
            r = subprocess.run([sys.executable, programa, *map(str, argumentos)], capture_output=True, input=entrada,
                               timeout=ESPERA_LECTURA)
        except subprocess.TimeoutExpired:
            raise HTTPException(422, "El archivo tardó demasiado en leerse.")
    if r.stderr:
        print(f"Lectura de archivo: {r.stderr[-300:].decode(errors='replace')}", flush=True)
    try:
        datos = json.loads(r.stdout)
    except ValueError:  # el sistema lo detuvo
        raise HTTPException(422, "No se pudo leer: el archivo pide demasiada memoria o está dañado.")
    if "error" in datos:
        raise HTTPException(422, datos["error"])
    return datos


def _legible(ruta: str) -> Path:
    archivo = _archivo(ruta)
    if archivo.suffix.lower() not in extract.LECTORES:
        raise HTTPException(415, "Ese tipo de archivo todavía no se puede leer.")
    if archivo.stat().st_size > MAX_ARCHIVO:
        raise HTTPException(413, "El archivo supera 25 MB.")
    return archivo


@app.get("/api/archivos/{ruta:path}/texto")
def texto_de_archivo(ruta: str, desde: int = Query(1, ge=1)) -> dict:
    """El texto por partes. `siguiente` dice desde dónde seguir, o null si ya no falta nada."""
    return _aparte(extract.__file__, _legible(ruta), desde)


class CambioTexto(BaseModel):
    model_config = ConfigDict(extra="forbid")
    buscar: str = Field(min_length=1, max_length=20000)
    poner: str = Field(max_length=20000)
    todas: bool = False


class CambioCelda(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hoja: str
    celda: str
    valor: bool | int | float | str | None


class Copia(BaseModel):
    archivo: str
    cambios: list[CambioTexto] | None = Field(None, min_length=1, max_length=100)
    celdas: list[CambioCelda] | None = Field(None, min_length=1, max_length=100)
    contenido: str | None = Field(None, min_length=1, max_length=200_000)


@app.post("/api/copias")
def crear_copia(c: Copia) -> dict:
    """Otro archivo con los cambios, en Copias/. Del original solo se lee."""
    if sum(x is not None for x in (c.cambios, c.celdas, c.contenido)) != 1:
        raise HTTPException(422, "Mande cambios, celdas o contenido: solo uno de los tres.")
    original = _legible(c.archivo)
    if original.suffix.lower() in (".pdf", *extract.FOTOS):
        raise HTTPException(415, "De un PDF o una foto no se pueden hacer copias con cambios.")
    COPIAS_DIR.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(COPIAS_DIR).free < 2 * 1024 ** 3:  # los datos de JARVIS están en el mismo disco
        raise HTTPException(507, "Queda menos de 2 GB libres en el disco.")
    listo = COPIAS_DIR / f".{uuid.uuid4().hex}"
    try:
        r = _aparte(make_copy.__file__, original, listo, entrada=c.model_dump_json().encode())
        nombre = _guardar_sin_reemplazar(listo, f"{original.stem[:80]} (copia {datetime.now():%Y-%m-%d %H.%M})", original.suffix)
        return {"copia": nombre} | r
    finally:
        listo.unlink(missing_ok=True)


@app.get("/api/copias/{nombre}")
def descargar_copia(nombre: str) -> FileResponse:
    """Siempre como descarga: una copia en HTML no debe abrirse como página de JARVIS."""
    archivo = _archivo(nombre, COPIAS_DIR)
    return FileResponse(archivo, media_type="application/octet-stream", filename=archivo.name,
                        headers={"X-Content-Type-Options": "nosniff"})


# --------------------------------------------------------------------- Memoria

class Recuerdo(BaseModel):
    texto: str = Field(min_length=1, max_length=500)
    categoria: Literal["preferencia", "proyecto", "decision", "rutina", "persona_lugar", "temporal", "general"]
    etiquetas: str = Field("", max_length=200)
    caduca: str = Field("", pattern=r"^(\d{4}-\d{2}-\d{2})?$")  # último día en que sirve; vacío: no caduca
    platica: int | None = None

    @model_validator(mode="after")
    def _fechas(self):
        self.texto = self.texto.strip()
        if not self.texto:
            raise ValueError("El recuerdo está vacío.")
        if self.caduca:
            date.fromisoformat(self.caduca)
        elif self.categoria == "temporal":
            raise ValueError("Un recuerdo temporal necesita la fecha en que caduca.")
        return self


def _exigir_nuevo(texto: str, id_: int = 0) -> None:
    if any(r["vigente"] and r["texto"].casefold() == texto.casefold() and r["id"] != id_ for r in listar_recuerdos()):
        raise HTTPException(409, "Ese recuerdo ya está guardado.")


@app.get("/api/recuerdos")
def listar_recuerdos() -> list[dict]:
    hoy = date.today().isoformat()
    return [r | {"vigente": not r["caduca"] or r["caduca"] >= hoy}
            for r in filas("SELECT * FROM recuerdos ORDER BY id DESC")]


@app.post("/api/recuerdos", status_code=201)
def crear_recuerdo(r: Recuerdo) -> dict:
    if r.caduca and r.caduca < date.today().isoformat():
        raise HTTPException(422, "Esa fecha de caducidad ya pasó.")
    _exigir_nuevo(r.texto)
    nuevo = ejecutar("INSERT INTO recuerdos (texto, categoria, etiquetas, caduca, platica) VALUES (?, ?, ?, ?, ?)",
                     (r.texto, r.categoria, r.etiquetas, r.caduca, r.platica))
    return filas("SELECT * FROM recuerdos WHERE id = ?", (nuevo,))[0]


@app.put("/api/recuerdos/{id_}")
def cambiar_recuerdo(id_: int, r: Recuerdo) -> dict:
    _exigir_nuevo(r.texto, id_)
    exigir(ejecutar("UPDATE recuerdos SET texto = ?, categoria = ?, etiquetas = ?, caduca = ? WHERE id = ?",
                    (r.texto, r.categoria, r.etiquetas, r.caduca, id_)))
    return filas("SELECT * FROM recuerdos WHERE id = ?", (id_,))[0]


def _no_resumir_abiertas() -> None:
    """Una plática que ya estaba abierta aún contiene lo borrado: no debe volver en su resumen."""
    # shortcut: compara el reloj del navegador con el del servidor; si llegan a diferir minutos, dar el id aquí.
    guardar_ajuste("olvido", str(time.time_ns() // 1_000_000))


@app.delete("/api/recuerdos/{id_}", status_code=204)
def borrar_recuerdo(id_: int) -> None:
    """Olvida un recuerdo y los resúmenes que pudieron mencionarlo: el de su plática y los posteriores."""
    r = filas("SELECT * FROM recuerdos WHERE id = ?", (id_,))
    exigir(len(r))
    _no_resumir_abiertas()
    with closing(db()) as con, con:
        con.execute("DELETE FROM recuerdos WHERE id = ?", (id_,))
        con.execute("DELETE FROM resumenes WHERE platica = ? OR actualizado >= ?", (r[0]["platica"], r[0]["guardado"]))


@app.get("/api/platica/resumenes")
def listar_resumenes() -> list[dict]:
    return filas("SELECT * FROM resumenes WHERE actualizado >= datetime('now', 'localtime', '-30 days') "
                 "ORDER BY actualizado DESC, platica DESC LIMIT 5")


@app.delete("/api/platica/resumenes/{platica_}", status_code=204)
def borrar_resumen(platica_: int) -> None:
    _no_resumir_abiertas()
    exigir(ejecutar("DELETE FROM resumenes WHERE platica = ?", (platica_,)))


def memoria(actual: int | None) -> str:
    """Lo que el modelo recuerda: los recuerdos vigentes y los últimos resúmenes, menos el de esta plática."""
    recuerdos = [f"- [id {r['id']}] {r['texto']} ({r['categoria']}, guardado el {r['guardado'][:10]}"
                 + (f", caduca el {r['caduca']})" if r["caduca"] else ")")
                 for r in reversed(listar_recuerdos()) if r["vigente"]]
    resumenes = [f"- {r['actualizado'][:10]}: {r['texto']}" for r in listar_resumenes() if r["platica"] != actual]
    return "\n".join((["Recuerdos (no mencione los id):", *recuerdos] if recuerdos else [])
                     + (["Resúmenes de pláticas anteriores:", *resumenes] if resumenes else []))


class Perilla(BaseModel):
    valor: int = Field(ge=0, le=100)


def perillas() -> dict[str, int]:
    return {k: int(ajuste(f"perilla_{k}", str(v))) for k, v in chat.PERILLAS.items()}


@app.get("/api/platica/perillas")
def listar_perillas() -> list[dict]:
    """Con los niveles que se pueden elegir; la iniciativa es fija y no los trae."""
    return [{"id": k, "valor": v, "significa": chat.instruccion(k, v)}
            | ({"nivel": chat.nivel(k, v), "niveles": [{"nombre": n, "ejemplo": e, "valor": tope} for (n, e), (tope, _)
                                                       in zip(chat.NIVELES[k], chat.RANGOS[k])]} if k in chat.NIVELES else {})
            for k, v in perillas().items()]


@app.put("/api/platica/perillas/{id_}")
def cambiar_perilla(id_: Literal["sarcasmo", "franqueza", "formalidad", "brevedad", "cuestionamiento"],
                    p: Perilla) -> dict:
    """La iniciativa no está en la lista: es fija en 0."""
    guardar_ajuste(f"perilla_{id_}", str(p.valor))
    return next(x for x in listar_perillas() if x["id"] == id_)


def _modos() -> list[dict]:
    p = perillas()
    return [{"id": k, "nombre": nombre, "activo": all(chat.nivel(x, p[x]) == chat.nivel(x, v) for x, v in valores.items())}
            for k, (nombre, valores) in chat.MODOS.items()]


@app.put("/api/platica/modo/{id_}")
def cambiar_modo(id_: Literal["mayordomo", "al-grano", "critico"]) -> list[dict]:
    """Mueve las cinco perillas a la vez."""
    with closing(db()) as con, con:
        con.executemany("INSERT OR REPLACE INTO ajustes (clave, valor) VALUES (?, ?)",
                        [(f"perilla_{k}", str(v)) for k, v in chat.MODOS[id_][1].items()])
    return _modos()


# Lo que la plática puede hacer con cada tema. Lo aplica tools.py; las páginas usan las mismas rutas sin límite.
NIVELES_PERMISO = ("Nada", "Solo leer", "Leer y cambiar")
CALENDARIO_CADA, CALENDARIO_MAX = 10 * 60, 10 * 1024 * 1024
_calendario = {"intento": -1e9, "tarea": None, "falla": False, "leido": None, "eventos": []}


async def _leer_calendario(archivo: Path) -> None:
    leido, hoy = datetime.fromtimestamp(archivo.stat().st_mtime).isoformat(timespec="minutes"), date.today()
    r = await asyncio.to_thread(_aparte, calendar_feed.__file__, archivo, hoy, hoy + timedelta(days=31))
    _calendario.update(eventos=r["eventos"], leido=leido)


async def _actualizar_calendario(url: str, copia: Path) -> None:
    """Baja el calendario y cambia la copia solo si se pudo leer. La dirección es secreta: no debe salir en ningún error."""
    nuevo = copia.with_suffix(".tmp")
    try:
        if not _calendario["leido"] and copia.exists():
            await _leer_calendario(copia)
        if not url.startswith("https://"):
            raise ValueError("CALENDAR_URL debe empezar con https://")
        datos = bytearray()
        async with client.stream("GET", url) as r:
            if r.status_code != 200:
                raise ValueError(f"respondió {r.status_code}")
            async for trozo in r.aiter_bytes():
                datos += trozo
                if len(datos) > CALENDARIO_MAX:
                    raise ValueError("pesa más de 10 MB")
        if b"BEGIN:VCALENDAR" not in datos[:100] or b"END:VCALENDAR" not in datos[-100:]:
            raise ValueError("no mandó un calendario completo")
        nuevo.write_bytes(datos)
        await _leer_calendario(nuevo)
        nuevo.replace(copia)
        _calendario["falla"] = False
    except (httpx.HTTPError, httpx.InvalidURL, HTTPException, OSError, ValueError) as e:
        print(f"No se pudo leer el calendario: {e if type(e) is ValueError else type(e).__name__}", flush=True)
        _calendario["falla"] = True


@app.get("/api/calendario")
async def calendario() -> dict:
    """Los eventos de hoy y los 30 días que siguen. Sin internet, los de la última copia; `leido` dice de cuándo es."""
    url = os.environ.get("CALENDAR_URL")
    if url:
        tarea = _calendario["tarea"]
        if (not tarea or tarea.done()) and time.monotonic() - _calendario["intento"] > (60 if _calendario["falla"] else CALENDARIO_CADA):
            _calendario["intento"] = time.monotonic()
            tarea = _calendario["tarea"] = asyncio.create_task(_actualizar_calendario(url, DB_PATH.parent / "calendar.ics"))
        await asyncio.wait({tarea}, timeout=1.5)  # si tarda, se contesta con lo que hay y lo nuevo sale en la siguiente
    return {"configurado": bool(url), **{k: _calendario[k] for k in ("leido", "falla", "eventos")}}


TEMAS = {  # nombre, nivel más alto que admite (y con el que inicia), qué abarca
    "agenda": ("Agenda", 2, "Pendientes, recordatorios, alarmas y temporizadores. Leer incluye su calendario de Google."),
    "notas": ("Notas", 2, "Las notas de la portada."),
    "libros": ("Libros", 2, "El librero."),
    "casa": ("Casa", 2, "La luz de la maqueta."),
    "archivos": ("Archivos", 2, "Buscar y leer en su carpeta de archivos y en los que adjunte. Cambiar es hacer una copia: el original no se toca."),
    "ubicacion": ("Ubicación", 2, "Dónde está este equipo. Cambiar es proponer otra ciudad para el clima."),
    "campo": ("Notas de campo", 1, "Los proyectos y notas de SHParro."),
    "variables": ("Variables", 2, "Los resultados guardados en SHParro: medidas, alturas y coordenadas. Cambiar un valor siempre espera su toque."),
    "memoria": ("Memoria", 2, "Recuerdos y resúmenes. Con «Solo leer» usa los que hay y no guarda nuevos."),
    "internet": ("Internet", 1, "Buscar cuando usted lo pida. El clima, el dólar, los sismos y los datos de INEGI no dependen de esto."),
}


def permisos() -> dict[str, int]:
    return {k: min(int(ajuste(f"permiso_{k}", str(tope))), tope) for k, (_, tope, _) in TEMAS.items()}


class Permiso(BaseModel):
    nivel: int = Field(ge=0, le=2)


@app.get("/api/platica/permisos")
def listar_permisos() -> list[dict]:
    p = permisos()
    return [{"id": k, "nombre": nombre, "abarca": abarca, "nivel": p[k], "niveles": NIVELES_PERMISO[:tope + 1]}
            for k, (nombre, tope, abarca) in TEMAS.items()]


@app.put("/api/platica/permisos/{id_}")
def cambiar_permiso(id_: str, p: Permiso) -> dict:
    """Solo desde la página: ninguna herramienta de la plática llega aquí."""
    exigir(id_ in TEMAS)
    if p.nivel > TEMAS[id_][1]:
        raise HTTPException(422, "Ese tema solo se puede leer.")
    if id_ == "memoria" and p.nivel == 2 > permisos()["memoria"]:
        _no_resumir_abiertas()  # lo platicado mientras no podía guardar tampoco se guarda después
    guardar_ajuste(f"permiso_{id_}", str(p.nivel))
    return next(x for x in listar_permisos() if x["id"] == id_)


@app.get("/api/platica/personalidad")
def ver_personalidad() -> dict:
    """El perfil tal como lo recibe el modelo, las perillas con lo que significa su valor y los modos."""
    return {"perfil": chat.leer_perfil(), "perillas": listar_perillas(), "modos": _modos()}


# ---------------------------------------------------------------------- Perfil

_perfil = threading.Lock()


def _perfil_crudo() -> tuple[str, str]:
    """El archivo tal cual y su versión, para saber si alguien lo cambió mientras se editaba."""
    try:
        texto = chat.PERFIL_PATH.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        texto = ""
    return texto, hashlib.sha256(texto.encode()).hexdigest()[:16]


def _perfil_anterior() -> Path:
    return chat.PERFIL_PATH.with_name("profile-previous.md")


def _guardar_perfil(nuevo: str, actual: str) -> None:
    """Primero deja a salvo la versión actual y luego la cambia, sin que el archivo quede a medias."""
    for destino, texto in ((_perfil_anterior(), actual), (chat.PERFIL_PATH, nuevo)):
        temporal = destino.with_suffix(".tmp")
        temporal.write_text(texto, encoding="utf-8")
        os.replace(temporal, destino)


class CambioPerfil(BaseModel):
    version: str
    texto: str = Field("", max_length=2000)


def _exigir_version(version: str, pedida: str) -> None:
    if version != pedida:
        raise HTTPException(409, "El perfil cambió mientras lo editaba. Copie su texto, cierre y vuelva a abrirlo.")


@app.get("/api/perfil")
def ver_perfil() -> dict:
    """El perfil por apartados. `como_lo_lee` es lo que recibe el modelo."""
    texto, version = _perfil_crudo()
    return {"version": version, "hay_anterior": _perfil_anterior().exists(), "como_lo_lee": chat.limpiar_perfil(texto),
            "apartados": [{"titulo": t, "texto": c, "ejemplo": chat.APARTADOS.get(t, "")} for t, c in chat.partir_perfil(texto)[1]]}


@app.put("/api/perfil/apartados/{n}")
def cambiar_perfil(n: int, c: CambioPerfil) -> dict:
    """Cambia solo ese apartado; `n` es su lugar en la lista de esa versión."""
    with _perfil:
        texto, version = _perfil_crudo()
        _exigir_version(version, c.version)
        inicio, partes = chat.partir_perfil(texto)
        if not 0 <= n < len(partes):
            raise HTTPException(404, "No existe ese apartado.")
        # Un título dentro del texto partiría el apartado en dos: se baja de nivel.
        nuevo = re.sub(r"^#{1,2}(?= )", "###", c.texto.replace("\r\n", "\n"), flags=re.M).strip()
        if nuevo != partes[n][1]:
            partes[n][1] = nuevo
            _guardar_perfil(chat.unir_perfil(inicio, partes), texto)
    return ver_perfil()


@app.post("/api/perfil/recuperar")
def recuperar_perfil(c: CambioPerfil) -> dict:
    """Regresa a la versión anterior. La actual queda como anterior, así que repetirlo lo deshace."""
    with _perfil:
        texto, version = _perfil_crudo()
        _exigir_version(version, c.version)
        try:
            anterior = _perfil_anterior().read_text(encoding="utf-8-sig")
        except FileNotFoundError:
            raise HTTPException(404, "No hay una versión anterior.")
        _guardar_perfil(anterior, texto)
    return ver_perfil()


class PorResumir(BaseModel):
    platica: int
    mensajes: list[Mensaje] = Field(min_length=1, max_length=100)


_resumiendo = asyncio.Lock()


async def _resumir(p: PorResumir) -> None:
    def olvidada() -> bool:
        return p.platica <= int(ajuste("olvido", "0")) or permisos()["memoria"] < 2
    async with _resumiendo:  # en orden: un resumen viejo no debe pisar a uno nuevo
        if olvidada():
            return
        for intento in range(2):  # nadie ve si falla: se reintenta una vez
            try:
                mensajes = [m.model_dump() for m in p.mensajes]
                if con_archivos(p.platica):  # lo leído en un archivo no debe poder escribir en la memoria
                    mensajes = [m | {"content": "(Contestó sobre un archivo.)", "eventos": []} if m["role"] == "assistant"
                                else m for m in mensajes]
                texto, uso = await chat.resumir(client, mensajes)
                break
            except chat.ErrorModelo as e:
                print(f"No se pudo resumir la plática: {e}", flush=True)
        else:
            return
        _anotar_uso(uso)
        if olvidada():  # se borró algo mientras el modelo contestaba
            return
        with closing(db()) as con, con:
            con.execute("DELETE FROM resumenes WHERE platica = ?", (p.platica,))
            if texto:
                con.execute("INSERT INTO resumenes (platica, texto) VALUES (?, ?)", (p.platica, texto))
            con.execute("DELETE FROM resumenes WHERE actualizado < datetime('now', 'localtime', '-30 days') OR platica "
                        "NOT IN (SELECT platica FROM resumenes ORDER BY actualizado DESC, platica DESC LIMIT 5)")


@app.post("/api/platica/resumen", status_code=202)
async def resumir_platica(p: PorResumir, tareas: BackgroundTasks) -> dict:
    """Resume en segundo plano: la página la manda al cerrarse y no espera la respuesta."""
    tareas.add_task(_resumir, p)
    return {"ok": True}


# --------------------------------------------------------------------- Sistema

def _leer(ruta: str, defecto: str = "") -> str:
    try:
        return Path(ruta).read_text().strip()
    except OSError:
        return defecto


def _meminfo() -> dict[str, int]:
    datos = {}
    for linea in _leer("/proc/meminfo").splitlines():
        clave, valor = linea.split(":", 1)
        datos[clave] = int(valor.split()[0]) * 1024
    return datos


def _temperatura(nombre: str) -> float | None:
    for h in Path("/sys/class/hwmon").glob("hwmon*"):
        if _leer(f"{h}/name") == nombre:
            v = _leer(f"{h}/temp1_input")
            return round(int(v) / 1000, 1) if v else None
    return None


def _wifi() -> dict | None:
    try:
        salida = subprocess.run(["iw", "dev"], capture_output=True, text=True, timeout=3).stdout
        interfaz = next((l.split()[1] for l in salida.splitlines() if "Interface" in l), None)
        if not interfaz:
            return None
        link = subprocess.run(["iw", "dev", interfaz, "link"], capture_output=True,
                              text=True, timeout=3).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    datos = {"interfaz": interfaz}
    for linea in link.splitlines():
        linea = linea.strip()
        if linea.startswith("SSID:"):
            datos["red"] = linea.split(":", 1)[1].strip()
        elif linea.startswith("signal:"):
            datos["senal_dbm"] = int(linea.split()[1])
        elif linea.startswith("freq:"):
            datos["banda"] = "5 GHz" if float(linea.split()[1]) > 4000 else "2.4 GHz"
    return datos if "red" in datos else None


def _servicio(nombre: str, usuario: bool) -> bool:
    cmd = ["systemctl"] + (["--user"] if usuario else []) + ["is-active", "--quiet", nombre]
    try:
        return subprocess.run(cmd, timeout=3).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def _equipos(estado: dict) -> list[dict]:
    """Los equipos de la red, de `tailscale status --json`: este, los que están en línea y los demás, del más reciente al más viejo."""
    def fecha(t: str | None) -> datetime | None:
        return datetime.fromisoformat(t).astimezone() if t and not t.startswith("0001") else None  # 0001: nunca, o en línea

    equipos = []
    for e in [estado["Self"], *(estado.get("Peer") or {}).values()]:
        visto, vence = fecha(e.get("LastSeen")), fecha(e.get("KeyExpiry"))
        equipos.append({
            "nombre": e["DNSName"].split(".")[0] or e["HostName"],  # el iPhone dice llamarse «localhost»
            "sistema": e["OS"], "este": e is estado["Self"], "en_linea": e["Online"],
            "visto": visto.isoformat(timespec="minutes") if visto and not e["Online"] else None,
            "llave_vencida": bool(vence and vence < datetime.now(timezone.utc)),
        })
    return sorted(equipos, key=lambda e: (e["este"], e["en_linea"], e["visto"] or ""), reverse=True)


def _tailscale() -> list[dict] | None:
    exe = shutil.which("tailscale") or os.path.expandvars(r"%ProgramFiles%\Tailscale\tailscale.exe")
    try:
        estado = json.loads(subprocess.run([exe, "status", "--json"], capture_output=True, timeout=3).stdout)
        return _equipos(estado) if estado["BackendState"] == "Running" else None
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError, TypeError):
        return None


def _sistema() -> dict:
    quien = {"hora": datetime.now(timezone.utc).isoformat(), "equipo": platform.node(), "tailscale": _tailscale()}
    if os.name == "nt":
        return quien | windows_status.leer()
    mem = {"MemTotal": 0, "MemAvailable": 0, "SwapTotal": 0, "SwapFree": 0} | _meminfo()
    zram = _leer("/sys/block/zram0/mm_stat").split()
    disco = shutil.disk_usage("/")
    carga = _leer("/proc/loadavg", "0 0 0").split()
    bat = "/sys/class/power_supply/BAT0"
    conservacion = next(Path("/sys/bus/platform/drivers/ideapad_acpi").glob("*/conservation_mode"), None)
    return quien | {
        "encendido_seg": int(float(_leer("/proc/uptime", "0").split()[0])),
        "memoria": {
            "total": mem["MemTotal"], "disponible": mem["MemAvailable"],
            "swap_total": mem["SwapTotal"], "swap_usada": mem["SwapTotal"] - mem["SwapFree"],
            "zram_datos": int(zram[0]) if zram else None,
            "zram_comprimido": int(zram[1]) if zram else None,
        },
        "cpu": {"carga_1m": float(carga[0]), "carga_5m": float(carga[1]),
                "nucleos": os.cpu_count(), "temp_c": _temperatura("k10temp")},
        "disco": {"total": disco.total, "usado": disco.used, "temp_c": _temperatura("nvme")},
        "bateria": {
            "porcentaje": int(_leer(f"{bat}/capacity", "0")),
            "estado": _leer(f"{bat}/status"),
            "conectada": _leer("/sys/class/power_supply/ADP0/online") == "1",
            "conservacion": _leer(str(conservacion)) == "1" if conservacion else None,
            "salud": round(100 * int(_leer(f"{bat}/energy_full", "0"))
                           / max(1, int(_leer(f"{bat}/energy_full_design", "1")))),
        },
        "wifi": _wifi(),
        "servicios": {
            "Web (Caddy)": _servicio("jarvis-web", True),
            "API": _servicio("jarvis-api", True),
            "Tailscale": _servicio("tailscaled", False),
        },
    }


@app.get("/api/sistema")
async def sistema() -> dict:
    return await asyncio.to_thread(_sistema)


# ------------------------------------------------------------- Info del día

_cache: dict[str, tuple[float, object]] = {}


async def _con_cache(clave: str, segundos: int, funcion):
    ahora = time.monotonic()
    if clave in _cache and ahora - _cache[clave][0] < segundos:
        return _cache[clave][1]
    try:
        valor = await funcion()
    except (httpx.HTTPError, KeyError, ValueError, IndexError):
        # Si el servicio falla, se usa el último dato conocido (o nada).
        return _cache[clave][1] if clave in _cache else None
    _cache[clave] = (ahora, valor)
    return valor


def _ubicacion() -> dict:
    return {"nombre": ajuste("ubicacion_nombre", "Ciudad de México"),
            "lat": float(ajuste("ubicacion_lat", "19.43")),
            "lon": float(ajuste("ubicacion_lon", "-99.13"))}


async def _clima() -> dict:
    u = _ubicacion()
    r = await client.get("https://api.open-meteo.com/v1/forecast", params={
        "latitude": u["lat"], "longitude": u["lon"], "timezone": "auto",
        "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
        "forecast_days": 1})
    r.raise_for_status()
    d = r.json()
    return {"lugar": u["nombre"], "actual": d["current"],
            "max": d["daily"]["temperature_2m_max"][0], "min": d["daily"]["temperature_2m_min"][0],
            "lluvia_prob": d["daily"]["precipitation_probability_max"][0],
            # Hora local del lugar ("2026-12-06T07:05").
            "amanecer": d["daily"]["sunrise"][0], "atardecer": d["daily"]["sunset"][0]}


async def _cambio() -> dict:
    r = await client.get("https://api.frankfurter.dev/v1/latest",
                         params={"base": "USD", "symbols": "MXN"})
    r.raise_for_status()
    d = r.json()
    return {"usd_mxn": d["rates"]["MXN"], "fecha": d["date"]}


async def _sismos() -> list[dict]:
    desde = (datetime.now(timezone.utc) - timedelta(days=3)).strftime("%Y-%m-%dT%H:%M:%S")
    r = await client.get("https://earthquake.usgs.gov/fdsnws/event/1/query", params={
        "format": "geojson", "starttime": desde, "minmagnitude": 3.5, "orderby": "time",
        "minlatitude": 14, "maxlatitude": 33, "minlongitude": -118, "maxlongitude": -86,
        "limit": 6})
    r.raise_for_status()
    return [{"magnitud": f["properties"]["mag"], "lugar": f["properties"]["place"],
             "hora": datetime.fromtimestamp(f["properties"]["time"] / 1000, timezone.utc).isoformat(),
             "lat": f["geometry"]["coordinates"][1], "lon": f["geometry"]["coordinates"][0]}
            for f in r.json()["features"]]


@app.get("/api/info")
async def info() -> dict:
    clima, cambio, sismos = await asyncio.gather(
        _con_cache("clima", 15 * 60, _clima),
        _con_cache("cambio", 60 * 60, _cambio),
        _con_cache("sismos", 10 * 60, _sismos))
    return {"clima": clima, "cambio": cambio, "sismos": sismos}


class Ubicacion(BaseModel):
    ciudad: str = Field(min_length=2, max_length=100)


@app.get("/api/ajustes/ubicacion")
def leer_ubicacion() -> dict:
    """Ubicación del servidor (la ciudad del clima): nombre, lat y lon."""
    return _ubicacion()


# ------------------------------------------------------------ Espacio (GNSS)
# Datos para la herramienta "Cielo GNSS" de SHParro. Todo es público y sin clave; aquí
# solo se cachea para respetar los límites de cada fuente y aligerar al teléfono.

CELESTRAK_GP = "https://celestrak.org/NORAD/elements/gp.php"
GRUPOS_GNSS = {"GPS": "gps-ops", "GLONASS": "glo-ops", "Galileo": "galileo", "BeiDou": "beidou"}
NAVCEN_OA = "https://www.navcen.uscg.gov/sites/default/files/gps/opsadvisory/current_opsadvisory.oa1"
SWPC = "https://services.swpc.noaa.gov/products"


async def _cache_largo(clave: str, segundos: int, funcion):
    """Como _con_cache, pero sin red usa la última copia aunque esté vencida y la marca."""
    valor = await _con_cache(clave, segundos, funcion)
    if valor is None:
        raise HTTPException(502, "La fuente no respondió y no hay una copia guardada.")
    return valor


IGS_METADATOS = "https://files.igs.org/pub/station/general/igs_satellite_metadata.snx"


def _sinex_fecha(texto: str) -> datetime | None:
    """'2026:340:43200' (año:día:segundos) → datetime UTC; '0000:000:00000' → None (sin fin)."""
    anio, dia, seg = (int(x) for x in texto.split(":"))
    if anio == 0:
        return None
    return datetime(anio, 1, 1, tzinfo=timezone.utc) + timedelta(days=dia - 1, seconds=seg)


def _prn_por_norad(texto: str) -> dict[int, str]:
    """Del metadato IGS: número de catálogo NORAD → PRN vigente (G05, R12, E11, C23…)."""
    norad_por_svn, prn_por_svn, bloque = {}, {}, None
    ahora = datetime.now(timezone.utc)
    for linea in texto.splitlines():
        if linea.startswith("+"):
            bloque = linea[1:].strip()
            continue
        if linea.startswith(("-", "*")) or not linea.strip():
            continue
        partes = linea.split()
        if bloque == "SATELLITE/IDENTIFIER" and len(partes) >= 3 and partes[2].isdigit():
            norad_por_svn[partes[0]] = int(partes[2])
        elif bloque == "SATELLITE/PRN" and len(partes) >= 4:
            desde, hasta = _sinex_fecha(partes[1]), _sinex_fecha(partes[2])
            if desde and desde <= ahora and (hasta is None or hasta > ahora):
                prn_por_svn[partes[0]] = partes[3]
    return {norad_por_svn[svn]: prn for svn, prn in prn_por_svn.items() if svn in norad_por_svn}


async def _metadatos_igs() -> dict[int, str]:
    r = await client.get(IGS_METADATOS)
    r.raise_for_status()
    return _prn_por_norad(r.text)


async def _elementos_gnss() -> dict:
    respuestas = await asyncio.gather(*(client.get(CELESTRAK_GP, params={"GROUP": grupo, "FORMAT": "json"})
                                        for grupo in GRUPOS_GNSS.values()))
    prns = await _con_cache("igs_prn", 24 * 3600, _metadatos_igs) or {}
    sistemas = {}
    for (sistema, _), r in zip(GRUPOS_GNSS.items(), respuestas):
        r.raise_for_status()
        # PRN vigente según el IGS (en GLONASS es el número de slot); None si no aparece.
        sistemas[sistema] = [e | {"PRN": prns.get(int(e["NORAD_CAT_ID"]))} for e in r.json()]
    return {"actualizado": _ahora(), "fuente": "CelesTrak (GP, OMM JSON); PRN: metadatos de satélites del IGS",
            "sistemas": sistemas}


# CelesTrak bloquea la IP si se bajan los mismos datos varias veces en 2 h. Por eso la copia va en
# disco (sobrevive a los reinicios) y, tras un fallo, se espera antes de volver a pedir.
ELEMENTOS_PATH = RAIZ / "data" / "gnss_elements.json"
_elementos_candado = asyncio.Lock()  # dos aperturas a la vez hacen una sola descarga
_elementos_reintento = 0.0  # time.monotonic() a partir del cual se puede volver a pedir


def _elementos_guardados() -> tuple[dict | None, float]:
    """Última copia en disco y su edad en segundos."""
    try:
        datos = json.loads(ELEMENTOS_PATH.read_text(encoding="utf-8"))
        edad = datetime.now(timezone.utc) - datetime.fromisoformat(datos["actualizado"])
        return datos, edad.total_seconds()
    except (OSError, ValueError, KeyError, TypeError):
        return None, 0.0


@app.get("/api/espacio/elementos")
async def espacio_elementos() -> dict:
    """Elementos orbitales GP de GPS, GLONASS, Galileo y BeiDou (copia en disco de 6 h)."""
    global _elementos_reintento
    async with _elementos_candado:
        datos, edad = _elementos_guardados()
        if datos and 0 <= edad < 6 * 3600:
            return datos
        if time.monotonic() >= _elementos_reintento:
            try:
                datos = await _elementos_gnss()
            except (httpx.HTTPError, KeyError, ValueError) as e:
                # Si CelesTrak contestó con un rechazo, 2 h; si fue la red, 5 min.
                rechazo = isinstance(e, httpx.HTTPStatusError)
                _elementos_reintento = time.monotonic() + (2 * 3600 if rechazo else 300)
            else:
                temporal = ELEMENTOS_PATH.with_suffix(".tmp")
                temporal.write_text(json.dumps(datos), encoding="utf-8")
                temporal.replace(ELEMENTOS_PATH)
        if datos is None:
            minutos = max(1, round((_elementos_reintento - time.monotonic()) / 60))
            raise HTTPException(502, f"CelesTrak no dio los datos y no hay una copia guardada. "
                                     f"JARVIS volverá a pedirlos en {minutos} min.")
        return datos


def _jday_a_iso(texto: str, anio: int) -> str | None:
    """'337/1609' (día juliano/hora Zulu) → ISO UTC."""
    m = re.fullmatch(r"(\d{3})/(\d{2})(\d{2})", texto.strip())
    if not m:
        return None
    inicio = datetime(anio, 1, 1, tzinfo=timezone.utc)
    return (inicio + timedelta(days=int(m[1]) - 1, hours=int(m[2]), minutes=int(m[3]))).isoformat()


def _leer_opsadvisory(texto: str) -> dict:
    """Lee el GPS Operational Advisory de NAVCEN: PRN activos y avisos (NANU) vigentes."""
    prns: list[int] = []
    for linea in texto.splitlines():
        if re.search(r"BLOCK [IV]+\s*:\s*PRNS", linea):
            prns += [int(p) for p in re.findall(r"\d+", linea.split("PRNS", 1)[1])]
    avisos, seccion = [], None
    secciones = {"A. FORECASTS": "pronostico", "B. ADVISORIES": "vigente", "C. GENERAL": "general"}
    for linea in texto.splitlines():
        clave = next((v for k, v in secciones.items() if linea.strip().startswith(k)), None)
        if clave:
            seccion = clave
            continue
        if linea.strip().startswith("3. REMARKS"):
            break
        m = re.match(r"^(\d{7})\s+(\d{6}Z \w{3} \d{4})\s+(\d{1,2})?\s+(\w+)\s+(.*)$", linea.strip())
        if not seccion or not m:
            continue
        nanu, fecha_msg, prn, tipo, resumen = m.groups()
        anio = int(fecha_msg[-4:])
        partes = [p for p in re.split(r"\s*-\s*", resumen.strip()) if p and p != "/"]
        inicio = _jday_a_iso(partes[0], anio) if partes else None
        fin = _jday_a_iso(partes[1], anio) if len(partes) > 1 else None
        if inicio and fin and fin < inicio:  # el evento cruza el fin de año
            fin = _jday_a_iso(partes[1], anio + 1)
        avisos.append({"nanu": nanu, "fecha_mensaje": fecha_msg, "prn": int(prn) if prn else None,
                       "tipo": tipo, "inicio": inicio, "fin": fin, "seccion": seccion})
    ahora = datetime.now(timezone.utc).isoformat()
    fuera = sorted({a["prn"] for a in avisos if a["prn"] and a["tipo"].startswith(("UNUS", "FCSTDV", "FCSTMX", "FCSTEXTD", "DECOM"))
                    and (a["inicio"] or "") <= ahora and (not a["fin"] or a["fin"] >= ahora)})
    return {"prns_activos": sorted(set(prns)), "avisos": avisos, "fuera_de_servicio": fuera}


async def _avisos_gps() -> dict:
    r = await client.get(NAVCEN_OA)
    r.raise_for_status()
    return {"actualizado": _ahora(), "fuente": "NAVCEN (USCG), GPS Operational Advisory"} | _leer_opsadvisory(r.text)


@app.get("/api/espacio/avisos")
async def espacio_avisos() -> dict:
    """Estado de la constelación GPS y NANU vigentes (caché de 1 h)."""
    return await _cache_largo("gnss_avisos", 3600, _avisos_gps)


def _riesgo_rtk(kp_max: float) -> dict:
    """Guía orientativa basada en las escalas G de NOAA."""
    if kp_max >= 7:
        return {"nivel": "alto", "texto": "Tormenta geomagnética fuerte (G3 o más): el RTK puede fallar o perder la solución fija."}
    if kp_max >= 5:
        return {"nivel": "medio", "texto": "Tormenta geomagnética (G1–G2): posibles saltos y fijaciones lentas en RTK."}
    if kp_max >= 4:
        return {"nivel": "moderado", "texto": "Actividad geomagnética elevada: vigila la calidad de la solución."}
    return {"nivel": "bajo", "texto": "Condiciones geomagnéticas tranquilas para GNSS."}


async def _clima_espacial() -> dict:
    kp, pronostico, escalas, viento, campo, alertas = await asyncio.gather(*(client.get(f"{SWPC}/{ruta}") for ruta in (
        "noaa-planetary-k-index.json", "noaa-planetary-k-index-forecast.json", "noaa-scales.json",
        "summary/solar-wind-speed.json", "summary/solar-wind-mag-field.json", "alerts.json")))
    for r in (kp, pronostico, escalas, viento, campo, alertas):
        r.raise_for_status()
    observado = [{"hora": f'{x["time_tag"]}Z', "kp": float(x["Kp"])} for x in kp.json()][-24:]
    futuro = [{"hora": f'{x["time_tag"]}Z', "kp": float(x["kp"]), "tipo": x["observed"]}
              for x in pronostico.json() if x.get("observed") != "observed"]
    ahora = datetime.now(timezone.utc).isoformat()
    proximas_24 = [x["kp"] for x in futuro if x["hora"] >= ahora][:8]
    kp_max = max([observado[-1]["kp"] if observado else 0, *proximas_24])
    hace_un_dia = (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d %H:%M")
    return {
        "actualizado": _ahora(), "fuente": "NOAA SWPC",
        "kp": observado, "kp_pronostico": futuro,
        "escalas": escalas.json(),
        "viento_solar": viento.json()[0] | campo.json()[0],
        "alertas": [{"producto": a["product_id"], "emitida": a["issue_datetime"], "mensaje": a["message"][:600]}
                    for a in alertas.json() if a["issue_datetime"] >= hace_un_dia][:6],
        "riesgo_rtk": _riesgo_rtk(kp_max) | {"kp_max_24h": kp_max},
    }


@app.get("/api/espacio/clima")
async def espacio_clima() -> dict:
    """Clima espacial de NOAA SWPC: Kp, pronóstico, escalas, viento solar y alertas (caché de 10 min)."""
    return await _cache_largo("espacio_clima", 600, _clima_espacial)


GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi"
TIERRA = {"base": "BlueMarble_ShadedRelief_Bathymetry", "diaria": "VIIRS_NOAA20_CorrectedReflectance_TrueColor"}


@app.get("/api/espacio/tierra/{capa}")
async def espacio_tierra(capa: Literal["base", "diaria"], fecha: date | None = None) -> Response:
    """Imagen de la Tierra de NASA GIBS para el globo: `base` es fija; `diaria` pide la fecha.

    GIBS manda no-store, así que el navegador la bajaría en cada visita. Aquí sí se puede guardar:
    la URL cambia con la fecha, por eso cada una es inmutable.
    """
    if (capa == "diaria") != (fecha is not None):
        raise HTTPException(422, "La fecha va solo con la imagen diaria.")

    async def pedir() -> bytes:
        params = {"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.1.1", "SRS": "EPSG:4326",
                  "BBOX": "-180,-90,180,90", "WIDTH": "2048", "HEIGHT": "1024", "FORMAT": "image/jpeg",
                  "LAYERS": TIERRA[capa]}
        r = await client.get(GIBS, params=params | ({"TIME": fecha.isoformat()} if fecha else {}), timeout=60.0)
        r.raise_for_status()
        if not r.content.startswith(b"\xff\xd8"):  # GIBS puede responder 200 con un XML de error
            raise ValueError("GIBS no devolvió un JPEG")
        return r.content

    clave = f"tierra-{capa}-{fecha}"
    jpeg = await _cache_largo(clave, 30 * 86400, pedir)
    if fecha:  # en memoria solo queda la última diaria
        for vieja in [k for k in _cache if k.startswith("tierra-diaria-") and k != clave]:
            _cache.pop(vieja, None)
    return Response(jpeg, media_type="image/jpeg", headers={
        "Cache-Control": f"private, max-age={2 * 86400 if fecha else 31536000}, immutable"})


# ------------------------------------------------------------ Notas de campo
# Datos de la herramienta "Notas de campo" de SHParro, para verlos desde cualquier
# dispositivo. Los ids los genera el navegador (p. ej. "note-<uuid>"), así una nota
# creada sin conexión conserva su id al subirse. Las fotos se guardan como archivos en
# data/campo/<id>; su metadata (nombre y ubicación) va dentro de cada nota.

ID_CAMPO = r"^[A-Za-z0-9_-]{1,100}$"
MAX_FOTO = 25 * 1024 * 1024
MAX_MINIATURA = 300 * 1024
CategoriaCampo = Literal["Reporte", "Inspección", "Evidencia", "Hallazgo", "Otro"]


class UbicacionFoto(BaseModel):
    latitude: str = Field(max_length=20)
    longitude: str = Field(max_length=20)
    accuracy: int | None = None


class ImagenCampo(BaseModel):
    id: str = Field(pattern=ID_CAMPO)
    nombre: str = Field(max_length=255)
    ubicacion: UbicacionFoto | None = None


class ProyectoCampo(BaseModel):
    nombre: str = Field(min_length=2, max_length=80)
    creado: datetime | None = None


class NotaCampo(BaseModel):
    proyecto_id: str = Field(pattern=ID_CAMPO)
    titulo: str = Field(min_length=1, max_length=100)
    descripcion: str = Field("", max_length=1000)
    categoria: CategoriaCampo = "Reporte"
    creado: datetime | None = None
    imagenes: list[ImagenCampo] = Field(min_length=1, max_length=200)


def _ahora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _iso(valor: datetime | None) -> str:
    return (valor or datetime.now(timezone.utc)).isoformat(timespec="seconds")


def _validar_id(id_: str) -> str:
    if not re.fullmatch(ID_CAMPO, id_):
        raise HTTPException(422, "Identificador no válido.")
    return id_


def _nota_dict(fila: dict) -> dict:
    return fila | {"imagenes": json.loads(fila["imagenes"])}


def _miniatura(id_: str) -> Path:
    return CAMPO_DIR / f"{id_}.mini"  # los ids no llevan punto: no choca con una foto


def _borrar_fotos(ids: set[str]) -> None:
    for id_ in ids:
        (CAMPO_DIR / id_).unlink(missing_ok=True)
        _miniatura(id_).unlink(missing_ok=True)
        ejecutar("DELETE FROM campo_imagenes WHERE id = ?", (id_,))


def _fotos_de(notas: list[dict]) -> set[str]:
    return {img["id"] for n in notas for img in json.loads(n["imagenes"])}


@app.get("/api/campo/proyectos")
def listar_proyectos_campo() -> list[dict]:
    return filas("SELECT p.*, (SELECT COUNT(*) FROM campo_notas n WHERE n.proyecto_id = p.id) AS notas "
                 "FROM campo_proyectos p ORDER BY p.creado")


@app.put("/api/campo/proyectos/{id_}")
def guardar_proyecto_campo(id_: str, p: ProyectoCampo) -> dict:
    _validar_id(id_)
    ejecutar("INSERT INTO campo_proyectos (id, nombre, creado, actualizado) VALUES (?, ?, ?, ?) "
             "ON CONFLICT(id) DO UPDATE SET nombre = excluded.nombre, actualizado = excluded.actualizado",
             (id_, p.nombre.strip(), _iso(p.creado), _ahora()))
    return filas("SELECT * FROM campo_proyectos WHERE id = ?", (id_,))[0]


@app.delete("/api/campo/proyectos/{id_}", status_code=204)
def borrar_proyecto_campo(id_: str) -> None:
    _validar_id(id_)
    notas = filas("SELECT imagenes FROM campo_notas WHERE proyecto_id = ?", (id_,))
    exigir(ejecutar("DELETE FROM campo_proyectos WHERE id = ?", (id_,)))
    ejecutar("DELETE FROM campo_notas WHERE proyecto_id = ?", (id_,))
    _borrar_fotos(_fotos_de(notas))
    with closing(db()) as con, con:  # sus variables no se pierden: pasan a Generales
        for v in con.execute("SELECT * FROM variables WHERE proyecto = ?", (id_,)).fetchall():
            _escribir_variable(con, v["id"], proyecto=None, nombre=_nombre_libre(con, v["nombre"], None, v["id"]))


@app.get("/api/campo/proyectos/{id_}/notas")
def listar_notas_campo(id_: str) -> list[dict]:
    _validar_id(id_)
    return [_nota_dict(n) for n in filas(
        "SELECT * FROM campo_notas WHERE proyecto_id = ? ORDER BY creado DESC", (id_,))]


@app.put("/api/campo/notas/{id_}")
def guardar_nota_campo(id_: str, n: NotaCampo) -> dict:
    _validar_id(id_)
    if not filas("SELECT 1 FROM campo_proyectos WHERE id = ?", (n.proyecto_id,)):
        raise HTTPException(404, "El proyecto de la nota no existe.")
    ids = [img.id for img in n.imagenes]
    subidas = {r["id"] for r in filas(
        f"SELECT id FROM campo_imagenes WHERE id IN ({','.join('?' * len(ids))})", tuple(ids))}
    if faltan := [i for i in ids if i not in subidas]:
        raise HTTPException(409, "Falta subir 1 foto." if len(faltan) == 1 else f"Faltan {len(faltan)} fotos por subir.")
    anterior = filas("SELECT imagenes FROM campo_notas WHERE id = ?", (id_,))
    imagenes = json.dumps([img.model_dump() for img in n.imagenes], ensure_ascii=False)
    ejecutar("INSERT INTO campo_notas (id, proyecto_id, titulo, descripcion, categoria, imagenes, creado, actualizado) "
             "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET proyecto_id = excluded.proyecto_id, "
             "titulo = excluded.titulo, descripcion = excluded.descripcion, categoria = excluded.categoria, "
             "imagenes = excluded.imagenes, actualizado = excluded.actualizado",
             (id_, n.proyecto_id, n.titulo.strip(), n.descripcion.strip(), n.categoria, imagenes,
              _iso(n.creado), _ahora()))
    _borrar_fotos(_fotos_de(anterior) - set(ids))  # fotos quitadas al editar
    return _nota_dict(filas("SELECT * FROM campo_notas WHERE id = ?", (id_,))[0])


@app.delete("/api/campo/notas/{id_}", status_code=204)
def borrar_nota_campo(id_: str) -> None:
    _validar_id(id_)
    nota = filas("SELECT imagenes FROM campo_notas WHERE id = ?", (id_,))
    exigir(ejecutar("DELETE FROM campo_notas WHERE id = ?", (id_,)))
    _borrar_fotos(_fotos_de(nota))


async def _recibir(request: Request, destino: Path, maximo: int, aviso: str) -> int:
    """Guarda el cuerpo de la petición en `destino` solo si llegó completo. Devuelve su tamaño."""
    temporal = destino.with_name(destino.name + ".subiendo")
    total = 0
    try:
        with temporal.open("wb") as archivo:
            async for trozo in request.stream():
                total += len(trozo)
                if total > maximo:
                    raise HTTPException(413, aviso)
                archivo.write(trozo)
        if not total:
            raise HTTPException(400, "El archivo llegó vacío.")
        temporal.replace(destino)
    finally:
        temporal.unlink(missing_ok=True)
    return total


@app.put("/api/campo/imagenes/{id_}", status_code=204)
async def subir_foto_campo(id_: str, request: Request) -> None:
    """Sube una foto como cuerpo crudo de la petición (Content-Type: image/...)."""
    _validar_id(id_)
    tipo = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if not tipo.startswith("image/"):
        raise HTTPException(415, "Solo se aceptan imágenes.")
    total = await _recibir(request, CAMPO_DIR / id_, MAX_FOTO, "La foto supera 25 MB.")
    ejecutar("INSERT INTO campo_imagenes (id, tipo, bytes) VALUES (?, ?, ?) "
             "ON CONFLICT(id) DO UPDATE SET tipo = excluded.tipo, bytes = excluded.bytes", (id_, tipo, total))


@app.get("/api/campo/imagenes/{id_}")
def leer_foto_campo(id_: str) -> FileResponse:
    _validar_id(id_)
    r = filas("SELECT tipo FROM campo_imagenes WHERE id = ?", (id_,))
    if not r or not (CAMPO_DIR / id_).exists():
        raise HTTPException(404, "No existe esa foto.")
    return FileResponse(CAMPO_DIR / id_, media_type=r[0]["tipo"],
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


@app.put("/api/campo/imagenes/{id_}/miniatura", status_code=204)
async def subir_miniatura_campo(id_: str, request: Request) -> None:
    """Miniatura JPEG de una foto ya subida. La genera el navegador; la original no se toca."""
    _validar_id(id_)
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "image/jpeg":
        raise HTTPException(415, "La miniatura debe ser JPEG.")
    if not (CAMPO_DIR / id_).exists():
        raise HTTPException(404, "No existe esa foto.")
    await _recibir(request, _miniatura(id_), MAX_MINIATURA, "La miniatura supera 300 KB.")


@app.get("/api/campo/imagenes/{id_}/miniatura")
def leer_miniatura_campo(id_: str) -> FileResponse:
    _validar_id(id_)
    if not _miniatura(id_).exists():
        # El navegador la genera y la sube enseguida: que no recuerde este 404.
        raise HTTPException(404, "Esa foto no tiene miniatura.", headers={"Cache-Control": "no-store"})
    return FileResponse(_miniatura(id_), media_type="image/jpeg",
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


# --------------------------------------------------------------- Variables
# Resultados de las herramientas de SHParro para usarlos en otra. El formato está en
# docs/project-format.md de ese repo. Aquí solo se cuida que nada se pierda ni se pise: si una
# variable sirve para un campo lo decide SHParro.

DIAS_RECIENTE = 7
MAX_PUNTOS = 5000


class NuevaVariable(BaseModel, extra="allow"):
    """Los campos que esta versión no conoce se guardan tal cual."""
    type: str = Field(pattern=r"^[a-z-]{1,40}$")
    name: str = Field(min_length=1, max_length=120)
    project: str | None = Field(None, pattern=ID_CAMPO)
    system: dict | None = None
    data: dict
    key: str | None = Field(None, max_length=100)  # mismo cálculo con los mismos datos: renueva la Reciente
    keep: bool = False  # guardada con nombre; si no, queda en Recientes


class CambioVariable(BaseModel, extra="allow"):
    revision: int
    name: str | None = Field(None, min_length=1, max_length=120)
    project: str | None = Field(None, pattern=ID_CAMPO)
    keep: bool = False
    data: dict | None = None
    corrected: bool = False  # el valor lo escribió una persona: se conserva el original
    original: bool = False  # volver al valor original


COLUMNAS_VARIABLE = {"id", "project", "type", "name", "revision", "created", "updated", "expires", "deleted",
                     "key", "keep", "corrected"}


def _variable(v: dict) -> dict:
    return json.loads(v["cuerpo"]) | {
        "id": v["id"], "project": v["proyecto"], "type": v["tipo"], "name": v["nombre"], "revision": v["revision"],
        "created": v["creado"], "updated": v["actualizado"], "expires": v["vence"], "deleted": v["borrado"]}


def _cuerpo_variable(tipo: str, datos: dict) -> str:
    """El JSON que se guarda. Rechaza lo que después no se podría usar."""
    numero = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
    data = datos["data"]
    if tipo == "points":
        puntos = data.get("points")
        if not isinstance(puntos, list) or not puntos:
            raise HTTPException(422, "La lista no tiene puntos.")
        if len(puntos) > MAX_PUNTOS:
            raise HTTPException(422, f"Una variable admite hasta {MAX_PUNTOS:,} puntos; esta lista tiene {len(puntos):,}.")
        ejes = ("lat", "lon") if (datos.get("system") or {}).get("kind") == "geographic" else ("n", "e")
        if not datos.get("system") or not all(isinstance(p, dict) and isinstance(p.get("name"), str)
                                              and all(numero(p.get(eje)) for eje in ejes) for p in puntos):
            raise HTTPException(422, "Cada punto necesita nombre y coordenadas, y la lista su sistema.")
    elif tipo == "number" and not (numero(data.get("value")) and isinstance(data.get("unit"), str)):
        raise HTTPException(422, "El número necesita valor y unidad.")
    try:
        texto = json.dumps({k: x for k, x in datos.items() if k not in COLUMNAS_VARIABLE}, ensure_ascii=False, allow_nan=False)
    except ValueError:
        raise HTTPException(422, "Hay un valor que no es un número válido.") from None
    if len(texto) > 4_000_000:
        raise HTTPException(413, "La variable es demasiado grande.")
    return texto


def _siguiente_cambio(con: sqlite3.Connection) -> int:
    con.execute("INSERT INTO ajustes (clave, valor) VALUES ('variables_cambio', '1') "
                "ON CONFLICT(clave) DO UPDATE SET valor = CAST(valor AS INTEGER) + 1")
    return int(con.execute("SELECT valor FROM ajustes WHERE clave = 'variables_cambio'").fetchone()[0])


def _ocupa_nombre(con: sqlite3.Connection, nombre: str, proyecto: str | None, id_: str) -> bool:
    return any(v["nombre"].casefold() == nombre.casefold() for v in con.execute(
        "SELECT nombre FROM variables WHERE proyecto IS ? AND id <> ? AND vence IS NULL AND borrado IS NULL", (proyecto, id_)))


def _nombre_libre(con: sqlite3.Connection, nombre: str, proyecto: str | None, id_: str) -> str:
    libre, n = nombre, 1
    while _ocupa_nombre(con, libre, proyecto, id_):
        n += 1
        libre = f"{nombre} ({n})"
    return libre


def _escribir_variable(con: sqlite3.Connection, id_: str, **columnas) -> None:
    columnas["cambio"] = _siguiente_cambio(con)
    con.execute(f"UPDATE variables SET {', '.join(f'{c} = ?' for c in columnas)} WHERE id = ?", (*columnas.values(), id_))


def _leer_variable(con: sqlite3.Connection, id_: str) -> dict:
    v = con.execute("SELECT * FROM variables WHERE id = ?", (id_,)).fetchone()
    if not v:
        raise HTTPException(404, "Esa variable ya no existe.")
    return dict(v)


def _exigir_proyecto(con: sqlite3.Connection, proyecto: str | None) -> None:
    if proyecto and not con.execute("SELECT 1 FROM campo_proyectos WHERE id = ?", (proyecto,)).fetchone():
        raise HTTPException(404, "Ese proyecto no está en JARVIS.")


def _vencimiento() -> str:
    return (datetime.now(timezone.utc) + timedelta(days=DIAS_RECIENTE)).isoformat(timespec="seconds")


def _quitar_vencidas() -> None:
    with closing(db()) as con, con:
        con.execute("DELETE FROM variables WHERE vence < ?", (_ahora(),))
        con.execute("DELETE FROM variables_versiones WHERE id NOT IN (SELECT id FROM variables)")


@app.get("/api/variables")
def listar_variables(desde: int = 0) -> dict:
    """Lo cambiado después de `desde` y los ids que existen, para que cada equipo ponga al día su copia."""
    _quitar_vencidas()
    with closing(db()) as con:
        todas = con.execute("SELECT id, cambio FROM variables").fetchall()
        cambio = con.execute("SELECT valor FROM ajustes WHERE clave = 'variables_cambio'").fetchone()
        cambio = int(cambio[0]) if cambio else 0
        desde = desde if desde <= cambio else 0  # se restauró un respaldo: se manda todo
        return {"cambio": cambio, "ids": [v["id"] for v in todas],
                "variables": [_variable(dict(v)) for v in con.execute(
                    "SELECT * FROM variables WHERE cambio > ? ORDER BY cambio", (desde,))]}


@app.post("/api/variables", status_code=201)
def crear_variable(n: NuevaVariable) -> dict:
    datos = n.model_dump()
    nombre = n.name.strip() or "Sin nombre"
    cuerpo = _cuerpo_variable(n.type, datos)
    with closing(db()) as con, con:
        con.execute("BEGIN IMMEDIATE")
        _exigir_proyecto(con, n.project)
        repetida = n.key and not n.keep and con.execute(
            "SELECT id FROM variables WHERE huella = ? AND vence IS NOT NULL AND borrado IS NULL", (n.key,)).fetchone()
        if repetida:
            id_ = repetida["id"]
            _escribir_variable(con, id_, vence=_vencimiento(), actualizado=_ahora(), cuerpo=cuerpo)
        else:
            id_ = f"var-{uuid.uuid4()}"
            if n.keep and _ocupa_nombre(con, nombre, n.project, id_):
                raise HTTPException(409, f"Ya hay una variable «{nombre}» ahí.")
            con.execute("INSERT INTO variables (id, proyecto, tipo, nombre, cambio, cuerpo, huella, vence, creado, actualizado) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        (id_, n.project if n.keep else None, n.type, nombre, _siguiente_cambio(con), cuerpo, n.key,
                         None if n.keep else _vencimiento(), _ahora(), _ahora()))
        return _variable(_leer_variable(con, id_))


@app.patch("/api/variables/{id_}")
def cambiar_variable(id_: str, c: CambioVariable) -> dict:
    """412: otro equipo la cambió antes. 409: ese nombre ya está ocupado ahí."""
    with closing(db()) as con, con:
        con.execute("BEGIN IMMEDIATE")
        v = _leer_variable(con, id_)
        if v["borrado"]:
            raise HTTPException(404, "Esa variable está en la papelera.")
        if v["revision"] != c.revision:
            raise HTTPException(412, "Otro equipo cambió esta variable. Revisa el valor nuevo antes de guardar.")
        pedido = c.model_dump(exclude_unset=True)
        nombre = (c.name or v["nombre"]).strip() or v["nombre"]
        proyecto = c.project if "project" in pedido else v["proyecto"]
        if proyecto != v["proyecto"]:
            _exigir_proyecto(con, proyecto)
        queda = c.keep or c.corrected or v["vence"] is None  # lo corregido a mano no se pierde a los 7 días
        if queda and c.corrected and not c.name:
            nombre = _nombre_libre(con, nombre, proyecto, id_)
        if queda and _ocupa_nombre(con, nombre, proyecto, id_):
            raise HTTPException(409, f"Ya hay una variable «{nombre}» ahí.")
        antes = json.loads(v["cuerpo"])
        nuevo = antes | {k: x for k, x in pedido.items() if k not in COLUMNAS_VARIABLE | {"original"} and x is not None}
        if c.original and antes.get("original"):
            nuevo = nuevo | antes["original"] | {"original": None}
        elif c.corrected:
            nuevo["original"] = antes.get("original") or {"data": antes["data"], "system": antes.get("system")}
        elif c.data is not None and "origin" in pedido:  # la volvió a calcular una herramienta
            nuevo["original"] = None
        con.execute("INSERT INTO variables_versiones VALUES (?, ?, ?, ?, ?)",
                    (id_, v["revision"], v["nombre"], v["cuerpo"], v["actualizado"]))
        _escribir_variable(con, id_, nombre=nombre, proyecto=proyecto, revision=v["revision"] + 1, actualizado=_ahora(),
                           cuerpo=_cuerpo_variable(v["tipo"], nuevo), vence=None if queda else v["vence"])
        return _variable(_leer_variable(con, id_))


@app.post("/api/variables/{id_}/usar")
def usar_variable(id_: str) -> dict:
    """Una Reciente que ya se usó en un trabajo no vence: pasa a guardada con su nombre."""
    with closing(db()) as con, con:
        con.execute("BEGIN IMMEDIATE")
        v = _leer_variable(con, id_)
        if v["vence"]:
            _escribir_variable(con, id_, vence=None, nombre=_nombre_libre(con, v["nombre"], v["proyecto"], id_))
        return _variable(_leer_variable(con, id_))


@app.delete("/api/variables/papelera", status_code=204)
def vaciar_papelera_variables() -> None:
    with closing(db()) as con, con:
        con.execute("DELETE FROM variables WHERE borrado IS NOT NULL")
        con.execute("DELETE FROM variables_versiones WHERE id NOT IN (SELECT id FROM variables)")


@app.delete("/api/variables/{id_}", status_code=204)
def borrar_variable(id_: str) -> None:
    """A la papelera, donde espera hasta que se vacíe a mano."""
    with closing(db()) as con, con:
        con.execute("BEGIN IMMEDIATE")
        _leer_variable(con, id_)
        _escribir_variable(con, id_, borrado=_ahora(), vence=None)


@app.post("/api/variables/{id_}/recuperar")
def recuperar_variable(id_: str) -> dict:
    with closing(db()) as con, con:
        con.execute("BEGIN IMMEDIATE")
        v = _leer_variable(con, id_)
        if v["borrado"]:
            _escribir_variable(con, id_, borrado=None, nombre=_nombre_libre(con, v["nombre"], v["proyecto"], id_))
        return _variable(_leer_variable(con, id_))


# ------------------------------------------------------------ INEGI (proxy)
# Servicios de INEGI que no permiten CORS. SHParro los pide aquí cuando corre dentro de
# JARVIS. Cada ruta llama a una sola URL fija de INEGI y valida lo que recibe.

INEGI_TRANITRF_DESCARGA = "https://www.inegi.org.mx/app/geo2/tranitrf/download.do"
INEGI_CARTAS = "https://www.inegi.org.mx/app/geo2/elevacionesmex/getF10KDescarga.do"
INEGI_MDM61 = "https://gaia.inegi.org.mx/NLB/tunnel/wms/wms61"


async def _inegi(metodo: str, url: str, **kwargs) -> httpx.Response:
    try:
        r = await client.request(metodo, url, timeout=60.0, **kwargs)
    except httpx.HTTPError as e:
        raise HTTPException(502, "No se pudo conectar con INEGI. Intenta de nuevo en unos minutos.") from e
    if r.status_code != 200:
        raise HTTPException(502, f"INEGI respondió {r.status_code}.")
    return r


@app.get("/api/inegi/tranitrf/descarga")
async def tranitrf_descarga(archivo: str = Query(pattern=r"^[\w.-]{1,120}\.zip$")) -> Response:
    """ZIP con los resultados de TRANITRF (CALCULOS.txt y VARIACION.txt)."""
    r = await _inegi("GET", INEGI_TRANITRF_DESCARGA, params={"file": archivo})
    return Response(r.content, media_type="application/zip")


class CartaConsulta(BaseModel):
    clave: str = Field(pattern=r"^[A-Za-z0-9]{3,12}$")
    resolucion: Literal["5", "1.5"] = "5"
    modelo: Literal["S", "T"] = "S"


@app.post("/api/inegi/cem/cartas")
async def cem_cartas(c: CartaConsulta) -> list:
    """Archivos de MDE disponibles para una carta 1:10,000."""
    r = await _inegi("POST", INEGI_CARTAS, data={"res": c.resolucion, "mod": c.modelo, "cve": c.clave.upper()})
    try:
        datos = r.json()
    except ValueError as e:
        raise HTTPException(502, "INEGI devolvió una respuesta que no es JSON.") from e
    return datos if isinstance(datos, list) else []


INEGI_CEM_WCS = "https://gaia.inegi.org.mx/geoserver/cem30_workespace/wcs"  # "workespace": así lo escribe INEGI
NUMERO = r"-?\d{1,9}(\.\d{1,3})?"


@app.get("/api/inegi/cem/relieve")
async def cem_relieve(
    bbox: str = Query(pattern=rf"^{NUMERO}(,{NUMERO}){{3}}$"),
    ancho: int = Query(ge=2, le=2048),
    alto: int = Query(ge=2, le=2048),
    resolucion: Literal["15", "30", "60", "90", "120"] = "30",
) -> Response:
    """GeoTIFF del relieve nacional (WCS, EPSG:3857), comprimido con gzip.

    INEGI sí permite CORS aquí, pero lo manda sin comprimir; pasa por JARVIS para gastar menos datos.
    """
    r = await _inegi("GET", INEGI_CEM_WCS, params={
        "service": "WCS", "version": "1.0.0", "request": "GetCoverage",
        "coverage": f"cem30_workespace:cem3_r{resolucion}", "crs": "EPSG:3857", "response_crs": "EPSG:3857",
        "bbox": bbox, "format": "GeoTIFF", "width": ancho, "height": alto})
    if r.content[:2] not in (b"II", b"MM"):  # GeoServer puede responder 200 con un XML de error
        raise HTTPException(502, "INEGI no devolvió un raster válido.")
    # Caddy no comprime image/tiff, así que se hace aquí (en un hilo, para no frenar lo demás).
    cuerpo = await asyncio.to_thread(gzip.compress, r.content, 5)
    return Response(cuerpo, media_type="image/tiff", headers={
        "Content-Encoding": "gzip", "Cache-Control": "private, max-age=604800"})


MAX_LIDAR_BYTES = 60 * 1024 * 1024  # tope de descarga (RAM escasa); el _b.zip de 5 m ronda 5 MB


@app.get("/api/inegi/cem/lidar")
async def cem_lidar(
    clave: str = Query(pattern=r"^[A-Za-z0-9]{3,12}$"),
    resolucion: Literal["5", "1.5"] = "5",
    modelo: Literal["S", "T"] = "S",
) -> StreamingResponse:
    """ZIP BIL (_b.zip) de una carta LiDAR del CEM, en stream para el visor de SHParro.

    INEGI no permite CORS en estos archivos. La URL NO viene del cliente: se arma desde el
    catálogo oficial (misma consulta que /cartas) y se valida host, ruta y sufijo para evitar
    SSRF; no se siguen redirecciones a otros hosts y se corta si excede el tamaño permitido.
    """
    r = await _inegi("POST", INEGI_CARTAS, data={"res": resolucion, "mod": modelo, "cve": clave.upper()})
    try:
        registros = r.json()
    except ValueError as e:
        raise HTTPException(502, "INEGI devolvió una respuesta que no es JSON.") from e
    if not isinstance(registros, list) or not registros:
        raise HTTPException(404, f"No se encontró la carta {clave.upper()} en el catálogo.")
    url = str(registros[0].get("url_descarga") or "") + "_b.zip"
    u = urlparse(url)
    if u.scheme != "https" or u.netloc != "www.inegi.org.mx" or "/1_10_000/lidar/" not in u.path or not u.path.endswith("_b.zip"):
        raise HTTPException(502, "La URL del archivo de INEGI no es válida.")
    try:
        resp = await client.send(client.build_request("GET", url, timeout=120.0), stream=True, follow_redirects=False)
    except httpx.HTTPError as e:
        raise HTTPException(502, "No se pudo descargar el archivo de INEGI.") from e
    if resp.status_code != 200:
        await resp.aclose()
        raise HTTPException(502, f"INEGI respondió {resp.status_code} al pedir el archivo.")
    largo = resp.headers.get("content-length")
    if largo and int(largo) > MAX_LIDAR_BYTES:
        await resp.aclose()
        raise HTTPException(502, "El archivo excede el tamaño permitido.")

    async def cuerpo():
        enviado = 0
        try:
            async for trozo in resp.aiter_bytes():
                enviado += len(trozo)
                if enviado > MAX_LIDAR_BYTES:
                    break  # se corta: el ZIP quedará incompleto, pero no se desborda la memoria
                yield trozo
        finally:
            await resp.aclose()

    return StreamingResponse(
        cuerpo(), media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{clave.upper()}_b.zip"'},
    )


@app.get("/api/inegi/mdm61/capacidades")
async def mdm61_capacidades() -> Response:
    """GetCapabilities del Mapa Digital de México v6.1 (caché de 6 h, también en el navegador)."""
    guardar = {"Cache-Control": f"private, max-age={6 * 3600}"}
    async def pedir() -> str:
        r = await _inegi("GET", INEGI_MDM61, params={"service": "WMS", "request": "GetCapabilities", "version": "1.1.1"})
        return r.text
    clave = "mdm61"
    if clave in _cache and time.monotonic() - _cache[clave][0] < 6 * 3600:
        return Response(_cache[clave][1], media_type="application/xml", headers=guardar)
    try:
        xml = await pedir()
    except HTTPException:
        if clave in _cache:  # INEGI caído: se usa la última copia
            return Response(_cache[clave][1], media_type="application/xml")
        raise
    _cache[clave] = (time.monotonic(), xml)
    return Response(xml, media_type="application/xml", headers=guardar)


INEGI_RGNA = "https://www.inegi.org.mx/app/geo2/rgna/"


def _texto_inegi(contenido: bytes) -> str:
    """INEGI declara UTF-8 pero varias páginas vienen en Latin-1."""
    try:
        return contenido.decode("utf-8")
    except UnicodeDecodeError:
        return contenido.decode("cp1252", errors="replace")


class _AvisosRgna(HTMLParser):
    """Viñetas de primer nivel del recuadro de avisos (#infoUsuario) del portal RINEX."""

    def __init__(self) -> None:
        super().__init__()
        self.dentro = False
        self.profundidad = 0  # <div> abiertos dentro de #infoUsuario
        self.nivel_ul = 0
        self.avisos: list[str] = []
        self.actual: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "div" and dict(attrs).get("id") == "infoUsuario":
            self.dentro, self.profundidad = True, 1
            return
        if not self.dentro:
            return
        if tag == "div":
            self.profundidad += 1
        elif tag == "ul":
            self.nivel_ul += 1
        elif tag == "li" and self.nivel_ul == 1:
            self.actual = []
        elif tag == "li" and self.actual is not None:
            self.actual.append(" · ")

    def handle_endtag(self, tag):
        if not self.dentro:
            return
        if tag == "div":
            self.profundidad -= 1
            self.dentro = self.profundidad > 0
        elif tag == "ul":
            self.nivel_ul -= 1
        elif tag == "li" and self.nivel_ul == 1 and self.actual is not None:
            texto = re.sub(r"\s+", " ", "".join(self.actual)).strip(" ·")
            if texto:
                self.avisos.append(texto)
            self.actual = None

    def handle_data(self, data):
        if self.dentro and self.actual is not None:
            self.actual.append(data)


async def _rgna_fechas(est: str) -> list[str]:
    # FechasEst responde solo dentro de una sesión abierta con llam=init: se usa un cliente propio
    # para no mezclar la cookie de INEGI con las demás peticiones del servidor.
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True, headers=client.headers) as sesion:
        try:
            (await sesion.get(INEGI_RGNA + "start.do", params={"llam": "init"})).raise_for_status()
            r = await sesion.get(INEGI_RGNA + "start.do", params={"llam": "FechasEst", "est": est})
            r.raise_for_status()
        except httpx.HTTPError as e:
            raise HTTPException(502, "No se pudo consultar el portal RINEX de INEGI.") from e
    try:
        lista = r.json()["estacionActual"]["listaFechas"] or []
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(502, "El portal RINEX de INEGI devolvió una respuesta inesperada.") from e
    fechas = set()
    for item in lista:
        try:  # INEGI incluye entradas como "2026-01-00": se descartan las fechas inválidas
            fechas.add(datetime.strptime(str(item.get("fechaAMD", "")), "%Y-%m-%d").date().isoformat())
        except ValueError:
            continue
    return sorted(fechas)


async def _rgna_avisos() -> list[str]:
    r = await _inegi("GET", INEGI_RGNA)
    lector = _AvisosRgna()
    lector.feed(_texto_inegi(r.content))
    return lector.avisos


async def _avisos_de(est: str) -> list[str]:
    avisos = await _con_cache("rgna-avisos", 3600, _rgna_avisos) or []
    return [a for a in avisos if re.search(rf"\b{est}\b", a)]


@app.get("/api/inegi/rgna/estacion/{codigo}")
async def rgna_estacion(codigo: str) -> dict:
    """Días con archivos RINEX de una estación de la RGNA y los avisos del portal que la mencionan (caché 1 h)."""
    est = codigo.upper()
    if not re.fullmatch(r"[A-Z0-9]{4}", est):
        raise HTTPException(422, "El código de estación son 4 letras o números.")

    clave = f"rgna-fechas-{est}"
    if clave in _cache and time.monotonic() - _cache[clave][0] < 3600:
        fechas = _cache[clave][1]
    else:
        try:
            fechas = await _rgna_fechas(est)
            _cache[clave] = (time.monotonic(), fechas)
        except HTTPException:
            if clave not in _cache:
                raise
            fechas = _cache[clave][1]  # INEGI caído: se usa la última copia

    return {
        "estacion": est,
        "fechas": fechas,
        "primero": fechas[0] if fechas else None,
        "ultimo": fechas[-1] if fechas else None,
        "dias": len(fechas),
        "avisos": await _avisos_de(est),
        "portal": INEGI_RGNA,
        "consultado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


@app.get("/api/inegi/rgna/horas/{codigo}")
async def rgna_horas(codigo: str) -> dict:
    """Horas UTC con RINEX publicado, hoy y ayer (caché 10 min).

    listaFechas (ruta anterior) es solo el calendario del portal, igual para todas las estaciones:
    lo que prueba que una estación publica es la lista de archivos de cada día.
    """
    est = codigo.upper()
    if not re.fullmatch(r"[A-Z0-9]{4}", est):
        raise HTTPException(422, "El código de estación son 4 letras o números.")

    async def pedir() -> dict:
        hoy = datetime.now(timezone.utc).date()
        dias = []
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=True, headers=client.headers) as sesion:
            r = await sesion.get(INEGI_RGNA + "start.do", params={"llam": "init"})
            # Con un código que no está en su lista, el portal contesta como si existiera y sin archivos.
            activas = {e["codigo"] for e in r.raise_for_status().json()["listaEstaciones"] if e["activa"] == "1"}
            if est not in activas:
                return {"estacion": est, "activa": False, "dias": []}
            (await sesion.get(INEGI_RGNA + "start.do", params={"llam": "FechasEst", "est": est})).raise_for_status()
            for dia in (hoy, hoy - timedelta(days=1)):
                r = await sesion.get(INEGI_RGNA + "start.do", params={
                    "llam": "param", "estacion": est, "est": est, "fechaI": dia.isoformat(), "fechaF": dia.isoformat(),
                    "horaI": "01", "horaF": "24", "horaInicialS": "Primera", "horaFinalS": "Vigésima cuarta",
                    "version": "v211"})
                datos = r.raise_for_status().json()
                if datos == "error_1":  # ese día no tiene archivos
                    datos = {"listaArchivos": []}
                # ICHI357a.zip: estación, día del año y letra de la hora (a = 0 h, x = 23 h).
                letras = (re.fullmatch(r"\w{4}\d{3}([a-x])\.zip", a["soloArchivo"]) for a in datos["listaArchivos"])
                dias.append({"fecha": dia.isoformat(), "horas": sorted({ord(m[1]) - 97 for m in letras if m})})
        return {"estacion": est, "activa": True, "dias": dias}

    clave = f"rgna-horas-{est}"
    try:
        respuesta = await _con_cache(clave, 600, pedir)
    except TypeError:  # INEGI respondió con otra forma
        respuesta = None
    if respuesta is None:
        raise HTTPException(502, "No se pudo consultar el portal RINEX de INEGI.")
    avisos = await _avisos_de(est)
    return respuesta | {"avisos": avisos}


INEGI_WMS = "https://gaia.inegi.org.mx/geoserver/wms"
INEGI_RGNP = "https://gaia.inegi.org.mx/app/geo2/wsrgnp/webresources/getmarcasgeo_v2/"


def _km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    return math.hypot(lat2 - lat1, (lon2 - lon1) * math.cos(math.radians(lat1))) * 111.2


async def _mgn(capas: str, lat: float, lon: float, lado: float) -> list[dict]:
    """Elementos del Marco Geoestadístico que tocan el cuadro de +-lado grados."""
    capas = ",".join(f"pi_mgn:{c}" for c in capas.split(","))
    r = await _inegi("GET", INEGI_WMS, params={
        "service": "WMS", "version": "1.1.1", "request": "GetFeatureInfo", "srs": "EPSG:4326", "styles": "",
        "layers": capas, "query_layers": capas, "info_format": "application/json", "feature_count": 200,
        "bbox": f"{lon - lado},{lat - lado},{lon + lado},{lat + lado}",
        "width": 101, "height": 101, "x": 50, "y": 50, "buffer": 50})
    return r.json()["features"]


async def _municipio(lat: float, lon: float) -> dict:
    f = await _mgn("areas_geoestadisticas_municipales", lat, lon, 1e-5)
    if not f:
        return {}
    p = f[0]["properties"]
    return {"nombre": p["nomgeo"], "clave": p["cvegeo"]}


async def _localidad(lat: float, lon: float) -> dict:
    """La que contiene el punto o, si no hay, la más cercana a unos 5 km."""
    dentro = await _mgn("localidades_geoestadisticas_amanzanadas", lat, lon, 1e-5)
    if dentro:
        p = dentro[0]["properties"]
        return {"nombre": p["nomgeo"], "ambito": p["ambito"], "km": 0}

    def km(f: dict) -> float:
        def vertices(c):
            return [c] if isinstance(c[0], (int, float)) else [v for parte in c for v in vertices(parte)]
        return min(_km(lat, lon, v[1], v[0]) for v in vertices(f["geometry"]["coordinates"]))

    cerca = await _mgn("localidades_geoestadisticas_amanzanadas,localidades_geoestadisticas_no_amanzanadas", lat, lon, 0.045)
    if not cerca:
        return {}
    distancia, i = min((km(f), i) for i, f in enumerate(cerca))
    p = cerca[i]["properties"]
    return {"nombre": p["nomgeo"], "ambito": p.get("ambito") or "Rural", "km": round(distancia, 2)}


async def _uso_suelo(lat: float, lon: float) -> dict:
    """Uso de suelo y vegetación, serie VII (capa c783 del Mapa Digital, solo da los atributos en HTML)."""
    x, y = 6378137 * math.radians(lon), 6378137 * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    r = await _inegi("GET", INEGI_MDM61, params={
        "service": "WMS", "version": "1.1.1", "request": "GetFeatureInfo", "srs": "EPSG:900913", "styles": "",
        "layers": "c783", "query_layers": "c783", "format": "image/png", "info_format": "text/html",
        "bbox": f"{x - 10},{y - 10},{x + 10},{y + 10}", "width": 101, "height": 101, "x": 50, "y": 50})
    texto = _texto_inegi(r.content)
    if texto.strip() and "<table" not in texto.lower():
        raise ValueError("respuesta inesperada del Mapa Digital")
    celdas = re.findall(r"<TD>\s*(.*?)\s*</TD>", texto, re.S)
    return {"nombre": html.unescape(celdas[1]), "serie": "VII"} if len(celdas) > 1 else {}


async def _bancos(lat: float, lon: float) -> list[dict]:
    """Los 5 bancos de nivel más cercanos, sin los que INEGI da por destruidos o no encontró."""
    for lado in (0.05, 0.2, 0.6):
        esquinas = ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))
        coord = ",".join(f"{lon + i * lado:.6f} {lat + j * lado:.6f}" for i, j in esquinas)
        consulta = f'{{tipo:"t1:0,t2:1,t3:0",coord:"{coord}",start:0,rows:1000}}'
        r = await _inegi("GET", INEGI_RGNP + quote(consulta, safe=""))
        bancos = []
        for b in r.json().get("datos") or []:
            if b["descripcion"] in ("DESTRUIDA", "NO LOCALIZADA"):
                continue
            try:  # el servicio pone "NA" en lo que no tiene: un registro incompleto no debe quitar los demás
                la, lo, altura, navd88 = (float(b[k]) for k in ("latitud", "longitud", "alt_ort", "alt_ort_navd88"))
            except (KeyError, ValueError, TypeError):
                continue
            bancos.append({"nombre": b["denominacion"], "lat": la, "lon": lo, "km": round(_km(lat, lon, la, lo), 3),
                           "altura": altura, "navd88": navd88 or None, "orden": b["clase"],
                           "estado": b["descripcion"], "verificado": None if b["f_ver"] == "NA" else b["f_ver"]})
        bancos.sort(key=lambda b: b["km"])
        # Más allá del medio lado del cuadro podría haber otro más cercano fuera de él.
        if len(bancos) >= 5 and bancos[4]["km"] <= lado * 111.2 * math.cos(math.radians(lat)):
            break
    return bancos[:5]


@app.get("/api/inegi/lugar")
async def inegi_lugar(lat: float = Query(ge=14, le=33), lon: float = Query(ge=-119, le=-86)) -> dict:
    """Municipio, localidad, uso de suelo y bancos de nivel de un punto. null: falló esa fuente; vacío: no hay."""
    async def parte(consulta):
        try:
            return await consulta
        except (HTTPException, ValueError, KeyError, TypeError, IndexError, AttributeError):
            return None
    nombres = ("municipio", "localidad", "uso_suelo", "bancos")
    partes = await asyncio.gather(*(parte(f(lat, lon)) for f in (_municipio, _localidad, _uso_suelo, _bancos)))
    return dict(zip(nombres, partes))


# ------------------------------------------------- RPP Chihuahua (escrituras)
# Visor de un predio a la vez del Registro Público de la Propiedad de Chihuahua.
# Imita el flujo de "RPP Downloader.py": login, consultaInmuebles por folio real,
# PDF del agregado y PDF de la inscripción. NO replica el barrido de "main.py".

# El RPP migró de /rpp/ a /pruebas/ (en pruebas en diciembre de 2026). La base se puede cambiar sin
# tocar código con RPP_BASE en api/.env (p. ej. .../pruebas/WebAPI/Servicios) cuando se estabilice.
RPP_BASE = os.environ.get("RPP_BASE", "https://srppn.chihuahua.gob.mx/rpp/WebAPI/Servicios").rstrip("/")
RPP_ORIGEN = "https://" + RPP_BASE.split("/")[2]
RPP_APP = RPP_BASE.replace("/WebAPI/Servicios", "/rppapp/")  # para Referer, coherente con la base
RPP_HEADERS = {
    "Accept": "application/json;",
    "Accept-Language": "es-MX,es;q=0.9,en-US;q=0.8,en;q=0.7",
    "Origin": RPP_ORIGEN,
    "Referer": RPP_APP,
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36 Edg/147.0.0.0"),
    "X-Requested-With": "XMLHttpRequest",
}
# "RPP Downloader.py" usa requests, que conserva este Content-Type de la sesión en los POST (json=).
RPP_JSON_CT = "application/json; charset=UTF-8;odata=verbose"
# Blobs fijos del login, tomados de "RPP Downloader.py" (coinciden con web/app.js). No son secretos:
# el usuario escribe su usuario y contraseña; estos acompañan la petición tal como lo hace el portal.
RPP_LOGIN_FIJO = {
    "passwordCifrada": "/kmAIQrxUiWFtYFP3MV7sw==",
    "keyCifrada": ("jdsIfns6KjUsqQbRPxUozNIbMlElm5kvzshyPMjOLYTdFyoIAZS2F7TzgVxdoZnAu+ZwDMnv2fHLAPPXjYXfReqpzHN"
                   "tB7mV+8OXXrfdSTThb4a5g+GtKSvHrG0vd6MaNnf0ZlWGBXgfNxqxKEl7Suwsf7YDIWPfujkfiIGNVKtXfenVyynUCB"
                   "wammXJdqVSExg80xX3ypSi50tpgh08juqiJXrvSWmPhTXM0Iat+u564VbzkztNMCOIBYm99NtfGfoUa0pcweVElzdAbv"
                   "UGukeDNH8etTtDatETiCi9ozPQRFOL/v+3SpO40/wuXMW/T3Hq5Azw19pLjCZDUWcW9w=="),
    "iv": "Pkb2wx0Ci7MC8fWoWiSKEQ==",
    "origen": "",
}

_rpp_sesion: httpx.AsyncClient | None = None
_rpp_lock = asyncio.Lock()


class RppLogin(BaseModel):
    usuario: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=120)


def _rpp_json(r: httpx.Response):
    """El servicio declara UTF-8 pero envía Latin-1 (p. ej. 'M²'); se decodifica igual que el portal de INEGI."""
    try:
        return json.loads(_texto_inegi(r.content))
    except ValueError as e:
        raise HTTPException(502, "El RPP devolvió una respuesta que no es JSON.") from e


async def _rpp_pedir(metodo: str, ruta: str, **kwargs) -> httpx.Response:
    """Petición en la sesión abierta. 401 si no hay sesión o el RPP la rechazó; 502 si no se pudo conectar."""
    if _rpp_sesion is None:
        raise HTTPException(401, "No hay sesión con el RPP. Inicia sesión.")
    try:
        r = await _rpp_sesion.request(metodo, RPP_BASE + ruta, **kwargs)
    except httpx.HTTPError as e:
        raise HTTPException(502, "No se pudo conectar con el RPP. Intenta de nuevo en unos minutos.") from e
    if r.status_code in (401, 403):
        raise HTTPException(401, "La sesión con el RPP caducó. Inicia sesión otra vez.")
    if r.status_code != 200:
        raise HTTPException(502, f"El RPP respondió {r.status_code}.")
    return r


@app.post("/api/rpp/login")
async def rpp_login(datos: RppLogin) -> dict:
    """Abre sesión en el RPP con el usuario y la contraseña del formulario. No se guarda la contraseña."""
    global _rpp_sesion
    async with _rpp_lock:
        if _rpp_sesion is not None:
            await _rpp_sesion.aclose()
            _rpp_sesion = None
        sesion = httpx.AsyncClient(timeout=60.0, follow_redirects=True, headers=RPP_HEADERS)
        try:
            cuerpo = json.dumps({**RPP_LOGIN_FIJO, "userName": datos.usuario, "password": datos.password})
            r = await sesion.post(RPP_BASE + "/AdmonUsuarios/Autentifica",
                                  content=cuerpo, headers={"Content-Type": RPP_JSON_CT})
        except httpx.HTTPError as e:
            await sesion.aclose()
            raise HTTPException(502, "No se pudo conectar con el RPP.") from e
        datos_login = {}
        try:
            datos_login = _rpp_json(r)
        except HTTPException:
            pass  # algunos login responden texto; vale el código y la cookie
        if r.status_code != 200 or datos_login.get("IsError") or datos_login.get("success") is False:
            await sesion.aclose()
            mensaje = datos_login.get("ErrMessage") or "El RPP rechazó el inicio de sesión. Revisa tus datos."
            raise HTTPException(401, mensaje)
        _rpp_sesion = sesion
        return {"ok": True}


@app.post("/api/rpp/logout")
async def rpp_logout() -> dict:
    global _rpp_sesion
    async with _rpp_lock:
        if _rpp_sesion is not None:
            await _rpp_sesion.aclose()
            _rpp_sesion = None
    return {"ok": True}


def _rpp_params_inmueble(folio: str) -> dict:
    # Mismos parámetros que "RPP Downloader.py": casi todos vacíos, búsqueda por folio real vigente.
    vacios = ("OFICINA MUNICIPIO LOCALIDAD COLONIA CALLE NO_INT NO_EXT TIPOCLAVE CLAVECAT SECTOR ZONA CUADRA "
              "MANZANA LOTE EXTENSION REGIMEN NOMBRE PATERNO MATERNO CURP RFC NOMBREMOR FOLIO DISTRITO LETRA "
              "INSCRIPCION LIBRO SECCION HISTORICO ESTADO_CR REGION_CR MUNICIPIO_CR ZONA_CR LOCALIDAD_CR "
              "SECTOR_CR MANZANA_CR PREDIO_CR EDIFICIO_CR UNIDAD_CR TIPO_P MUNICIPIO_ID LOCALIDAD_ID "
              "FRACCIONAMIENTO LATITUD LONGITUD").split()
    return {**{clave: "" for clave in vacios}, "_dc": str(int(time.time() * 1000)), "BUSCAR": "F",
            "FOLIOREAL": folio, "CLASE_ID": 0, "limit": 5, "tab": "I", "VIGENTE": "S", "page": 1, "start": 0}


@app.get("/api/rpp/inmueble")
async def rpp_inmueble(folio: str = Query(pattern=r"^\d{1,12}$")) -> dict:
    """Datos del inmueble por folio real. 404 si no existe; 401 si no hay sesión."""
    r = await _rpp_pedir("GET", "/ConsultaAvanzada/consultaInmuebles", params=_rpp_params_inmueble(folio))
    datos = _rpp_json(r).get("Datos") or []
    if not datos:
        raise HTTPException(404, f"No se encontró el folio real {folio}.")
    info = datos[0]
    try:
        info["PARTIDA"] = int(info["PARTIDA"])
    except (KeyError, TypeError, ValueError) as e:
        raise HTTPException(502, "El RPP no devolvió la partida del inmueble.") from e
    return info


def _pdf(contenido: bytes, nombre: str) -> Response:
    if not contenido[:5].startswith(b"%PDF"):
        raise HTTPException(502, "El RPP no devolvió un PDF.")
    return Response(contenido, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{nombre}"'})


@app.get("/api/rpp/agregado")
async def rpp_agregado(partida: int = Query(ge=1)) -> Response:
    """PDF del agregado de una partida."""
    r = await _rpp_pedir("GET", "/CopiasCertificadas/ObtenerAgregadoPorPartida", params={"partida": partida})
    return _pdf(r.content, f"agregado-{partida}.pdf")


@app.get("/api/rpp/inscripcion")
async def rpp_inscripcion(partida: int = Query(ge=1)) -> Response:
    """PDF de la inscripción: busca el documento de la partida y lo devuelve."""
    r = await _rpp_pedir("POST", "/Reportes/obtenerInscripcionesPart",
                         content=json.dumps({"PARTIDA": partida}), headers={"Content-Type": RPP_JSON_CT})
    datos = _rpp_json(r).get("Datos") or []
    doc_id = datos[0].get("DOC_TRAMITE_ID") if datos else None
    if not doc_id:
        raise HTTPException(404, "La partida no tiene inscripción disponible.")
    pdf = await _rpp_pedir("GET", "/Reportes/ObtenerDocumentoPorId", params={"DOC_TRAMITE_ID": int(doc_id)})
    return _pdf(pdf.content, f"inscripcion-{partida}.pdf")


@app.put("/api/ajustes/ubicacion")
async def cambiar_ubicacion(u: Ubicacion) -> dict:
    r = await client.get("https://geocoding-api.open-meteo.com/v1/search",
                         params={"name": u.ciudad, "count": 1, "language": "es"})
    resultados = r.json().get("results") if r.status_code == 200 else None
    if not resultados:
        raise HTTPException(404, f"No encontré la ciudad «{u.ciudad}». Prueba con otro nombre.")
    lugar = resultados[0]
    nombre = ", ".join(x for x in (lugar["name"], lugar.get("admin1")) if x)
    guardar_ajuste("ubicacion_nombre", nombre)
    guardar_ajuste("ubicacion_lat", str(lugar["latitude"]))
    guardar_ajuste("ubicacion_lon", str(lugar["longitude"]))
    _cache.pop("clima", None)
    return _ubicacion()


import tools  # noqa: E402  al final, porque usa la app ya definida
