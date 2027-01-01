"""Autoprueba de las variables de SHParro: base temporal, sin red.

    python tests/test_variables.py
"""

import asyncio
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
os.environ.setdefault("FILES_DIR", tempfile.mkdtemp())
import httpx

import app

app.DB_PATH = Path(tempfile.mkdtemp()) / "prueba.db"
with app.closing(app.db()) as con:
    con.executescript(app.ESQUEMA)

UTM = {"kind": "utm", "zone": 13, "datum": "itrf2008", "epoch": None}


def lista(n=2, **extra):
    puntos = [{"id": str(i), "name": f"P{i}", "n": 3170000.1234567891 + i, "e": 400000.5 + i} for i in range(n)]
    return {"type": "points", "name": "Lote", "system": UTM, "data": {"points": puntos}} | extra


async def main():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://jarvis") as web:
        async def pide(metodo, ruta="", codigo=200, **cuerpo):
            r = await web.request(metodo, "/api/variables" + ruta, json=cuerpo or None)
            assert r.status_code == codigo, (r.status_code, r.text)
            return r.json() if r.content else None

        # Entra a Recientes, vence, y sale idéntica, con lo que esta versión no conoce.
        v = await pide("POST", codigo=201, key="k1", origin={"tool": "tran-all"}, futuro={"a": 1}, **lista())
        assert v["expires"] and v["data"] == lista()["data"] and v["futuro"] == {"a": 1} and v["revision"] == 1
        # El mismo cálculo la renueva; otro agrega otra.
        assert (await pide("POST", codigo=201, key="k1", futuro={"a": 1}, **lista(3)))["id"] == v["id"]
        assert (await pide("POST", codigo=201, key="k2", **lista()))["id"] != v["id"]
        todo = await pide("GET")
        assert len(todo["variables"]) == len(todo["ids"]) == 2
        assert (await pide("GET", f"?desde={todo['cambio']}"))["variables"] == []
        assert len((await pide("GET", "?desde=999999"))["variables"]) == 2  # se restauró un respaldo

        # Guardar con nombre, sin repetir en el mismo lugar. Ya guardada, el mismo cálculo no la toca.
        g = await pide("PATCH", f"/{v['id']}", revision=1, keep=True, name="Lote 4")
        assert g["expires"] is None and g["revision"] == 2
        assert (await pide("POST", codigo=201, key="k1", **lista(1)))["id"] != v["id"]
        await pide("POST", codigo=409, keep=True, **lista(name="LOTE 4"))
        # Dos equipos: el segundo no pisa.
        await pide("PATCH", f"/{v['id']}", 412, revision=1, name="Otro")

        # Corregida a mano: conserva el original, aunque se corrija dos veces.
        for i, valor in enumerate((1, 2)):
            c = await pide("PATCH", f"/{v['id']}", revision=2 + i, corrected=True, data=lista(valor)["data"])
            assert len(c["original"]["data"]["points"]) == 3 and len(c["data"]["points"]) == valor
        c = await pide("PATCH", f"/{v['id']}", revision=4, original=True)
        assert len(c["data"]["points"]) == 3 and not c["original"] and c["futuro"] == {"a": 1}
        assert len(app.filas("SELECT 1 FROM variables_versiones WHERE id = ?", (v["id"],))) == 4

        # Usar una Reciente la conserva, con un nombre que no choque.
        r = await pide("POST", codigo=201, **lista(name="lote 4"))
        assert (await pide("POST", f"/{r['id']}/usar"))["name"] == "lote 4 (2)"

        # Papelera: se recupera entera; al vaciarla ya no existe.
        await pide("DELETE", f"/{v['id']}", 204)
        assert next(x for x in (await pide("GET"))["variables"] if x["id"] == v["id"])["deleted"]
        assert (await pide("POST", f"/{v['id']}/recuperar"))["data"] == c["data"]
        await pide("DELETE", f"/{r['id']}", 204)
        await pide("DELETE", "/papelera", 204)
        assert r["id"] not in (await pide("GET"))["ids"] and v["id"] in (await pide("GET"))["ids"]

        # Con proyecto: tiene que existir, y al borrarlo pasan a Generales sin chocar.
        await pide("POST", codigo=404, keep=True, project="nada", **lista())
        await web.put("/api/campo/proyectos/p1", json={"nombre": "Obra"})
        p = await pide("POST", codigo=201, keep=True, project="p1", **lista(name="Lote 4"))
        await web.delete("/api/campo/proyectos/p1")
        p = next(x for x in (await pide("GET"))["variables"] if x["id"] == p["id"])
        assert (p["project"], p["name"]) == (None, "Lote 4 (2)")

        # Lo que no se podría usar no entra.
        await pide("POST", codigo=422, **lista(5001))
        await pide("POST", codigo=422, **lista() | {"system": None})
        await pide("POST", codigo=422, type="number", name="Altura", data={"value": "12", "unit": "m"})
        r = await web.post("/api/variables", content='{"type":"number","name":"x","data":{"value":NaN,"unit":"m"}}')
        assert r.status_code == 422

        # Las Recientes se borran a los 7 días; lo guardado no.
        app.ejecutar("UPDATE variables SET vence = '2020-01-01T00:00:00+00:00' WHERE vence IS NOT NULL")
        assert all(x["expires"] is None for x in (await pide("GET"))["variables"])
        assert v["id"] in (await pide("GET"))["ids"]
    print("variables: bien")


asyncio.run(main())
