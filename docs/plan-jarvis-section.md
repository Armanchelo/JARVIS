# Plan: sección JARVIS en la portada

**Estado:** aprobado el 30 dic 2026. Rama `jarvis-section`, un commit por fase.

Un solo lugar para ver y configurar a JARVIS. Es una sección más de la portada, con seis partes.

| Fase | Resultado | Tamaño |
|---|---|---|
| 1 (hecha) | Sección con Personalidad, Memoria y Uso | Media |
| 2 (hecha) | Sobre mí: editar el perfil desde la página | Chica |
| 3 | Permisos por tema | Media |
| 4 | Voz: cómo habla JARVIS | Cuando exista la voz |

## Decidido con el dueño

- La personalidad se ajusta por **niveles con nombre**, no con números.
- La tablet tiene los mismos permisos que los demás equipos.
- Al llegar al tope de gasto, JARVIS **avisa** y sigue funcionando.

## Fase 1. Personalidad, Memoria y Uso

Hecha el 30 dic 2026. Los niveles, sus ejemplos y los modos están en `chat.py` (`NIVELES`, `MODOS`); se guarda el valor más alto de cada nivel. La página está en `public/home/jarvis.js`. El botón «Memoria» de la plática lleva a esta sección. El tope avisa en Hoy mientras dure el mes, y en la plática solo al cruzar el 80 y el 100 %. La portada anterior (`/cuarto/`) conserva su vista de memoria.

## Fase 2. Sobre mí

Hecha el 30 dic 2026. Cada `##` de `data/profile.md` es un apartado; cambiar uno deja lo demás intacto, aunque el archivo se haya escrito a mano. La versión anterior queda en `data/profile-previous.md` y un botón las intercambia. Si el archivo cambió mientras se editaba, avisa y no lo reemplaza. JARVIS no puede cambiar el perfil. Prueba: `python tests/test_profile.py`.

## Fase 3. Permisos

Por tema (agenda, notas, libros, casa, archivos, ubicación, notas de campo, memoria, internet): nada, solo leer, o leer y cambiar, según lo que cada uno permita. Inician como hoy.

- Los aplica el servidor: una herramienta sin permiso ni siquiera se le ofrece al modelo.
- El candado de los archivos sigue por encima: tras leer uno, esa plática solo consulta.
- JARVIS no puede cambiar sus propios permisos.

## Fase 4. Voz

Qué voz usa, velocidad, volumen, en qué equipos habla y horas de silencio.

## Cómo se revisa cada fase

- Pantallas de 1920×955, 1280×720 y 390×844.
- Pruebas: cada nivel guarda un valor que da ese mismo comportamiento, y una herramienta sin permiso no se ofrece ni se ejecuta.
- La sección nueva también va en `SECCIONES` (`api/tools.py`), para que JARVIS pueda abrirla.
