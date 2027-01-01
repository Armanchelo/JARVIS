# JARVIS

Servidor personal que corre en una laptop vieja, siempre encendida. Junta en un solo lugar la agenda, las notas, el clima, el estado de la casa, una plática con inteligencia artificial y las herramientas de topografía de SHParro.

Solo se puede abrir desde los equipos del dueño, por Tailscale. No está publicado en internet.

Este documento explica **cómo está armado**. Para otras cosas:

| Documento | Para qué |
|---|---|
| [DEVELOPMENT.md](DEVELOPMENT.md) | Preparar una computadora para programar y actualizar el servidor |
| [CLAUDE.md](CLAUDE.md) | Referencia completa: cada ruta de la API, reglas y detalles |
| [docs/](docs/) | Planes de lo que se está construyendo |

## En una frase

El navegador muestra, la API trabaja, la base de datos recuerda y Caddy reparte.

```text
 Teléfono, PC o tablet
        │  HTTPS, solo por Tailscale
        ▼
 tailscale serve
        │
        ▼
 Caddy  (127.0.0.1:8080)            «¿Qué me piden?»
        │
        ├── /shparro/…  ──►  carpeta de SHParro    otro proyecto, otro repo
        ├── /…          ──►  public/               páginas: HTML, CSS y JavaScript
        └── /api/…      ──►  API en Python  (127.0.0.1:8000)
                                │
                                ├── data/jarvis.db         lo que se guarda
                                ├── carpeta de archivos    lo que la plática puede leer
                                └── internet               clima, INEGI, NASA, modelo de IA…
```

`127.0.0.1` significa «esta misma computadora»: Caddy y la API no contestan a nadie de fuera. La única entrada es Tailscale.

## Las tres capas

**1. Las páginas (`public/`).** Son archivos que el navegador descarga y ejecuta. No guardan nada: cada vez que se abren, piden los datos. No usan frameworks ni hay que compilarlas; se guarda el archivo, se recarga y ya se ve.

**2. La API (`api/`).** Un programa en Python que contesta las direcciones que empiezan con `/api/`. Es la única que toca la base de datos, sale a internet y conoce las claves.

**3. Los datos (`data/`).** Un solo archivo SQLite, más las fotos. No está en git: cada computadora tiene los suyos.

Esa separación explica casi todo. Por ejemplo, la clave del modelo de IA nunca llega al navegador, porque solo la usa la API.

## Qué pasa cuando…

### …se abre la portada

1. El navegador pide `/`. Caddy entrega `public/index.html`, y este carga `public/home/home.js`.
2. `home.js` ve qué sección toca (**Hoy**) y qué datos necesita: `info`, `pendientes`, `recordatorios` y otros.
3. Pide `/api/info`, `/api/pendientes`… Caddy pasa esas peticiones a la API.
4. La API lee la base de datos, o su copia reciente del clima, y contesta en JSON.
5. `home.js` dibuja la sección. Mientras sigue abierta, vuelve a preguntar cada 15 segundos.

### …se marca un pendiente como hecho

1. La página lo tacha de inmediato, para que se sienta rápido.
2. Manda `PATCH /api/pendientes/5` con `{"hecho": true}`.
3. La API lo guarda. Si algo falla, la página quita la marca y avisa «JARVIS no responde».

### …se le pregunta algo a JARVIS

1. La página manda la plática a `/api/platica`.
2. `chat.py` arma las instrucciones: personalidad, perfil del dueño, recuerdos y herramientas disponibles.
3. La API se las envía al modelo de IA, que está en internet.
4. Si el modelo necesita un dato, pide una herramienta de `tools.py`; por ejemplo, «lee los pendientes». La API la ejecuta y le devuelve el resultado.
5. El modelo contesta. Lo que borra algo solo se **propone**, con un botón que confirma el dueño.

## Mapa de carpetas

```text
JARVIS/
├── api/                    LA API (Python)
│   ├── app.py              todas las direcciones /api/…, la base de datos y los servicios externos
│   ├── chat.py             la plática: personalidad, memoria y llamada al modelo
│   ├── tools.py            lo que la plática puede hacer: leer la agenda, crear notas, abrir secciones…
│   ├── extract.py          saca el texto de PDF, Word y Excel, y las páginas escaneadas; corre aparte por seguridad
│   ├── calendar_feed.py    saca los eventos del calendario; corre aparte por lo mismo
│   ├── make_copy.py        hace copias de archivos con cambios, sin tocar el original
│   ├── windows_status.py   memoria, disco y batería cuando corre en Windows
│   ├── requirements.txt    librerías de Python
│   └── .env.example        modelo del archivo de claves; el real, .env, no está en git
│
├── public/                 LAS PÁGINAS
│   ├── index.html          portada
│   ├── home/               código de la portada
│   ├── panel/              panel para la tablet de pared
│   └── assets/             lo que comparten las páginas: la letra y funciones comunes
│
├── android/                app de la tablet: abre el panel a pantalla completa
├── systemd/                arranque automático en el servidor
├── tests/                  pruebas
├── docs/                   planes
├── Caddyfile               qué dirección va a qué carpeta
├── start.bat               arranca JARVIS en Windows
│
├── data/                   (no está en git) base de datos, fotos, perfil y respaldos
└── .venv/                  (no está en git) Python con sus librerías
```

### Dentro de la portada, `public/home/`

| Archivo | Se encarga de |
|---|---|
| `home.js` | Las secciones, los círculos que giran y pedir los datos. Es el principal |
| `home.css` | Colores, tamaños y acomodo |
| `cloud.js` | Los objetos hechos de puntos y el fondo |
| `house.js` | La maqueta de la casa: áreas, muebles y aparatos |
| `gauges.js` | Las carátulas y gráficas del servidor |
| `editor.js` | El cuadro para agregar, cambiar y borrar |
| `jarvis.js` | La sección JARVIS: personalidad, perfil, permisos, memoria y uso |
| `mexico.js` | El contorno de México para el mapa de sismos |

### Lo que se comparte, `public/assets/`

| Archivo | Se encarga de |
|---|---|
| `common.js` | Pedir datos a la API y escribir fechas, clima y sismos. Lo usan la portada y el panel |
| `chat.js` | La plática: mandar mensajes, resumir y adjuntar |
| `markdown.js` | Mostrar las respuestas con formato, sin permitir código |
| `search-request.js` | Notar cuando se pide «busca en internet…» |
| `commands.js` | Notar las órdenes que la página cumple sola, como «deshaz eso» |

## ¿Qué archivo toco si quiero…?

| Quiero… | Archivo | Después |
|---|---|---|
| Cambiar un color o tamaño de la portada | `public/home/home.css` | Recargar la página |
| Cambiar lo que dice una sección | `public/home/home.js`, lista `SECCIONES` | Recargar |
| Agregar una sección | La misma lista, y `SECCIONES` en `api/tools.py` | Reiniciar la API |
| Poner otro aparato o área en la casa | `public/home/house.js`, al inicio | Recargar |
| Cambiar el panel de la tablet | `public/panel/panel.js` y `panel.css` | La tablet se actualiza sola |
| Guardar un dato nuevo | `api/app.py` | Reiniciar la API |
| Que la plática haga algo nuevo | `api/tools.py` | Reiniciar la API |
| Cambiar cómo habla JARVIS | `api/chat.py` | Reiniciar la API |
| Contarle algo de mí a JARVIS | `data/profile.md`, en el servidor | — |
| Publicar otro proyecto | `Caddyfile` | Recargar `jarvis-web` |

La regla: lo de `public/` se ve al recargar; lo de `api/` necesita reiniciar la API.

## De dónde salen los datos

| Dato | Fuente |
|---|---|
| Agenda, notas, libros, memoria | `data/jarvis.db` |
| Calendario | Google Calendar, solo lectura, con copia en `data/calendar.ics` |
| Lugares del mapa | OpenStreetMap (Nominatim) |
| Memoria, disco, batería | La computadora donde corre la API |
| Clima y ciudades | Open-Meteo |
| Dólar | Frankfurter |
| Sismos | USGS |
| Mapas, elevaciones y estaciones | INEGI |
| Satélites GNSS | CelesTrak, NAVCEN, IGS y NOAA |
| Imágenes de la Tierra | NASA GIBS |
| Escrituras | Registro Público de Chihuahua |
| Respuestas de la plática | Modelo Muse Spark, de Meta |

La API guarda copias temporales de casi todo, para no pedir lo mismo en cada visita. El servicio de Meta se paga por uso.

## El servidor y la computadora de desarrollo

| | Servidor | Desarrollo |
|---|---|---|
| Equipo | Laptop con Fedora | PC con Windows |
| Arranca | Solo, con systemd | A mano, con `start.bat` |
| Datos | Los reales | De prueba |
| Se usa para | Todos los días | Programar |

El código pasa de una a otra por GitHub. Los datos no viajan.

En el servidor hay cuatro servicios:

- `jarvis-web`: Caddy. Si falla, no abre nada.
- `jarvis-api`: Python. Si falla, las páginas abren sin datos.
- `jarvis-voice`: Whisper, convierte en texto lo que se dicta, sin que el audio salga de casa. Si falla, solo se pierde el micrófono.
- `jarvis-speech`: NeuTTS, lee las respuestas con la voz de JARVIS, también sin salir de casa. Si falla, solo se pierde la voz.

El servidor tiene 4 GB de memoria, así que se evita todo lo pesado: por eso SQLite y páginas sin frameworks.

## Seguridad

- **La puerta es Tailscale.** La API no pide contraseña: quien llega a ella ya está dentro de la red del dueño.
- **Las claves viven en `api/.env`,** fuera de git y de `public/`. Todo lo que está en `public/` lo puede leer el navegador.
- **Otras páginas no pueden mandar cambios.** La API rechaza los que no vienen de JARVIS.
- **Los archivos originales no se tocan.** La plática solo lee los de una carpeta. No hay forma de cambiarlos ni borrarlos desde JARVIS: si usted pide un cambio, hace una copia en otra carpeta.
- **Un archivo no puede dar órdenes.** Desde que la plática lee uno, ya no puede usar herramientas que cambien datos; solo hacer copias de archivos.
- **Lo que lee la plática sale de casa.** El texto de un archivo, y la imagen completa de una foto o un escaneo, van al modelo de Meta. El calendario no.

## Los otros proyectos

- **SHParro:** herramientas de topografía. Vive en su propio repositorio y funciona sin JARVIS. Con él, además consulta lo que INEGI bloquea a los navegadores y guarda las Notas de campo.
- **Mary:** lentes para trabajo de campo. Será cliente de esta API.
- **App de la tablet:** en `android/`. Es una ventana al panel; casi todo cambio se hace en `public/panel/`.

## Comprobar que todo funciona

Desde la carpeta del proyecto, en Windows:

```powershell
.venv\Scripts\python tests\test_tools.py
.venv\Scripts\python tests\test_files.py
.venv\Scripts\python tests\test_calendar.py
.venv\Scripts\python tests\test_alarms.py
.venv\Scripts\python api\chat.py
node tests\panel.mjs
node tests\markdown.mjs
node tests\search-request.mjs
node tests\commands.mjs
```

Cada una termina con `ok`. GitHub también las corre con cada cambio que se sube.

## Por dónde empezar a leer el código

1. `Caddyfile`: es corto y muestra cómo se reparte todo.
2. `/api/docs` con JARVIS abierto: la lista de lo que sabe hacer la API.
3. `SECCIONES` en `public/home/home.js`: cada renglón es una sección de la portada.
4. En `api/app.py`, busca `/api/luz`. Es lo más simple que guarda un dato. Luego sigue `/api/pendientes`.
