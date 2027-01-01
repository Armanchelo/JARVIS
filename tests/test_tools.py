"""Autoprueba de las herramientas de la plática: modelo simulado y base temporal, sin red.

    python tests/test_tools.py
"""

import asyncio
import functools
import json
import os
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import httpx

import app
import chat
import tools
from tools import DEFINICIONES, ejecutar, utm

os.environ["MODEL_API_KEY"] = "prueba"
app.DB_PATH = Path(tempfile.mkdtemp()) / "prueba.db"
with app.closing(app.db()) as con:
    con.executescript(app.ESQUEMA)


def llama(nombre, **args):
    return {"type": "function_call", "call_id": nombre, "name": nombre, "arguments": json.dumps(args)}


def dice(texto):
    return {"type": "message", "content": [{"type": "output_text", "text": texto}]}


def prueba_equipos():
    nunca = "0001-01-01T00:00:00Z"
    def e(nombre, **x):
        return {"HostName": "localhost", "DNSName": f"{nombre}.red.ts.net.", "OS": "linux", "Online": True, "LastSeen": nunca} | x
    r = app._equipos({"Self": e("jarvis"), "Peer": {
        "a": e("vieja", Online=False, LastSeen="2026-06-07T01:22:27.1Z", KeyExpiry="2026-06-06T01:22:11Z"),
        "b": e("tablet", Online=False, LastSeen="2026-12-31T20:00:00Z", KeyExpiry=None),
        "c": e("iphone", KeyExpiry="2999-01-01T00:00:00Z")}})
    assert [x["nombre"] for x in r] == ["jarvis", "iphone", "tablet", "vieja"]
    assert [x["llave_vencida"] for x in r] == [False, False, False, True]
    assert r[0]["este"] and r[1]["visto"] is None and app.datetime.fromisoformat(r[2]["visto"]).timestamp() == 1798747200
    assert app._equipos({"Self": e("solo"), "Peer": None})[0]["nombre"] == "solo"


prueba_equipos()


async def platicar(*rondas, **extra):
    """Cada ronda es la lista de items que «contesta» el modelo, o un código de error HTTP."""
    pedidos = []

    def modelo(peticion):
        pedidos.append(json.loads(peticion.content))
        r = rondas[min(len(pedidos), len(rondas)) - 1]
        return httpx.Response(r) if isinstance(r, int) else httpx.Response(
            200, json={"output": r, "usage": {"input_tokens": 10, "output_tokens": 1}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(modelo)) as c:
        r = await chat.responder(c, [{"role": "user", "content": "x"}], definiciones=DEFINICIONES,
                                    ejecutar=ejecutar, **extra)
    return r, pedidos


async def usar(accion):
    """Lo que hace la página al tocar el botón."""
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://x") as c:
        if v := accion["revisar"]:  # la misma comprobación que hace la página
            x = next(x for x in (await c.get("/api" + v["ruta"])).json() if x["id"] == v["id"])
            assert v["valor"] and all(x[k] == y for k, y in v["valor"].items()), (x, v)
        r = await c.request(accion["metodo"], "/api" + accion["ruta"], json=accion["cuerpo"])
        assert r.is_success, r.text


def kruger(lat, lon, central):
    """UTM por otro método, para no comprobar la fórmula contra sí misma."""
    from math import atan2, atanh, cos, cosh, radians, sin, sinh, sqrt
    n = (1 / 298.257223563) / (2 - 1 / 298.257223563)
    radio = 6378137 / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    alfa = (n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16, 13 * n**2 / 48 - 3 * n**3 / 5, 61 * n**3 / 240)
    k = 2 * sqrt(n) / (1 + n)
    s, dl = sin(radians(lat)), radians(lon - central)
    t = sinh(atanh(s) - k * atanh(k * s))
    xi, eta = atan2(t, cos(dl)), atanh(sin(dl) / sqrt(1 + t * t))
    este = eta + sum(a * cos(2 * j * xi) * sinh(2 * j * eta) for j, a in enumerate(alfa, 1))
    norte = xi + sum(a * sin(2 * j * xi) * cosh(2 * j * eta) for j, a in enumerate(alfa, 1))
    return 500000 + 0.9996 * radio * este, 0.9996 * radio * norte


KRUGER = kruger(28.636, -106.076, -105)


async def main():
    # Crear y deshacer; el resultado vuelve al modelo y los tokens se suman.
    r, p = await platicar([llama("agregar_pendiente", texto="pilas")], [dice("Anotado.")])
    assert r["texto"] == "Anotado." and r["uso"]["entrada"] == 20
    assert r["uso"]["peticiones"] == 2 and r["uso"]["herramientas"] == 1
    assert p[1]["input"][-1]["type"] == "function_call_output" and "pilas" in p[1]["input"][-1]["output"]
    assert [x["texto"] for x in app.listar_pendientes()] == ["pilas"]
    await usar(r["acciones"][0])
    assert app.listar_pendientes() == []

    # Editar conserva lo que no se mencionó, y deshacer restaura todo.
    libro = app.crear_libro(app.Libro(titulo="Geodesia", autor="Torge", notas="cap. 3"))
    nota = app.crear_nota(app.Nota(texto="hola", color="rosa"))
    r, _ = await platicar([llama("cambiar_libro", id=libro["id"], estado="leyendo"),
                           llama("cambiar_nota", id=nota["id"], texto="adiós")], [dice("ok")])
    x = app.listar_libros()[0]
    assert (x["autor"], x["notas"], x["estado"]) == ("Torge", "cap. 3", "leyendo")
    assert app.listar_notas()[0]["color"] == "rosa"
    for a in r["acciones"]:
        await usar(a)
    assert app.listar_libros()[0]["estado"] == "por-leer" and app.listar_notas()[0]["texto"] == "hola"

    # Recordatorio: cambiar la fecha y volver.
    r, _ = await platicar([llama("agregar_recordatorio", texto="junta", cuando="2026-12-31T17:00")], [dice("ok")])
    assert "jueves 31/12/2026, 5:00 p.m." in r["acciones"][0]["texto"]
    rec = app.listar_recordatorios()[0]
    r, _ = await platicar([llama("cambiar_recordatorio", id=rec["id"], cuando="2027-01-01T09:30")], [dice("ok")])
    assert app.listar_recordatorios()[0]["cuando"] == "2027-01-01T09:30"
    await usar(r["acciones"][0])
    assert app.listar_recordatorios()[0] == rec

    # Borrar solo se propone; borra el botón.
    r, p = await platicar([llama("proponer_borrar", tipo="nota", id=nota["id"])], [dice("Confirme.")])
    assert len(app.listar_notas()) == 1 and "NO SE HA HECHO" in p[1]["input"][-1]["output"]
    await usar(r["acciones"][0])
    assert app.listar_notas() == []
    assert not any("borrar" in d["name"] for d in DEFINICIONES if d["name"] != "proponer_borrar")

    # Si el modelo falla después de cambiar algo, se informa (reintentar lo duplicaría).
    r, _ = await platicar([llama("agregar_pendiente", texto="una vez")], 500)
    assert len(r["acciones"]) == 1 and "no pude terminar" in r["texto"]
    # Si falla sin haber cambiado nada, sí es un error, con lo gastado.
    try:
        await platicar([llama("consultar", que="pendientes")], 500)
        raise AssertionError("debió fallar")
    except chat.ErrorModelo as e:
        assert e.uso["entrada"] == 10

    # Las herramientas de SHParro llevan su guía; si falta, quedan las descripciones.
    tools.SHPARRO = Path(tempfile.mkdtemp()) / "tools.json"
    tools.SHPARRO.write_text(json.dumps([{"id": i, "name": i, "description": "d"} for i in ("mapas", "otra")]), "utf-8")
    guia = lambda: ejecutar("consultar", '{"que": "herramientas_shparro"}')
    assert [t["guia"] for t in (await guia())[0]] == ["(sin guía)"] * 2
    # Capas de ArMAPS: las del catálogo de SHParro y, si INEGI contesta, las del Mapa Digital.
    (tools.SHPARRO.parent / "tools" / "armaps").mkdir(parents=True)
    (tools.SHPARRO.parent / "tools" / "armaps" / "layers.js").write_text(
        'layers: [{ id: "vias", title: "Carreteras", layer: "x" },\n{\n  id: "ran",\n  title: "Ejidos (2021)" }]', "utf-8")
    capacidades, inegi = app.mdm61_capacidades, []

    async def mapa_digital():
        if not inegi:
            raise app.HTTPException(502, "INEGI no responde.")
        return app.Response(inegi[0])
    app.mdm61_capacidades = mapa_digital
    r, _ = await ejecutar("consultar", '{"que": "capas_armaps"}')
    assert r["capas"] == {"vias": "Carreteras", "ran": "Ejidos (2021)"} and "INEGI" in r["falta"]
    inegi.append('<?xml version="1.0" encoding="ISO-8859-1"?><C><Layer><Title>Todo</Title><Layer><Name>c206</Name><Title>Curvas ñ</Title></Layer></Layer></C>')
    r, _ = await ejecutar("consultar", '{"que": "capas_armaps"}')
    assert r["capas"]["mdm61-c206"] == "Curvas ñ" and len(r["capas"]) == 3 and "falta" not in r
    r, a = await ejecutar("abrir_mapa", '{"capas": ["vias", "mdm61-c206"]}')
    assert a["ruta"] == "/shparro/#tool=armaps&layers=vias,mdm61-c206" and a["texto"] == "ArMAPS con Carreteras, Curvas ñ", r
    for malas in ('["nada"]', "[]", '"vias"', str(["vias"] * 7).replace("'", '"')):
        r, a = await ejecutar("abrir_mapa", f'{{"capas": {malas}}}')
        assert "error" in r and a is None, malas
    # Un lugar: el botón dice cuál se encontró, y el recuadro va en el orden de ArMAPS (sur, oeste, norte, este).
    cliente, lugares = app.client, [{"display_name": "Hidalgo del Parral, Chihuahua, 33834, México", "boundingbox": ["26.8", "27.3", "-105.9", "-105.3"]},
                                    {"display_name": "Parral, Juárez, Chihuahua, México", "boundingbox": ["31", "32", "-107", "-106"]}]
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(lambda p: httpx.Response(200, json=lugares)))
    r, a = await ejecutar("abrir_mapa", '{"lugar": "Parral", "capas": ["vias"]}')
    assert a["ruta"] == "/shparro/#tool=armaps&view=26.80000,-105.90000,27.30000,-105.30000&layers=vias", a
    assert a["texto"] == "ArMAPS en Hidalgo del Parral, Chihuahua con Carreteras" and r["otros_lugares_parecidos"] == ["Parral, Juárez, Chihuahua"]
    lugares.clear()
    r, a = await ejecutar("abrir_mapa", '{"lugar": "Nada"}')
    assert "No encontré" in r["error"] and a is None
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(lambda p: httpx.Response(503)))
    r, a = await ejecutar("abrir_mapa", '{"lugar": "Parral"}')
    assert "no responde" in r["error"] and a is None
    app.client = cliente
    app.mdm61_capacidades = capacidades

    (tools.SHPARRO.parent / "docs").mkdir()
    (tools.SHPARRO.parent / "docs" / "user-guide.md").write_text(
        "# Guía\n\nIntro\n\n## mapas\n\n- Cuadrícula 1:10,000\n\n## vieja\n\n- x\n", "utf-8")
    assert [t["guia"] for t in (await guia())[0]] == ["- Cuadrícula 1:10,000", "(sin guía)"]

    # Un «demasiadas peticiones» suelto se reintenta una vez, sin repetir la herramienta.
    chat.ESPERA_429 = 0
    antes = len(app.listar_pendientes())
    r, _ = await platicar([llama("agregar_pendiente", texto="otra")], 429, [dice("ok")])
    assert r["texto"] == "ok" and len(app.listar_pendientes()) == antes + 1

    # Errores: vuelven al modelo, sin acción y sin tumbar la plática.
    for mala in (llama("cambiar_nota", id=999, texto="x"), llama("agregar_pendiente", texto=""),
                 llama("agregar_nota", texto="x", color="negro"), llama("borrar_todo"), llama("consultar", que="../luz"),
                 llama("agregar_pendiente", otro=1), llama("consultar_rgna", codigo="../../luz"),
                 llama("consultar_lugar", lat=90, lon=0), {**llama("consultar"), "arguments": "{"}):
        r, p = await platicar([mala], [dice("no pude")])
        assert not r["acciones"] and "error" in p[1]["input"][-1]["output"], mala

    # Ubicación: con posición da UTM; sin permiso ofrece el botón; bloqueada solo explica.
    r, a = await ejecutar("mi_ubicacion", "{}", {"lat": 28.636, "lon": -106.076, "precision_m": 12.4})
    # Referencia: serie de Krüger de sexto orden, calculada aparte.
    assert a is None and r["precision_m"] == 12 and r["utm"]["zona"] == "13N", r
    assert abs(r["utm"]["este"] - KRUGER[0]) < 0.2 and abs(r["utm"]["norte"] - KRUGER[1]) < 0.2, (r, KRUGER)
    assert utm(-33.9, 18.4)["zona"] == "34S" and utm(-33.9, 18.4)["norte"] > 6_000_000
    r, a = await ejecutar("mi_ubicacion", "{}", None, "sin-permiso")
    assert "error" in r and a["metodo"] == "UBICACION"
    assert (await ejecutar("mi_ubicacion", "{}", None, "denegada"))[1] is None

    # Tope de rondas; en la última ya no puede pedir herramientas.
    r, p = await platicar([llama("consultar", que="luz")])
    assert len(p) == chat.MAX_RONDAS + 1 and "tools" in p[-2] and "tools" not in p[-1]

    # Con búsqueda en internet no recibe ninguna herramienta de JARVIS.
    _, p = await platicar([dice("ok")], buscar=True)
    assert [t["type"] for t in p[0]["tools"]] == ["web_search"]
    await memoria()
    await variables()
    print("ok")


async def variables():
    async def corre(herramienta_, **args):
        return await ejecutar(herramienta_, json.dumps(args))
    tools.SHPARRO = Path(tempfile.mkdtemp()) / "tools.json"  # inventado: en GitHub no está el repo de SHParro
    tools.SHPARRO.write_text(json.dumps([{"id": i, "name": i, "shortName": i, "description": "d"} for i in ("stakeout", "armaps", "rpp")]), "utf-8")
    (tools.SHPARRO.parent / "docs").mkdir()
    (tools.SHPARRO.parent / "docs" / "user-guide.md").write_text("**Variables:** pasan de una a otra.\n\n## stakeout\nReplantea.", "utf-8")
    utm = {"kind": "utm", "zone": 13, "datum": "itrf2008"}
    punto = lambda i: {"id": f"V-{i}", "name": f"V-{i}", "n": 3170000.25 + i, "e": 400000.5, "heights": [
        {"value": 1400 + i, "type": "orthometric"}, {"value": 1375 + i, "type": "ellipsoidal"}]}
    lote = app.crear_variable(app.NuevaVariable(type="points", name="Lote 4", keep=True, system=utm, data={"points": [punto(i) for i in range(900)]}, origin={"tool": "tran-all"}))

    # Una lista va resumida, con su promedio por tipo de altura; los puntos, solo al pedir esa variable y por partes.
    r, _ = await corre("consultar_variables", texto="lóte")
    v = r["variables"][0]
    assert v["puntos"] == 900 and v["elevación sobre el nivel del mar"]["promedio_m"] == 1849.5 and "V-7" not in json.dumps(r)
    assert v["extension"]["norte"] == [3170000.25, 3170899.25] and "ITRF2008" in v["sistema"]
    r, _ = await corre("consultar_variables", variable=lote["id"])
    hay = len(r["lista_de_puntos"])
    assert 0 < hay < 900 and f"desde={hay + 1}" in r["faltan"] and len(json.dumps(r, ensure_ascii=False)) < tools.MAX_SALIDA * 1.3
    r, _ = await corre("consultar_variables", variable=lote["id"], desde=900)
    assert r["lista_de_puntos"] == [{"punto": "V-899", "norte": 3170899.25, "este": 400000.5, "altura elipsoidal": 2274, "elevación sobre el nivel del mar": 2299}]
    assert "error" in (await corre("consultar_variables", variable="var-no"))[0]

    # Crear y deshacer. Sin zona o datum no se guarda nada.
    r, a = await corre("agregar_variable", nombre="Altura media", valor=1432.5, unidad="m", tipo_altura="orthometric")
    assert "1,432.5 m" in a["texto"] and (await corre("consultar_variables", texto="altura media"))[0]["variables"][0]["valor"] == 1432.5
    altura = r["id"]
    for mal in ({"puntos": [{"nombre": "A", "norte": 1, "este": 2}]}, {"puntos": [{"nombre": "A", "norte": 1, "este": 2}], "datum": "itrf2008"},
                {"puntos": [{"nombre": "A", "norte": 1}], "datum": "local"}, {"puntos": [{"nombre": "A", "lat": 95, "lon": 0}], "datum": "wgs84"}, {}):
        r, x = await corre("agregar_variable", nombre="Mal", **mal)
        assert "error" in r and x is None, mal
    r, x = await corre("agregar_variable", nombre="BN", puntos=[{"nombre": "B", "lat": 28.6, "lon": -106.1}], datum="wgs84")
    assert (await corre("consultar_variables", variable=r["id"]))[0]["punto"] == {"punto": "B", "lat": 28.6, "lon": -106.1}
    await usar(x)
    assert (await corre("consultar_variables"))[0]["encontradas"] == 2  # la deshecha quedó en la papelera

    # Cambiar solo se propone: antes y después a la vista, y nada cambia sin el toque.
    r, x = await corre("proponer_cambio_variable", variable=altura, valor=1433.1)
    assert "1,432.5 m → 1,433.1 m" in x["texto"] and x["boton"] == "Cambiar" and "TODAVÍA NO" in r["estado"]
    assert (await corre("consultar_variables", variable=altura))[0]["valor"] == 1432.5
    await usar(x)
    r = (await corre("consultar_variables", variable=altura))[0]
    assert r["valor"] == 1433.1 and r["corregida_a_mano"] == {"valor_original": 1432.5}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://x") as c:
        assert (await c.patch("/api" + x["ruta"], json=x["cuerpo"])).status_code == 412  # un botón viejo no pisa nada
    _, x = await corre("proponer_cambio_variable", variable=lote["id"], punto="V-3", nuevo={"este": 400001, "altura": 1500}, tipo_altura="orthometric")
    assert "este de V-3: 400,000.5 → 400,001" in x["texto"] and "elevación sobre el nivel del mar de V-3: 1,403 → 1,500 m" in x["texto"]
    await usar(x)
    p = (await corre("consultar_variables", variable=lote["id"], desde=4))[0]["lista_de_puntos"][0]
    assert p == {"punto": "V-3", "norte": 3170003.25, "este": 400001, "altura elipsoidal": 1378, "elevación sobre el nivel del mar": 1500}
    # Con dos tipos de altura cambia solo el pedido, y sin decir cuál no propone nada.
    _, x = await corre("proponer_cambio_variable", variable=lote["id"], punto="V-5", nuevo={"altura": 1381.5}, tipo_altura="ellipsoidal")
    assert "altura elipsoidal de V-5: 1,380 → 1,381.5 m" in x["texto"]
    await usar(x)
    p = (await corre("consultar_variables", variable=lote["id"], desde=6))[0]["lista_de_puntos"][0]
    assert (p["altura elipsoidal"], p["elevación sobre el nivel del mar"]) == (1381.5, 1405)
    assert "error" in (await corre("proponer_cambio_variable", variable=altura, valor=1400, tipo_altura="ellipsoidal"))[0]
    for mal in ({"punto": "V-3", "nuevo": {"altura": 1}}, {"punto": "V-3", "nuevo": {"lat": 1}}, {"punto": "X", "nuevo": {"este": 1}}, {"punto": "V-3"}, {"valor": 2}, {}):
        r, x = await corre("proponer_cambio_variable", variable=lote["id"], **mal)
        assert "error" in r and x is None, mal

    # Abrir espera el botón, y solo donde sirve.
    _, x = await corre("abrir_variable", variable=lote["id"], herramienta="stakeout")
    assert (x["metodo"], x["ruta"]) == ("IR", f"/shparro/#tool=stakeout&variable={lote['id']}")
    for h in ("armaps", "rpp"):
        r, x = await corre("abrir_variable", variable=altura, herramienta=h)
        assert "error" in r and x is None, h
    assert "Variables (en todas)" in json.dumps((await corre("consultar", que="herramientas_shparro"))[0], ensure_ascii=False)


async def memoria():
    from datetime import date, timedelta
    hoy, dia = date.today().isoformat(), lambda n: (date.today() + timedelta(n)).isoformat()
    guardar = functools.partial(ejecutar, platica=1000)
    textos = lambda: [x["texto"] for x in app.listar_recuerdos()]

    # Contestar y guardar en la misma respuesta: se conserva lo contestado y no se pide otra.
    r, p = await platicar([dice("Entendido."), llama("agregar_recuerdo", texto="Prefiere Celsius", categoria="preferencia")])
    assert r["texto"] == "Entendido." and len(p) == 1 and textos() == ["Prefiere Celsius"]
    assert r["acciones"][0]["texto"] == "Guardé el recuerdo «Prefiere Celsius»"
    await usar(r["acciones"][0])
    assert textos() == []
    # Si guardar falla, el modelo se entera antes de contestar.
    r, p = await platicar([dice("Listo."), llama("agregar_recuerdo", texto="x", categoria="temporal")], [dice("¿Hasta cuándo?")])
    assert r["texto"] == "¿Hasta cuándo?" and textos() == []

    # Actualizar deja una sola versión; deshacer restaura la anterior. Repetido no entra.
    r, _ = await guardar("agregar_recuerdo", json.dumps({"texto": "Proyecto Z en pausa", "categoria": "proyecto"}))
    assert app.listar_recuerdos()[0]["platica"] == 1000
    _, a = await guardar("cambiar_recuerdo", json.dumps({"id": r["id"], "texto": "Proyecto Z cancelado"}))
    assert textos() == ["Proyecto Z cancelado"]
    await usar(a)
    assert textos() == ["Proyecto Z en pausa"]
    e, a = await guardar("agregar_recuerdo", json.dumps({"texto": "proyecto z EN PAUSA", "categoria": "proyecto"}))
    assert "error" in e and a is None

    # Lo sensible solo se propone; el botón guarda o reemplaza.
    _, a = await guardar("proponer_recuerdo", json.dumps({"texto": "Alergia al polen", "categoria": "general"}))
    assert len(textos()) == 1
    await usar(a)
    assert textos()[0] == "Alergia al polen" and app.listar_recuerdos()[0]["platica"] == 1000
    _, a = await guardar("proponer_recuerdo", json.dumps({"texto": "Proyecto Z terminado", "categoria": "proyecto", "reemplaza": r["id"]}))
    await usar(a)
    assert sorted(textos()) == ["Alergia al polen", "Proyecto Z terminado"]

    # Caducidad: hoy todavía sirve, ayer ya no llega al modelo; sin fecha o ya pasada no entra.
    for texto, caduca in (("Va a campo", hoy), ("Fue a campo", dia(1))):
        app.crear_recuerdo(app.Recuerdo(texto=texto, categoria="temporal", caduca=caduca))
    app.ejecutar("UPDATE recuerdos SET caduca = ? WHERE texto = 'Fue a campo'", (dia(-1),))
    assert "Va a campo" in app.memoria(None) and "Fue a campo" not in app.memoria(None)
    e, _ = await guardar("agregar_recuerdo", json.dumps({"texto": "viejo", "categoria": "temporal", "caduca": dia(-1)}))
    assert "ya pasó" in e["error"]

    # La memoria va en el prompt, menos cuando busca en internet.
    _, p = await platicar([dice("ok")], memoria=app.memoria(None))
    assert "Alergia al polen" in p[0]["instructions"]
    _, p = await platicar([dice("ok")], buscar=True, memoria=app.memoria(None))
    assert "Alergia al polen" not in p[0]["instructions"]

    # Editar a mano: conserva el id, no choca consigo mismo y respeta las mismas reglas.
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://x") as c:
        x = app.crear_recuerdo(app.Recuerdo(texto="Entra a las 8", categoria="rutina"))
        poner = lambda **k: c.put(f"/api/recuerdos/{x['id']}", json={"texto": "Entra a las 8", "categoria": "rutina"} | k)
        assert (await poner(etiquetas="horario")).json()["etiquetas"] == "horario"
        assert (await poner(texto="va A campo")).status_code == 409
        assert (await poner(categoria="temporal")).status_code == 422 and (await poner(caduca="2026-02-31")).status_code == 422
        app.borrar_recuerdo(x["id"])
        r = (await c.get("/api/platica/personalidad")).json()
        assert [p["valor"] for p in r["perillas"]] == list(chat.PERILLAS.values()) and "perfil" in r

    # Perillas: se guardan, llegan al prompt, se deshacen; la iniciativa no se mueve.
    # Cada nivel de la página guarda un valor que da ese mismo comportamiento, y los modos son de verdad distintos.
    for k, niveles in chat.NIVELES.items():
        assert len(niveles) == len(chat.RANGOS[k])
        assert [chat.nivel(k, tope) for tope, _ in chat.RANGOS[k]] == list(range(len(niveles))), k
    for id_, (_, valores) in chat.MODOS.items():
        assert set(valores) == set(chat.NIVELES)
        assert [m["id"] for m in app.cambiar_modo(id_) if m["activo"]] == [id_]
    app.cambiar_modo("mayordomo")
    assert app.perillas() == chat.PERILLAS
    # El tope solo avisa, y solo si hay tope.
    assert app._aviso_gasto(500, None) is None and app._aviso_gasto(None, 100) is None and app._aviso_gasto(79, 100) is None
    assert "80 %" in app._aviso_gasto(80, 100) and "alcanzó" in app._aviso_gasto(100, 100)
    assert app.cambiar_tope(app.Tope(pesos=50)) == {"tope": 50} and app.ajuste("tope_mes") == "50.0"
    app.cambiar_tope(app.Tope(pesos=None))
    assert await app._aviso_vigente() is None

    r, a = await ejecutar("cambiar_perilla", '{"perilla": "sarcasmo", "direccion": "bajar"}')
    assert app.perillas()["sarcasmo"] == 24 and "no se notará" not in a["texto"]
    _, p = await platicar([dice("ok")], perillas=app.perillas())
    assert "Sarcasmo 24/100: Ironía muy rara" in p[0]["instructions"]
    await usar(a)
    assert app.perillas() == chat.PERILLAS
    r, a = await ejecutar("cambiar_perilla", '{"perilla": "sarcasmo", "valor": 45}')
    assert "no se notará" in a["texto"]
    await usar(a)
    for mala in ('{"perilla": "iniciativa", "valor": 50}', '{"perilla": "sarcasmo", "valor": 101}', '{"perilla": "sarcasmo"}',
                 '{"perilla": "sarcasmo", "valor": 60}', '{"perilla": "../luz", "valor": 1}'):
        r, a = await ejecutar("cambiar_perilla", mala)
        assert "error" in r and a is None and app.perillas() == chat.PERILLAS, mala

    # Resúmenes: últimos 5, sin el de la plática actual; NADA no guarda y quita el anterior.
    contesta, pedidos = ["Habló de Z."], []

    def modelo(peticion):
        pedidos.append(1)
        if len(pedidos) == 1:
            return httpx.Response(400)  # un rechazo suelto se reintenta
        return httpx.Response(200, json={"output": [dice(contesta[0])], "usage": {"input_tokens": 1, "output_tokens": 1}})
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(modelo))
    ahora = app.time.time_ns() // 1_000_000 + 1000
    resumir = lambda n: app._resumir(app.PorResumir(platica=n, mensajes=[{"role": "user", "content": "x"}]))
    for i in range(7):
        await resumir(ahora + i)
    assert [x["platica"] for x in app.listar_resumenes()] == [ahora + i for i in (6, 5, 4, 3, 2)]
    assert app.memoria(ahora + 6).count("Habló de Z.") == 4
    contesta[0] = "NADA."
    await resumir(ahora + 6)
    assert len(app.listar_resumenes()) == 4

    # Olvidar: se van los resúmenes posteriores, y la plática abierta no lo vuelve a escribir.
    app.ejecutar("INSERT INTO resumenes VALUES (500, 'anterior', '2026-01-01 00:00:00'), (1000, 'origen', '2026-01-01 00:00:00')")
    contesta[0] = "Tiene alergia."
    app.borrar_recuerdo(next(x["id"] for x in app.listar_recuerdos() if x["texto"] == "Alergia al polen"))
    assert app.filas("SELECT platica FROM resumenes") == [{"platica": 500}] and "Alergia" not in app.memoria(None)
    antes = len(pedidos)
    await resumir(1000)
    assert len(pedidos) == antes and len(app.filas("SELECT * FROM resumenes")) == 1

    # Permisos: cada cosa tiene su tema, lo negado ni se ofrece ni se ejecuta, y JARVIS no puede cambiarlos.
    for d in DEFINICIONES:
        assert sum(d["name"] in x for x in (tools.NECESITA, tools.SIN_TEMA, tools.POR_ARGUMENTO)) == 1, d["name"]
    assert set(tools.TEMA_CONSULTA) <= set(tools.CONSULTAS) and set(tools.TEMA_TIPO) == set(tools.TIPOS)
    completos = app.permisos()
    assert completos == {k: t[1] for k, t in app.TEMAS.items()} and tools.ofrecidas(completos) == DEFINICIONES
    assert {d["name"] for d in tools.ofrecidas(completos, True)} == tools.CON_ARCHIVO_LEIDO and tools.limites(completos) == ""
    assert not any("permisos" in x for x in [*tools.CONSULTAS.values(), *(t["ruta"] for t in tools.TIPOS.values())])

    def vistas(p, candado=False):
        """Nombre de cada herramienta ofrecida; consultar y proponer_borrar, uno por opción."""
        s = set()
        for d in tools.ofrecidas(p, candado):
            campo = tools.POR_ARGUMENTO.get(d["name"], (None,))[0]
            s |= {f"{d['name']}:{x}" for x in d["parameters"]["properties"][campo]["enum"]} if campo else {d["name"]}
        return s
    crud = lambda *tipos: {f"{v}{t}" for t in tipos for v in ("agregar_", "cambiar_", "proponer_borrar:")}
    leer = {"agenda": {"consultar:pendientes", "consultar:recordatorios", "consultar:alarmas", "consultar_calendario"}, "notas": {"consultar:notas"}, "libros": {"consultar:libros"},
            "casa": {"consultar:luz"}, "archivos": {"buscar_archivos", "leer_archivo"}, "ubicacion": {"mi_ubicacion"},
            "campo": {"consultar:proyectos_campo", "consultar_notas_campo"}, "variables": {"consultar_variables", "abrir_variable"}, "memoria": set(), "internet": set()}
    escribir = {"agenda": crud("pendiente", "recordatorio", "alarma") | {"atender_alarma"}, "notas": crud("nota"), "libros": crud("libro"), "casa": {"cambiar_luz"}, "archivos": {"crear_copia"},
                "ubicacion": {"proponer_ubicacion"}, "variables": {"agregar_variable", "proponer_cambio_variable"}, "memoria": crud("recuerdo") | {"proponer_recuerdo"}}
    for tema, (_, tope, _) in app.TEMAS.items():
        for n in range(tope + 1):
            app.cambiar_permiso(tema, app.Permiso(nivel=n))
            assert app.permisos() == completos | {tema: n}
            faltan = (leer[tema] if n < 1 else set()) | (escribir.get(tema, set()) if n < 2 else set())
            assert vistas(completos) - vistas(app.permisos()) == faltan, (tema, n)
            for x in faltan:
                nombre, _, opcion = x.partition(":")
                args = {tools.POR_ARGUMENTO[nombre][0]: opcion, "id": 1} if opcion else {}
                r, a = await ejecutar(nombre, json.dumps(args))
                assert "no le dio permiso" in r["error"] and a is None, (x, r)
    nada = dict.fromkeys(app.TEMAS, 0)
    assert vistas(nada, True) == {f"consultar:{x}" for x in ("dia", "equipo", "clima_espacial", "avisos_gps", "herramientas_shparro", "capas_armaps")} | {
        "consultar_lugar", "consultar_rgna", "consultar_predio"}
    assert "error" in (await ejecutar("cambiar_permiso", '{"id_": "agenda", "nivel": 2}'))[0]
    assert "error" in (await ejecutar("consultar", "[]"))[0]

    # Y de punta a punta, por la ruta que usan las páginas.
    vistos = []

    def espia(peticion):
        vistos.append(json.loads(peticion.content))
        return httpx.Response(200, json={"output": [dice("Hola.")], "usage": {"input_tokens": 1, "output_tokens": 1}})
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(espia))
    app.crear_recuerdo(app.Recuerdo(texto="Le gusta el mole", categoria="preferencia"))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://x") as c:
        poner = lambda tema, n: c.put(f"/api/platica/permisos/{tema}", json={"nivel": n})
        platica = lambda **k: c.post("/api/platica", json={"mensajes": [{"role": "user", "content": "x"}]} | k)
        assert (await poner("campo", 2)).status_code == 422 and (await poner("agenda", 3)).status_code == 422
        assert (await poner("otro", 1)).status_code == 404 and app.permisos() == completos
        await platica()
        assert vistos[-1]["tools"] == DEFINICIONES and "gusta el mole" in vistos[-1]["instructions"]
        assert "El usuario limitó" not in vistos[-1]["instructions"]
        for tema in ("agenda", "memoria", "internet"):
            assert (await poner(tema, 0)).json()["nivel"] == 0
        await platica()
        texto = vistos[-1]["instructions"]
        assert "agregar_pendiente" not in {d["name"] for d in vistos[-1]["tools"]} and "gusta el mole" not in texto and "(sin permiso)" in texto
        assert "- Agenda: sin acceso" in texto and "- Notas:" not in texto
        antes = len(vistos)
        r = await platica(buscar=True)
        assert r.status_code == 403 and "Permisos" in r.json()["detail"]
        # Sin permiso de guardar no hay resumen, y al devolverlo no se guarda lo platicado mientras tanto.
        abierta = app.time.time_ns() // 1_000_000
        for n in (0, 1):
            await poner("memoria", n)
            await resumir(abierta)
        await poner("memoria", 2)
        await resumir(abierta)
        assert len(vistos) == antes
        for tema, n in completos.items():
            await poner(tema, n)

    # Ir a una sección: solo a las que existen, y las listas de la portada y del chat coinciden.
    _, ida = await ejecutar("abrir_seccion", '{"seccion": "hoy", "parte": "sismos"}')
    assert (ida["metodo"], ida["ruta"], ida["texto"]) == ("IR", "/#hoy/sismos", "Hoy › Sismos"), ida
    assert (await ejecutar("abrir_seccion", '{"seccion": "notas"}'))[1]["ruta"] == "/#notas"
    for malo in ('{"seccion": "sismos"}', '{"seccion": "hoy", "parte": "luna"}', '{"seccion": "notas", "parte": "x"}'):
        r, accion = await ejecutar("abrir_seccion", malo)
        assert "error" in r and accion is None, (malo, r)
    casa = Path(__file__).resolve().parent.parent / "public" / "home"
    portada = (casa / "home.js").read_text(encoding="utf-8").split("const SECCIONES = [")[1].split("const N = ")[0]
    areas = (casa / "house.js").read_text(encoding="utf-8").split("AREAS = [")[1].split("];")[0]
    ids = set(re.findall(r"\{ id: '([\w-]+)'", portada + areas)) | set(re.findall(r"\['([\w-]+)', '[A-Z]", portada))
    chat_ids = set(tools.SECCIONES) | {p for _, partes in tools.SECCIONES.values() for p in partes}
    assert ids == chat_ids, ids ^ chat_ids

    # Respaldo: uno por día, completo, y solo los últimos 7.
    carpeta = app.DB_PATH.parent / "respaldos"
    carpeta.mkdir()
    for i in range(1, 10):
        (carpeta / f"jarvis-2020-01-0{i}.db").touch()
    app.respaldar()
    app.respaldar()
    copias = sorted(x.name for x in carpeta.iterdir())
    assert len(copias) == 7 and copias[-1] == f"jarvis-{hoy}.db", copias
    with app.closing(app.sqlite3.connect(carpeta / copias[-1])) as con:
        assert con.execute("SELECT count(*) FROM recuerdos").fetchone()[0] == len(textos())


    # Otra página web abierta en el navegador no puede cambiar nada; JARVIS, Mary y curl sí.
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://jarvis") as web:
        for sitio, codigo in (("cross-site", 403), ("same-site", 403), ("same-origin", 200), (None, 200)):
            r = await web.put("/api/luz", json={"encendida": True}, headers={"Sec-Fetch-Site": sitio} if sitio else {})
            assert r.status_code == codigo, (sitio, r.status_code)
        assert (await web.get("/api/luz", headers={"Sec-Fetch-Site": "cross-site"})).status_code == 200

        # Fotos de campo: la miniatura exige que exista la foto, no la modifica y se borra con ella.
        app.CAMPO_DIR = app.DB_PATH.parent / "campo"
        app.CAMPO_DIR.mkdir()
        jpeg, foto = {"Content-Type": "image/jpeg"}, "/api/campo/imagenes/image-1"
        assert (await web.put(foto + "/miniatura", content=b"mini", headers=jpeg)).status_code == 404
        assert (await web.put(foto, content=b"original", headers=jpeg)).status_code == 204
        assert (await web.get(foto + "/miniatura")).status_code == 404
        assert (await web.put(foto + "/miniatura", content=b"mini", headers={"Content-Type": "image/png"})).status_code == 415
        assert (await web.put(foto + "/miniatura", content=b"x" * (app.MAX_MINIATURA + 1), headers=jpeg)).status_code == 413
        assert (await web.put(foto + "/miniatura", content=b"mini", headers=jpeg)).status_code == 204
        assert (await web.get(foto + "/miniatura")).content == b"mini" and (await web.get(foto)).content == b"original"
        await web.put("/api/campo/proyectos/p1", json={"nombre": "Obra"})
        assert (await web.put("/api/campo/notas/n1", json={"proyecto_id": "p1", "titulo": "Nota", "imagenes": [
            {"id": "image-1", "nombre": "a.jpg"}]})).status_code == 200
        assert (await web.delete("/api/campo/notas/n1")).status_code == 204
        assert not list(app.CAMPO_DIR.iterdir())


asyncio.run(main())
