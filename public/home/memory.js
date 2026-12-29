// Lo que JARVIS recuerda entre pláticas y lo que se ha gastado: se ve, se corrige y se borra.
import { api, h } from '../assets/common.js';
import { markdown } from '../assets/markdown.js';
import { editar } from './editor.js';

const CATEGORIAS = { preferencia: 'Preferencia', proyecto: 'Proyecto', decision: 'Decisión', rutina: 'Rutina', persona_lugar: 'Persona o lugar', temporal: 'Temporal', general: 'General' };
const fecha = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }), dia = s => fecha.format(new Date(`${s.slice(0, 10)}T12:00`));
const dinero = (n, moneda) => `${n > 0 && n < .01 ? 'menos de $0.01' : `$${n.toFixed(2)}`} ${moneda}`, miles = n => n.toLocaleString('es-MX');

const fila = (texto, nota, alTocar) => h(alTocar ? 'button' : 'div', { class: 'fila', onclick: alTocar }, h('span', {}, texto, h('small', {}, nota)), alTocar && h('b', { 'aria-hidden': 'true' }, '›'));
const lista = (titulo, filas, vacio) => [h('h2', {}, titulo), ...(filas.length ? filas : [h('p', { class: 'vacio' }, vacio)])];

function cambiarRecuerdo(r, repintar) {
  editar({ titulo: 'Recuerdo', valores: r, alBorrar: 'También se borran los resúmenes de pláticas hechos desde que se guardó.', campos: [
    { id: 'texto', nombre: 'Recuerdo', tipo: 'largo', max: 500, requerido: true }, { id: 'categoria', nombre: 'Categoría', tipo: CATEGORIAS },
    { id: 'etiquetas', nombre: 'Etiquetas, separadas por comas', max: 200 }, { id: 'caduca', nombre: 'Último día en que sirve (vacío: no caduca)', tipo: 'date' }],
  async guardar(v) { if (v.categoria === 'temporal' && !v.caduca) throw Error('Un recuerdo temporal necesita fecha.'); await api('PUT', `/recuerdos/${r.id}`, v); repintar(); },
  async borrar() { await api('DELETE', `/recuerdos/${r.id}`); repintar(); } });
}
const verResumen = (r, repintar) => editar({ titulo: 'Resumen de plática', campos: [{ id: 'texto', nombre: dia(r.actualizado), tipo: 'largo', renglones: 7 }], valores: r,
  async borrar() { await api('DELETE', `/platica/resumenes/${r.platica}`); repintar(); } });

/** Los nodos de la memoria; `repintar` se llama después de cambiar algo. */
export async function memoria(repintar) {
  const [recuerdos, resumenes, yo, uso] = await Promise.all(['/recuerdos', '/platica/resumenes', '/platica/personalidad', '/platica/uso'].map(r => api('GET', r)));
  const costo = uso.usd == null ? 'Costo desconocido' : uso.mxn == null ? dinero(uso.usd, 'USD') : `${dinero(uso.mxn, 'MXN')} (${dinero(uso.usd, 'USD')})`;
  return [
    h('h2', {}, 'Uso de este mes'),
    h('p', { class: 'vacio' }, `${costo[0].toUpperCase()}${costo.slice(1)}, calculado. Peticiones: ${miles(uso.peticiones)}. Herramientas usadas: ${miles(uso.herramientas)}. Tokens: ${miles(uso.entrada)} de entrada y ${miles(uso.salida)} de salida. `, h('a', { href: 'https://dev.meta.ai/usage', target: '_blank', rel: 'noopener' }, 'Ver en Meta')),
    ...lista('Recuerdos', recuerdos.map(r => fila(r.texto, [CATEGORIAS[r.categoria], r.etiquetas, `guardado el ${dia(r.guardado)}`, r.caduca && (r.vigente ? `hasta el ${dia(r.caduca)}` : `caducó el ${dia(r.caduca)}, ya no lo usa`)].filter(Boolean).join(', '), () => cambiarRecuerdo(r, repintar))), 'Todavía no hay nada guardado.'),
    ...lista('Resúmenes de pláticas', resumenes.map(r => fila(r.texto, dia(r.actualizado), () => verResumen(r, repintar))), 'Todavía no hay resúmenes. Duran 30 días.'),
    ...lista('Personalidad', yo.perillas.map(p => fila(`${p.id[0].toUpperCase()}${p.id.slice(1)}: ${p.valor} de 100`, p.significa)), ''),
    h('details', {}, h('summary', {}, 'Ver perfil'), h('div', { class: 'suyo' }, yo.perfil ? markdown(yo.perfil) : 'Está vacío.'), h('p', { class: 'vacio' }, 'Lo escribe usted en data/profile.md; JARVIS solo lo lee.')),
  ];
}
