# JARVIS — servidor local 24/7

JARVIS es esta laptop convertida en servidor personal. Aloja herramientas web hechas en HTML/JS y un backend en Python para las herramientas que necesitan hacer peticiones a servicios externos. Solo se accede a ella desde los dispositivos del dueño, a través de Tailscale. Nada se expone a internet.

> **¿Estás en otra computadora y no en la laptop `jarvis`?** Sigue `DEVELOPMENT.md`: ahí se explica cómo correr JARVIS para desarrollo sin tocar la configuración del servidor. Incluye Windows nativo, sin WSL y sin `sudo`. En una computadora de desarrollo no cambies la energía ni otras configuraciones del sistema operativo.

El dueño habla español: responde en español. No tiene contraseña de sudo disponible para Claude: los comandos que requieran `sudo` se le entregan listos para copiar y él los corre.

JARVIS es el enlace con el mundo: internet, datos guardados, chat y casa. SHParro es el motor de trabajo (cálculos, mapas y dibujo) y Mary acompaña en campo; los dos se apoyan en JARVIS. Un cálculo técnico nuevo va en SHParro, no aquí.

## Arquitectura

```
dispositivo del dueño ──Tailscale (HTTPS)──► tailscale serve :443
                                               └─► Caddy 127.0.0.1:8080   (jarvis-web)
                                                     ├─ /api/*  → FastAPI 127.0.0.1:8000   (jarvis-api)
                                                     └─ /*      → public/  (archivos estáticos)
```

- **Caddy y la API escuchan solo en `127.0.0.1`.** La única entrada desde fuera es `tailscale serve`, que da HTTPS con el certificado de Tailscale. No cambies `bind` ni abras puertos en firewalld o en el módem sin que el dueño lo pida.
- Ambos corren como **servicios systemd de usuario** (no del sistema), con *linger* activado: arrancan con el equipo aunque nadie inicie sesión. Así no hay problemas de permisos ni de SELinux con `~/`.
- Las herramientas que llaman a APIs externas lo hacen vía `/api/...`. Así se evita CORS y las claves no llegan al navegador.

## Direcciones

- Portada: https://jarvis.taile903b4.ts.net/
- SHParro: https://jarvis.taile903b4.ts.net/shparro/
- Solo accesibles desde dispositivos de la tailnet del dueño (la laptop `jarvis` y su `iphone-13`).
- `tailscale serve --bg 8080` ya está configurado y persiste tras reinicios. El usuario es operador de Tailscale, así que `tailscale serve ...` no necesita sudo.

## Proyectos servidos

Los proyectos **no se copian dentro de JARVIS**: se quedan en su carpeta (cada uno con su git) y el `Caddyfile` los publica bajo una ruta con `handle_path`, ocultando archivos internos. Requisito: el proyecto debe usar enlaces relativos.

| Ruta | Carpeta | Notas |
|---|---|---|
| `/shparro/` | `~/Projects/SHParro` | Se ocultan `.git`, `docs/`, `development.txt`, `README.md` y `CLAUDE.md`. SHParro detecta la API (`/api/salud`) y la usa para lo que INEGI bloquea por CORS (`/api/inegi/...`) y para guardar sus Notas de campo (`/api/campo/...`). Abierto por separado, funciona sin la API. |

Para agregar otro proyecto: copiar el bloque `/shparro/` del `Caddyfile`, `systemctl --user reload jarvis-web`, y añadirlo a `public/projects.json`. SHParro no va en ese archivo: el monitor izquierdo lo lee de `/shparro/tools.json`.

## La portada

`public/index.html` + `public/home/`: a la izquierda, el círculo graduado de una estación total; al girarlo cambia la sección. Si la sección tiene partes, le sale un segundo círculo. Cada una tiene su objeto en puntos (WebGL). La URL es `#seccion/parte` (p. ej. `#casa/cuarto`); `#platica` abre la plática. Las direcciones viejas (`#/pizarron`) siguen sirviendo. Secciones: Hoy, Agenda, Notas, SHParro (lee `/shparro/tools.json`), Servidor, Libros y Casa.

- **Acomodo:** en pantalla ancha el texto va centrado a lo alto y el objeto a su derecha, a la altura del índice. Hoy es la página principal: sin objeto (`vistaDe: 'nada'`), en dos columnas, y debe caber sin desplazarse a 1920x955. Casa pone título, maqueta y aparatos sobre el eje de la barra de plática (`eje()`).
- **Agregar una sección o parte:** una entrada en `SECCIONES` (`home.js`): `usa` (rutas de la API; sin ellas no se pinta), `extra` (rutas que pueden faltar), `hoja()` (lo que se lee), `forma` (nombre en `FORMAS`, `cloud.js`) y, si tiene partes, `sub()`. Agrégala también en `SECCIONES` de `api/tools.py`, para que el chat pueda llevar a ella.
- **Agregar, cambiar y borrar** pasa siempre por `editar()` (`editor.js`); los campos de cada cosa están en `EDITA`.
- **Casa:** áreas, muebles y aparatos son listas al inicio de `house.js`. El plano es de ejemplo hasta tener el real.
- **Plática:** es la del panel (`panel/chat.js`) con otros textos. Vive en la página; al cerrarla con «Nueva plática» o salir queda el resumen.
- **Archivos en la plática:** el clip es `crearAdjunto()` (`assets/chat.js`), en la portada y el cuarto; en el panel no, porque la app de la tablet no abre el selector. **Candado:** al leer un archivo, el servidor anota la plática en `platicas_con_archivos` y desde entonces solo permite las herramientas de `SOLO_LEEN` (`tools.py`), los enlaces a otros sitios se ven como texto y el resumen no recibe lo contestado. Una herramienta nueva que cambie datos queda bloqueada sola; una de consulta hay que agregarla a esa lista.
- **Gráficas** (`gauges.js`): una sola serie por gráfica, siempre cian `#4dbdff` sobre `#050a10`. Dos medidas van en dos gráficas, porque ningún par de colores pasó la prueba de daltonismo. Ámbar `#ffbe5c` se reserva para 80 % o más, vencido, detenido y luz encendida.
- **Tamaños:** se revisa en 1920×955, 1280×720 y 390×844. En el teléfono (`body.movil`) los círculos salen desde abajo.
- El objeto y el fondo se dibujan sin parar; con «reducir movimiento» casi se detienen. Sin WebGL todo lo demás funciona.

## El cuarto (`/cuarto/`)

Fue la primera portada y se conserva. `public/cuarto/index.html` es una foto del cuarto del dueño con objetos interactivos. Es una sola página (sin recargas); cada objeto abre una "vista" con zoom hacia él. La URL usa hash (`#/pizarron`, `#/servidor`, `#/herramientas`, `#/libros`, `#/platica`), así que el botón atrás funciona y se puede entrar directo a una vista.

| Objeto en la foto | Vista | Qué muestra |
|---|---|---|
| Pizarrón | `#/pizarron` | Pendientes, recordatorios con fecha, notas (papelitos con imán) e "Hoy": clima, dólar y sismos. En la foto se ven los pendientes escritos con plumón. |
| Laptop | `#/servidor` | Estado del equipo (RAM, swap/zram, CPU y temperatura, disco, batería, Wi-Fi, servicios). Se actualiza cada 5 s. En la foto, la pantalla muestra barras en vivo. |
| Los dos monitores | abre `/shparro/` | Un solo objeto. Al tocarlos, zoom y luego abren SHParro directamente (su `destino` en `zones.js` es `/shparro/`, no una vista). En la foto, el monitor izquierdo muestra un widget con hora, fecha y clima, y el derecho los iconos de las herramientas (lee `/shparro/tools.json`; `icon` es un nombre del sprite `/shparro/assets/icons.svg`). La vista `#/herramientas` (con los dos monitores y la lista de páginas, incluido `public/projects.json`) sigue en el código pero ya no se abre desde el cuarto. |
| Libros (repisa) | `#/libros` | Librero por estado: leyendo, por leer, leídos, abandonados. |
| Barra «Platicar con JARVIS» (abajo al centro, no es un objeto de la foto) | `#/platica` | Plática con JARVIS. Al tocarla o escribir se despliega el panel sobre ella. Las respuestas llevan formato (`assets/markdown.js`). |
| Apagador | — | Prende/apaga la luz LED del escritorio en la foto (efecto visual) y guarda el estado en `/api/luz`. |

**Detalles de implementación:**
- Hay **dos fotos**, una por orientación: `assets/room-h-4k.webp` (horizontal, original 5504×3072) y `assets/room-v-4k.webp` (vertical, original 3600×6400), más una versión diminuta desenfocada de cada una para el fondo. La página elige la foto según `innerWidth / innerHeight`.
- **Las zonas interactivas se definen en `public/zones.js`** (lo edita el dueño): `id`, `nombre`, `destino` (`#/vista`, `'luz'` o cualquier URL; con URL hace zoom y navega, `nuevaPestana` opcional) y límites `horizontal`/`vertical` en píxeles de la foto original. Una zona sin límites para una foto no aparece en ella. `jarvis.js` genera los `<a class="zona">` dentro de `svg#zonas`. Abrir `/cuarto/` con **`?medir`** carga `assets/measure.js`, un editor de límites: se elige una zona existente (o "Nueva"), se arrastran/agregan/borran puntos con zoom (rueda o pellizco) y "Copiar" da la línea `horizontal: '...'` / `vertical: '...'` para pegar en `zones.js`. Las instrucciones para el dueño están en el encabezado de `zones.js`; si cambias el editor, actualízalas.
- El resto de la geometría vive en `ESCENAS` (en `jarvis.js`), **en píxeles de la foto original**: `superficies` (las 4 esquinas, en orden sup-izq, sup-der, inf-der, inf-izq, del pizarrón, la pantalla de la laptop y el monitor derecho) y `luz` (tira LED, área iluminada y `pantallas` que la sombra no debe oscurecer). Si se cambia una foto, hay que volver a medir todo eso y las zonas; se midió con recortes de la foto con cuadrícula de coordenadas.
- La escena tiene tres capas con el mismo encuadre: `svg#foto` (foto y luz), `.capas` (vistas previas en HTML) y `svg#zonas` (polígonos con brillo). `maquetar()` calcula un `viewBox` que llena la pantalla (cover) sin recortar ninguna zona.
- **Vistas previas en perspectiva:** cada `.capa` tiene un tamaño de diseño fijo (pizarrón 600×900, pantallas 1600×900) y `matrizPerspectiva()` le aplica una homografía (`matrix3d`) para que sus esquinas caigan exactamente sobre la superficie de la foto. El pizarrón usa `mix-blend-mode: multiply` para parecer tinta; el monitor derecho continúa el wallpaper del izquierdo con los iconos de las herramientas.
- **Ambiente y paralaje:** un velo de color (`#ambiente`) ajusta la foto a la hora real (día, hora dorada, noche) con el amanecer y atardecer de `/api/info`; `?ambiente=dia|dorada|noche` fuerza una fase. Todas las capas van dentro de `#plano`, que se inclina con el mouse o el giroscopio (en iOS tras tocar "Mover con el teléfono"); el paralaje se pausa antes de cada zoom. Detalles en `CUSTOMIZING.md`.
- Las zonas brillan con la luz cálida del LED (`--led`) en hover/foco; en pantallas táctiles tienen un contorno tenue permanente. Al cargar, cada objeto se ilumina una vez.
- La "luz apagada" es una sombra radial en el SVG con una máscara que deja fuera las pantallas (emiten su propia luz). No hay foto con la luz apagada.
- Diseño: cada vista imita su objeto (pizarra blanca con marco, pantalla de laptop, monitores con el wallpaper morado/rosa del dueño, librero con lomos). Fuentes locales en `public/assets/fonts/`: Atkinson Hyperlegible Next (todo) y Kalam (letra de plumón).
- Sin frameworks ni build: HTML, CSS y un módulo JS.
- Pendiente acordado: en las fotos siguen los objetos que el dueño quería quitar (la taza y cosas sobre la repisa al final del escritorio, y el cubo de abajo). Decidió dejarlos por ahora; si manda fotos editadas, basta con reemplazar los `.webp` (mismo encuadre) o volver a medir si cambia.

## Datos

Todo lo personal se guarda en la laptop, en `data/jarvis.db` (SQLite, fuera de git; tablas `pendientes`, `notas`, `recordatorios`, `libros`, `ajustes`, `platica_uso`, `recuerdos`, `resumenes` y, para las Notas de campo de SHParro, `campo_proyectos`, `campo_notas`, `campo_imagenes`). Las fotos de campo son archivos en `data/campo/`. Así se ve igual desde la laptop y el iPhone. **Respalda `data/` completo** (base de datos y fotos) si se va a reinstalar algo. La API copia la base una vez al día en `data/respaldos/` (últimas 7, mismo disco, sin fotos). Para restaurar: detener la API, copiar el respaldo sobre `data/jarvis.db` y arrancarla.

Endpoints principales (`api/app.py`, documentación en `/api/docs`):

| Ruta | Uso |
|---|---|
| `/api/pendientes`, `/api/notas`, `/api/recordatorios`, `/api/libros` | CRUD (GET, POST y PATCH/PUT/DELETE por id). |
| `/api/sistema` | Estado del equipo donde corre la API (`equipo` es su nombre), leído de `/proc` y `/sys` (hwmon `k10temp`/`nvme`, `BAT0`, `ideapad_acpi`, `iw`). En Windows lo lee `api/windows_status.py`, sin temperaturas ni salud de la batería (`null`), y `cpu.uso` en vez de la carga. |
| `/api/info` | Clima (Open-Meteo, con amanecer y atardecer), dólar (Frankfurter) y sismos de México (USGS), con caché de 10–60 min. Ninguno necesita clave. |
| `/api/campo/proyectos`, `/api/campo/proyectos/{id}/notas`, `/api/campo/notas/{id}` | Notas de campo de SHParro. Los ids los genera el navegador, así una nota hecha sin señal conserva su id al subirse. PUT crea o actualiza. Una nota solo se guarda si sus fotos ya se subieron (si no, 409). |
| `/api/campo/imagenes/{id}` | PUT con la foto como cuerpo crudo (`Content-Type: image/...`, máx. 25 MB); GET la devuelve. Borrar una nota o proyecto borra sus fotos. |
| `/api/campo/imagenes/{id}/miniatura` | PUT (JPEG, máx. 300 KB) y GET de la miniatura, en `data/campo/<id>.mini`. La genera el navegador al subir la foto, o la primera vez que ve una sin miniatura (404). La original no se toca. |
| `/api/inegi/tranitrf/descarga`, `/api/inegi/cem/cartas`, `/api/inegi/cem/lidar`, `/api/inegi/mdm61/capacidades`, `/api/inegi/rgna/estacion/{codigo}` | Proxy de INEGI para lo que no permite CORS: ZIP de TRANITRF, catálogo de MDE por carta, descarga en stream del `_b.zip` LiDAR (BIL) para el visor de relieve de SHParro (arma la URL desde el catálogo, valida host/ruta/sufijo anti-SSRF, tope 60 MB), GetCapabilities del Mapa Digital v6.1 (caché 6 h, también en el navegador) y, para las estaciones RGNA de ArMAPS, la ventana de días RINEX del portal (pide cookie de sesión) y sus avisos (caché 1 h). Cada ruta llama a una URL fija y valida sus parámetros. |
| `/api/inegi/rgna/horas/{codigo}` | Horas UTC con RINEX publicado hoy y ayer (caché 10 min). Es lo que prueba que una estación publica: las fechas de `/estacion/` son solo el calendario del portal, igual para todas. `activa: false` si INEGI no la lista. |
| `/api/inegi/lugar?lat=&lon=` | Municipio, localidad, uso de suelo (serie VII) y los 5 bancos de nivel útiles más cercanos, para Mary. Cada parte falla por separado: `null` es que la fuente no respondió; vacío, que no hay. Sin caché. |
| `/api/inegi/cem/relieve` | GeoTIFF del relieve nacional (WCS del CEM). INEGI sí permite CORS, pero lo manda sin comprimir: aquí se comprime con gzip (unas 10 veces menos) y el navegador lo guarda 7 días. Caddy no comprime `image/tiff`, por eso lo hace la API. |
| `/api/ajustes/ubicacion` | GET: ubicación del servidor (nombre, lat, lon). PUT `{ciudad}`: cambia la ciudad del clima (geocodificación de Open-Meteo). Por defecto Ciudad de México. |
| `/api/espacio/elementos`, `/api/espacio/avisos`, `/api/espacio/clima` | Para "Cielo GNSS" de SHParro: elementos GP de GPS, GLONASS, Galileo y BeiDou (CelesTrak, copia de 6 h en `data/gnss_elements.json`, que sobrevive a los reinicios; tras un rechazo espera 2 h y tras una falla de red 5 min, porque CelesTrak bloquea la IP si se insiste); estado de GPS y NANU leídos del Operational Advisory de NAVCEN (caché 1 h); clima espacial de NOAA SWPC con un indicador de riesgo para RTK (caché 10 min). Sin red se sirve la última copia. |
| `/api/espacio/tierra/base`, `/api/espacio/tierra/diaria?fecha=AAAA-MM-DD` | Imágenes de la Tierra de NASA GIBS para el globo de "Cielo GNSS". GIBS prohíbe guardarlas; aquí se guardan en memoria (solo la última diaria) y en el navegador (la base 1 año, la diaria 2 días). |
| `/api/rpp/login`, `/api/rpp/inmueble`, `/api/rpp/agregado`, `/api/rpp/inscripcion`, `/api/rpp/logout` | Visor de escrituras del RPP de Chihuahua de SHParro. Un predio a la vez: login (el usuario escribe sus credenciales; no se guardan), inmueble por folio real, y PDF del agregado y de la inscripción. La sesión del RPP vive en memoria. Base configurable con `RPP_BASE` (el RPP migró a `/pruebas/`). Imita `RPP Downloader.py`; no replica el barrido de `main.py`. |
| `/api/platica`, `/api/platica/uso` | POST `{mensajes, buscar}`: contesta con el modelo de lenguaje (Muse Spark, API de Meta). El navegador guarda la plática; el servidor arma el prompt y solo anota tokens, peticiones, herramientas y búsquedas (`platica_uso`). Solo con `buscar: true` el modelo recibe la búsqueda web de Meta (y entonces ninguna herramienta de JARVIS). `posicion` es la ubicación del navegador: el modelo solo la recibe si usa `mi_ubicacion`; la respuesta trae `fuentes`. `acciones` trae lo que hizo o propone, con la petición que ejecuta su botón; con método `IR` es una sección de la portada, que ahí se abre sola y en el cuarto y el panel con el botón. GET `uso`: del mes, gasto calculado (dólares y pesos), tokens, peticiones y usos de herramientas (incluye búsquedas). Es lo que gastó esta instalación, no la cuenta: Meta no da su página de uso por API. |
| `/api/recuerdos`, `/api/platica/resumenes`, `/api/platica/resumen` | Memoria de la plática. Recuerdos: CRUD (PUT); los caducados se conservan pero no llegan al modelo. Borrar uno borra también los resúmenes desde que se guardó. POST `resumen` `{platica, mensajes}` resume en segundo plano; GET `resumenes` da los últimos 5 de 30 días y DELETE por id. |
| `/api/perfil`, `/api/perfil/apartados/{n}`, `/api/perfil/recuperar` | El perfil por apartados (los `##` de `data/profile.md`). PUT `{version, texto}` cambia uno y deja lo demás intacto; 409 si el archivo cambió mientras tanto. La versión anterior queda en `data/profile-previous.md`; recuperar las intercambia. |
| `/api/platica/modo/{id}`, `/api/ajustes/tope` | PUT: mueve las cinco perillas a un modo (`MODOS`); `{pesos}` pone el tope de gasto del mes (null lo quita). El tope solo avisa: en Hoy y, al cruzar el 80 o el 100 %, en la respuesta de la plática (`aviso`). |
| `/api/platica/personalidad`, `/api/platica/perillas/{id}` | GET: el perfil como lo recibe el modelo y las perillas con su significado. PUT `{valor}` cambia una perilla (0 a 100; la iniciativa es fija). |
| `/api/archivos`, `/api/archivos/{nombre}`, `/api/archivos/{ruta}/texto` | Archivos que lee la plática, en `~/Documentos/JARVIS/Originales/` (`FILES_DIR`). GET lista; PUT guarda un adjunto (cuerpo crudo, máx. 25 MB) y nunca reemplaza: agrega «(2)»; GET `texto?desde=` da el contenido por partes y dice cuál sigue. No hay ruta para cambiar ni borrar. |
| `/api/voz` | POST con un WAV mono de 16 kHz (máx. 15 s): lo convierte en texto con Whisper, en `127.0.0.1:8178` (`WHISPER_URL`). El audio no se guarda. Rechaza el silencio, porque Whisper inventa frases. Prueba: `python tests/test_voice.py`. |
| `/api/luz` | GET/PUT `{encendida}`. Hoy solo guarda el estado; más adelante un ESP32 controlará la luz real. |

Las rutas no tienen autenticación: la protección es que solo se llega por Tailscale. Además, los cambios (POST, PUT, PATCH, DELETE) que pide otra página web se rechazan con 403 (`solo_desde_jarvis`, por `Sec-Fetch-Site`).

## Ideas acordadas para después

- **ESP32** para controlar la luz real del escritorio desde `/api/luz`.
- **Google Calendar y Gmail** en el pizarrón (necesitará OAuth; las credenciales irían en `api/.env`).
- Avisos al iPhone (ntfy), monitor de caídas de internet, descargas en segundo plano para las herramientas de SHParro (CEM).

## Estructura

| Ruta | Qué es |
|---|---|
| `CUSTOMIZING.md` | Guía para el dueño: dónde editar zonas y overlays (esquinas, contenido y estilos de cada uno). Actualízala si cambian esos nombres. |
| `DEVELOPMENT.md` | Cómo preparar otra computadora para programar y cómo actualizar el servidor con `git pull`. |
| `public/` | Raíz web. Lo que se pone aquí se sirve tal cual. |
| `public/index.html`, `public/home/` | La portada: `home.js` (secciones, círculos, plática), `cloud.js` (objetos y fondo), `house.js` (maqueta), `gauges.js`, `editor.js`, `jarvis.js` (personalidad, perfil, memoria y uso), `mexico.js` (contorno de Natural Earth, dominio público). |
| `public/cuarto/index.html` | La portada anterior (foto, capas en perspectiva y zonas) y sus vistas. |
| `public/zones.js` | Zonas clicables del cuarto y a dónde llevan. |
| `public/assets/jarvis.css`, `jarvis.js`, `measure.js` | Estilos y lógica del cuarto; herramienta `?medir`. |
| `public/assets/common.js` | Lo que comparten la portada, el cuarto y el panel: `h`, `api`, y los textos de fecha, clima, sismos y memoria. |
| `public/assets/chat.js` | La plática que comparten la portada, el cuarto y el panel: preguntar, resumir, fuentes, ubicación y botones de acciones. |
| `android/` | App de la tablet de pared: abre `/panel/` como pantalla de inicio. Se compila con `build.py` (sin Gradle; su encabezado dice cómo). `boot/` es la animación de inicio. La llave de firma va fuera de git. |
| `public/panel/` | Panel de pared (`/panel/`), pensado para una tablet de 1280×800: rueda de herramientas con datos de JARVIS. `logic.js` son las cuentas sin pantalla; prueba: `node tests/panel.mjs`. `?fps` muestra los cuadros por segundo. Plan: `docs/plan-panel.md`. |
| `public/assets/markdown.js` | Markdown mínimo y seguro (sin `innerHTML`) para la plática. Prueba: `node tests/markdown.mjs`. |
| `public/assets/search-request.js` | Detecta «busca en internet…» en el mensaje; equivale a tocar el globo. Prueba: `node tests/search-request.mjs`. |
| `public/assets/room-{h,v}-4k.webp`, `room-{h,v}-background.webp` | Las fotos horizontal y vertical en 4K, y sus fondos desenfocados. |
| `public/assets/fonts/` | Fuentes locales (`fonts.css`). |
| `public/projects.json` | Proyectos propios que aparecen en el monitor derecho (`nombre`, `descripcion`, `ruta`, `icono` opcional). |
| `api/app.py` | Backend FastAPI. Todas las rutas empiezan con `/api/`. |
| `api/chat.py` | Personalidad (reglas y perillas), perfil, precios y llamada al modelo. Autoprueba: `python chat.py`. |
| `api/tools.py` | Herramientas de la plática: cada una llama a una ruta de la API. Para agregar una, escribir la función y su entrada en `DEFINICIONES`; lo que cambie datos debe poder deshacerse, y borrar solo se propone. Lo que el chat sabe de SHParro sale de `tools.json` y `docs/user-guide.md` de ese repo. Prueba: `python tests/test_tools.py`. |
| `api/windows_status.py` | Lecturas de `/api/sistema` en Windows. Autoprueba: `python windows_status.py`. |
| `api/extract.py` | Saca el texto de PDF (`pdftotext`), Word, Excel (`openpyxl`), CSV, texto y código. La API lo corre como proceso aparte con límite de memoria y de tiempo. Prueba: `python tests/test_files.py`. |
| `api/requirements.txt` | Dependencias de Python (se instalan en `.venv/`). |
| `api/.env` | Claves y secretos, p. ej. `MODEL_API_KEY` (no existe hasta que se cree; ver `.env.example`). Está en `.gitignore`. **Nunca** pongas claves en `public/`. |
| `data/jarvis.db` | Datos personales (SQLite). En `.gitignore`. |
| `data/profile.md` | Perfil que escribe el dueño, a mano o en la portada (JARVIS › Sobre mí); el modelo solo lo lee. La API crea la plantilla si falta. |
| `docs/plan-chat.md` | Plan por fases de la capa conversacional y decisiones acordadas. |
| `data/gnss_elements.json` | Última copia de las órbitas GNSS. Se puede borrar: se vuelve a descargar. |
| `Caddyfile` | Configuración de Caddy. |
| `systemd/*.service` | Unidades de usuario. Están enlazadas desde `~/.config/systemd/user/`. |
| `.venv/` | Entorno virtual de Python (Python 3.15 de Fedora). |

## Tareas comunes

**Agregar una herramienta estática:** crear `public/tools/<nombre>/index.html` y añadir su entrada a `public/projects.json` (aparece en el cuarto, vista `#/herramientas`; la portada nueva solo muestra las de SHParro). No hace falta reiniciar nada.

**Agregar un endpoint:** editar `api/app.py` (ruta bajo `/api/...`, reutilizar el `client` de httpx compartido), y luego `systemctl --user restart jarvis-api`. Si hace falta una librería nueva: añadirla a `api/requirements.txt` y `.venv/bin/pip install -r api/requirements.txt`.

**Agregar una clave de API:** ponerla en `api/.env` como `NOMBRE=valor`, leerla con `os.environ["NOMBRE"]`, y `systemctl --user restart jarvis-api`.

**Voz:** el botón de micrófono es `crearVoz()` (`assets/voice.js`), hoy solo en el panel. Lo dictado se envía solo con `voz: true`, y `POR_VOZ` (`chat.py`) le pide al modelo que pregunte si no tiene coherencia. El servicio `jarvis-voice` usa `~/.local/share/jarvis-voice/`, que no está en git:
- `whisper-server`: whisper.cpp 1.9.6 compilado en un contenedor, porque el paquete de Fedora arrastra 1 GB para tarjetas gráficas. Con el código en `./src`: `podman run --rm --security-opt label=disable -v ./src:/src -w /src registry.fedoraproject.org/fedora:45 bash -c "dnf -qy install gcc-c++ cmake make git-core; cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF; cmake --build build -j4 --target whisper-server"`.
- `ggml-small-q8_0.bin`: de `huggingface.co/ggerganov/whisper.cpp`. Medido el 30 dic 2026: 3 s por frase y 460 MB. `base` tarda la mitad, pero falló 2 de 6 frases.

**Cambiar el Caddyfile:** `systemctl --user reload jarvis-web`.

**Probar en local:** `curl 127.0.0.1:8080/` y `curl 127.0.0.1:8080/api/salud`. Documentación interactiva de la API en `/api/docs`.

**Estado y logs:**
```bash
systemctl --user status jarvis-web jarvis-api
journalctl --user -u jarvis-api -f
tailscale serve status
```

## Restricciones del equipo

- **Hardware:** Lenovo IdeaPad 81H9, Ryzen 5 2500U, **4 GB de RAM** (3.4 GB útiles), NVMe de 128 GB con btrfs. La memoria es el recurso escaso: evita dependencias pesadas (Node con bundlers, bases de datos servidor, contenedores) salvo que el dueño lo pida. Para guardar datos, prefiere archivos JSON o SQLite.
- Los servicios tienen `MemoryMax` (API 300 MB, web 200 MB).
- **Batería al 49% de salud:** el modo conservación de Lenovo (carga limitada a ~60%) debe seguir activado. Lo aplica `/etc/tmpfiles.d/ideapad-conservation.conf`.
- **Suspensión desactivada:** `sleep/suspend/hibernate.target` están enmascarados y logind ignora la tapa (`/etc/systemd/logind.conf.d/servidor.conf`). En KDE (`~/.config/powerdevilrc`, perfil AC) cerrar la tapa y la inactividad no hacen nada.
- **Red:** Wi-Fi Realtek RTL8821CE con señal débil. Para estabilidad se recomienda el adaptador USB de Ethernet.
- Sistema: Fedora 45, KDE Plasma (Wayland). Memoria swap: zram con zstd + `/var/swap/swapfile` de 4 GB en disco como respaldo.

## Deshacer el modo servidor

```bash
systemctl --user disable --now jarvis-web jarvis-api
tailscale serve reset
sudo systemctl unmask sleep.target suspend.target hibernate.target hybrid-sleep.target
sudo rm /etc/systemd/logind.conf.d/servidor.conf /etc/tmpfiles.d/ideapad-conservation.conf
```
