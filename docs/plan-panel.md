# Plan: panel de pared

Estado: aprobado el 28 dic 2026, con la plática sin PIN. Fases 1 a 3 aprobadas; fase 4 en curso.

Página horizontal con la rueda de herramientas, pensada para una tablet fija en la pared. El diseño ya está aprobado como prototipo con datos de ejemplo: `Tablet/prototype/index.html`, fuera de este repo. Funciona en cualquier navegador, así que no depende de que la tablet esté lista.

## Decisiones

- **Vive en `public/panel/`** y se abre en `/panel/`. Caddy ya publica `public/`: no cambian el `Caddyfile`, los servicios ni la entrada por Tailscale.
- **Usa la API que ya existe.** No se agregan rutas ni dependencias.
- **Mismo origen:** los cambios pasan el filtro `solo_desde_jarvis` sin excepciones.
- **Sin datos inventados.** Si algo falla, se ve el último dato con su hora, o «sin datos».
- La portada del cuarto no cambia.

## De dónde sale cada sector

| Sector | Ruta | Se renueva | Acciones |
|---|---|---|---|
| Casa | `/api/luz` | 10 s | Prender y apagar. Hoy solo guarda el estado: el foco real espera al ESP32 |
| Agenda | `/api/pendientes`, `/api/recordatorios` | 1 min | Marcar hecho |
| Plática | `/api/platica` | al enviar | Escribir, ver fuentes, deshacer o confirmar acciones |
| Cielo | `/api/info` | 15 min | — |
| Servidor | `/api/sistema` | 10 s, solo si está a la vista | — |
| Notas | `/api/notas` | 1 min | — |
| Sismos y Dólar | `/api/info` | 15 min | — |
| Apps | — | — | Navegador, Ajustes, Tailscale y otras apps. Usa el puente `window.tablet` de la app; en un navegador no se muestra |

- **«Sigue»** es el próximo recordatorio pendiente. Todavía no suena: eso es «Tiempos y alarmas» en `PENDING.md`.
- La API no da la fase de la Luna; se calcula en la página con la fecha.
- En reposo no se consulta nada; al despertar se piden los datos vencidos.

## Fases

1. **Leer.** Terminada el 28 dic 2026: `/panel/` con los siete sectores de lectura; Plática y Apps llegan en sus fases. Lo que comparte con la portada pasó a `public/assets/common.js`.
2. **Actuar.** Terminada el 28 dic 2026: luz, pendientes y recordatorios. Se ve al tocar, se confirma con la respuesta del servidor y, si falla, regresa y lo dice. Lo marcado sigue a la vista hasta cambiar de herramienta, para corregir un toque.
3. **Plática.** Terminada el 28 dic 2026 y aprobada el 29, probada con un modelo simulado. Oculta de fábrica hasta que tenga voz: escribir en la tablet es muy lento y el teclado tapa el cuadro. Comparte `public/assets/chat.js` con la portada. Mientras se platica, la rueda no rota. Se cierra al terminar o pasar a reposo (sin reposo, a los 5 min sin tocar) y queda solo el resumen. El uso y la memoria se ven en la portada.
4. **Tablet.** App mínima como pantalla de inicio, fluidez y pantalla de respaldo sin conexión. En curso desde el 29 dic 2026: la app está en `android/` (panel a pantalla completa, menú propio con Atrás o sin conexión). Al encender abre sola, y el sector Apps ya está. El panel revisa cada 2 minutos si sus archivos cambiaron en el servidor y se recarga cuando nadie lo usa. Faltan la dirección definitiva por Tailscale e instalar la animación de inicio.

Un commit por fase, en una rama nueva. El dueño prueba cada fase antes de la siguiente.

## Cuidados

- **A la vista de todos:** quien pase puede leer pendientes y notas, y platicar con JARVIS, que conoce los recuerdos y cobra por uso. Notas viene apagada y la plática se cierra en reposo. No hay PIN; se agrega si hace falta.
- **Pruebas sin tocar datos reales:** otra base de datos y otro puerto (8765), nunca 8080 ni 8000.
