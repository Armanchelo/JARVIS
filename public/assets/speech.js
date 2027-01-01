// JARVIS lee sus respuestas en voz alta: aquí se limpia el texto, se parte en frases y se tocan una tras otra. El audio lo hace api/speak.py.

import { h } from './common.js';
import { arbol } from './markdown.js';
import { aWav } from './voice.js';

const MAXIMO = 300;                                                            // letras: unos 20 s. El resto queda en pantalla
const CORTA = 60;                                                              // las frases más cortas se juntan con la que sigue
const ESPERA = 40e3;
const BLOQUES = ['p', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'br', 'hr'];

/** Lo que se lee de una respuesta en Markdown, en trozos. Tablas, código y direcciones no se leen. `tanda`: 0 es el inicio; las demás, lo que se oye con «sigue leyendo». */
export function frases(md, tanda = 0) {
  let falta = false;
  const decir = x => {
    if (typeof x === 'string') return x;
    const [etiqueta, ...resto] = x, texto = () => resto.filter(y => y.constructor !== Object).map(decir).join('');
    if (etiqueta === 'pre' || etiqueta === 'div' || etiqueta === 'a' && resto[0].href === resto[1]) { falta = true; return etiqueta === 'a' ? '' : '\n'; }
    return BLOQUES.includes(etiqueta) ? `\n${texto()}\n` : texto();
  };
  const partir = new Intl.Segmenter('es', { granularity: 'sentence' });
  const todas = arbol(md).map(decir).join('').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim()).filter(l => /[\p{L}\p{N}]/u.test(l)).map(l => /[.!?…:;,]["»”)]*$/.test(l) ? l : `${l}.`)
    .flatMap(l => [...partir.segment(l)].map(s => s.segment.trim()));
  const tandas = [[]];
  let total = 0;
  for (let f of todas) {
    if (f.length > MAXIMO) { falta = true; f = `${f.slice(0, MAXIMO).replace(/\s+\S*$/, '')}…`; }
    if (total && total + f.length > MAXIMO) { tandas.push([]); total = 0; }
    total += f.length;
    const trozos = tandas.at(-1);
    if (trozos.length && trozos.at(-1).length < CORTA) trozos.push(`${trozos.pop()} ${f}`); else trozos.push(f);
  }
  const trozos = tandas[tanda];
  if (!trozos) return [];
  if (falta || tandas[tanda + 1]) trozos.push(trozos.length ? 'El resto está en pantalla.' : 'La respuesta está en pantalla.');
  return trozos;
}

// Los ajustes de este equipo. Las horas de silencio son de todos y las aplica el servidor.
const GUARDADO = { hablar: 'no', 'voz-velocidad': '1', 'voz-volumen': '1' };
export const ajusteVoz = clave => localStorage.getItem(clave) ?? GUARDADO[clave];
export function cambiarAjusteVoz(clave, valor) { localStorage.setItem(clave, valor); dispatchEvent(new Event('ajuste-voz')); }

export const VELOCIDADES = [['0.9', 'Lenta'], ['1', 'Normal'], ['1.15', 'Rápida']], VOLUMENES = [['0.35', 'Bajo'], ['0.65', 'Medio'], ['1', 'Alto']];
export const conVolumen = () => { const a = new Audio(); a.volume = .5; return a.volume === .5; };   // en el iPhone solo mandan sus botones

/** Un trozo en audio, o null si son horas de silencio. */
async function pedir(texto, signal, probar) {
  const r = await fetch('/api/hablar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto, probar }), signal });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail ?? `No se pudo hablar (${r.status}).`);
  return r.status === 204 ? null : r.blob();
}

/** Bocina: enciende o apaga la voz en este equipo y, mientras habla, la calla. */
export function crearHabla({ avisar }) {
  const audio = new Audio();                                                   // siempre el mismo: el iPhone y la tablet solo dejan sonar al que ya sonó con un toque
  const activa = () => ajusteVoz('hablar') === 'si';
  let turno = null, mudo, ultimo = { md: '', tanda: 0 };                       // por dónde va la lectura
  const boton = h('button', { type: 'button', class: 'globo bocina', onclick() {
    if (turno) return callar();
    cambiarAjusteVoz('hablar', activa() ? 'no' : 'si'); preparar();
  } });
  function marcar() {
    boton.setAttribute('aria-pressed', String(activa())); boton.title = turno ? 'Callar' : 'Leer las respuestas en voz alta'; boton.setAttribute('aria-label', boton.title);
    boton.innerHTML = `<svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><path d="${turno ? 'M5.500 5.500h13v13h-13z' : `M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z${activa() ? 'M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11' : 'M16 9.500l5 5M21 9.500l-5 5'}`}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  /** Se llama dentro de un toque: suena un instante en silencio para que después el navegador deje hablar. */
  function preparar(probar) {
    if (!(probar || activa()) || turno) return;
    audio.src = mudo ??= URL.createObjectURL(new Blob([aWav(new Float32Array(800))], { type: 'audio/wav' }));
    audio.play().catch(() => {});
  }
  function callar() { if (!turno) return; turno.abort(); turno = null; audio.pause(); marcar(); }
  async function tocar(sonido, signal) {
    signal.throwIfAborted();
    const url = URL.createObjectURL(sonido);
    try {
      const fin = new Promise((ok, mal) => {
        audio.onended = ok; audio.onerror = () => mal(new Error('No se pudo reproducir la voz.'));
        signal.addEventListener('abort', () => mal(signal.reason), { once: true });
      });
      audio.src = url; audio.playbackRate = Number(ajusteVoz('voz-velocidad')); audio.volume = Number(ajusteVoz('voz-volumen'));
      await Promise.all([audio.play(), fin]);
    } finally { audio.onended = audio.onerror = null; URL.revokeObjectURL(url); }
  }
  /** `probar` suena siempre, y si falla devuelve el motivo en vez de avisar en la plática. */
  async function di(md, probar = false, tanda = 0) {
    callar();
    if (!probar) ultimo = { md, tanda };
    if (probar) preparar(true);
    const trozos = probar || activa() && !document.hidden ? frases(md, tanda) : [];
    if (!trozos.length) return;
    const mio = turno = new AbortController(), reloj = setTimeout(() => mio.abort(new Error('La voz de JARVIS no respondió.')), ESPERA);
    marcar();
    try {
      let sigue = pedir(trozos[0], mio.signal, probar);
      for (let i = 0; i < trozos.length; i++) {
        const sonido = await sigue;
        clearTimeout(reloj);
        if (!sonido) break;
        sigue = trozos[i + 1] && pedir(trozos[i + 1], mio.signal, probar);             // la que sigue se prepara mientras suena esta
        sigue?.catch(() => {});
        await tocar(sonido, mio.signal);
      }
      if (!probar) ultimo.tanda = tanda + 1;                                   // si la callaron a medias, se repite esta
    } catch (e) {
      if (turno !== mio) return;
      const motivo = e.name === 'NotAllowedError' ? 'El navegador no dejó sonar la voz.' : e instanceof TypeError ? 'JARVIS no pudo hablar: se cortó la conexión.' : e.message;
      if (probar) return motivo;
      avisar(motivo);
    } finally { clearTimeout(reloj); if (turno === mio) { turno = null; marcar(); } }
  }
  /** «Sigue leyendo». False si no hay más que leer. */
  function seguir() { const { md, tanda } = ultimo; if (!activa() || !frases(md, tanda).length) return false; di(md, false, tanda); return true; }
  document.addEventListener('visibilitychange', () => { if (document.hidden) callar(); });
  addEventListener('ajuste-voz', marcar);
  marcar();
  return { boton, di, seguir, callar, preparar, hablando: () => !!turno };
}
