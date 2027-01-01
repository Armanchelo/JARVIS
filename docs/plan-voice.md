# Plan: que JARVIS conteste hablando

**Estado:** la fase 2 se hizo primero, el 31 dic 2026, con NeuTTS Mini 1 y una voz inventada con IA que eligió el dueño. Cómo quedó: `CLAUDE.md`, «Hablar». De la fase 1 se hicieron la bocina, el texto limpio, las 300 letras y JARVIS › Voz (velocidad, volumen y horas de silencio, que empiezan apagadas). La voz del navegador y el tono se descartaron. Lo que sigue es el plan original.

JARVIS lee en voz alta sus respuestas. Empieza con la voz que ya trae cada navegador (`speechSynthesis`): no se instala nada, no hay cuenta ni clave y no usa memoria de `jarvis`.

| Fase | Resultado | Tamaño |
|---|---|---|
| 1 | La portada habla en la PC y el iPhone, con su parte JARVIS › Voz | Media |
| 2 | Una sola voz para todos los equipos, incluida la tablet | Cuando haya una voz que guste |

## Decidido con el dueño

- Se empieza con la voz del navegador. En Edge, la preferida es Alonso.
- Las dos voces mexicanas de Piper no gustaron.
- No se usa la voz del actor de doblaje de JARVIS, venga en el archivo que venga. Una voz clonada necesita el permiso de su dueño.
- La voz no agrega costo mensual.

## Por confirmar

| Pregunta | Propuesta |
|---|---|
| ¿Empieza encendida? | No. Se enciende en cada equipo |
| ¿Cuándo habla? | Si está encendida, en todas las respuestas de la plática |
| ¿Cuánto lee? | Las primeras frases, hasta unos 300 caracteres; el resto queda en pantalla |
| ¿Horas de silencio? | De 10 p.m. a 7 a.m., iguales en todos los equipos |

## Fase 1. La voz del navegador

**Ajustes, en JARVIS › Voz**

| Ajuste | Se guarda en | Por qué |
|---|---|---|
| Hablar en este equipo | El equipo | Cada uno decide si suena |
| Voz | El equipo | Cada equipo tiene voces distintas |
| Velocidad, tono y volumen | El equipo | Dependen de la voz y de las bocinas |
| Horas de silencio | `jarvis` (`ajustes`) | Una sola regla para todos |

- La lista solo muestra voces en español: primero las naturales y luego las de México. Un botón «Probar» lee una frase, también en horas de silencio.
- Si la voz elegida ya no está, usa la primera de la lista. Si el equipo no tiene voces en español, lo dice y no ofrece encenderla.
- Las voces que necesitan internet se marcan: el texto que leen se manda al fabricante del navegador (`localService` lo indica).

**Al hablar**

- Lee texto limpio: sin Markdown, direcciones, código, tablas ni la lista de fuentes. Si quedó algo sin leer, termina con «El resto está en pantalla».
- Lee frase por frase, porque algunas voces de Chrome se cortan en textos largos (?).
- Se calla al enviar otro mensaje, al cerrar la plática y con un botón visible mientras habla.
- No habla si la página está oculta, si falla la respuesta ni en horas de silencio.
- Si la voz falla, no estorba: la respuesta ya está escrita.
- En el iPhone, el primer audio debe salir de un toque. Se prepara al tocar «Enviar» (?).
- El volumen puede no funcionar en Safari del iPhone (?). Si es así, ahí no se muestra.

**Archivos**

- `public/assets/speech.js` (nuevo): limpiar y partir el texto, elegir la voz, decidir si toca callar, hablar y callar.
- `public/home/jarvis.js` y `home.js`: la parte Voz, entre Memoria y Uso.
- `public/panel/chat.js`: avisa cuando llega una respuesta. La tablet no cambia en esta fase.
- `api/app.py`: GET y PUT `/api/platica/voz`, solo para las horas de silencio.
- `api/tools.py`: `voz` en `SECCIONES`, para que JARVIS pueda abrirla. Ninguna herramienta cambia estos ajustes.

**Cómo se revisa**

- `tests/speech.mjs`: texto limpio, corte en frases, elección de voz y horas de silencio que cruzan la medianoche. Se agrega a `.github/workflows/tests.yml`.
- `tests/test_tools.py`: guardar las horas de silencio y rechazar las que no son válidas.
- Pantallas de 1920×955, 1280×720, 390×844 y 393×704.
- El dueño, de oído: Edge en la PC, y el iPhone con la pantalla recién abierta y con el interruptor de silencio puesto.

## Fase 2. Una sola voz

`jarvis` genera el audio y cada equipo solo lo reproduce. Los ajustes de la fase 1 se conservan y la voz del navegador queda de respaldo.

- **Candidato:** Pocket TTS. Es local, habla español, no necesita tarjeta gráfica y copia una voz desde un audio corto. Falta oírlo y medir su memoria y su tiempo; `jarvis` tiene unos 2.1 GB libres con Whisper cargado. Esta PC tiene el mismo procesador, así que la velocidad se mide aquí.
- **La voz:** la de un amigo o la del dueño, con consentimiento grabado, o una inventada a partir de una descripción (Qwen3-TTS).
- **La tablet:** su app usa WebView, que no trae `speechSynthesis` (?); con el audio de `jarvis` no lo necesita. No cancela el eco, así que no debe escuchar mientras habla.
- Las grabaciones van en `C:\python\2026\JARVIS\Voice\`, fuera de los repos.

## Fuera de este plan

- Alarmas y recordatorios que suenan: tienen su propio pendiente.
- Que JARVIS hable sin que le pregunten.
