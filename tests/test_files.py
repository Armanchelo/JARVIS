"""Autoprueba de la lectura de archivos: carpeta y base temporales, modelo simulado, sin red.

    python tests/test_files.py
"""

import asyncio
import functools
import io
import json
import os
import shutil
import sys
import tempfile
import zipfile
from datetime import date
from pathlib import Path

os.environ["FILES_DIR"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import httpx
from openpyxl import Workbook

import app
import chat
import extract
import tools

os.environ["MODEL_API_KEY"] = "prueba"
app.DB_PATH = Path(tempfile.mkdtemp()) / "prueba.db"
app.ARCHIVOS_DIR.mkdir()
with app.closing(app.db()) as con:
    con.executescript(app.ESQUEMA)

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def en_zip(**partes) -> bytes:
    salida = io.BytesIO()
    with zipfile.ZipFile(salida, "w", zipfile.ZIP_DEFLATED) as z:
        for nombre, contenido in partes.items():
            z.writestr(nombre.replace("__", "/") + ".xml", contenido)
    return salida.getvalue()


def pdf(*paginas) -> bytes:
    """PDF mínimo, una línea por página."""
    objetos = ["<</Type/Catalog/Pages 2 0 R>>",
               f"<</Type/Pages/Count {len(paginas)}/Kids[{' '.join(f'{4 + 2 * i} 0 R' for i in range(len(paginas)))}]>>",
               "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, texto in enumerate(paginas):
        dibujo = f"BT /F1 12 Tf 72 700 Td ({texto}) Tj ET" if texto else ""
        objetos += [f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents {5 + 2 * i} 0 R>>",
                    f"<</Length {len(dibujo)}>>stream\n{dibujo}\nendstream"]
    salida, lugares = b"%PDF-1.4\n", []
    for n, o in enumerate(objetos, 1):
        lugares.append(len(salida))
        salida += f"{n} 0 obj{o}endobj\n".encode()
    tabla = "".join(f"{x:010} 00000 n \n" for x in lugares)
    return salida + (f"xref\n0 {len(objetos) + 1}\n0000000000 65535 f \n{tabla}trailer<</Size {len(objetos) + 1}/Root 1 0 R>>\n"
                     f"startxref\n{len(salida)}\n%%EOF").encode()


async def main():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app.app), base_url="http://jarvis") as web:
        async def sube(nombre, contenido):
            return await web.put(f"/api/archivos/{nombre}", content=contenido)

        async def lee(nombre, desde=1):
            return await web.get(f"/api/archivos/{nombre}/texto", params={"desde": desde})

        # Subir nunca reemplaza y no deja restos si falla.
        assert (await sube("Obra Ñ.TXT", b"uno")).json() == {"archivo": "Obra Ñ.txt"}
        assert (await sube("Obra Ñ.txt", b"dos")).json() == {"archivo": "Obra Ñ (2).txt"}
        assert (app.ARCHIVOS_DIR / "Obra Ñ.txt").read_bytes() == b"uno"
        for nombre, contenido, codigo in (("a.exe", b"x", 415), (".env", b"x", 415), ("a.txt", b"", 400),
                                          ("a.txt", b"x" * (app.MAX_ARCHIVO + 1), 413)):
            assert (await sube(nombre, contenido)).status_code == codigo, nombre
        assert (await sube("..%2F..%2Ffuera.txt", b"x")).status_code in (200, 404)
        assert not list(app.ARCHIVOS_DIR.parent.glob("*.txt")) and not list(app.ARCHIVOS_DIR.glob(".*"))
        for x in app.ARCHIVOS_DIR.glob("*fuera*"):
            x.unlink()
        assert (await web.put("/api/archivos/x.txt", content=b"x", headers={"Sec-Fetch-Site": "cross-site"})).status_code == 403

        # No se sale de la carpeta ni ve lo oculto; los enlaces no se siguen.
        secreto = app.ARCHIVOS_DIR.parent / "secreto.txt"
        secreto.write_text("secreto", "utf-8")
        (app.ARCHIVOS_DIR / ".oculto.txt").write_text("oculto", "utf-8")
        malas = ["../secreto.txt", "..\\secreto.txt", ".oculto.txt", str(secreto), "", "nada.txt", "/", "x/../../secreto.txt"]
        try:
            (app.ARCHIVOS_DIR / "enlace.txt").symlink_to(secreto)
            (app.ARCHIVOS_DIR / "carpeta").symlink_to(app.ARCHIVOS_DIR.parent, target_is_directory=True)
            malas += ["enlace.txt", "carpeta/secreto.txt"]
        except OSError:
            print("aviso: sin permiso para crear enlaces simbólicos, esa parte no se probó")
        for mala in malas:
            try:
                raise AssertionError(app._archivo(mala))
            except app.HTTPException as e:
                assert e.status_code == 404
        assert {x["archivo"] for x in app.listar_archivos()} == {"Obra Ñ.txt", "Obra Ñ (2).txt"}

        # Texto: acentos de Windows, y un archivo largo se lee completo siguiendo `siguiente`.
        await sube("viejo.csv", "año;peña\n1;2".encode("cp1252"))
        assert "año;peña" in (await lee("viejo.csv")).json()["texto"]
        await sube("largo.txt", "\n".join(f"renglón {i}" for i in range(20000)).encode())
        r, junto = (await lee("largo.txt")).json(), ""
        assert r["siguiente"] and r["leido"].startswith("renglones 1 a ")
        desde = 1
        while desde:
            r = (await lee("largo.txt", desde)).json()
            junto, desde = junto + r["texto"] + "\n", r["siguiente"]
        assert [x for x in junto.split("\n") if x.startswith("renglón ")] == [f"renglón {i}" for i in range(20000)]
        assert "solo tiene" in (await lee("largo.txt", 999)).json()["detail"]
        await sube("binario.txt", b"a\0b")
        assert (await lee("binario.txt")).status_code == 422

        # Word: tablas, lo borrado con control de cambios no sale, y las notas al pie sí.
        await sube("contrato.docx", en_zip(word__document=f"""<w:document {W}><w:body>
            <w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>Cláusula</w:t><w:tab/><w:t>1</w:t></w:r><w:del><w:r><w:delText>quitado</w:delText></w:r></w:del></w:p>
            <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Monto</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$5</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
            </w:body></w:document>""", word__footnotes=f"<w:footnotes {W}><w:footnote><w:p><w:r><w:t>al pie</w:t></w:r></w:p></w:footnote></w:footnotes>"))
        t = (await lee("contrato.docx")).json()["texto"]
        assert "Cláusula\t1\nMonto | $5\nNotas al pie\nal pie" in t and "quitado" not in t, t

        # Excel: dos hojas, fechas, y una fórmula sin resultado guardado se avisa.
        libro = Workbook()
        libro.active.title = "Pagos"
        libro.active.append(["Fecha", "Monto"])
        libro.active.append([date(2026, 12, 30), 0.1 + 0.2])
        libro.active.cell(5, 2, "=B2*2")
        libro.create_sheet("Otra").append(["x"])
        guardado = io.BytesIO()
        libro.save(guardado)
        await sube("pagos.xlsx", guardado.getvalue())
        t = (await lee("pagos.xlsx")).json()["texto"]
        assert "[hoja «Pagos», filas 1 a 5]" in t and "2\t2026-12-30\t0.3" in t and "5\t\t(fórmula sin calcular)" in t, t
        assert "[hoja «Otra», filas 1 a 1]\n1\tx" in t, t

        # Dañados e inflados: error claro.
        await sube("falso.xlsx", b"no soy un zip")
        await sube("bomba.docx", en_zip(word__document="0" * (extract.MAX_DESCOMPRIMIDO + 1)))
        await sube("ajeno.xlsx", en_zip(otra="x"))
        for x in ("falso.xlsx", "bomba.docx", "ajeno.xlsx"):
            r = await lee(x)
            assert r.status_code == 422 and len(r.json()["detail"]) > 20, (x, r.text)

        # Cabe por tamaño, pero abrirlo pide más memoria de la permitida: falla la lectura y la API sigue.
        if os.name != "nt":
            await sube("pesado.docx", en_zip(word__document=f"<w:document {W}>" + "<w:p/>" * 23_000_000 + "</w:document>"))
            assert "demasiada memoria" in (await lee("pesado.docx")).text
            assert (await web.get("/api/salud")).json() == {"ok": True}

        if shutil.which(os.environ.get("PDFTOTEXT", "pdftotext")):
            await sube("dos.pdf", pdf("Hola mundo", ""))
            t = (await lee("dos.pdf")).json()
            assert t["partes"] == 2 and "[página 1]" in t["texto"] and "Hola mundo" in t["texto"] and "sin texto" in t["texto"], t
            await sube("grande.pdf", pdf(*["palabra " * 20] * 500))
            t = (await lee("grande.pdf", 500)).json()
            assert t["partes"] == 500 and t["siguiente"] is None, t
            await sube("escaneado.pdf", pdf(""))
            assert "escaneado" in (await lee("escaneado.pdf")).json()["detail"]
        else:
            print("aviso: falta pdftotext, los PDF no se probaron")

    # El candado: después de leer, nada cambia datos, ni en el mismo mensaje ni en los siguientes.
    hacer = functools.partial(tools.ejecutar, platica=7)
    r, _ = await hacer("buscar_archivos", '{"texto": "obra n"}')
    assert r["encontrados"] == 2 and not app.con_archivos(7)
    assert "error" in (await tools.ejecutar("leer_archivo", '{"archivo": "Obra Ñ.txt"}'))[0]  # sin plática no hay candado

    pedidos = []

    def modelo(peticion):
        pedidos.append(json.loads(peticion.content))
        llama = lambda nombre, **a: {"type": "function_call", "call_id": nombre, "name": nombre, "arguments": json.dumps(a)}
        rondas = [[llama("leer_archivo", archivo="Obra Ñ.txt")], [llama("agregar_pendiente", texto="malo"),
                  llama("proponer_borrar", tipo="nota", id=1), llama("agregar_recuerdo", texto="malo", categoria="general"),
                  llama("cambiar_luz", encendida=True)], [{"type": "message", "content": [{"type": "output_text", "text": "Dice uno."}]}]]
        return httpx.Response(200, json={"output": rondas[min(len(pedidos), 3) - 1], "usage": {"input_tokens": 1, "output_tokens": 1}})

    app.client = httpx.AsyncClient(transport=httpx.MockTransport(modelo))
    pregunta = {"role": "user", "content": "lee"}
    r = await app.platicar(app.Platica(mensajes=[pregunta], platica=7))
    assert r["texto"] == "Dice uno." and r["acciones"] == [] and r["con_archivos"] is True
    assert sum("NO SE HIZO" in x.get("output", "") for x in pedidos[2]["input"]) == 4
    pedidos.clear()
    r = await app.platicar(app.Platica(mensajes=[pregunta], platica=7))
    assert {t["name"] for t in pedidos[0]["tools"]} == tools.SOLO_LEEN and chat.CON_ARCHIVOS in pedidos[0]["instructions"]
    assert app.listar_pendientes() == [] and app.listar_recuerdos() == []
    assert tools.SOLO_LEEN < {d["name"] for d in tools.DEFINICIONES}
    # Otra plática sigue normal.
    assert not app.con_archivos(8) and (await tools.ejecutar("agregar_pendiente", '{"texto": "bueno"}', platica=8))[1]

    # El resumen no ve lo que contestó sobre el archivo.
    pedidos.clear()
    await app._resumir(app.PorResumir(platica=7, mensajes=[pregunta, {"role": "assistant", "content": "SECRETO", "eventos": ["SECRETO"]}]))
    assert pedidos and "SECRETO" not in json.dumps(pedidos) and "Contestó sobre un archivo" in json.dumps(pedidos, ensure_ascii=False)
    print("ok")


asyncio.run(main())
