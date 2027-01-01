# Plan: alarmas y temporizadores

**Estado:** aprobado el 31 dic 2026. Rama `alarms`, un commit por fase. Lo marcado con (?) se comprueba antes de construir.

«Pon 10 minutos», «despiértame a las 6 de lunes a viernes», y los recordatorios, que hoy se guardan pero no avisan. Suenan en la tablet de pared (decisión del dueño, 31 dic 2026), aunque se caiga el Wi-Fi o JARVIS.

| Fase | Resultado | Tamaño |
|---|---|---|
| 1 (hecha) | JARVIS las guarda; se piden en la plática y se ven en Agenda | Media |
| 2 (falta la tablet) | La app de la tablet las copia y las hace sonar | Grande |
| 3 (falta la tablet) | Apagar o posponer desde cualquier equipo, y aviso si la tablet no está lista | Media |

## Reglas propuestas

| Tema | Propuesta |
|---|---|
| Qué suena | Temporizadores, alarmas (una vez o por días) y recordatorios a su hora |
| Posponer | 10 minutos, las veces que quiera |
| Si nadie la apaga | Suena 5 minutos, calla y vuelve a los 10, hasta 3 veces. Un temporizador o un recordatorio suena 1 minuto y queda como perdido |
| Horas de silencio | No aplican a las alarmas ni a los temporizadores. Un recordatorio en esas horas sale en pantalla, sin sonido |
| Volumen | Propio, aparte del de la voz, y sube poco a poco |
| Sonido | Un tono guardado en la app. Después del tono, JARVIS dice el texto si tiene conexión |
| Apagar | Con un botón grande en la tablet. En la plática, pedir que se borre una alarma por días espera confirmación, como todo lo que se borra |

## Fase 1: guardar y pedir (hecha)

Hecha el 1 ene 2027. Reglas en `CLAUDE.md`; prueba en `tests/test_alarms.py`. Un temporizador se cancela apagándolo; lo que sonó una vez se quita al día siguiente. Las reglas de posponer y de volumen son de las fases 2 y 3.

- Tabla `alarmas`: tipo, texto, cuándo, días y si está activa. Los recordatorios se quedan en su tabla.
- `GET /api/alarmas/proximas`: todo lo que debe sonar en los próximos 7 días, ya calculado. La tablet no calcula repeticiones.
- Herramientas de la plática para crear, cambiar y cancelar, con «Deshacer». Con un archivo leído quedan bloqueadas solas.
- Agenda › Alarmas: ver, agregar, cambiar y apagar. En el panel, el temporizador más próximo con su cuenta atrás.
- Mientras no exista la fase 2, JARVIS dice que la guardó pero que todavía no suena.

## Fase 2: sonar en la tablet (escrita, falta probarla en la tablet)

Escrita el 1 ene 2027. Reglas en `android/Reglas.java`, con su prueba en `tests/ReglasTest.java`. En un Android 7.1 emulado, sin gráficos ni sonido: sonó a 1 o 2 segundos de su hora, con la pantalla apagada y sin JARVIS; Atrás no la calla; «Apagar» y «Quitar» sirven; lo cancelado en JARVIS desaparece. Si la tablet enciende hasta 30 minutos tarde, suena; después, queda como perdida. El volumen es el de «Alarma» de Android, con un mínimo de un tercio.

Falta en la tablet: oírla y su batería. La portada y la plática dicen «todavía no suenan» hasta que la tablet copia la lista por primera vez.

- La app pide la lista cada minuto, también en reposo, y al momento si se creó en la propia tablet. La guarda y la programa en el reloj de Android (`AlarmManager.setAlarmClock`), que despierta la pantalla.
- Una alarma creada en otro equipo puede tardar hasta un minuto en llegar: un temporizador de menos de 2 minutos solo es confiable si se pide en la tablet.
- Al reiniciar la tablet se vuelven a programar sin esperar a la red.
- La pantalla de la alarma es de la app, no de la página: funciona aunque JARVIS no conteste.
- **Se prueba en la tablet:** sin Wi-Fi, con JARVIS apagado, con la pantalla apagada, recién reiniciada, y si el arreglo del altavoz sirve con la app cerrada (?).

## Fase 3: todos los equipos (escrita, falta probarla en la tablet)

Escrita el 1 ene 2027. La tablet reporta lo que tiene sonando y recibe las órdenes en la misma petición (`POST /api/alarmas/tablet`): cada minuto, y cada 10 segundos mientras suena. Se atiende en Hoy, en Agenda › Alarmas o en la plática. Apagar la alarma misma, o marcar hecho el recordatorio, también la calla.

- Apagar o posponer en un equipo vale para todos. Lo que se apague sin red se avisa al volver.
- La tablet informa cuándo copió la lista por última vez. Si pasan más de 10 minutos con una alarma próxima, la portada y la plática avisan que quizá no suene.

## Riesgos

- **La batería de la tablet es el riesgo principal:** no sube de 8 % y se apaga. Apagada, no suena nada. Hay que resolverla antes de confiarle una alarma para despertar; mientras, conservar la del iPhone.
- Una sola tablet es un solo punto de falla. Sumar el iPhone (ntfy) queda fuera por ahora.

## Listo cuando

- «Pon 10 minutos» suena a los 10 minutos con el Wi-Fi apagado después de pedirlo.
- Una alarma de lunes a viernes suena esos días y no el sábado, también tras reiniciar la tablet.
- Apagarla en el teléfono la calla en la tablet en menos de un minuto.
- Las pruebas automáticas cubren días, cambio de mes, zona horaria y cancelaciones.
