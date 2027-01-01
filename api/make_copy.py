"""Hace una copia con cambios. La API lo corre aparte: `python make_copy.py <original> <destino>`.

Por la entrada recibe `cambios`, `celdas` (Excel) o `contenido` y contesta JSON, igual que extract.py y
con sus mismos límites. El original solo se lee. Si algo no cuadra no escribe nada: ni una copia a medias.
"""

import codecs
import json
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path
from xml.sax.saxutils import escape

from extract import NoSePuede, _celda, abrir_zip, bloques_docx, correr

MAX_COPIA = 25 * 1024 * 1024
MAX_CELDA = 32767  # lo que admite Excel; openpyxl corta lo demás sin avisar
NO_XML = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
PAQUETE = "http://schemas.openxmlformats.org/package/2006"
OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"


def corto(valor) -> str:
    if valor is None or valor == "":
        return "vacío"
    texto = " ".join(str(valor).split()) or "espacios"
    return f"«{texto[:60]}…»" if len(texto) > 60 else f"«{texto}»"


def reemplazar(texto: str, cambios: list[dict], salto: str = "\n") -> tuple[str, list[str]]:
    hechos = []
    for c in cambios:
        buscar, poner = (c[k].replace("\r\n", "\n").replace("\n", salto) for k in ("buscar", "poner"))
        veces = texto.count(buscar)
        if not veces:
            raise NoSePuede(f"No se encontró {corto(buscar)}. Debe ser idéntico al archivo, sin los rótulos entre corchetes.")
        if veces > 1 and not c["todas"]:
            raise NoSePuede(f"{corto(buscar)} aparece {veces} veces. Agregue texto de alrededor para dejar solo una, o use todas.")
        if len(texto) + veces * (len(poner) - len(buscar)) > MAX_COPIA:
            raise NoSePuede("La copia superaría 25 MB.")
        texto = texto.replace(buscar, poner)
        hechos.append(f"{corto(buscar)} → {corto(poner)}" + (f" ({veces} veces)" if veces > 1 else ""))
    return texto, hechos


def nuevo_texto(original: str, pedido: dict, salto: str = "\n") -> tuple[str, list[str]]:
    if pedido["celdas"]:
        raise NoSePuede("`celdas` solo sirve en Excel. En este archivo use `cambios`.")
    if pedido["cambios"]:
        return reemplazar(original, pedido["cambios"], salto)
    texto = pedido["contenido"].replace("\r\n", "\n").replace("\n", salto)
    return texto, [f"texto nuevo: {len(texto.splitlines())} renglones; el original tiene {len(original.splitlines())}"]


def plano(original: Path, destino: Path, pedido: dict) -> dict:
    datos = original.read_bytes()
    # La marca del inicio (BOM) se queda como un carácter más: así vuelve a salir igual.
    if datos.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        tipo = "utf-16-le" if datos.startswith(codecs.BOM_UTF16_LE) else "utf-16-be"
    elif b"\0" in datos:
        raise NoSePuede("No es un archivo de texto.")
    else:
        try:
            datos.decode("utf-8")
            tipo = "utf-8"
        except UnicodeDecodeError:
            tipo = "cp1252"
    try:
        texto = datos.decode(tipo)  # estricto: con «replace» la copia perdería letras
    except UnicodeDecodeError:
        raise NoSePuede("El archivo usa una codificación desconocida y la copia perdería letras.")
    marca = "\ufeff" if texto.startswith("\ufeff") else ""
    nuevo, hechos = nuevo_texto(texto.removeprefix(marca), pedido, "\r\n" if "\r\n" in texto else "\n")
    try:
        destino.write_bytes((marca + nuevo).encode(tipo))
    except UnicodeEncodeError as e:
        raise NoSePuede(f"La codificación de este archivo no admite el carácter {e.object[e.start]!a}.")
    return {"cambios": hechos, "avisos": []}


def docx(original: Path, destino: Path, pedido: dict) -> dict:
    """Un documento nuevo solo con texto: conservar el formato de Word exacto queda fuera."""
    nuevo, hechos = nuevo_texto("\n".join(bloques_docx(original)), pedido)
    parrafos = "".join(
        "<w:p><w:r>" + "<w:tab/>".join(f'<w:t xml:space="preserve">{escape(x)}</w:t>' for x in renglon.split("\t")) + "</w:r></w:p>"
        for renglon in NO_XML.sub("", nuevo).split("\n"))
    partes = {
        "[Content_Types].xml": f'<Types xmlns="{PAQUETE}/content-types"><Default Extension="rels" ContentType="application/vnd.'
                               f'openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="{WORD}"/></Types>',
        "_rels/.rels": f'<Relationships xmlns="{PAQUETE}/relationships"><Relationship Id="rId1" Type="{OFFICE}/officeDocument" '
                       'Target="word/document.xml"/></Relationships>',
        "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                             f"<w:body>{parrafos}</w:body></w:document>"}
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        for nombre, xml in partes.items():
            z.writestr(nombre, f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n{xml}')
    return {"cambios": hechos, "avisos": ["Es un documento nuevo solo con el texto: no conserva formato, tablas ni imágenes."]}


def xlsx(original: Path, destino: Path, pedido: dict) -> dict:
    from openpyxl import load_workbook
    from openpyxl.cell.cell import MergedCell
    from openpyxl.utils.cell import coordinate_to_tuple
    if not pedido["celdas"]:
        raise NoSePuede("En Excel solo se pueden cambiar celdas: use `celdas`.")
    with abrir_zip(original) as z:
        objetos = any(re.match(r"xl/(charts|media|drawings|pivotTables|slicers)/", x) for x in z.namelist())
    try:
        libro = load_workbook(original)
    except (KeyError, ValueError, zipfile.BadZipFile):
        raise NoSePuede("No es un libro de Excel válido.")
    hojas, hechos = {h.title: h for h in libro.worksheets}, []
    for c in pedido["celdas"]:
        hoja, lugar, valor = hojas.get(c["hoja"]), c["celda"].upper(), c["valor"]
        if hoja is None:
            raise NoSePuede(f"No hay una hoja {corto(c['hoja'])}. Hay: {', '.join(hojas)}.")
        if not re.fullmatch(r"[A-Z]{1,3}[1-9]\d{0,6}", lugar) or (t := coordinate_to_tuple(lugar))[0] > 1048576 or t[1] > 16384:
            raise NoSePuede(f"{corto(lugar)} no es una celda. Use la forma B7.")
        celda = hoja[lugar]
        if isinstance(celda, MergedCell):
            raise NoSePuede(f"{lugar} es parte de una celda combinada: cambie la primera de ese grupo.")
        if celda.is_date and isinstance(valor, (int, float)):
            raise NoSePuede(f"{lugar} tiene una fecha, {_celda(celda.value, None)}, y el valor es un número. Revise la columna.")
        if isinstance(valor, str):
            if valor.startswith("="):
                raise NoSePuede("No se pueden escribir fórmulas, solo valores.")
            if len(valor) > MAX_CELDA:
                raise NoSePuede("Ese texto no cabe en una celda.")
            valor = NO_XML.sub("", valor)
            if celda.is_date:
                try:
                    valor = datetime.fromisoformat(valor)
                except ValueError:
                    pass  # quieren texto en vez de una fecha
        antes, celda.value = celda.value, valor
        hechos.append(f"{c['hoja']}, {lugar}: {corto(_celda(antes, None))} → {corto(_celda(valor, None))}")
    formulas = any(x.data_type == "f" for h in hojas.values() for fila in h.iter_rows() for x in fila)
    libro.save(destino)
    return {"cambios": hechos, "avisos":
            ["El original trae gráficas, imágenes u otros objetos que pueden faltar en la copia."] * objetos
            + ["Las fórmulas se recalculan al abrir la copia en Excel; antes se ven sin resultado."] * formulas}


if __name__ == "__main__":
    de, a = Path(sys.argv[1]), Path(sys.argv[2])
    correr(lambda: {".docx": docx, ".xlsx": xlsx}.get(de.suffix.lower(), plano)(de, a, json.load(sys.stdin.buffer)))
