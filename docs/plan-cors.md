# Plan: estación CORS propia

Fecha: 2026-12-06 · Estado: **en espera**. El plan está listo; se retoma cuando el dueño responda las preguntas de "Por confirmar con el dueño" y apruebe empezar la fase 1.

Montar una estación GNSS de referencia de operación continua (CORS) que:

1. registre observaciones las 24 horas y genere archivos RINEX para post-proceso (estático y PPK);
2. transmita correcciones RTK por NTRIP al rover de campo (Smajayu);
3. se vigile y administre desde una herramienta web en SHParro, servida por JARVIS.

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Receptor de la estación | Dedicado, comprado para esto: u-blox ZED-F9P (multibanda L1/L2, GPS + GLONASS + Galileo + BeiDou). El equipo de campo queda libre. |
| Ubicación de la antena | Lejos de la laptop JARVIS: un equipo intermedio en la azotea lee el receptor y envía los datos por red. |
| Acceso del rover | Caster NTRIP abierto a internet, con usuario y contraseña. |
| Rover | Smajayu (modelos "26" y "28H"). Hay que confirmar que su app de campo tiene cliente NTRIP y permite un puerto distinto de 2101 (ver fase 4). |

## Arquitectura

```
Azotea                                   Cuarto (laptop JARVIS, 24/7)
───────────────────────────────          ─────────────────────────────────────────────
Antena GNSS multibanda (mástil fijo)
   │ coaxial corto
ZED-F9P ──USB── Raspberry Pi             str2str (RTKLIB) ── lee el flujo de la Pi por Tailscale
                 ├─ str2str: sirve el     ├─ archivo crudo .ubx por hora → data/cors/crudo/
                 │  flujo UBX por TCP     ├─ convierte a RTCM3 (MSM7 + 1005 + 1230)
                 ├─ respaldo local en SD  │      └─ caster NTRIP local 127.0.0.1:2101
                 └─ Tailscale (en la      │            └─ tailscale funnel :10000 → internet
                    tailnet del dueño)    ├─ temporizador systemd: crudo → RINEX horario y diario
                                          └─ API FastAPI /api/cors/... (estado, archivos, config)
                                                  └─ herramienta SHParro "Estación CORS"
```

Por qué así:

- **La Pi en la azotea entra a la tailnet.** JARVIS le pide el flujo (cliente TCP hacia la Pi), así JARVIS no abre ningún puerto nuevo para recibir datos.
- **El receptor solo emite datos crudos (UBX RAWX/SFRBX).** JARVIS genera el RTCM con las coordenadas oficiales de la estación. Las coordenadas viven en un solo lugar (la configuración de JARVIS) y los mismos datos crudos sirven para RINEX y para RTK.
- **RTKLIB (fork demo5)** es ligero (C, pocos MB de RAM) y cubre todo: `str2str` para el flujo, el caster y los archivos; `convbin` para RINEX; `rnx2rtkp` para calcular las coordenadas de la estación. Respeta el límite de 4 GB de RAM de JARVIS.
- **La exposición a internet se limita al caster.** Tailscale Funnel solo publica los puertos 443, 8443 y 10000, y acepta TCP crudo con `--tcp`, que es lo que necesita NTRIP. El caster quedaría en `jarvis.taile903b4.ts.net:10000`. Ni la API ni la portada quedan públicas.

### Alternativa al Funnel (por si falla o no convence)

JARVIS empuja las correcciones a **Emlid Caster**, que es gratuito y funciona con cualquier receptor NTRIP. El rover se conecta ahí. JARVIS no expone nada, a cambio de depender de un servicio externo. Se decide en la fase 4 según cómo funcione el Funnel con el rover Smajayu.

## Compras (precios aproximados en USD, por confirmar)

| Pieza | Opción sugerida | Aprox. |
|---|---|---|
| Receptor | Tarjeta ZED-F9P con conector SMA (SparkFun GPS-RTK-SMA, ArduSimple simpleRTK2B o similar) | 220–260 |
| Antena | Multibanda L1/L2 (de preferencia L5) tipo *survey*, con rosca 5/8" y plano de tierra | 100–250 |
| Computadora en azotea | Raspberry Pi 4 o 5, de 2 GB o más, con tarjeta SD industrial | 60–90 |
| Gabinete y energía | Gabinete IP65, PoE o fuente estable; protección contra rayos en el coaxial | 50–120 |
| Red | Cable Ethernet o PoE desde la casa (más estable que Wi-Fi) | variable |
| Laptop | Adaptador USB Ethernet para JARVIS (ya recomendado por su Wi-Fi débil) | 10–20 |
| Opcional | No-break pequeño para la laptop, el módem y la Pi | 60–100 |

Como referencia, la SparkFun RTK Reference Station (todo en uno, ZED-F9P con Ethernet) cuesta unos USD 740 sin antena. La opción con la Pi cuesta menos y se integra con Tailscale.

**Sitio de la antena:** cielo despejado por encima de 10–15°, lejos de muros, tinacos, rejas metálicas y antenas de transmisión. Debe ir montada de forma rígida y permanente, porque si se mueve, las coordenadas dejan de valer.

## Fases

### Fase 1: software sin hardware (se puede empezar ya)

- Compilar RTKLIB demo5 en Fedora (JARVIS) y en esta PC para desarrollo.
- Simular la estación con un flujo público de prueba como entrada, para construir todo antes de que llegue el hardware.
- API `/api/cors/...` en `api/app.py`:
  - `estado`: en línea o no, segundos desde el último mensaje, satélites por constelación, mensajes por segundo y clientes NTRIP conectados.
  - `estacion`: coordenadas oficiales, marco y época, altura y modelo de la antena.
  - `archivos`: RINEX por día y por hora, con su descarga.
  - `disponibilidad`: porcentaje de datos por hora en las últimas 48 h.
  - El estado se obtiene con un decodificador RTCM3 mínimo en Python, sin dependencias nuevas, que lee el caster local.
- Servicios systemd de usuario: `jarvis-cors` (str2str) y un temporizador `jarvis-cors-rinex`.
- Herramienta **"Estación CORS"** en SHParro (`tools/cors-station/`). Requiere JARVIS. Tendrá:
  - estado en vivo;
  - satélites por constelación;
  - ficha de la estación (geodésicas y UTM, con el `geodesy.js` existente);
  - datos de conexión NTRIP para copiar;
  - calendario de descargas RINEX con semana GPS y día del año;
  - gráfica de disponibilidad.

### Fase 2: montaje del sitio (cuando llegue el hardware)

- Configurar el ZED-F9P: salida UBX RAWX/SFRBX a 1 Hz por USB, todas las constelaciones y la configuración guardada en flash.
- Instalar la Pi con Raspberry Pi OS Lite, Tailscale y str2str como servicio, con respaldo local en la SD.
- JARVIS empieza a registrar datos crudos y a generar RINEX.

### Fase 3: coordenadas oficiales de la estación

- Registrar de 24 a 48 horas.
- Post-procesar la línea base contra 2 o 3 estaciones de la **RGNA de INEGI**, que publica RINEX horarios y diarios gratis, con `rnx2rtkp`. Así las coordenadas quedan en el marco oficial de México: **ITRF2008, época 2010.0**, el mismo que usan TRAN-ALL y la RGNA.
- Comprobación cruzada con un servicio PPP en línea, por ejemplo CSRS-PPP de NRCan. No encontré un servicio PPP vigente de INEGI. El PPP entrega otro marco y época, así que solo sirve para comparar.
- Medir la altura de la antena al ARP y fijar las coordenadas en la configuración. A partir de ahí, el RTCM 1005 lleva la posición oficial.

### Fase 4: NTRIP en campo

- Caster local con usuario y contraseña, y Funnel en el puerto 10000.
- Configurar el rover Smajayu en modo cliente NTRIP (en sus apps suele llamarse "CORS"): host, puerto 10000, punto de montaje, usuario y contraseña.
- **Validación:** medir con RTK un vértice de coordenadas conocidas (pasivo de INEGI o propio) y comparar. Documentar la precisión obtenida a distintas distancias de la estación.
- Si el Funnel o el rover dan problemas, cambiar a Emlid Caster.

### Fase 5: operación

- Retención:
  - datos crudos 1 Hz: 30 días;
  - RINEX horario 1 s: 30 días;
  - RINEX diario 30 s: 1 año o más.
  - Estimado: menos de 10 GB.
- Avisos cuando la estación deje de transmitir (encaja con la idea pendiente de avisos con ntfy).
- Monitoreo de la posición: una solución diaria comparada con las coordenadas fijas detecta si la antena se movió.
- Documentar en `CLAUDE.md`, `DEVELOPMENT.md` y en la guía de la herramienta. Incluir `data/cors/` en los respaldos.

## Riesgos

- **Exposición a internet:** NTRIP v1 envía la contraseña sin cifrar. Hay que usar una contraseña exclusiva para el caster, distinta de cualquier otra. Solo el caster queda público, y está detrás de Funnel.
- **El rover y el puerto 10000:** si la app de Smajayu solo acepta el 2101, habría que usar Emlid Caster.
- **Red y energía de la casa:** un corte de luz o de internet detiene la estación. Un no-break y Ethernet reducen el riesgo.
- **Precisión del RTK:** depende de la distancia al rover (lo ideal es menos de 10–20 km para RTK de una sola base) y de la calidad de la antena y del sitio.
- **Hardware de la laptop:** str2str y convbin son ligeros. La carga extra estimada es de menos de 5 % de CPU y unos 30 MB de RAM.

## Por confirmar con el dueño

- [ ] ¿Cuál es el modelo exacto del rover ("SMA26" y "28H") y qué app de campo usa?
- [ ] ¿Su modo "CORS" o NTRIP permite cambiar el puerto (el caster quedaría en el 10000)?
- [ ] ¿Se puede llevar Ethernet o PoE a la azotea, o solo llega Wi-Fi? ¿Dónde iría la antena?
- [ ] ¿Cuál es el presupuesto para las compras?
- [ ] ¿Se aprueba exponer el caster con Funnel, o se usa Emlid Caster desde el inicio?
- [ ] ¿Se aprueba empezar la fase 1 (software, sin hardware) mientras se consigue el equipo?

## Fuentes consultadas

- Puertos y TCP de Tailscale Funnel: https://tailscale.com/kb/1311/funnel-cli
- Emlid Caster (gratuito, cualquier receptor NTRIP): https://emlid.com/ntrip-caster
- RINEX de la RGNA de INEGI: https://www.snieg.mx/Documentos/IIN/Acuerdo_3_IV_2023/rgna.pdf
- SparkFun RTK Reference Station y ZED-F9P: https://www.sparkfun.com/sparkfun-rtk-reference-station.html
- Smajayu SMA26: https://directindustry.com/prod/smajayu-shenzhen-co-ltd/product-4598630-2715464.html
