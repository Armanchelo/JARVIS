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
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace

os.environ["FILES_DIR"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import httpx
from openpyxl import Workbook, load_workbook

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


JPG = b"\xff\xd8\xff" + b"foto"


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


async def copias(web, sube, lee):
    """Copias con cambios: el original queda igual y, si algo no cuadra, no queda nada a medias."""
    app.shutil.disk_usage = lambda _: SimpleNamespace(free=2 ** 40)  # el /tmp de jarvis es memoria: 1.7 GB
    async def copia(archivo, **pedido):
        return await web.post("/api/copias", json={"archivo": archivo} | pedido)

    cambia = lambda a, b, **k: {"buscar": a, "poner": b} | k
    celda = lambda c, v, hoja="Pagos": {"hoja": hoja, "celda": c, "valor": v}
    antes = {x.name: x.read_bytes() for x in app.ARCHIVOS_DIR.iterdir() if x.is_file()}
    viejo, utf16 = "año;peña\r\n1;2\r\n1;3\r\n".encode("cp1252"), "\ufeffuno\r\ndos".encode("utf-16-be")
    for nombre, datos in (("windows.csv", viejo), ("utf16.txt", utf16), ("marca.txt", "\ufeffuno".encode())):
        await sube(nombre, datos)
        antes[nombre] = datos

    # Conserva la codificación y los saltos, y dos copias seguidas no chocan.
    r = (await copia("windows.csv", cambios=[cambia("peña\n1;2", "niño\n9;9")])).json()
    assert r["cambios"] == ["«peña 1;2» → «niño 9;9»"], r
    assert (app.COPIAS_DIR / r["copia"]).read_bytes() == "año;niño\r\n9;9\r\n1;3\r\n".encode("cp1252")
    otra = (await copia("windows.csv", cambios=[cambia("1;", "7;", todas=True)])).json()
    assert otra["copia"] != r["copia"] and "(2 veces)" in otra["cambios"][0]
    for nombre, codigo in (("utf16.txt", "utf-16-be"), ("marca.txt", "utf-8")):
        x = (await copia(nombre, cambios=[cambia("uno", "tres")])).json()["copia"]
        assert (app.COPIAS_DIR / x).read_bytes() == antes[nombre].decode(codigo).replace("uno", "tres").encode(codigo), nombre
    x = (await copia("windows.csv", contenido="a\nb")).json()
    assert (app.COPIAS_DIR / x["copia"]).read_bytes() == b"a\r\nb" and "2 renglones; el original tiene 3" in x["cambios"][0]

    # Excel: la celda, la fecha, y lo demás igual.
    libro = Workbook()
    libro.active.title = "Pagos"
    for fila in (["Fecha", "Monto"], [date(2026, 12, 30), 5], [None, "=B2*2"]):
        libro.active.append(fila)
    libro.active.merge_cells("D1:E1")
    salida = io.BytesIO()
    libro.save(salida)
    await sube("libro.xlsx", antes.setdefault("libro.xlsx", salida.getvalue()))
    x = (await copia("libro.xlsx", celdas=[celda("b2", 6.5), celda("A2", "2027-01-15"), celda("C9", None)])).json()
    assert x["cambios"][:2] == ["Pagos, B2: «5» → «6.5»", "Pagos, A2: «2026-12-30» → «2027-01-15»"] and "recalculan" in x["avisos"][0] and len(x["avisos"]) == 1, x
    hoja = load_workbook(app.COPIAS_DIR / x["copia"])["Pagos"]
    assert hoja["B2"].value == 6.5 and hoja["A2"].value == datetime(2027, 1, 15) and hoja["B3"].value == "=B2*2"
    with zipfile.ZipFile(salida, "a") as z:
        z.writestr("xl/media/foto.png", b"x")
    await sube("foto.xlsx", antes.setdefault("foto.xlsx", salida.getvalue()))
    assert "gráficas" in (await copia("foto.xlsx", celdas=[celda("B2", 1)])).json()["avisos"][0]

    # Word: un documento nuevo que se puede volver a leer.
    x = (await copia("contrato.docx", cambios=[cambia("$5", "<8 & 9>\x01")])).json()
    assert "no conserva formato" in x["avisos"][0]
    (app.ARCHIVOS_DIR / "vuelta.docx").write_bytes((app.COPIAS_DIR / x["copia"]).read_bytes())
    assert "Cláusula\t1\nMonto | <8 & 9>\nNotas al pie\nal pie" in (await lee("vuelta.docx")).json()["texto"]
    (app.ARCHIVOS_DIR / "vuelta.docx").unlink()

    # Lo que no cuadra no crea nada, ni deja restos.
    await sube("nota.pdf", antes.setdefault("nota.pdf", b"%PDF"))
    await sube("foto.jpg", antes.setdefault("foto.jpg", JPG))
    hay = sorted(x.name for x in app.COPIAS_DIR.iterdir())
    for archivo, pedido, aviso in (
            ("windows.csv", {"cambios": [cambia("nada", "x")]}, "No se encontró"),
            ("windows.csv", {"cambios": [cambia("peña", "x"), cambia("1;", "x")]}, "aparece 2 veces"),
            ("windows.csv", {"cambios": [cambia("peña", "日")]}, "no admite"),
            ("windows.csv", {"celdas": [celda("B2", 1)]}, "solo sirve en Excel"),
            ("windows.csv", {}, "solo uno"), ("windows.csv", {"cambios": [cambia("1", "2")], "contenido": "x"}, "solo uno"),
            ("libro.xlsx", {"celdas": [celda("B2", 1), celda("B2", "=1+1")]}, "fórmulas"),
            ("libro.xlsx", {"celdas": [celda("B2", 1, "Otra")]}, "Hay: Pagos"),
            ("libro.xlsx", {"celdas": [celda("XFE1", 1)]}, "no es una celda"),
            ("libro.xlsx", {"celdas": [celda("E1", 1)]}, "combinada"),
            ("libro.xlsx", {"celdas": [celda("A2", 1850)]}, "tiene una fecha, 2026-12-30"),
            ("libro.xlsx", {"cambios": [cambia("5", "6")]}, "use `celdas`"),
            ("libro.xlsx", {"contenido": "x"}, "solo se pueden cambiar celdas"),
            ("nota.pdf", {"contenido": "x"}, "PDF"), ("foto.jpg", {"contenido": "x"}, "foto"), ("../secreto.txt", {"contenido": "x"}, "No existe")):
        r = await copia(archivo, **pedido)
        assert r.status_code >= 400 and aviso in r.json()["detail"], (archivo, pedido, r.text)
    assert sorted(x.name for x in app.COPIAS_DIR.iterdir()) == hay and not [x for x in hay if x.startswith(".")]
    assert {x.name: x.read_bytes() for x in app.ARCHIVOS_DIR.iterdir() if x.name in antes} == antes

    app.shutil.disk_usage = lambda _: SimpleNamespace(free=2 ** 30)
    assert (await copia("windows.csv", contenido="x")).status_code == 507
    app.shutil.disk_usage = lambda _: SimpleNamespace(free=2 ** 40)

    # Se baja como archivo, nunca como página, y solo desde Copias.
    await sube("pagina.html", b"<script>1</script>")
    x = (await copia("pagina.html", contenido="<b>ñ</b>")).json()["copia"]
    r = await web.get(f"/api/copias/{x}")
    assert r.text == "<b>ñ</b>" and r.headers["content-type"] == "application/octet-stream"
    assert r.headers["content-disposition"].startswith("attachment") and r.headers["x-content-type-options"] == "nosniff"
    for mala in ("..%2FOriginales%2Fwindows.csv", "..%5COriginales%5Cwindows.csv", "windows.csv", ".oculto"):
        assert (await web.get(f"/api/copias/{mala}")).status_code == 404, mala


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
        assert "[hoja «Pagos», filas 1 a 5]" in t and "2\tA: 2026-12-30\tB: 0.3" in t and "5\tB: (fórmula sin calcular)" in t, t
        assert "[hoja «Otra», filas 1 a 1]\n1\tA: x" in t, t

        await copias(web, sube, lee)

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

        # Fotos: el tipo lo dicen los bytes y no el nombre, y con tope propio.
        r = (await lee("foto.jpg")).json()
        assert r["imagenes"] == ["data:image/jpeg;base64,/9j/Zm90bw=="] and "imagen 1" in r["texto"] and r["siguiente"] is None, r
        await sube("falsa.png", b"<svg onload=1>")
        await sube("enorme.jpg", JPG + b"0" * extract.MAX_FOTO)
        assert "No es una imagen" in (await lee("falsa.png")).text and "10 MB" in (await lee("enorme.jpg")).text

        if shutil.which(os.environ.get("PDFTOTEXT", "pdftotext")):
            await sube("dos.pdf", pdf("Hola mundo", ""))
            t = (await lee("dos.pdf")).json()
            assert t["partes"] == 2 and "[página 1]" in t["texto"] and "Hola mundo" in t["texto"] and "[página 2]" in t["texto"], t
            await sube("grande.pdf", pdf(*["palabra " * 20] * 500))
            t = (await lee("grande.pdf", 500)).json()
            assert t["partes"] == 500 and t["siguiente"] is None, t
            # Escaneado: cinco páginas por lectura, y sigue donde se quedó. Sin pdftoppm lo dice y lee lo demás.
            await sube("escaneado.pdf", pdf("", "", "x" * 60, "", "", "", ""))
            if shutil.which(os.environ.get("PDFTOPPM", "pdftoppm")):
                t = (await lee("escaneado.pdf")).json()
                assert len(t["imagenes"]) == 4 and t["siguiente"] == 6 and "[página 4]\n(se ve en la imagen 3)" in t["texto"], t["texto"]
                assert all(x.startswith("data:image/jpeg;base64,") for x in t["imagenes"])
                t = (await lee("escaneado.pdf", 6)).json()
                assert len(t["imagenes"]) == 2 and t["siguiente"] is None, t["texto"]
            else:
                print("aviso: falta pdftoppm, los escaneos no se probaron")
            antes, os.environ["PDFTOPPM"] = os.environ.get("PDFTOPPM"), "no-existe"
            t = (await lee("escaneado.pdf")).json()
            assert t["imagenes"] == [] and "NO se leyó: falta" in t["texto"] and "x" * 60 in t["texto"], t
            os.environ.pop("PDFTOPPM") if antes is None else os.environ.update(PDFTOPPM=antes)
        else:
            print("aviso: falta pdftotext, los PDF no se probaron")

    # El candado: después de leer, nada cambia datos, ni en el mismo mensaje ni en los siguientes.
    hacer = functools.partial(tools.ejecutar, platica=7)
    r, _ = await hacer("buscar_archivos", '{"texto": "obra n"}')
    assert r["encontrados"] == 2 and not app.con_archivos(7)
    assert "error" in (await tools.ejecutar("leer_archivo", '{"archivo": "Obra Ñ.txt"}'))[0]  # sin plática no hay candado

    # Copiar sí se puede con el candado, y también lo pone; fuera de una plática, no.
    pide = '{"archivo": "Obra Ñ.txt", "cambios": [{"buscar": "uno", "poner": "dos"}]}'
    r, accion = await tools.ejecutar("crear_copia", pide, platica=5)
    assert app.con_archivos(5) and accion["metodo"] == "DESCARGAR" and "«uno» → «dos»" in accion["texto"], r
    assert (await tools.ejecutar("crear_copia", pide, platica=5))[1]
    assert "NO SE HIZO" in (await tools.ejecutar("agregar_pendiente", '{"texto": "malo"}', platica=5))[0]["error"]
    assert "error" in (await tools.ejecutar("crear_copia", pide))[0]
    assert "error" in (await tools.ejecutar("crear_copia", pide[:-9], platica=5))[0]  # respuesta cortada del modelo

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
    assert {t["name"] for t in pedidos[0]["tools"]} == tools.CON_ARCHIVO_LEIDO and chat.CON_ARCHIVOS in pedidos[0]["instructions"]
    assert app.listar_pendientes() == [] and app.listar_recuerdos() == []
    assert tools.CON_ARCHIVO_LEIDO < {d["name"] for d in tools.DEFINICIONES}
    # Otra plática sigue normal.
    assert not app.con_archivos(8) and (await tools.ejecutar("agregar_pendiente", '{"texto": "bueno"}', platica=8))[1]

    # Una foto llega como imagen, no como texto, y pone el mismo candado antes de que el modelo la vea.
    pedidos.clear()

    def ve_foto(peticion):
        pedidos.append(json.loads(peticion.content))
        assert len(pedidos) == 1 or app.con_archivos(9)
        return httpx.Response(200, json={"output": [{"type": "function_call", "call_id": "a", "name": "leer_archivo",
            "arguments": '{"archivo": "foto.jpg"}'}] if len(pedidos) == 1 else [{"type": "message", "content": [{"type": "output_text", "text": "Veo."}]}]})
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(ve_foto))
    assert (await app.platicar(app.Platica(mensajes=[pregunta], platica=9)))["con_archivos"]
    texto, imagen = pedidos[1]["input"][-1]["output"]
    assert imagen == {"type": "input_image", "image_url": "data:image/jpeg;base64,/9j/Zm90bw=="} and "base64" not in texto["text"]
    app.client = httpx.AsyncClient(transport=httpx.MockTransport(modelo))

    # El resumen no ve lo que contestó sobre el archivo.
    pedidos.clear()
    await app._resumir(app.PorResumir(platica=7, mensajes=[pregunta, {"role": "assistant", "content": "SECRETO", "eventos": ["SECRETO"]}]))
    assert pedidos and "SECRETO" not in json.dumps(pedidos) and "Contestó sobre un archivo" in json.dumps(pedidos, ensure_ascii=False)
    print("ok")


asyncio.run(main())
