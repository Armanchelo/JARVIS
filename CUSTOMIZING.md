# Personalizar JARVIS

## Portada

| Qué quieres cambiar | Dónde |
|---|---|
| Áreas de la casa, muebles y aparatos | `public/home/house.js`, las listas del inicio |
| Secciones y sus textos | `public/home/home.js` → `SECCIONES` |
| Colores | `public/home/home.css`, primera regla (`:root`) |

# Personalizar el cuarto

Es la portada anterior; está en `/cuarto/`. Aquí se explica dónde se edita cada parte. Después de guardar cualquier archivo de `public/` basta con recargar la página. No hay que reiniciar nada.

## Zonas (qué se puede tocar y a dónde lleva)

Todo está en **`public/zones.js`**. El encabezado de ese archivo explica cómo agregar zonas y cómo corregir sus límites con el editor `?medir`.

## Overlays (lo que se dibuja sobre los objetos)

Un overlay es el contenido que aparece "dentro" de un objeto de la foto: el texto del pizarrón, la ventana de la laptop, el widget del monitor izquierdo y los iconos del monitor derecho. Cada uno es un pedazo de HTML normal, diseñado como un rectángulo plano de tamaño fijo. Luego `jarvis.js` lo deforma en perspectiva para que sus esquinas caigan sobre las del objeto.

Cada overlay tiene cuatro partes, cada una en su propio archivo:

| Qué quieres cambiar | Dónde |
|---|---|
| **Posición**: las 4 esquinas sobre la foto | `public/assets/jarvis.js` → `ESCENAS` → `superficies` (una por foto, `horizontal` y `vertical`) |
| **Contenido**: qué datos muestra | `public/assets/jarvis.js` → la función `previa…` del objeto |
| **Estilo**: colores, tamaños, tipografía, acomodo | `public/assets/jarvis.css` → sección `Vistas previas en perspectiva` |
| **Estructura**: el contenedor | `public/cuarto/index.html` → bloque `<div class="capas">` (casi nunca hace falta tocarlo) |

Para encontrar cada cosa, busca su nombre con Ctrl+F.

### Los cuatro overlays

| Objeto | Esquinas (`superficies`) | Contenido (JS) | Estilos (CSS) | Lienzo de diseño |
|---|---|---|---|---|
| Pizarrón | `pizarron` | `previaPizarron()` | `.capa-pizarron`, `.pv-pizarron` | 600 × 900 px |
| Pantalla de la laptop | `laptop` | `previaLaptop()` | `.capa-laptop`, `.pv-ventana`, `.pv-fila`, `.pv-medidor` | 1600 × 900 px |
| **Monitor derecho** | `monitor` | `previaMonitor()` y `previaHerramientas()` | `.capa-monitor`, `.pv-escritorio`, `.pv-app` | 1600 × 900 px |
| Monitor izquierdo | `monitorIzq` | `previaWidget()` | `.capa-monitor-izq`, `.pv-widget`, `.pv-hora`, `.pv-fecha`, `.pv-clima` | 1600 × 900 px |

Las pantallas comparten además `.capa-pantalla`, que les da el tamaño, un leve desenfoque y el reflejo (`.capa-pantalla::after`).

### Monitor derecho, en detalle

**Esquinas.** En `jarvis.js`, dentro de `ESCENAS`, busca `monitor:` en `superficies`. Aparece dos veces, una por foto:
```js
monitor: [[3153, 1379], [3692, 1479], [3675, 1938], [3146, 1738]],
//         sup-izq       sup-der       inf-der       inf-izq
```
Son píxeles de la foto original. Para sacar coordenadas exactas, abre `/cuarto/?medir`, deja la zona en "Nueva" y haz clic en las 4 esquinas de la pantalla **en ese orden**: superior izquierda, superior derecha, inferior derecha, inferior izquierda. Copia los números y escríbelos con el formato de arriba, como pares entre corchetes.

**Qué iconos aparecen.**
- `previaHerramientas()` junta las herramientas de `/shparro/tools.json` (usa `icon` y `shortName`) y de `public/projects.json` (usa `icono` y `nombre`).
- `previaMonitor()` dibuja como máximo 8. Para cambiar ese límite, edita el `slice(0, 8)`.
- Cada icono es `<div class="pv-app"><span>icono</span><b>nombre</b></div>`.

**Estilos** (en `jarvis.css`):
- `.pv-escritorio`: el fondo y la cuadrícula de iconos.
  - `background`: el degradado morado/rosa y la silueta de montañas en SVG.
    - Los colores del degradado están en `linear-gradient(...)`.
    - La altura de las montañas está en `bottom / 100% 170px`.
  - `padding: 120px 110px 0`: el margen desde arriba y los lados.
  - `grid-template-columns: repeat(4, 1fr)`: los iconos por fila.
  - `gap: 54px 40px`: la separación vertical y horizontal entre iconos.
- `.pv-escritorio::before`: la barra superior del escritorio (alto y color).
- `.pv-app span`: el cuadro del icono (tamaño `150px`, esquinas, fondo, borde y tamaño del emoji en `font-size`).
- `.pv-app b`: el nombre debajo del icono (tamaño de letra y sombra).

**Recuerda:** todas las medidas son del lienzo de **1600 × 900**, no de la pantalla real. Un `font-size: 36px` se ve chico porque después todo el lienzo se encoge para caber en el monitor de la foto. Si algo se ve muy pequeño, auméntalo con generosidad.

### Monitor izquierdo, en breve

- Es un widget de escritorio sobre el wallpaper real de la foto: no tiene fondo propio.
- Muestra la hora (se actualiza cada 15 s), la fecha y el clima de `/api/info`.
- Su posición dentro de la pantalla está en `.pv-widget` (`right`, `top`); los tamaños de letra, en `.pv-hora`, `.pv-fecha` y `.pv-clima`.

### Pizarrón y laptop, en breve

- **Pizarrón**:
  - `.pv-pizarron` define el margen (`left`, `top`, `width`) y la letra de plumón (Kalam).
  - `.pv-titulo` es el título rojo; `.pv-recordar`, el recordatorio.
  - Usa `mix-blend-mode: multiply` para que parezca tinta sobre la pizarra.
  - Muestra como máximo 6 pendientes: `slice(0, 6)` en `previaPizarron()`.
- **Laptop**:
  - `.pv-ventana` es la ventana oscura.
  - `.pv-fila` es cada renglón (nombre y valor); `.pv-medidor`, la barra.
  - Los colores de nivel están en `.alto` y `.critico`.
  - Los datos (RAM, CPU, disco…) se eligen en `previaLaptop()`.

## Ambiente según la hora

La foto es de noche con la luz del escritorio prendida. Un velo de color (`<rect id="ambiente">` en `index.html`) la ajusta a la hora real:

| Fase | Cuándo | Efecto |
|---|---|---|
| `dia` | entre el amanecer y el atardecer | aclara con luz blanca cálida |
| `dorada` | 45 minutos antes y después del amanecer y del atardecer | tono naranja |
| `noche` | el resto | oscurece hacia azul |

- Las horas de amanecer y atardecer vienen de `/api/info` (Open-Meteo, para la ciudad del pizarrón). Sin esos datos se usa la hora del dispositivo.
- La lógica está en `faseDelDia()` de `jarvis.js`; los colores e intensidades, en `jarvis.css`, en las reglas `.escena[data-ambiente="…"] .ambiente`.
- El velo usa la misma máscara que la luz: las pantallas no se oscurecen.
- Para ver una fase sin esperar a que llegue: abre `/cuarto/` con `?ambiente=dia`, `?ambiente=dorada` o `?ambiente=noche`.

## Paralaje

El cuarto se inclina un poco hacia donde está el mouse o según cómo se sostiene el teléfono.

- En el iPhone hay que tocar **"Mover con el teléfono"** la primera vez, porque iOS pide permiso para el giroscopio. Después basta con tocar la pantalla. En Android funciona solo.
- La intensidad está en `pintarParalaje()` de `jarvis.js`: `scale(1.06)` deja margen para que no se vean los bordes, y los factores de `translate3d`, `rotateY` y `rotateX` definen cuánto se mueve. Si subes el movimiento, sube también el `scale`.
- Se desactiva con una vista abierta y si el sistema tiene activado "reducir movimiento".
