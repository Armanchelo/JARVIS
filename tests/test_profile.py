"""Autoprueba del perfil por apartados: carpeta temporal, sin red.

    python tests/test_profile.py
"""

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
from fastapi import HTTPException

import app
import chat

chat.PERFIL_PATH = Path(tempfile.mkdtemp()) / "profile.md"


def falla(codigo, f, *a):
    try:
        f(*a)
    except HTTPException as e:
        assert e.status_code == codigo, e
    else:
        raise AssertionError(f"debió fallar con {codigo}")


def cambio(texto="", version=None):
    return app.CambioPerfil(version=version or app.ver_perfil()["version"], texto=texto)


assert [a["titulo"] for a in app.ver_perfil()["apartados"]] == list(chat.APARTADOS)  # sin archivo también se puede empezar
falla(404, app.recuperar_perfil, cambio())
chat.crear_perfil()
assert app.ver_perfil()["como_lo_lee"] == ""

# Un archivo escrito a mano: título propio, repetido, comentario y texto suelto. Cambiar uno no toca lo demás.
original = ("# Perfil\n\n<!-- nota mía -->\nTexto suelto.\n\n## Proyectos activos\n\n- Uno\n\n### Detalle\nx\n\n"
            "## Mascotas\n\nUn perro.\n\n## Mascotas\n\nUn gato.\n")
chat.PERFIL_PATH.write_text(original, encoding="utf-8")
p = app.ver_perfil()
assert [a["titulo"] for a in p["apartados"]][:3] == ["Proyectos activos", "Mascotas", "Mascotas"] and len(p["apartados"]) == 7
r = app.cambiar_perfil(2, cambio("Dos gatos.\r\n# Ojo\n## Otro"))
crudo = chat.PERFIL_PATH.read_text(encoding="utf-8")
assert crudo.startswith(original[:original.index("Un gato.")]) and "Dos gatos.\n### Ojo\n### Otro" in crudo
assert len(r["apartados"]) == 7 and r["como_lo_lee"].count("## Mascotas") == 2 and "nota mía" not in r["como_lo_lee"]

# Si cambió mientras tanto, no se pisa.
falla(409, app.cambiar_perfil, 0, cambio("pierde", p["version"]))
falla(409, app.recuperar_perfil, cambio(version=p["version"]))
falla(404, app.cambiar_perfil, 99, cambio("x"))
assert chat.PERFIL_PATH.read_text(encoding="utf-8") == crudo

# Guardar sin cambios no gasta la versión anterior; recuperar regresa el archivo exacto, y repetirlo lo deshace.
app.cambiar_perfil(1, cambio("Un perro."))
app.recuperar_perfil(cambio())
assert chat.PERFIL_PATH.read_text(encoding="utf-8") == original
app.recuperar_perfil(cambio())
assert chat.PERFIL_PATH.read_text(encoding="utf-8") == crudo
print("ok")
