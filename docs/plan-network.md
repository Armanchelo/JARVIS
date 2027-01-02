# Plan: quién está conectado a la red de la casa

**Estado:** propuesta del 2 ene 2027, sin aprobar. Decidido por el dueño (2 ene 2027): la vista va en Servidor, el panel de la tablet la tiene como opción y no hace falta vigilar si `jarvis` cambia de Wi-Fi.

Una vista que muestre qué aparatos están en el Wi-Fi de la casa en este momento, cuándo llegaron o se fueron, y que deje ponerles un alias («Tele de la sala», «Teléfono de Demian»), tanto desde la vista como pidiéndoselo a la plática.

| Fase | Resultado | Tamaño |
|---|---|---|
| 1 | JARVIS revisa la red sola y guarda lo que ve; `/api/red` lo da | Media |
| 2 | Servidor › Red: la lista en vivo, con alias que se editan ahí | Media |
| 3 | La plática contesta «¿quién está en casa?» y pone alias | Chica |
| 4 | Al llegar a casa, JARVIS saluda al dueño en la tablet | Media |

## Reglas propuestas

| Tema | Propuesta |
|---|---|
| Quién revisa | `jarvis`, que está en la misma red (192.168.1.88). La PC de desarrollo solo lo simula |
| Qué hace | Solo lo que cualquier aparato de la red ya ve: ping a las 254 direcciones, la tabla ARP, y los nombres que los aparatos anuncian (mDNS y SSDP). No escanea puertos, no entra a ningún aparato, no escucha tráfico ajeno |
| Cada cuánto | La tabla ARP cada minuto (no cuesta nada); el barrido con ping y los nombres cada 5 minutos |
| En línea | Si respondió en los últimos 10 minutos. Los teléfonos dormidos dejan de contestar el ping: se ven como «visto hace 8 min», no como ausentes |
| Cómo se reconoce un aparato | Por su MAC, no por su IP (el módem reparte las IP y pueden cambiar) |
| Fabricante | De la lista pública de la IEEE, descargada completa una vez en `data/`: no se manda ninguna MAC a internet |
| Alias | Uno por aparato, con nota opcional. Se pone en la vista o en la plática, y se puede deshacer |
| Llegadas y salidas | Se anotan cuando un aparato aparece o lleva 10 minutos sin verse; se guardan 30 días |

## Fase 1: revisar y guardar

- `api/network.py`, aparte como `windows_status.py`. En Linux lee `/proc/net/arp` y corre `ping -c1 -W1` en paralelo (sin dependencias nuevas; `fping` no viene en Fedora). En Windows usa `arp -a` para probar en la PC.
- Nombres: consulta mDNS y SSDP como `inventario.py` (escrito el 2 ene 2027 en la PC). Si un aparato no anuncia nada, queda solo con fabricante.
- Tablas en `data/jarvis.db`: `red_aparatos` (mac, alias, nota, fabricante, nombre anunciado, última IP, primera y última vez visto) y `red_eventos` (mac, llegó o se fue, cuándo).
- Rutas:
  - `GET /api/red`: la lista, con `en_linea`, y los eventos de las últimas 24 h.
  - `PUT /api/red/{mac}` `{alias, nota}`: cambia el alias; `null` lo quita.
  - `DELETE /api/red/{mac}`: olvida un aparato y sus eventos (vuelve a salir si se conecta).
- La revisión corre dentro de la API, en una tarea de fondo. `jarvis` solo usa el Wi-Fi de la casa, así que no se vigila si cambia de red.
- Prueba: `tests/test_network.py` con tablas ARP falsas: aparato nuevo, IP que cambia, aparato que se va y vuelve, MAC aleatoria, alias que se pone y se quita.

## Fase 2: Servidor › Red

- Una parte nueva de la sección Servidor en `SECCIONES` (`home.js`), junto a los equipos de Tailscale, y también en `SECCIONES` de `api/tools.py` para que la plática pueda llevar a ella.
- Se lee cada 30 segundos mientras está abierta. Arriba, cuántos hay en línea; luego la lista: alias (o fabricante si no tiene), IP, «en línea» o «visto hace…», y desde cuándo.
- Tocar un aparato abre `editar()` (`editor.js`) con alias y nota, como todo lo demás. Borrar pide confirmación.
- Los que no tienen alias van al final, marcados como «sin nombre», para que sea fácil reconocer a los nuevos.
- En el panel de la tablet, como herramienta opcional de la rueda: la lista en línea, con alias. Los alias se cambian en la portada o en la plática.
- Se revisa en los cuatro tamaños de siempre.

## Fase 3: la plática

- `consultar_red`: quién está en línea, quién llegó o se fue hoy, y lo que se sabe de un aparato. Es de consulta: va en `CON_ARCHIVO_LEIDO`.
- `poner_alias`: recibe la MAC, la IP o el alias actual («ponle Tele de la sala al .70»). Con «Deshacer», como todo lo que cambia datos. Si la IP o el nombre coincide con más de uno, pregunta cuál.
- Olvidar un aparato solo se propone (botón), como todo lo que se borra.
- Tema nuevo `red` en `TEMAS` (`app.py`), nivel más alto 2, en `NECESITA` y `TEMA_CONSULTA`. Así el dueño puede dejar a la plática en solo leer.

## Fase 4: llegadas

Excepción a «nunca habla primero», decidida por el dueño el 2 ene 2027: **solo este saludo y solo en la tablet.** Nada más habla sin que se le pida.

- **Quién cuenta:** los aparatos marcados como «avisar al llegar» en su alias. Al principio, solo el iPhone del dueño (hoy en .82).
- **Cuándo es llegada:** el aparato vuelve después de estar ausente al menos un tiempo ajustable en Servidor › Red (por defecto 1 hora). Con menos tiempo, nada.
- **Confirmación con Tailscale:** si el iPhone sigue en línea por Tailscale con una IP pública distinta a la de la casa, no estaba en casa; si salió por la misma, probablemente nunca se fue y solo dormía. Se usa para no saludar por error (?): se comprueba en la fase 1 si sirve.
- **Qué dice:** corto y con el tono de siempre: saludo según la hora, clima, pendientes de hoy y la próxima alarma. Se arma sin el modelo, para que no gaste ni tarde.
- **Cómo suena:** la tablet lo recibe en su sincronización de cada minuto (la de las alarmas) y lo lee con `/api/hablar`. Respeta las horas de silencio: en ellas solo sale en pantalla.
- **Un saludo a la vez:** si hay otro en los últimos 30 minutos, no repite.
- **Se apaga** desde Servidor › Red, y también en la plática («ya no me saludes»).
- **Antes de construirla:** medir en la fase 1 cuánto tiempo pasa el iPhone dormido sin aparecer, para fijar un umbral que no salude al salir del baño.
- **Más adelante**, sin plan todavía: encender la luz (ESP32) o la tele al llegar, y avisos al salir (ntfy).

## Privacidad

- La lista dice quién está en casa y a qué hora llega. Se queda en `data/jarvis.db`, detrás de Tailscale, como lo demás. **Las MAC y los alias nunca van a git:** el repo es público.
- Los aparatos de visitas también aparecen. No se les pone nombre de persona sin que el dueño lo decida; la plática no los menciona si no se le pregunta.
- Los aparatos que el dueño no ha confirmado como suyos (p. ej. las teles .79 y .81) solo se listan: nunca se les manda nada.

## Límites conocidos

- **MAC aleatorias:** iPhone y Android usan una MAC privada por red. Suele durar mientras no se olvide la red, pero iOS puede rotarla: el alias se pierde y el aparato sale como nuevo. Para los teléfonos de la casa conviene apagar «Dirección privada» en esa red.
- Un aparato que no contesta ping ni anuncia nada (algunos teléfonos en reposo) solo se ve cuando habla con el módem. El módem tiene la lista completa, pero pide su contraseña; queda fuera por ahora.
- El Wi-Fi de `jarvis` es débil: si se desconecta, la vista lo dice («sin revisar desde…») en vez de mostrar a todos como idos.
- Con `jarvis` apagada no hay nada que ver; al volver no se inventan eventos del tiempo apagado.

## Listo cuando

- Prender el Wi-Fi de un teléfono lo hace aparecer en menos de 5 minutos, y apagarlo lo marca como ido a los 10.
- Un alias puesto en la vista lo usa la plática, y uno puesto en la plática sale en la vista.
- «Deshaz eso» quita un alias recién puesto.
- Cambiarle la IP a un aparato conserva su alias.
- Llegar a casa tras más de una hora fuera hace que la tablet salude una vez; dejar el iPhone quieto en la casa una hora no.
