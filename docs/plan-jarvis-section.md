# Plan: sección JARVIS en la portada

**Estado:** aprobado el 30 dic 2026. Rama `jarvis-section`, un commit por fase.

Un solo lugar para ver y configurar a JARVIS. Es una sección más de la portada, con seis partes.

| Fase | Resultado | Tamaño |
|---|---|---|
| 1 | Sección con Personalidad, Memoria y Uso | Media |
| 2 | Sobre mí: editar el perfil desde la página | Chica |
| 3 | Permisos por tema | Media |
| 4 | Voz: cómo habla JARVIS | Cuando exista la voz |

## Decidido con el dueño

- La personalidad se ajusta por **niveles con nombre**, no con números.
- La tablet tiene los mismos permisos que los demás equipos.
- Al llegar al tope de gasto, JARVIS **avisa** y sigue funcionando.

## Fase 1. Personalidad, Memoria y Uso

**Personalidad.** Los valores van de 0 a 100, pero cada perilla solo tiene 3 o 4 comportamientos distintos (`RANGOS` en `chat.py`). La página muestra esos niveles, con una frase de ejemplo escrita a mano; verla no gasta modelo.

| Perilla | Niveles |
|---|---|
| Sarcasmo | Nada, apenas, ocasional, frecuente |
| Franqueza | Con tacto, clara, sin rodeos |
| Formalidad | Cercana, cortés, de mayordomo |
| Brevedad | Con contexto, breve, lo mínimo |
| Cuestionamiento | Solo lo grave, honesto, exigente |

- Se guarda el valor más alto del nivel, así que no cambia la base de datos. Cambiar una perilla platicando sigue funcionando.
- Modos que mueven las cinco a la vez: Mayordomo (los valores iniciales), Al grano y Crítico.
- A la vista, sin control: no inventa datos del dueño, no ironiza con malas noticias, pide confirmación para borrar y no toma la iniciativa.

**Memoria.** Los recuerdos y resúmenes que hoy abre el botón «Memoria», más un buscador. El botón lleva a esta parte.

**Uso.** Gasto del mes, consultas y tope en pesos. Al 80 % y al 100 % aparece un aviso en la portada y en el panel. El tope inicia vacío: sin él, no avisa.

## Fase 2. Sobre mí

`data/profile.md` se edita por apartados, incluido cómo quiere que JARVIS se dirija a usted. Antes de guardar, la API conserva la versión anterior, y un botón la recupera. Si el archivo cambió mientras se editaba, avisa y no lo reemplaza.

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
