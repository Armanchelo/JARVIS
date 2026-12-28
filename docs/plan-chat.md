# Plan: capa conversacional

JARVIS platica, opina y (más adelante) recuerda y usa sus propias herramientas. Un solo usuario. Una fase no empieza hasta que el dueño prueba la anterior.

## Principios

1. Solo responde. Nunca escribe primero ni propone plática.
2. Solo afirma cosas del dueño que estén en el perfil o en los hechos guardados.
3. Todo lo que recuerda se puede ver, editar y borrar.
4. Habla de usted. El tono es el del JARVIS de las películas.

## Decisiones

- **Modelo:** Muse Spark 1.3 por API de pago por uso, con `httpx`. Se cambia en `api/.env`.
- **Datos:** la misma SQLite (`data/jarvis.db`). El perfil es texto, `data/profile.md`.
- **Hechos relevantes:** se mandan todos los vigentes; las categorías son para ordenar la vista.
- **Niveles:** A guarda solo y ofrece deshacer (incluye cambios de estado dichos con claridad). B pregunta (sensible, terceros, ambiguo o borrar). C no guarda (desahogos). «Recuerda que…» manda sobre la regla.
- **Pláticas:** no se guardan completas. Un resumen de 2 o 3 líneas por plática; entran los últimos 5 y caducan a los 30 días. Borrar un hecho borra el resumen de la plática de donde salió.
- **Internet:** solo busca si el dueño lo pide en ese mensaje (globo o «busca en internet…»). El servidor no le da la herramienta en los demás. Siempre muestra las fuentes.
- **MCP:** todavía no. Se adopta cuando haya un segundo cliente.
- **RPP:** el inicio de sesión queda fuera del chat.

## Fases

1. **Inspección.** Hecha.
2. **Chat, perfil y personalidad.** Hecha. Barra en el cuarto, `api/chat.py`, perillas fijas, formato, búsqueda en internet y registro de costo.
3. **Herramientas existentes.** Hecha. `api/tools.py`: consulta, crea y edita directo con «Deshacer»; borrar y cambiar la ciudad esperan un botón. En los mensajes con búsqueda en internet no recibe estas herramientas. Las notas de campo son de solo lectura.
4. **Hechos y resúmenes.** Hecha. Tablas `recuerdos` y `resumenes`; botón «Memoria» para ver y borrar. El resumen se hace al empezar otra plática u ocultar la página (mínimo dos turnos). Con búsqueda en internet la memoria no se envía. Olvidar un recuerdo borra los resúmenes desde que se guardó, y las pláticas abiertas ya no se resumen. Respaldo diario en `data/respaldos/` (7).
5. **Vista de memoria completa.** Hecha. En «Memoria», cada recuerdo se edita u olvida en un cuadro; perillas y perfil son de solo lectura (`/api/platica/personalidad`).
6. **Ajuste de perillas por plática** y pulido de tono. En prueba. `cambiar_perilla` con «Deshacer»; sin número, pasa al nivel siguiente. Se guardan en `ajustes`; `PERILLAS` son los valores iniciales.
