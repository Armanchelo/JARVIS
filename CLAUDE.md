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
- Solo accesibles desde dispositivos de la tailnet del dueño (la laptop `jarvis`, su `iphone-13`, la PC de desarrollo y la tablet de pared).
- `tailscale serve --bg 8080` ya está configurado y persiste tras reinicios. El usuario es operador de Tailscale, así que `tailscale serve ...` no necesita sudo.

## Proyectos servidos

Los proyectos **no se copian dentro de JARVIS**: se quedan en su carpeta (cada uno con su git) y el `Caddyfile` los publica bajo una ruta con `handle_path`, ocultando archivos internos. Requisito: el proyecto debe usar enlaces relativos.

| Ruta | Carpeta | Notas |
|---|---|---|
| `/shparro/` | `~/Projects/SHParro` | Se ocultan `.git`, `docs/`, `development.txt`, `README.md` y `CLAUDE.md`. SHParro detecta la API (`/api/salud`) y la usa para lo que INEGI bloquea por CORS (`/api/inegi/...`) y para guardar sus Notas de campo (`/api/campo/...`). Abierto por separado, funciona sin la API. |

Para agregar otro proyecto: copiar el bloque `/shparro/` del `Caddyfile` y `systemctl --user reload jarvis-web`.

## La portada

`public/index.html` + `public/home/`: a la izquierda, el círculo graduado de una estación total; al girarlo cambia la sección. Si la sección tiene partes, le sale un segundo círculo. Cada una tiene su objeto en puntos (WebGL). La URL es `#seccion/parte` (p. ej. `#casa/cuarto`); `#platica` abre la plática. Las direcciones viejas (`#/pizarron`) siguen sirviendo. Secciones: Hoy, Agenda, Notas, SHParro (lee `/shparro/tools.json`), Servidor, Libros y Casa.

- **Acomodo:** en pantalla ancha el texto va centrado a lo alto y el objeto a su derecha, a la altura del índice. Hoy es la página principal: sin objeto (`vistaDe: 'nada'`), en dos columnas, y debe caber sin desplazarse a 1920x955. Casa pone título, maqueta y aparatos sobre el eje de la barra de plática (`eje()`).
- **Agregar una sección o parte:** una entrada en `SECCIONES` (`home.js`): `usa` (rutas de la API; sin ellas no se pinta), `extra` (rutas que pueden faltar), `hoja()` (lo que se lee), `forma` (nombre en `FORMAS`, `cloud.js`) y, si tiene partes, `sub()`. Agrégala también en `SECCIONES` de `api/tools.py`, para que el chat pueda llevar a ella.
- **Agregar, cambiar y borrar** pasa siempre por `editar()` (`editor.js`); los campos de cada cosa están en `EDITA`.
- **Casa:** áreas, muebles y aparatos son listas al inicio de `house.js`. El plano es de ejemplo hasta tener el real.
- **Plática:** es la del panel (`panel/chat.js`) con otros textos. Vive en la página; al cerrarla con «Nueva plática» o salir queda el resumen.
- **Decidido con el dueño sobre la plática:**
  - Solo responde: nunca escribe ni habla primero. Única excepción (2 ene 2027, aún sin construir): el saludo al llegar a casa, solo en la tablet (`docs/plan-network.md`, fase 4). Habla de usted, con el tono del JARVIS de las películas.
  - Solo afirma del dueño lo que está en el perfil o en los recuerdos, y todo lo que recuerda se puede ver, editar y borrar.
  - Guarda solo lo claro y ofrece deshacer; pregunta si es sensible, de terceros, ambiguo o si va a borrar; no guarda desahogos. «Recuerda que…» manda sobre la regla.
  - Las pláticas no se guardan completas, solo su resumen.
  - El inicio de sesión del RPP queda fuera del chat. MCP se adopta cuando haya un segundo cliente.
  - La tablet tiene los mismos permisos que los demás equipos.
- **Archivos en la plática:** el clip es `crearAdjunto()` (`assets/chat.js`), en la portada; en el panel no, porque la app de la tablet no abre el selector. **Candado:** al leer un archivo, el servidor anota la plática en `platicas_con_archivos` y desde entonces solo permite las herramientas de `CON_ARCHIVO_LEIDO` (`tools.py`): las de consulta y `crear_copia`, los enlaces a otros sitios se ven como texto y el resumen no recibe lo contestado. Una herramienta nueva que cambie datos queda bloqueada sola; una de consulta hay que agregarla a esa lista. **Copias:** los cambios van en otro archivo, con descarga en la portada; la tablet solo lo avisa.
- **Fotos y escaneos:** la imagen completa va al modelo (decisión del dueño, 31 dic 2026), dentro del resultado de `leer_archivo`: el modelo no ve un PDF mandado así. El clip convierte a JPG las fotos HEIC del iPhone.
- **Permisos de la plática** (JARVIS › Permisos): cada tema de `TEMAS` (`app.py`) queda en nada, solo leer o leer y cambiar. Los aplica `tools.py` al ofrecer las herramientas y otra vez al ejecutarlas; las páginas no tienen límite. Una herramienta, consulta o tipo nuevo debe llevar su tema en `NECESITA`, `TEMA_CONSULTA` o `TEMA_TIPO` (o ir en `SIN_TEMA`); la prueba avisa si falta.
- **Variables en la plática** (`consultar_variables`, `agregar_variable`, `proponer_cambio_variable` y `abrir_variable`): las listas van resumidas y los puntos solo si los pide. Cambiar un valor siempre espera su toque; el botón lleva la `revision`, así que uno viejo no pisa nada. Lo que sirve en cada herramienta lo decide SHParro; `CON_VARIABLES` solo evita ofrecer lo imposible.
- **Gráficas** (`gauges.js`): una sola serie por gráfica, siempre cian `#4dbdff` sobre `#050a10`. Dos medidas van en dos gráficas, porque ningún par de colores pasó la prueba de daltonismo. Ámbar `#ffbe5c` se reserva para 80 % o más, vencido, detenido y luz encendida.
- **Tamaños:** se revisa en 1920×955, 1280×720, 390×844 y 393×704 (iPhone con las barras de Safari). En el teléfono no hay barra de plática: la abre `#hablar`, sobre el borde del círculo; el objeto de SHParro y la casa se acomodan en el hueco que deja el texto (`metaVista`). En el teléfono (`body.movil`) los círculos salen desde abajo.
- El objeto y el fondo se dibujan sin parar; con «reducir movimiento» casi se detienen. Sin WebGL todo lo demás funciona.

## Datos

Todo lo personal se guarda en la laptop, en `data/jarvis.db` (SQLite, fuera de git; tablas `pendientes`, `notas`, `recordatorios`, `alarmas`, `libros`, `ajustes`, `platica_uso`, `recuerdos`, `resumenes` y, para las Notas de campo de SHParro, `campo_proyectos`, `campo_notas`, `campo_imagenes`, `variables`, `variables_versiones`). Las fotos de campo son archivos en `data/campo/`. Así se ve igual desde la laptop y el iPhone. **Respalda `data/` completo** (base de datos y fotos) si se va a reinstalar algo. La API copia la base una vez al día en `data/respaldos/` (últimas 7, mismo disco, sin fotos). Para restaurar: detener la API, copiar el respaldo sobre `data/jarvis.db` y arrancarla.

Endpoints principales (`api/app.py`, documentación en `/api/docs`):

| Ruta | Uso |
|---|---|
| `/api/pendientes`, `/api/notas`, `/api/recordatorios`, `/api/libros` | CRUD (GET, POST y PATCH/PUT/DELETE por id). |
| `/api/sistema` | En `tailscale`, los equipos de la red: en línea, última vez vistos y si su llave venció (`null`: Tailscale no responde). Lo demás es el estado del equipo donde corre la API (`equipo` es su nombre), leído de `/proc` y `/sys` (hwmon `k10temp`/`nvme`, `BAT0`, `ideapad_acpi`, `iw`). En Windows lo lee `api/windows_status.py`, sin temperaturas ni salud de la batería (`null`), y `cpu.uso` en vez de la carga. |
| `/api/info` | Clima (Open-Meteo, con amanecer y atardecer), dólar (Frankfurter) y sismos de México (USGS), con caché de 10–60 min. Ninguno necesita clave. |
| `/api/campo/proyectos`, `/api/campo/proyectos/{id}/notas`, `/api/campo/notas/{id}` | Notas de campo de SHParro. Los ids los genera el navegador, así una nota hecha sin señal conserva su id al subirse. PUT crea o actualiza. Una nota solo se guarda si sus fotos ya se subieron (si no, 409). |
| `/api/variables`, `/api/variables/{id}` | Variables de SHParro: resultados de una herramienta para usarlos en otra (formato en `docs/project-format.md` de ese repo). GET `?desde=` da solo lo cambiado y los ids que existen; POST crea una Reciente (7 días) o, con `keep`, una guardada; PATCH cambia sobre una `revision` (412 si otro equipo ganó, 409 si el nombre ya está ocupado); `usar` le quita el vencimiento; DELETE manda a la papelera, `recuperar` la saca y DELETE `papelera` la vacía. Borrar un proyecto pasa las suyas a Generales. Prueba: `python tests/test_variables.py`. |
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
| `/api/platica`, `/api/platica/uso` | POST `{mensajes, buscar}`: contesta con el modelo de lenguaje (Muse Spark, API de Meta). El navegador guarda la plática; el servidor arma el prompt y solo anota tokens, peticiones, herramientas y búsquedas (`platica_uso`). Solo con `buscar: true` el modelo recibe la búsqueda web de Meta (y entonces ninguna herramienta de JARVIS). `posicion` es la ubicación del navegador: el modelo solo la recibe si usa `mi_ubicacion`; la respuesta trae `fuentes`. `acciones` trae lo que hizo o propone, con la petición que ejecuta su botón; con método `IR` es una sección de la portada, que ahí se abre sola y en el panel con el botón; una herramienta de SHParro (`/shparro/#tool=armaps&view=…&layers=…` o `#tool=…&variable=…`) siempre espera el botón, porque salir cierra la plática. GET `uso`: del mes, gasto calculado (dólares y pesos), tokens, peticiones y usos de herramientas (incluye búsquedas). Es lo que gastó esta instalación, no la cuenta: Meta no da su página de uso por API. |
| `/api/recuerdos`, `/api/platica/resumenes`, `/api/platica/resumen` | Memoria de la plática. Recuerdos: CRUD (PUT); los caducados se conservan pero no llegan al modelo. Borrar uno borra también los resúmenes desde que se guardó. POST `resumen` `{platica, mensajes}` resume en segundo plano; GET `resumenes` da los últimos 5 de 30 días y DELETE por id. |
| `/api/perfil`, `/api/perfil/apartados/{n}`, `/api/perfil/recuperar` | El perfil por apartados (los `##` de `data/profile.md`). PUT `{version, texto}` cambia uno y deja lo demás intacto; 409 si el archivo cambió mientras tanto. La versión anterior queda en `data/profile-previous.md`; recuperar las intercambia. |
| `/api/platica/modo/{id}`, `/api/ajustes/tope` | PUT: mueve las cinco perillas a un modo (`MODOS`); `{pesos}` pone el tope de gasto del mes (null lo quita). El tope solo avisa: en Hoy y, al cruzar el 80 o el 100 %, en la respuesta de la plática (`aviso`). |
| `/api/platica/personalidad`, `/api/platica/perillas/{id}` | GET: el perfil como lo recibe el modelo y las perillas con su significado. PUT `{valor}` cambia una perilla (0 a 100; la iniciativa es fija). |
| `/api/platica/permisos`, `/api/platica/permisos/{id}` | GET: lo que la plática puede hacer con cada tema. PUT `{nivel}` (0 nada, 1 leer, 2 leer y cambiar); 422 si el tema no lo admite. Sin Internet, `/api/platica` con `buscar` da 403. Sin permiso de guardar en Memoria tampoco hay resúmenes. |
| `/api/archivos`, `/api/archivos/{nombre}`, `/api/archivos/{ruta}/texto` | Archivos que lee la plática, en `~/Documentos/JARVIS/Originales/` (`FILES_DIR`). GET lista; PUT guarda un adjunto (cuerpo crudo, máx. 25 MB) y nunca reemplaza: agrega «(2)»; GET `texto?desde=` da el contenido por partes y dice cuál sigue; las fotos (JPG, PNG, WebP, máx. 10 MB) y las páginas de PDF casi sin texto van en `imagenes`, cinco por lectura. No hay ruta para cambiar ni borrar. |
| `/api/alarmas`, `/api/alarmas/proximas` | Alarmas y temporizadores (GET, POST, PATCH y DELETE por id). POST con uno de `minutos`, `hora` (la próxima vez que sea) o `cuando`, y `dias` si se repite (`12345` es lunes a viernes). `proximas` da lo que debe sonar en 7 días, con los recordatorios, para que la tablet solo lo programe. Suenan en la tablet: `POST /api/alarmas/tablet` es su sincronización (reporta lo que suena, recibe lo que viene y lo atendido en otro equipo), GET da su estado y `POST /api/alarmas/atender` apaga o pospone. Sin una copia en 10 minutos, la portada y la plática avisan que quizá no suenen. Prueba: `python tests/test_alarms.py`. |
| `/api/calendario` | Eventos de hoy y 30 días más, de la dirección secreta iCal (`CALENDAR_URL` en `api/.env`; quien la tenga ve todo el calendario). Solo lectura. Se pide cada 10 min; si Google falla o tarda, se usa la última copia (`data/calendar.ics`) y `falla` y `leido` lo dicen. Se ve en Agenda › Calendario; y completo en la Agenda del panel. La plática lo lee con `consultar_calendario`: las invitaciones son texto ajeno, así que leer un evento pone el mismo candado que un archivo. |
| `/api/copias`, `/api/copias/{nombre}` | POST `{archivo}` y uno de `cambios` (buscar y poner), `celdas` (Excel) o `contenido`: crea otro archivo en `~/Documentos/JARVIS/Copias/`, con fecha en el nombre. O se hacen todos los cambios o no se crea nada. Conserva la codificación del texto; de Word sale uno nuevo sin formato; en Excel no escribe fórmulas y avisa si pueden perderse gráficas. GET la descarga, siempre como adjunto. |
| `/api/voz` | POST con un WAV mono de 16 kHz (máx. 15 s): lo convierte en texto con Whisper, en `127.0.0.1:8178` (`WHISPER_URL`). El audio no se guarda. Rechaza el silencio, porque Whisper inventa frases. Prueba: `python tests/test_voice.py`. |
| `/api/hablar` | POST `{texto}` (máx. 500 letras): lo lee con la voz de JARVIS y devuelve un WAV. Lo hace `api/speak.py`, en `127.0.0.1:8179` (`SPEECH_URL`). Antes, `_como_se_dice` escribe pesos, decimales y a. m. como se dicen en México. Las palabras que la voz lee mal están en `SE_DICE`, escritas como suenan: para corregir otra, agregar ahí su renglón. No se guarda nada. En horas de silencio contesta 204, salvo con `probar: true`. |
| `/api/platica/voz` | GET y PUT `{desde, hasta}` (`HH:MM`; `null` las quita): horas de silencio, iguales para todos los equipos. Usan el reloj del servidor. |
| `/api/luz` | GET/PUT `{encendida}`. Hoy solo guarda el estado; más adelante un ESP32 controlará la luz real. |

Las rutas no tienen autenticación: la protección es que solo se llega por Tailscale. Además, los cambios (POST, PUT, PATCH, DELETE) que pide otra página web se rechazan con 403 (`solo_desde_jarvis`, por `Sec-Fetch-Site`).

## Ideas acordadas para después

- **ESP32** para controlar la luz real del escritorio desde `/api/luz`.
- **Google Calendar y Gmail** en la portada (necesitará OAuth; las credenciales irían en `api/.env`).
- Avisos al iPhone (ntfy), monitor de caídas de internet, descargas en segundo plano para las herramientas de SHParro (CEM).

## Estructura

| Ruta | Qué es |
|---|---|
| `DEVELOPMENT.md` | Cómo preparar otra computadora para programar y cómo actualizar el servidor con `git pull`. |
| `public/` | Raíz web. Lo que se pone aquí se sirve tal cual. |
| `public/index.html`, `public/home/` | La portada: `home.js` (secciones, círculos, plática), `cloud.js` (objetos y fondo), `house.js` (maqueta), `gauges.js`, `editor.js`, `jarvis.js` (personalidad, perfil, permisos, memoria, voz y uso), `mexico.js` (contorno de Natural Earth, dominio público). |
| `public/assets/common.js` | Lo que comparten la portada y el panel: `h`, `api`, y los textos de fecha, clima, sismos y memoria. |
| `public/assets/chat.js` | La plática que comparten la portada y el panel: preguntar, resumir, fuentes, ubicación y botones de acciones. |
| `android/` | App de la tablet de pared: abre `/panel/` como pantalla de inicio (`Panel.java`) y hace sonar las alarmas: `Avisos.java` las copia y programa, `Timbre.java` suena, `Suena.java` es su pantalla y `Reglas.java`, sin nada de Android, decide (prueba: `tests/ReglasTest.java`). Se compila con `build.py` (sin Gradle; su encabezado dice cómo). `boot/` es la animación de inicio. La llave de firma va fuera de git. |
| `public/panel/` | Panel de pared (`/panel/`), pensado para una tablet de 1280×800: rueda de herramientas con datos de JARVIS. `logic.js` son las cuentas sin pantalla; prueba: `node tests/panel.mjs`. `?fps` muestra los cuadros por segundo. Plan: `docs/plan-panel.md`. |
| `public/assets/markdown.js` | Markdown mínimo y seguro (sin `innerHTML`) para la plática. Prueba: `node tests/markdown.mjs`. |
| `public/assets/search-request.js` | Detecta «busca en internet…» en el mensaje; equivale a tocar el globo. Prueba: `node tests/search-request.mjs`. |
| `public/assets/commands.js` | Órdenes que la página cumple sola, sin el modelo: «deshaz eso», «sigue leyendo», «habla más despacio», «nueva plática». Si se agrega una, decirlo también en `chat.py`. Prueba: `node tests/commands.mjs`. |
| `public/assets/fonts/` | Fuente local, Atkinson Hyperlegible Next (`fonts.css`). |
| `api/app.py` | Backend FastAPI. Todas las rutas empiezan con `/api/`. |
| `api/chat.py` | Personalidad (reglas y perillas), perfil, precios y llamada al modelo. Autoprueba: `python chat.py`. |
| `api/tools.py` | Herramientas de la plática: cada una llama a una ruta de la API. Para agregar una, escribir la función y su entrada en `DEFINICIONES`; lo que cambie datos debe poder deshacerse, y borrar solo se propone. Lo que el chat sabe de SHParro sale de `tools.json`, `docs/user-guide.md` y el catálogo de ArMAPS (`tools/armaps/layers.js`) de ese repo. Prueba: `python tests/test_tools.py`. |
| `api/speak.py` | La voz de JARVIS (NeuTTS). Corre aparte de la API, con su propio entorno. |
| `public/assets/speech.js` | Lo que se lee de una respuesta, y el botón de bocina. Prueba: `node tests/speech.mjs`. |
| `api/windows_status.py` | Lecturas de `/api/sistema` en Windows. Autoprueba: `python windows_status.py`. |
| `api/extract.py` | Saca el texto de PDF (`pdftotext`; lo escaneado, como imagen con `pdftoppm`), Word, Excel (`openpyxl`), CSV, texto y código. La API lo corre como proceso aparte con límite de memoria y de tiempo. Prueba: `python tests/test_files.py`. |
| `api/calendar_feed.py` | Saca los eventos de un iCal, con repeticiones y zonas horarias (`recurring-ical-events`). Corre aparte, como `extract.py`. Prueba: `python tests/test_calendar.py`. |
| `api/make_copy.py` | Hace las copias con cambios. Corre aparte, con los límites de `extract.py`. La misma prueba. |
| `api/requirements.txt` | Dependencias de Python (se instalan en `.venv/`). |
| `api/.env` | Claves y secretos, p. ej. `MODEL_API_KEY` (cada equipo tiene el suyo; ver `.env.example`). Está en `.gitignore`. **Nunca** pongas claves en `public/`. |
| `data/jarvis.db` | Datos personales (SQLite). En `.gitignore`. |
| `data/profile.md` | Perfil que escribe el dueño, a mano o en la portada (JARVIS › Sobre mí); el modelo solo lo lee. La API crea la plantilla si falta. |
| `data/gnss_elements.json` | Última copia de las órbitas GNSS. Se puede borrar: se vuelve a descargar. |
| `Caddyfile` | Configuración de Caddy. |
| `systemd/*.service` | Unidades de usuario. Están enlazadas desde `~/.config/systemd/user/`. |
| `.venv/` | Entorno virtual de Python (Python 3.15 de Fedora). |

## Tareas comunes

**Agregar una herramienta estática:** crear `public/tools/<nombre>/index.html`; no hace falta reiniciar nada. La portada solo enlaza las de SHParro (`/shparro/tools.json`).

**Agregar un endpoint:** editar `api/app.py` (ruta bajo `/api/...`, reutilizar el `client` de httpx compartido), y luego `systemctl --user restart jarvis-api`. Si hace falta una librería nueva: añadirla a `api/requirements.txt` y `.venv/bin/pip install -r api/requirements.txt`.

**Agregar una clave de API:** ponerla en `api/.env` como `NOMBRE=valor`, leerla con `os.environ["NOMBRE"]`, y `systemctl --user restart jarvis-api`.

**Voz:** el botón de micrófono es `crearVoz()` (`assets/voice.js`), en la portada y el panel. Con texto escrito, su lugar lo toma Enviar. Lo dictado se envía solo con `voz: true`, y `POR_VOZ` (`chat.py`) le pide al modelo que pregunte si no tiene coherencia. El servicio `jarvis-voice` usa `~/.local/share/jarvis-voice/`, que no está en git:
- `whisper-server`: whisper.cpp 1.9.6 compilado en un contenedor, porque el paquete de Fedora arrastra 1 GB para tarjetas gráficas. Con el código en `./src`: `podman run --rm --security-opt label=disable -v ./src:/src -w /src registry.fedoraproject.org/fedora:45 bash -c "dnf -qy install gcc-c++ cmake make git-core; cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF; cmake --build build -j4 --target whisper-server"`.
- `ggml-small-q8_0.bin`: de `huggingface.co/ggerganov/whisper.cpp`. Medido el 30 dic 2026: 3 s por frase y 460 MB. `base` tarda la mitad, pero falló 2 de 6 frases.

**Hablar:** la bocina es `crearHabla()` (`assets/speech.js`), en la portada y el panel. Empieza apagada. JARVIS › Voz la enciende y cambia velocidad y volumen; cada equipo recuerda lo suyo (`localStorage`). Lee unas 300 letras y calla al tocar el micrófono, porque la tablet no cancela el eco. El servicio `jarvis-speech` usa `~/.local/share/jarvis-speech/`, que no está en git; en la PC es la misma carpeta y `start.bat` lo arranca:
- `voice.mtv` y `voice.txt`: la voz y lo que dice su grabación. Es una voz inventada con IA; se sacó de los segundos 28 a 35.4 de `New Voice.wav` con `tts.add_voice(..., save_as=...)`.
- `model/`: `config.json`, `neutts-backbone-q8_0.gguf`, `neutts-decoder-q8_0.gguf` y `LICENSE`, de `huggingface.co/neuphonic/neutts-mini-1`. Pide aceptar la licencia con una cuenta, así que se copian desde la PC.
- `.venv/`: `python3 -m venv .venv && .venv/bin/pip install neutts==2.1.0`.
- Instalar en `jarvis`, después de `git pull`: crear la carpeta y su `.venv` allá; copiar `model/`, `voice.mtv` y `voice.txt` desde la PC con `scp -r` (el `.venv` de Windows no sirve); `ln -s ~/Projects/JARVIS/systemd/jarvis-speech.service ~/.config/systemd/user/`; `systemctl --user daemon-reload`; `systemctl --user enable --now jarvis-speech` y `systemctl --user restart jarvis-api`.
- Medido en `jarvis` el 31 dic 2026, con Whisper encendido: 200 MB y 1 s por cada 6 s de voz. Se descartó Pocket TTS: no se parecía, hablaba mal y era lento. Las voces mexicanas de Piper no gustaron.
- No se usa la voz del actor de doblaje de JARVIS. Una voz clonada necesita el permiso de su dueño.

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
- Los servicios tienen `MemoryMax` (API 300 MB, web 200 MB, voz 700 MB, habla 500 MB).
- **Batería al 49% de salud:** el modo conservación de Lenovo (carga limitada a ~60%) debe seguir activado. Lo aplica `/etc/tmpfiles.d/ideapad-conservation.conf`.
- **Suspensión desactivada:** `sleep/suspend/hibernate.target` están enmascarados y logind ignora la tapa (`/etc/systemd/logind.conf.d/servidor.conf`). Con el escritorio encendido, KDE (`~/.config/powerdevilrc`, perfil AC) tampoco hace nada al cerrar la tapa o por inactividad.
- **Red:** Wi-Fi Realtek RTL8821CE con señal débil. Para estabilidad se recomienda el adaptador USB de Ethernet.
- Sistema: Fedora 45, sin escritorio desde el 30 dic 2026 (arranca en `multi-user.target`; KDE Plasma sigue instalado). Memoria swap: zram con zstd + `/var/swap/swapfile` de 4 GB en disco como respaldo.

## Deshacer el modo servidor

```bash
systemctl --user disable --now jarvis-web jarvis-api jarvis-voice jarvis-speech
tailscale serve reset
sudo systemctl unmask sleep.target suspend.target hibernate.target hybrid-sleep.target
sudo rm /etc/systemd/logind.conf.d/servidor.conf /etc/tmpfiles.d/ideapad-conservation.conf
sudo systemctl set-default graphical.target   # vuelve a arrancar con escritorio
```
