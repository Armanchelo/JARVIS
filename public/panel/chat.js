// La plática del panel y de la portada. Solo vive en esta página: al cerrarla queda el resumen.

import { crearAdjunto, ejecutarAccion, fuentes, preguntar, resumir } from '../assets/chat.js';
import { orden } from '../assets/commands.js';
import { h } from '../assets/common.js';
import { markdown } from '../assets/markdown.js';
import { pideBusqueda } from '../assets/search-request.js';
import { ajusteVoz, cambiarAjusteVoz, conVolumen, crearHabla, VELOCIDADES, VOLUMENES } from '../assets/speech.js';
import { crearVoz } from '../assets/voice.js';

const ESPERA = 180e3;                                                          // con herramientas, el modelo contesta varias veces
const cortada = e => e instanceof TypeError || e.name === 'TimeoutError';

const DEL_PANEL = { escribe: 'Escribe aquí', vacia: 'Escribe para empezar. Al terminar o pasar a reposo se cierra y solo queda un resumen breve.', vaciaVoz: 'Toca el micrófono, habla y tócalo otra vez para enviar. Al terminar o pasar a reposo se cierra y solo queda un resumen breve.', revisa: 'revisa', terminar: 'Terminar' };

/** pinta() rehace el centro; cambio() avisa que JARVIS pudo tocar datos; enReposo() si nadie mira; llevar() si puede cambiar de sección sin que toquen el botón. `varias`: el mensaje puede llevar varios renglones. `adjuntos`: con clip; la app de la tablet no sabe elegir archivos. `voz`: con micrófono; lo dictado se envía solo. */
export function crearPlatica({ pinta, cambio, enReposo, llevar = () => false, textos = DEL_PANEL, varias = false, adjuntos = false, voz = false, salir }) {
  let mensajes = [], id, resumidos = 0, esperando = '', manual = false, dictado = false;

  const lista = h('ul', { id: 'mensajes', 'aria-live': 'polite' });
  const inp = h(varias ? 'textarea' : 'input', { 'aria-label': 'Mensaje para JARVIS', autocomplete: 'off', maxLength: 8000, ...(varias ? { rows: 1 } : { enterKeyHint: 'send' }), oninput() { dictado = false; barra(); }, onkeydown(e) {
    if (!varias || e.key !== 'Enter' || e.shiftKey || e.isComposing || matchMedia('(hover: none)').matches) return;   // en el teléfono, Enter baja de renglón
    e.preventDefault(); forma.requestSubmit();
  } });
  const globo = h('button', { type: 'button', class: 'globo', 'aria-label': 'Buscar en internet', onclick() { manual = !manual; barra(); inp.focus(); },
    innerHTML: '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5.5 5.5 5.5 12.5 0 18M12 3c-5.5 5.5-5.5 12.5 0 18"/></svg>' });
  const enviar = h('button', {}, varias ? h('span', {}, 'Enviar') : 'Enviar');
  const terminar = h('button', { type: 'button', id: 'terminar', class: 'marco', onclick: () => cerrar() }, textos.terminar);
  const forma = h('form', { onsubmit: pregunta }, globo, inp, enviar);
  const adjunto = adjuntos ? crearAdjunto({ zona: forma, avisar: t => avisar(t), cambio: () => barra() }) : null;
  if (adjunto) { forma.prepend(adjunto.nodos[0]); globo.after(...adjunto.nodos.slice(1)); }
  const micro = voz ? crearVoz({ avisar: t => avisar(t), cambio() { if (micro?.estado() === 'abriendo') { habla.callar(); habla.preparar(); } barra(); pinta(); },   // no oye mientras habla: la tablet no cancela el eco
    listo(texto) { inp.value = texto; dictado = true; barra(); forma.requestSubmit(); } }) : null;
  if (micro) enviar.before(micro.boton);
  const falla = h('p', { class: 'falla', role: 'status', hidden: true });                       // aquí y no en el panel: si se cambia de herramienta, al volver sigue
  const avisar = texto => { falla.textContent = texto; falla.hidden = !texto; };
  const habla = crearHabla({ avisar: t => { if (falla.hidden) avisar(t); } });
  const nodos = [terminar, lista, falla, forma];

  const buscar = () => !adjunto?.hay() && (manual || pideBusqueda(inp.value));  // archivos e internet nunca van juntos
  function barra() {
    globo.setAttribute('aria-pressed', String(buscar()));
    const oye = micro?.estado();
    inp.placeholder = oye ? { abriendo: 'Un momento…', oyendo: 'Te escucho…', entendiendo: 'Entendiendo…' }[oye] : adjunto?.hay() ? textos.archivo : buscar() ? '¿Qué busco?' : textos.escribe;
    enviar.disabled = !!esperando || !!oye || !!adjunto?.subiendo(); globo.disabled = !!esperando || !!oye || !!adjunto?.hay(); inp.readOnly = !!esperando || !!oye;
    if (micro) { micro.boton.disabled = !!esperando || oye === 'entendiendo'; enviar.hidden = !inp.value; micro.boton.hidden = !enviar.hidden; }  // uno a la vez: en la tablet no caben los dos
    if (adjunto) adjunto.boton.disabled = !!esperando;
  }
  function pintar() {
    lista.replaceChildren(...mensajes.map(m => m.role === 'user' ? h('li', { class: 'mio' }, m.content, m.archivo && h('small', { class: 'adjunto' }, m.archivo))
      : h('li', { class: 'suyo' }, markdown(m.content, !m.con_archivos), fuentes(m), acciones(m))));
    const nota = micro ? textos.vaciaVoz : textos.vacia;                       // la portada no trae: la barra ya lo dice
    if (!mensajes.length && nota) lista.append(h('li', { class: 'nota' }, nota));
    if (esperando) lista.append(h('li', { class: 'nota' }, esperando));
    terminar.hidden = !mensajes.length || !!esperando;
    barra(); alUltimo(); pinta();
  }
  const alUltimo = () => { const m = [...lista.querySelectorAll('.mio')].at(-1); lista.scrollTop = m ? m.offsetTop : 0; };  // una respuesta larga se lee desde su inicio

  const acciones = m => m.acciones?.length ? h('ul', { class: 'acciones' }, m.acciones.map(a => h('li', {}, h('span', {}, a.texto),
    a.metodo === 'DESCARGAR' ? (adjuntos ? h('a', { class: 'confirmar', href: a.ruta, download: '' }, a.boton) : h('strong', {}, 'Guardada')) :   // la app de la tablet no descarga
      a.usada ? h('strong', {}, a.listo) : h('button', { type: 'button', class: a.boton === 'Deshacer' ? 'marco' : 'confirmar', onclick: e => usar(a, e.currentTarget) }, a.boton)))) : null;
  async function usar(a, boton) {
    boton.disabled = true; avisar('');
    try {
      await ejecutarAccion(a);
      a.usada = true; boton.replaceWith(h('strong', {}, a.listo));
      if (a.metodo === 'UBICACION') { inp.value ||= mensajes.findLast(m => m.role === 'user')?.content ?? ''; barra(); }  // para enviarla de nuevo, ya con la ubicación
    } catch (e) {
      boton.disabled = false;
      avisar(cortada(e) ? 'JARVIS no respondió. Puede que sí se haya hecho.' : `No se pudo ${a.boton.toLowerCase()}. ${e.message}`);
    }
    cambio();
  }

  /** Mueve velocidad o volumen un paso y dice cómo quedó. */
  function mover(clave, opciones, paso, nombre) {
    const k = opciones.findIndex(([v]) => v === ajusteVoz(clave)), sigue = opciones[k + paso];
    if (!sigue) return `${nombre} ya está en lo más ${paso < 0 ? 'bajo' : 'alto'}.`;
    cambiarAjusteVoz(clave, sigue[0]);
    return `${nombre} quedó en «${sigue[1].toLowerCase()}».${ajusteVoz('hablar') === 'si' ? '' : ' La voz está apagada en este equipo.'}`;
  }
  const volumen = paso => conVolumen() ? mover('voz-volumen', VOLUMENES, paso, 'El volumen') : 'En este equipo el volumen se cambia con sus botones.';
  /** Deshace lo último que JARVIS cambió: todo lo de esa respuesta, empezando por el final. */
  async function deshacer() {
    const pendientes = m => (m.acciones ?? []).filter(a => a.boton === 'Deshacer' && !a.usada), m = mensajes.findLast(x => pendientes(x).length);
    if (!m) return 'No hay ningún cambio por deshacer en esta plática.';
    const hechas = [];
    try { for (const a of pendientes(m).reverse()) { await ejecutarAccion(a); a.usada = true; hechas.push(a.texto); } }
    catch (e) { return `${hechas.length ? `Deshice: ${hechas.join('; ')}. Lo demás no se pudo` : 'No se pudo deshacer'}. ${cortada(e) ? 'JARVIS no respondió; puede que sí se haya hecho.' : e.message}`; }
    finally { cambio(); }
    return `Deshice esto: ${hechas.join('; ')}.`;
  }
  /** Cumple una orden de la página. False si aquí no aplica y debe contestar el modelo. */
  async function cumplir(cual, texto) {
    if (cual === 'seguir' && !habla.seguir()) return false;
    inp.value = ''; dictado = false; avisar('');
    if (cual === 'nueva' || cual === 'cerrar' && !salir) { cerrar(); return true; }
    if (cual === 'cerrar') { barra(); salir(); return true; }
    if (cual === 'seguir' || cual === 'callar') { barra(); return true; }
    if (cual === 'apagar' || cual === 'encender') cambiarAjusteVoz('hablar', cual === 'encender' ? 'si' : 'no');
    if (!mensajes.length) id = Date.now();
    mensajes.push({ role: 'user', content: texto });
    if (cual === 'deshacer') { esperando = 'Deshaciendo…'; pintar(); }
    const r = { deshacer, apagar: () => 'Voz apagada en este equipo.', encender: () => 'Voz encendida en este equipo.', lento: () => mover('voz-velocidad', VELOCIDADES, -1, 'La velocidad'),
      rapido: () => mover('voz-velocidad', VELOCIDADES, 1, 'La velocidad'), fuerte: () => volumen(1), quedo: () => volumen(-1) }[cual];
    const content = await r();
    esperando = ''; mensajes.push({ role: 'assistant', content, acciones: [] }); pintar(); habla.di(content);
    return true;
  }

  async function pregunta(e) {
    e.preventDefault();
    const texto = inp.value.trim(), conBusqueda = buscar(), eraManual = manual, voz = dictado, archivo = adjunto?.ruta();
    if (!texto || esperando || micro?.estado() || adjunto?.subiendo()) return;
    const mando = !conBusqueda && !archivo && orden(texto);
    habla.callar(); habla.preparar(mando === 'encender');                      // en el mismo toque: después el iPhone no la deja sonar
    if (mando && await cumplir(mando, texto)) return;
    if (!mensajes.length) id = Date.now();
    mensajes.push({ role: 'user', content: texto, archivo, voz });
    adjunto?.poner(null); inp.value = ''; manual = dictado = false; esperando = conBusqueda ? 'Buscando en internet…' : 'Pensando…';
    if (matchMedia('(hover: none)').matches) inp.blur();                       // baja el teclado para leer la respuesta
    avisar(''); pintar();
    let leer = '';
    try {
      const r = await preguntar(id, mensajes, conBusqueda, AbortSignal.timeout(ESPERA));
      mensajes.push(r); leer = r.content; avisar(r.aviso ?? '');
      if (r.acciones.length) cambio();
    } catch (err) {                                                            // sin respuesta no cuenta: el texto vuelve para reintentar
      mensajes.pop(); inp.value = texto; manual = eraManual; dictado = voz; if (archivo) adjunto.poner({ nombre: archivo, ruta: archivo });
      if (cortada(err)) cambio();
      avisar(cortada(err) ? `Se cortó la conexión. Puede que sí se haya hecho: ${textos.revisa} antes de reenviar.` : `No hubo respuesta. ${err.message}`);
    }
    esperando = '';
    const ida = mensajes.at(-1)?.acciones?.find(a => a.metodo === 'IR' && a.ruta.startsWith('/#') && !a.usada);   // a otra página solo con el botón: al salir se cierra la plática
    if (ida && llevar()) { ida.usada = true; ejecutarAccion(ida); }
    if (enReposo()) return cerrar();
    pintar();
    if (leer) habla.di(leer);
  }

  function guardar() {
    if (mensajes.length < 4 || mensajes.length <= resumidos) return;           // un solo turno no da para resumen
    resumidos = mensajes.length;
    resumir(id, mensajes).catch(() => { resumidos = 0; });
  }
  function cerrar() {
    if (esperando) return;                                                     // al llegar la respuesta se vuelve a revisar
    micro?.cancelar(); habla.callar(); guardar();
    mensajes = []; resumidos = 0; inp.value = ''; manual = dictado = false; adjunto?.poner(null); avisar(''); pintar();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { micro?.cancelar(); guardar(); } });

  return {
    nodos, bocina: habla.boton, decir: habla.di, callar() { micro?.cancelar(); habla.callar(); }, pintar, cerrar, alUltimo, inp, hay: () => mensajes.length > 0,
    esperando: () => !!(esperando || micro?.estado() || habla.hablando()),
    enUso: () => !!(esperando || micro?.estado() || mensajes.length || inp.value || document.activeElement === inp),
    centro: () => micro?.estado() ? ['···', micro.estado() === 'oyendo' ? 'te escucho' : 'un momento'] : esperando ? ['···', 'pensando'] : mensajes.length ? [mensajes.length, mensajes.length === 1 ? 'mensaje' : 'mensajes'] : ['Hola', micro ? 'toca para hablarme' : 'toca para escribirme'],
  };
}
