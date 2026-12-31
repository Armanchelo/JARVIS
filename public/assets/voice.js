// Dictar un mensaje: graba el micrófono y JARVIS lo convierte en texto con Whisper, sin salir de casa.

import { h } from './common.js';

const HZ = 16000;                                                              // lo que entiende Whisper
const MAXIMO = 14e3;                                                           // Whisper corre recortado a 15 s: más largo, perdería el final
const ESPERA = 40e3;

/** Muestras de -1 a 1 en un WAV mono de 16 bits. */
export function aWav(muestras) {
  const v = new DataView(new ArrayBuffer(44 + muestras.length * 2));
  const letras = (en, t) => [...t].forEach((c, i) => v.setUint8(en + i, c.charCodeAt(0)));
  letras(0, 'RIFF'); v.setUint32(4, 36 + muestras.length * 2, true); letras(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, HZ, true); v.setUint32(28, HZ * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); letras(36, 'data'); v.setUint32(40, muestras.length * 2, true);
  muestras.forEach((m, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, m)) * 32767, true));
  return v.buffer;
}

const MOTIVOS = { NotAllowedError: 'No hay permiso para usar el micrófono.', NotFoundError: 'Este equipo no tiene micrófono.', NotReadableError: 'Otro programa está usando el micrófono.' };

/** Botón de micrófono: un toque empieza y otro termina. listo(texto) recibe lo que se entendió. Sin micrófono disponible devuelve null. */
export function crearVoz({ avisar, cambio, listo }) {
  if (!navigator.mediaDevices?.getUserMedia) return null;                      // hace falta HTTPS
  let estado = '', turno = 0, soltar = () => {};                               // estado: '', 'abriendo', 'oyendo' o 'entendiendo'
  const boton = h('button', { type: 'button', class: 'globo micro', onclick: () => estado === 'oyendo' ? soltar() : estado || empezar(),
    innerHTML: '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
  const marcar = () => { boton.setAttribute('aria-pressed', String(estado === 'oyendo')); boton.setAttribute('aria-label', estado === 'oyendo' ? 'Terminar de hablar' : 'Hablar'); };
  const pasar = a => { estado = a; marcar(); cambio(); };
  /** Graba hasta que se toca el botón, se cancela o se acaba el tiempo. */
  async function grabar(vigente) {
    // Sin volumen automático: sube el ruido del cuarto y el servidor ya no distingue el silencio.
    const pistas = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: false } });
    let corte;
    try {
      if (!vigente()) return null;
      const g = new MediaRecorder(pistas), trozos = [];
      const fin = new Promise((ok, mal) => { g.onstop = ok; g.onerror = e => mal(e.error ?? new Error('Falló la grabación.')); });
      g.ondataavailable = e => trozos.push(e.data);
      soltar = () => { if (g.state !== 'inactive') g.stop(); };
      g.start(); corte = setTimeout(soltar, MAXIMO); pasar('oyendo');
      await fin;
      return new Blob(trozos);
    } finally { clearTimeout(corte); soltar = () => {}; pistas.getTracks().forEach(p => p.stop()); }
  }
  async function empezar() {
    const mio = ++turno, vigente = () => mio === turno;
    avisar(''); pasar('abriendo');
    try {
      const grabado = await grabar(vigente);
      if (!vigente()) return;
      pasar('entendiendo');
      const sonido = await new OfflineAudioContext(1, 1, HZ).decodeAudioData(await grabado.arrayBuffer());  // también lo pasa a 16 kHz
      const r = await fetch('/api/voz', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: aWav(sonido.getChannelData(0)), signal: AbortSignal.timeout(ESPERA) });
      const d = await r.json().catch(() => null);
      if (!vigente()) return;
      pasar('');
      if (r.ok && d?.texto) listo(d.texto);
      else avisar(typeof d?.detail === 'string' ? d.detail : `No se pudo entender el audio (${r.status}).`);
    } catch (e) {
      if (!vigente()) return;
      pasar('');
      avisar(MOTIVOS[e.name] ?? (e instanceof TypeError || e.name === 'TimeoutError' ? 'JARVIS no respondió. Intenta otra vez.' : 'No se pudo grabar. Intenta otra vez.'));
    }
  }
  function cancelar() { if (estado) { turno++; soltar(); pasar(''); } }
  marcar();
  return { boton, cancelar, estado: () => estado };
}
