# Plan: casa conectada (ESP32 y cámaras IP)

Estado: **en discusión** (29 dic 2026). Nada de esto está decidido. No hay nada comprado ni instalado. Lo marcado con (?) se comprueba antes de construir.

## Idea

`jarvis` es el único punto central. Los aparatos le hablan solo por la red de la casa; el teléfono, la PC y la tablet entran solo a JARVIS, como hoy, por Tailscale. Ningún aparato queda expuesto a internet.

```
ESP32  ── MQTT (red de casa) ──> Mosquitto ─┐
                                            ├─ jarvis: API de JARVIS ── Tailscale ──> tablet, teléfono, PC
Cámara ── RTSP (red de casa) ──> go2rtc ────┘
```

## Decisiones propuestas

| Tema | Decisión | Por qué |
|---|---|---|
| ESP32 con JARVIS | MQTT, con Mosquitto en `jarvis` | El ESP32 no puede usar Tailscale fácilmente y JARVIS solo escucha en su propio equipo. MQTT avisa al instante, reconecta solo y dice si un aparato se cayó |
| Programa del ESP32 | ESPHome para lo común; programa propio cuando sea para aprender o algo especial | ESPHome ya resuelve Wi-Fi, reconexión y actualización sin cable, y funciona con MQTT sin Home Assistant |
| Cámaras | Que den RTSP u ONVIF local, H.264 y un segundo video de baja resolución | Sin eso dependen de la nube del fabricante. Confirmarlo en el modelo exacto antes de comprar |
| Video hacia el panel | go2rtc en `jarvis` | Pasa el video de la cámara al navegador sin volver a comprimirlo, que es lo que cargaría al servidor |
| Grabación | En la microSD de la cámara | El disco de `jarvis` es de 117 GB y su pila dura menos de media hora |
| Home Assistant y Frigate | No por ahora | `jarvis` tiene 3.4 GB de RAM y duplicarían lo que ya hace JARVIS. Se reconsidera si hay más de unos 10 aparatos de marcas distintas, o si se quiere detectar personas |

## En discusión

- **Agregar aparatos y variables sin tocar código (idea del dueño).** Cada aparato se presenta solo por MQTT con sus variables (sí/no, número con unidad y rango, lectura). JARVIS avisa «aparato nuevo», el dueño lo acepta, le pone nombre y cuarto, y sale en el panel con el control que le toca. Se usaría el formato de *descubrimiento MQTT* de Home Assistant, que ya hablan ESPHome y Tasmota, sin instalar Home Assistant.
- **Programar los ESP32 sin conectarlos a una laptop.** La primera grabación va por USB; las demás, por Wi-Fi desde `jarvis`. Opciones: Tasmota (se configura en su página web, sin compilar) o ESPHome (configuración corta, se compila en `jarvis` (?)).
- **Primero, luces.** El dueño piensa en un módulo Wi-Fi con relé. Propuesta: empezar con un ESP32 y una tira LED de 12 V; para los focos de 127 V, un módulo comercial encapsulado detrás del apagador (confirmar MQTT local y si la caja tiene neutro).

## Reglas

- **La casa funciona sin JARVIS.** Cada luz conserva su interruptor físico y cada ESP32 sabe qué hacer si pierde la red.
- **Corriente de 127 V:** para focos y contactos, módulos comerciales certificados en su caja, no relevadores sueltos. Los ESP32 hechos en casa se quedan en 5 y 12 V.
- **JARVIS no controla** calefacción, gas, estufa ni cerraduras en este plan.
- **Una cuenta y contraseña por aparato** en Mosquitto, y cada uno solo puede usar sus propios temas. Las claves van en `api/.env` y en los aparatos, nunca en git.
- **Cámaras sin salida a internet** (bloqueadas en el módem, si lo permite (?)), con contraseña propia y firmware al día. No en recámaras ni baños, ni apuntando a casas vecinas.
- **El video y las fotos de las cámaras no se mandan al modelo** (API de Meta).
- En la plática, JARVIS puede prender luces directamente. Ver una cámara o cambiar una automatización pide confirmación.

## Cómo queda dentro de JARVIS

- **Una lista de aparatos** (tabla `aparatos`: nombre, cuarto, tipo, tema MQTT, último dato y si está en línea). Agregar uno es agregar un renglón, no programar otra pantalla.
- **Temas MQTT:** `casa/<cuarto>/<aparato>/estado`, `/orden` y `/enlinea`.
- `/api/luz` se conserva para no romper la portada ni el panel; pasa a ser un aparato más de la lista.
- El estado que se muestra es **el que confirma el aparato**, no el que se pidió.
- El sector **Casa** del panel muestra los aparatos por cuarto. Las cámaras tendrán su sector: una foto cada pocos segundos y, al tocarla, video en baja resolución. La tablet es lenta: hay que medir si puede con el video (?).

## Fases

0. **Base.** Cargador fijo para `jarvis`, dirección fija para `jarvis` en el módem, prueba de Wi-Fi donde irán los aparatos y lista de lo que ya se tiene.
1. **Un ESP32.** Mosquitto, un ESP32 con un LED y luego la luz del escritorio. Prueba: prender desde el panel, apagar el Wi-Fi y reiniciar `jarvis`; todo se recupera solo.
2. **Lista de aparatos.** Casa deja de ser una sola luz. Se agregan por JARVIS, sin tocar código.
3. **Sensores.** Temperatura, humedad y una puerta, con historial en SQLite. Un sensor que calla se muestra como caído, no con su último dato.
4. **Una cámara.** go2rtc y el sector Cámaras. Una sola, hasta medir consumo de CPU y de Wi-Fi.
5. **Avisos y automatizaciones.** «Se abrió la puerta», «prende la luz al anochecer». Comparte la pieza de avisos con los tiempos y alarmas.

Cada fase se aprueba por separado. La 1 y la 4 no dependen entre sí.

## Falta decidir (dueño)

1. Qué ESP32, sensores o cámaras ya tienes, con modelo exacto.
2. Qué quieres resolver primero: luces, sensores o cámaras.
3. Cuántas cámaras y dónde: adentro, afuera o ambas. Decide si van por Wi-Fi o por cable de red con corriente (PoE).
4. Si las cámaras deben grabar siempre o solo al detectar movimiento.
