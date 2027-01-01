"""Autoprueba de las alarmas: base temporal, hora fija, sin red ni modelo.

    python tests/test_alarms.py
"""

import asyncio
import json
import os
import sys
import tempfile
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
os.environ.setdefault("FILES_DIR", tempfile.mkdtemp())
import httpx

import app
import tools

app.DB_PATH = Path(tempfile.mkdtemp()) / "prueba.db"
with app.closing(app.db()) as con:
    con.executescript(app.ESQUEMA)


class Reloj(datetime):
    """`datetime` con la hora que se le ponga."""
    ahora = datetime(2026, 12, 31, 22, 30, 15)  # jueves

    @classmethod
    def now(cls, tz=None):
        return cls.ahora


app.datetime = Reloj


async def main():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://jarvis") as web:
        async def pon(codigo=201, **a):
            r = await web.post("/api/alarmas", json=a)
            assert r.status_code == codigo, (a, r.text)
            return r.json()

        async def cambia(id_, codigo=200, **a):
            r = await web.patch(f"/api/alarmas/{id_}", json=a)
            assert r.status_code == codigo, (a, r.text)
            return r.json()

        async def suenan():
            return [(x["tipo"], x["cuando"]) for x in (await web.get("/api/alarmas/proximas")).json()]

        # Temporizador: cruza el año; una hora que ya pasó hoy es mañana, y la que no, hoy.
        t = await pon(minutos=90, texto=" pasta ")
        assert (t["tipo"], t["texto"], t["proxima"]) == ("temporizador", "pasta", "2027-01-01T00:00:15"), t
        assert (await pon(minutos=1.5))["cuando"] == "2026-12-31T22:31:45"
        manana = await pon(hora="06:00")
        assert manana["cuando"] == "2027-01-01T06:00" and (await pon(hora="22:31"))["cuando"] == "2026-12-31T22:31"
        assert (await pon(hora="22:30"))["cuando"] == "2027-01-01T22:30"
        for a in ({}, {"minutos": 1, "hora": "06:00"}, {"minutos": 0}, {"minutos": 2000}, {"hora": "24:00"}, {"hora": "6:00"}, {"hora": "06:00", "dias": "18"},
                  {"minutos": 5, "dias": "1"}, {"cuando": "2026-12-31T22:30"}, {"cuando": "2027-01-05T08:00", "dias": "2"}, {"hora": "06:00", "otro": 1}):
            await pon(422, **a)
        for a in (await web.get("/api/alarmas")).json():
            await web.delete(f"/api/alarmas/{a['id']}")
        assert await suenan() == []

        # De lunes a viernes: viernes 1, y de lunes 4 a jueves 7; ni sábado ni domingo.
        semana = await pon(hora="06:00", dias="543211")
        assert semana["dias"] == "12345" and semana["proxima"] == "2027-01-01T06:00:00"
        assert await suenan() == [("alarma", f"2027-01-0{d}T06:00:00") for d in (1, 4, 5, 6, 7)]
        x = (await web.get("/api/alarmas/proximas")).json()[0]
        assert x["ms"] == datetime(2027, 1, 1, 6).timestamp() * 1000 and x["sonido"] is True
        # Un solo día, el de hoy y ya pasada: la próxima es en una semana.
        assert (await pon(hora="22:00", dias="4"))["proxima"] == "2027-01-07T22:00:00"
        assert (await cambia(semana["id"], activa=False))["proxima"] is None and len(await suenan()) == 1
        assert (await cambia(semana["id"], activa=True, dias="67"))["proxima"] == "2027-01-02T06:00:00"

        # Cambiar la hora conserva el día; si así ya pasó, queda para la próxima vez.
        fecha = await pon(cuando="2027-01-05T08:00", texto="vuelo")
        assert (await cambia(fecha["id"], hora="09:30"))["cuando"] == "2027-01-05T09:30"
        await cambia(fecha["id"], 422, cuando="2026-12-01T08:00")
        hoy = await pon(hora="23:00")
        assert (await cambia(hoy["id"], hora="21:00"))["cuando"] == "2027-01-01T21:00"
        Reloj.ahora = datetime(2027, 1, 1, 21, 5)
        pasada = next(a for a in (await web.get("/api/alarmas")).json() if a["id"] == hoy["id"])
        assert pasada["proxima"] is None and pasada["activa"]
        assert (await cambia(hoy["id"], texto="x"))["proxima"] is None  # cambiarle el texto no la vuelve a encender
        assert (await cambia(hoy["id"], activa=True))["cuando"] == "2027-01-02T21:00"
        t = await pon(minutos=5)
        await cambia(t["id"], 422, hora="08:00")
        assert (await cambia(t["id"], activa=False))["proxima"] is None
        Reloj.ahora += timedelta(minutes=10)
        await cambia(t["id"], 422, activa=True)
        await cambia(999, 404, texto="x")
        Reloj.ahora += timedelta(days=2)
        await pon(minutos=1)
        assert t["id"] not in {a["id"] for a in (await web.get("/api/alarmas")).json()}  # los viejos se quitan; las que se repiten, no
        assert semana["id"] in {a["id"] for a in (await web.get("/api/alarmas")).json()}

        # Los recordatorios suenan, salvo los hechos y los de más de 7 días; en horas de silencio, sin sonido.
        for a in (await web.get("/api/alarmas")).json():
            await web.delete(f"/api/alarmas/{a['id']}")
        Reloj.ahora = datetime(2027, 1, 1, 12)
        await web.put("/api/platica/voz", json={"desde": "22:00", "hasta": "07:00"})
        for cuando in ("2027-01-01T11:00", "2027-01-02T09:00", "2027-01-02T23:00", "2027-01-20T09:00"):
            await web.post("/api/recordatorios", json={"texto": "llamar", "cuando": cuando})
        r = (await web.get("/api/alarmas/proximas")).json()
        assert [(x["cuando"], x["sonido"]) for x in r] == [("2027-01-02T09:00:00", True), ("2027-01-02T23:00:00", False)], r

        # En la plática: poner, apagar y deshacer.
        pide = lambda nombre, **a: tools.ejecutar(nombre, json.dumps(a), platica=1)
        r, a = await pide("agregar_alarma", minutos=10)
        assert a["texto"] == "Puse el temporizador para las 12:10 p.m." and a["metodo"] == "DELETE", a
        r, a = await pide("agregar_alarma", hora="06:00", dias="12345", texto="Despertar")
        assert a["texto"] == "Puse la alarma «Despertar» a las 6:00 a.m., de lunes a viernes", a
        r, a = await pide("cambiar_alarma", id=r["id"], activa=False)
        assert "encendida → apagada" in a["texto"] and a["cuerpo"] == {"activa": True}, a
        assert (await web.request(a["metodo"], f"/api{a['ruta']}", json=a["cuerpo"])).json()["proxima"] == "2027-01-04T06:00:00"
        r, a = await pide("agregar_alarma", cuando="2027-01-05T08:00")
        r, a = await pide("cambiar_alarma", id=r["id"], hora="09:00")
        assert (await web.request(a["metodo"], f"/api{a['ruta']}", json=a["cuerpo"])).json()["cuando"] == "2027-01-05T08:00", a
        assert len((await pide("consultar", que="alarmas"))[0]["alarmas"]) == 3 and "error" in (await pide("agregar_alarma"))[0]

        # La tablet: lo que suena ahí se atiende desde cualquier equipo.
        async def tablet(*avisos, codigo=200):
            r = await web.post("/api/alarmas/tablet", json={"avisos": list(avisos)})
            assert r.status_code == codigo, r.text
            return r.json()
        estado = lambda: web.get("/api/alarmas/tablet")
        ms = lambda f: round(f.timestamp() * 1000)
        assert (await estado()).json() == {"visto": None, "lista": None, "en_riesgo": False, "avisos": []}
        assert "NO SUENA" in (await pide("agregar_alarma", minutos=30))[0]["tablet"]
        r, _ = await pide("agregar_alarma", hora="12:01", texto="Junta")
        Reloj.ahora = datetime(2027, 1, 1, 12, 1, 5)
        junta = {"clave": f"alarma-{r['id']}-2027-01-01T12:01:00", "tipo": "alarma", "texto": "Junta", "estado": "SUENA", "toca": ms(Reloj.ahora)}
        x = await tablet(junta)
        assert x["ordenes"] == [] and x["proximas"] == (await web.get("/api/alarmas/proximas")).json()
        e = (await estado()).json()
        assert e["lista"] and [a["estado"] for a in e["avisos"]] == ["SUENA"]
        # Posponer: se repite hasta que la tablet lo cumple, y después no estorba.
        assert "Pospuesto 10 minutos: «Junta»" in (await pide("atender_alarma", orden="posponer"))[0]["resultado"]
        hasta = ms(Reloj.ahora + timedelta(minutes=10))
        for _ in range(2):
            assert (await tablet(junta))["ordenes"] == [{"clave": junta["clave"], "orden": "posponer", "hasta": hasta}]
        assert (await estado()).json()["avisos"][0]["toca"] == "2027-01-01T12:11:05"
        assert (await tablet(junta | {"estado": "ESPERA", "toca": hasta}))["ordenes"] == []
        Reloj.ahora += timedelta(minutes=10)
        assert (await tablet(junta))["ordenes"] == []
        # Una orden que llega tarde no cuenta.
        await web.post("/api/alarmas/atender", json={"orden": "posponer", "claves": [junta["clave"]]})
        Reloj.ahora += timedelta(minutes=11)
        assert (await tablet(junta))["ordenes"] == []
        # Apagar: desaparece al momento y la orden sigue hasta que la tablet deja de reportarla.
        r = await web.post("/api/alarmas/atender", json={"orden": "apagar", "claves": [junta["clave"]]})
        assert r.json()["avisos"] == [] and (await tablet(junta))["ordenes"][0]["orden"] == "apagar"
        assert (await tablet())["ordenes"] == [] and "error" in (await pide("atender_alarma", orden="apagar"))[0]
        # Apagar o borrar la alarma misma, o marcar hecho el recordatorio, también la calla.
        id_ = int(junta["clave"].split("-")[1])
        await cambia(id_, activa=False)
        assert (await tablet(junta))["ordenes"][0]["orden"] == "apagar" and (await estado()).json()["avisos"] == []
        rec = (await web.get("/api/recordatorios")).json()[0]
        aviso = {"clave": f"recordatorio-{rec['id']}-{rec['cuando']}", "tipo": "recordatorio", "texto": "llamar", "estado": "PERDIDO", "toca": 0}
        assert (await tablet(aviso))["ordenes"] == []
        await web.patch(f"/api/recordatorios/{rec['id']}", json={"hecho": True})
        assert (await tablet(aviso))["ordenes"][0]["orden"] == "apagar"
        for malo in (junta | {"clave": "alarma-1-x'"}, junta | {"estado": "HECHO"}, junta | {"toca": -1}):
            await tablet(malo, codigo=422)
        assert (await web.post("/api/alarmas/atender", json={"orden": "apagar", "claves": ["alarma-999-x"]})).status_code == 404
        # Más de 10 minutos sin copiar: avisa si algo debe sonar en 24 horas.
        Reloj.ahora += timedelta(minutes=11)
        e = (await estado()).json()
        assert e["lista"] is False and e["en_riesgo"] and "QUIZÁ NO SUENE" in (await pide("consultar", que="alarmas"))[0]["tablet"]
    print("ok")


asyncio.run(main())
