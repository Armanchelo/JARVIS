"""Saca el texto de un archivo. La API lo corre aparte: `python extract.py <archivo> <desde>`.

Contesta JSON. Divide todo en partes numeradas y siempre dice cuántas hay, para que nadie crea haber
leído el archivo completo. Va en otro proceso porque un archivo mal hecho puede gastar mucha memoria
o no terminar: así solo se pierde la lectura y no la API. Nunca ejecuta macros ni recalcula fórmulas.
"""

import json
import os
import subprocess
import sys
import zipfile
from datetime import datetime, time
from itertools import zip_longest
from pathlib import Path
from xml.etree import ElementTree

MEMORIA = 200 * 1024 * 1024  # la API tiene 300 MB en total y ella usa unos 60
MAX_DESCOMPRIMIDO = 150 * 1024 * 1024
POR_PARTE = 6000  # caracteres
POR_LECTURA = 30000
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
ALTERNATIVO = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"  # repite el mismo texto


class NoSePuede(Exception):
    """El texto ya es apto para mostrarse."""


def trozos(texto: str, largo: int = POR_PARTE):
    for i in range(0, len(texto) or 1, largo):
        yield texto[i:i + largo]


def por_renglones(renglones, nombre: str):
    """Junta renglones (numero, texto) hasta llenar cada parte."""
    junto, desde, ultimo, largo = [], None, None, 0
    for numero, texto in renglones:
        for trozo in trozos(texto):
            if junto and largo + len(trozo) > POR_PARTE:
                yield f"{nombre} {desde} a {ultimo}", "\n".join(junto)
                junto, desde, largo = [], None, 0
            desde, ultimo = desde or numero, numero
            junto.append(trozo)
            largo += len(trozo) + 1
    if junto:
        yield f"{nombre} {desde} a {ultimo}", "\n".join(junto)


# ------------------------------------------------------------------------ PDF

def pdf(ruta: Path):
    try:
        r = subprocess.run([os.environ.get("PDFTOTEXT", "pdftotext"), "-layout", "-enc", "UTF-8", str(ruta), "-"],
                           capture_output=True, stdin=subprocess.DEVNULL, timeout=45)  # menos que la espera de la API: así no queda suelto
    except subprocess.TimeoutExpired:
        raise NoSePuede("El PDF tardó demasiado en leerse.")
    except FileNotFoundError:
        raise NoSePuede("Falta el programa pdftotext en este equipo.")
    if r.returncode:
        if b"password" in r.stderr.lower():
            raise NoSePuede("El PDF tiene contraseña.")
        raise NoSePuede("No se pudo leer el PDF: está dañado o es demasiado grande.")
    paginas = r.stdout.decode("utf-8", "replace").replace("\r\n", "\n").split("\f")
    if not paginas[-1].strip():
        paginas.pop()  # cada página termina con un salto
    if not any(p.strip() for p in paginas):
        raise NoSePuede("El PDF no trae texto: está escaneado o son imágenes. Todavía no se pueden leer.")
    for n, pagina in enumerate(paginas, 1):
        partes = list(trozos(pagina.strip("\n") if pagina.strip() else "(sin texto: puede ser una imagen, y no se leyó)"))
        for i, trozo in enumerate(partes, 1):
            yield f"página {n}" + (f", trozo {i} de {len(partes)}" if len(partes) > 1 else ""), trozo


# --------------------------------------------------------------- Word y Excel

def abrir_zip(ruta: Path) -> zipfile.ZipFile:
    try:
        z = zipfile.ZipFile(ruta)
    except zipfile.BadZipFile:
        raise NoSePuede("El archivo está dañado, tiene contraseña o no es del tipo que dice su nombre.")
    if sum(x.file_size for x in z.infolist()) > MAX_DESCOMPRIMIDO:
        raise NoSePuede("El archivo es demasiado grande una vez descomprimido.")
    return z


def _texto_word(nodo) -> str:
    """Texto de un párrafo o celda. Lo borrado con control de cambios va en w:delText y no entra."""
    if nodo.tag == ALTERNATIVO:
        return ""
    if nodo.tag == W + "t":
        return nodo.text or ""
    if nodo.tag in (W + "tab", W + "br", W + "cr"):
        return "\t" if nodo.tag == W + "tab" else "\n"
    if nodo.tag == W + "pPr":  # ahí w:tab es la posición de un tabulador, no un tabulador escrito
        return ""
    return "".join(_texto_word(x) for x in nodo) + ("\n" if nodo.tag == W + "p" else "")


def _bloques_word(nodo):
    for x in nodo:
        if x.tag == W + "tbl":
            for fila in x.iter(W + "tr"):
                yield " | ".join(" ".join(_texto_word(c).split()) for c in fila.findall(W + "tc"))
        elif x.tag == W + "p":
            yield _texto_word(x).rstrip("\n")
        elif x.tag not in (W + "sectPr",):  # controles de contenido y demás envolturas
            yield from _bloques_word(x)


def bloques_docx(ruta: Path) -> list[str]:
    with abrir_zip(ruta) as z:
        nombres = z.namelist()
        if "word/document.xml" not in nombres:
            raise NoSePuede("No es un documento de Word válido.")
        bloques = []
        for parte, titulo in (("document", ""), ("footnotes", "Notas al pie"), ("endnotes", "Notas al final")):
            if f"word/{parte}.xml" in nombres:
                raiz = ElementTree.fromstring(z.read(f"word/{parte}.xml"))
                suyos = [b for b in _bloques_word(raiz) if b.strip()]
                bloques += ([titulo] if titulo and suyos else []) + suyos
    if not bloques:
        raise NoSePuede("El documento no trae texto; puede tener solo imágenes.")
    return bloques


def docx(ruta: Path):
    yield from por_renglones(enumerate(bloques_docx(ruta), 1), "párrafos")


def _celda(valor, formula) -> str:
    if valor is None:
        return "(fórmula sin calcular)" if isinstance(formula, str) and formula.startswith("=") else ""
    if isinstance(valor, datetime) and valor.time() == time():
        valor = valor.date()
    if isinstance(valor, float):
        return f"{valor:.15g}"
    return " ".join(str(valor).split())


def xlsx(ruta: Path):
    from openpyxl import load_workbook
    from openpyxl.utils import get_column_letter
    abrir_zip(ruta).close()
    try:
        valores, formulas = (load_workbook(ruta, read_only=True, data_only=d) for d in (True, False))
    except (KeyError, ValueError, zipfile.BadZipFile):
        raise NoSePuede("No es un libro de Excel válido.")
    vacio = True
    for hoja, otra in zip(valores.worksheets, formulas.worksheets):
        for h in (hoja, otra):
            h.reset_dimensions()  # algunos programas guardan mal el tamaño y se perderían filas

        def renglones():
            for n, (v, f) in enumerate(zip_longest(hoja.iter_rows(values_only=True), otra.iter_rows(values_only=True),
                                                   fillvalue=()), 1):
                fila = [_celda(*x) for x in zip_longest(v, f)]
                if any(fila):  # con su letra: contando tabuladores, el modelo se equivoca de columna
                    yield n, f"{n}\t" + "\t".join(f"{get_column_letter(k)}: {x}" for k, x in enumerate(fila, 1) if x)
        oculta = "" if hoja.sheet_state == "visible" else " (oculta)"
        for rotulo, texto in por_renglones(renglones(), f"hoja «{hoja.title}»{oculta}, filas"):
            vacio = False
            yield rotulo, texto
    if vacio:
        raise NoSePuede("El libro no trae datos.")


# ---------------------------------------------------------------------- Texto

def plano(ruta: Path):
    datos = ruta.read_bytes()
    if datos.startswith((b"\xff\xfe", b"\xfe\xff")):
        texto = datos.decode("utf-16", "replace")
    elif b"\0" in datos:
        raise NoSePuede("No es un archivo de texto.")
    else:
        try:
            texto = datos.decode("utf-8-sig")
        except UnicodeDecodeError:
            texto = datos.decode("cp1252", "replace")  # lo normal en archivos viejos de Windows
    if not texto.strip():
        raise NoSePuede("El archivo está vacío.")
    yield from por_renglones(enumerate(texto.splitlines(), 1), "renglones")


LECTORES = {".pdf": pdf, ".docx": docx, ".xlsx": xlsx} | dict.fromkeys(
    ".txt .md .csv .tsv .log .json .geojson .xml .kml .gpx .html .css .js .mjs .ts .py .sql .sh .bat .ps1 .c .cpp .h "
    ".hpp .ino .java .cs .ini .toml .yaml .yml".split(), plano)


# shortcut: cada lectura vuelve a recorrer el archivo; si los libros enormes (60 mil filas o más) tardan, guardar las partes.
def leer(ruta: Path, desde: int = 1) -> dict:
    """Desde la parte `desde`, todas las que quepan. `siguiente` es null si ya no falta nada."""
    texto, largo, leidas, total = [], 0, [], 0
    lleno = False
    for total, (rotulo, trozo) in enumerate(LECTORES[ruta.suffix.lower()](ruta), 1):
        if total < desde or lleno:
            continue
        if texto and largo + len(trozo) > POR_LECTURA:
            lleno = True
            continue
        texto.append(f"[{rotulo}]\n{trozo}")
        largo += len(trozo)
        leidas.append(rotulo)
    if not leidas:
        raise NoSePuede(f"El archivo solo tiene {total} partes.")
    ultima = desde + len(leidas) - 1
    return {"partes": total, "desde": desde, "hasta": ultima, "siguiente": ultima + 1 if ultima < total else None,
            "leido": leidas[0] if len(leidas) == 1 else f"{leidas[0]} — {leidas[-1]}", "texto": "\n\n".join(texto)}


def correr(trabajo) -> None:
    """Hace el trabajo con la memoria limitada y escribe su resultado, o el error, en JSON."""
    try:
        import resource  # solo en Linux; pdftotext hereda el límite
        resource.setrlimit(resource.RLIMIT_DATA, (MEMORIA, MEMORIA))  # no RLIMIT_AS: ese cuenta también los idiomas del sistema, 220 MB que no se usan
        Path("/proc/self/oom_score_adj").write_text("1000")  # si falta memoria, que caiga este y no la API
    except (ImportError, OSError):
        pass
    try:
        salida = trabajo()
    except NoSePuede as e:
        salida = {"error": str(e)}
    except MemoryError:
        salida = {"error": "El archivo pide demasiada memoria para este equipo."}
    except Exception as e:  # un archivo dañado puede fallar de mil formas
        print(f"{type(e).__name__}: {e}", file=sys.stderr)
        salida = {"error": "El archivo pide demasiada memoria para este equipo." if "out of memory" in str(e)  # así lo dice el lector de XML
                  else "No se pudo leer: el archivo está dañado o no es del tipo que dice su nombre."}
    sys.stdout.buffer.write(json.dumps(salida, ensure_ascii=False).encode())


if __name__ == "__main__":
    correr(lambda: leer(Path(sys.argv[1]), int(sys.argv[2])))
