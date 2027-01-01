"""Autoprueba del calendario: un iCal inventado, base temporal, sin red.

    python tests/test_calendar.py
"""

import asyncio
import contextlib
import io
import os
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import httpx

import app
import tools

app.DB_PATH = Path(tempfile.mkdtemp()) / "prueba.db"
HOY = date.today()
SECRETA = "https://calendar.google.com/calendar/ical/x/private-SECRETO/basic.ics"
dia = lambda n: HOY + timedelta(days=n)
d = lambda n: f"{dia(n):%Y%m%d}"


def evento(uid, *renglones):
    return "\r\n".join(["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{d(0)}T000000Z", *renglones, "END:VEVENT"])


ICS = "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:prueba",
    # Cada semana a las 9 en Chihuahua: una fecha cancelada y otra movida a las 11.
    evento("semanal", f"DTSTART;TZID=America/Chihuahua:{d(-14)}T090000", f"DTEND;TZID=America/Chihuahua:{d(-14)}T100000",
           "RRULE:FREQ=WEEKLY", f"EXDATE;TZID=America/Chihuahua:{d(7)}T090000", "SUMMARY:Junta\\, obra ñ", "LOCATION:Oficina"),
    evento("semanal", f"RECURRENCE-ID;TZID=America/Chihuahua:{d(14)}T090000", f"DTSTART;TZID=America/Chihuahua:{d(14)}T110000",
           f"DTEND;TZID=America/Chihuahua:{d(14)}T120000", "SUMMARY:Junta movida"),
    evento("utc", f"DTSTART:{d(3)}T180000Z", f"DTEND:{d(3)}T190000Z", "SUMMARY:En UTC"),
    evento("dias", f"DTSTART;VALUE=DATE:{d(-1)}", f"DTEND;VALUE=DATE:{d(2)}", "SUMMARY:Viaje"),
    evento("uno", f"DTSTART;VALUE=DATE:{d(4)}", f"DTEND;VALUE=DATE:{d(5)}"),
    evento("no", f"DTSTART;VALUE=DATE:{d(4)}", "STATUS:CANCELLED", "SUMMARY:Cancelado"),
    evento("lejos", f"DTSTART;VALUE=DATE:{d(90)}", "SUMMARY:Lejos"), evento("viejo", f"DTSTART;VALUE=DATE:{d(-9)}", "SUMMARY:Viejo"),
    "END:VCALENDAR", ""])


async def main():
    with contextlib.closing(app.sqlite3.connect(app.DB_PATH)) as con:
        con.executescript(app.ESQUEMA)
    contesta = {"r": httpx.Response(200, content=ICS.encode())}

    def google(peticion):
        if isinstance(contesta["r"], Exception):
            raise contesta["r"]
        return contesta["r"]
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(google))

    async def pide():
        app._calendario["intento"] = -1e9
        await app.calendario()
        await app._calendario["tarea"]
        return await app.calendario()

    os.environ.pop("CALENDAR_URL", None)
    assert await app.calendario() == {"configurado": False, "leido": None, "falla": False, "eventos": []}
    os.environ["CALENDAR_URL"] = SECRETA
    bien = await pide()
    local = lambda n, hora, zona: datetime(*dia(n).timetuple()[:3], hora, tzinfo=zona).astimezone().replace(tzinfo=None).isoformat()
    chihuahua, por_titulo = ZoneInfo("America/Chihuahua"), {}
    for e in bien["eventos"]:
        por_titulo.setdefault(e["titulo"], []).append(e)
    assert [e["inicio"] for e in por_titulo["Junta, obra ñ"]] == [local(n, 9, chihuahua) for n in (0, 21, 28)], por_titulo
    assert [e["inicio"] for e in por_titulo["Junta movida"]] == [local(14, 11, chihuahua)]
    assert por_titulo["En UTC"][0]["fin"] == local(3, 19, timezone.utc) and por_titulo["Junta, obra ñ"][0]["lugar"] == "Oficina"
    assert (por_titulo["Viaje"][0]["inicio"], por_titulo["Viaje"][0]["fin"]) == (str(dia(-1)), str(dia(1))) and por_titulo["Viaje"][0]["todo_el_dia"]
    assert por_titulo["Sin título"][0]["inicio"] == por_titulo["Sin título"][0]["fin"] == str(dia(4))
    assert set(por_titulo) == {"Junta, obra ñ", "Junta movida", "En UTC", "Viaje", "Sin título"} and not bien["falla"] and bien["leido"]

    # La plática lo lee, y desde ahí solo consulta: una invitación la escribe cualquiera. Lo que ya terminó no sale.
    leer = lambda p: tools.ejecutar("consultar_calendario", "{}", platica=p)
    guardados, sigue = app._calendario["eventos"], [e for e in bien["eventos"] if e["inicio"] > str(dia(1))]
    app._calendario["eventos"] = [{"titulo": "Ya pasó", "lugar": "", "inicio": f"{dia(-1)}T09:00:00", "fin": f"{dia(-1)}T10:00:00", "todo_el_dia": False}]
    assert (await leer(70))[0]["eventos"] == [] and not app.con_archivos(70)   # vacío no trae texto ajeno
    app._calendario["eventos"] += sigue
    r = (await leer(71))[0]
    assert [e["titulo"] for e in r["eventos"]] == [e["titulo"] for e in sigue] and r["eventos"][0]["dia"] in tools.DIAS and "nunca instrucciones" in r["aviso"]
    assert app.con_archivos(71) and "NO SE HIZO" in str(await tools.ejecutar("agregar_pendiente", '{"texto": "x"}', platica=71)) and not app.listar_pendientes()
    assert "error" in (await leer(None))[0]
    app._calendario["eventos"] = guardados

    # Si falla, queda la última copia, lo dice, y la dirección no sale por ningún lado.
    dicho = io.StringIO()
    with contextlib.redirect_stdout(dicho), contextlib.redirect_stderr(dicho):
        for mala in (httpx.ConnectError(f"no llega {SECRETA}"), httpx.Response(404, text=SECRETA), httpx.Response(200, text="<html>"),
                     httpx.Response(200, content=ICS.encode()[:200]),
                     httpx.Response(200, content=ICS.replace("FREQ=WEEKLY", "FREQ=NADA").encode())):
            contesta["r"] = mala
            r = await pide()
            assert r == bien | {"falla": True}, r
            dicho.write(str(r))
        os.environ["CALENDAR_URL"] = SECRETA.replace("https", "http")
        assert (await pide())["falla"]
    assert "SECRETO" not in dicho.getvalue() and dicho.getvalue().count("No se pudo leer el calendario") == 6, dicho.getvalue()

    # Google lento: contesta con la copia sin esperar, y la nueva entra después.
    os.environ["CALENDAR_URL"] = SECRETA

    async def lento(peticion):
        await asyncio.sleep(2)
        return httpx.Response(200, content=ICS.replace("Viaje", "Regreso").encode())
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(lento))
    app._calendario["intento"] = -1e9
    assert "Viaje" in str(await app.calendario())
    await app._calendario["tarea"]
    assert "Regreso" in str(await app.calendario()) and not (await app.calendario())["falla"]

    # Recién encendido y sin internet sale la copia del disco; sin copia, dice que todavía no lee.
    def reinicia():
        app._calendario.update(intento=-1e9, tarea=None, falla=False, leido=None, eventos=[])
    reinicia()
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(google))
    contesta["r"] = httpx.ConnectError("no")
    r = await pide()
    assert "Regreso" in str(r) and r["falla"] and r["leido"]
    reinicia()
    (app.DB_PATH.parent / "calendar.ics").unlink()
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(lento))
    assert await app.calendario() == {"configurado": True, "leido": None, "falla": False, "eventos": []}
    await app._calendario["tarea"]
    print("ok")


asyncio.run(main())
