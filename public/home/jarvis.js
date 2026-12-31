// La sección JARVIS: su personalidad, lo que recuerda entre pláticas y lo que se ha gastado.
import { api, h } from '../assets/common.js';
import { markdown } from '../assets/markdown.js';
import { editar } from './editor.js';

const CATEGORIAS = { preferencia: 'Preferencia', proyecto: 'Proyecto', decision: 'Decisión', rutina: 'Rutina', persona_lugar: 'Persona o lugar', temporal: 'Temporal', general: 'General' };
const fecha = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }), dia = s => fecha.format(new Date(`${s.slice(0, 10)}T12:00`));
const miles = n => n.toLocaleString('es-MX'), vacio = t => h('p', { class: 'vacio' }, t);
export const pesos = n => n > 0 && n < .01 ? 'menos de $0.01' : `$${n.toFixed(2)}`;
const llano = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ---------------------------------------------------------------- Personalidad
/** Se arma una vez y luego solo se actualiza: así quien usa el teclado no pierde su lugar. */
export function crearPersonalidad(alCambiar) {
  const nodo = h('div'), falla = h('p', { class: 'falla', role: 'status' });
  let grupos = null, modos, mandando = 0;
  async function mandar(ruta, cuerpo) {
    mandando++; falla.textContent = '';
    try { await api('PUT', ruta, cuerpo); } catch (e) { falla.textContent = `No se pudo cambiar. ${e.message}`; } finally { mandando--; }
    alCambiar();
  }
  const opcion = (grupo, id, nombre, alElegir) => { const i = h('input', { type: 'radio', name: grupo, value: id, onchange: alElegir }); return { i, nodo: h('label', {}, i, h('span', {}, nombre)) }; };
  function armar(yo) {
    modos = yo.modos.map(m => opcion('modo', m.id, m.nombre, () => mandar(`/platica/modo/${m.id}`)));
    grupos = yo.perillas.filter(p => p.niveles).map(p => {
      const niveles = p.niveles.map(n => opcion(p.id, n.valor, n.nombre, () => { ejemplo.textContent = `«${n.ejemplo}»`; mandar(`/platica/perillas/${p.id}`, { valor: n.valor }); }));
      const ejemplo = h('p', { class: 'ejemplo' });
      return { id: p.id, niveles, ejemplo, nodo: h('fieldset', { class: 'niveles' }, h('legend', {}, p.id[0].toUpperCase() + p.id.slice(1)), h('div', {}, niveles.map(n => n.nodo)), ejemplo) };
    });
    nodo.append(h('fieldset', { class: 'niveles' }, h('legend', {}, 'Modo'), h('div', {}, modos.map(m => m.nodo))), falla, ...grupos.map(g => g.nodo),
      vacio('Siempre: no inventa datos sobre usted, no ironiza con malas noticias, pide confirmación antes de borrar y no toma la iniciativa.'));
  }
  return { nodo, pon(yo) {
    if (mandando) return;                                                      // lo que venía en camino es anterior al toque
    if (!grupos) armar(yo);
    yo.modos.forEach((m, k) => { modos[k].i.checked = m.activo; });
    for (const g of grupos) { const p = yo.perillas.find(x => x.id === g.id); p.niveles.forEach((n, k) => { g.niveles[k].i.checked = k === p.nivel; }); g.ejemplo.textContent = `«${p.niveles[p.nivel].ejemplo}»`; }
  } };
}

// ---------------------------------------------------------------- Memoria
const fila = (texto, nota, alTocar) => h('button', { class: 'fila', onclick: alTocar }, h('span', {}, texto, h('small', {}, nota)), h('b', { 'aria-hidden': 'true' }, '›'));
function cambiarRecuerdo(r, alCambiar) {
  editar({ titulo: 'Recuerdo', valores: r, alBorrar: 'También se borran los resúmenes de pláticas hechos desde que se guardó.', campos: [
    { id: 'texto', nombre: 'Recuerdo', tipo: 'largo', max: 500, requerido: true }, { id: 'categoria', nombre: 'Categoría', tipo: CATEGORIAS },
    { id: 'etiquetas', nombre: 'Etiquetas, separadas por comas', max: 200 }, { id: 'caduca', nombre: 'Último día en que sirve (vacío: no caduca)', tipo: 'date' }],
  async guardar(v) { if (v.categoria === 'temporal' && !v.caduca) throw Error('Un recuerdo temporal necesita fecha.'); await api('PUT', `/recuerdos/${r.id}`, v); alCambiar(); },
  async borrar() { await api('DELETE', `/recuerdos/${r.id}`); alCambiar(); } });
}
const verResumen = (r, alCambiar) => editar({ titulo: 'Resumen de plática', campos: [{ id: 'texto', nombre: dia(r.actualizado), tipo: 'largo', renglones: 7 }], valores: r,
  async borrar() { await api('DELETE', `/platica/resumenes/${r.platica}`); alCambiar(); } });
const notaDe = r => [CATEGORIAS[r.categoria], r.etiquetas, `guardado el ${dia(r.guardado)}`, r.caduca && (r.vigente ? `hasta el ${dia(r.caduca)}` : `caducó el ${dia(r.caduca)}, ya no lo usa`)].filter(Boolean).join(', ');

export function crearMemoria(alCambiar) {
  let datos = null, visto = '';
  const busca = h('input', { type: 'search', placeholder: 'Buscar en la memoria', 'aria-label': 'Buscar en la memoria', oninput: () => llenar() }), lista = h('div'), nodo = h('div', { class: 'memoria' }, busca, lista);
  function llenar() {
    const palabras = llano(busca.value).split(/\s+/).filter(Boolean), va = t => palabras.every(p => llano(t).includes(p));
    const parte = (titulo, filas, nada) => [h('h2', {}, titulo), ...(filas.length ? filas : [vacio(palabras.length ? 'Nada coincide.' : nada)])];
    lista.replaceChildren(
      ...parte('Recuerdos', datos.recuerdos.filter(r => va(`${r.texto} ${CATEGORIAS[r.categoria]} ${r.etiquetas}`)).map(r => fila(r.texto, notaDe(r), () => cambiarRecuerdo(r, alCambiar))), 'Todavía no hay nada guardado.'),
      ...parte('Resúmenes de pláticas', datos.resumenes.filter(r => va(r.texto)).map(r => fila(r.texto, dia(r.actualizado), () => verResumen(r, alCambiar))), 'Todavía no hay resúmenes. Duran 30 días.'),
      h('details', {}, h('summary', {}, 'Ver perfil'), h('div', { class: 'suyo' }, datos.perfil ? markdown(datos.perfil) : 'Está vacío.'), vacio('Lo escribe usted en data/profile.md; JARVIS solo lo lee.')));
  }
  return { nodo, pon(d) { const ahora = JSON.stringify(d); if (ahora === visto) return; visto = ahora; datos = d; llenar(); } };
}

// ---------------------------------------------------------------- Uso
const cambiarTope = (uso, alCambiar) => editar({ titulo: 'Tope del mes', campos: [{ id: 'pesos', nombre: 'Pesos al mes (vacío: sin aviso)', tipo: 'number', ejemplo: '100' }], valores: { pesos: uso.tope ?? '' },
  async guardar(v) { if (v.pesos && !(v.pesos > 0)) throw Error('Escriba una cantidad mayor que cero.'); await api('PUT', '/ajustes/tope', { pesos: v.pesos ? Number(v.pesos) : null }); alCambiar(); } });
export const resumenUso = u => u.mxn == null ? 'Costo desconocido' : u.tope ? `${pesos(u.mxn)} de ${pesos(u.tope)} este mes` : `${pesos(u.mxn)} pesos este mes`;
export function hojaUso(u, alCambiar) {
  const cifra = (valor, nombre) => h('div', { class: 'cifra' }, h('b', {}, valor), h('span', {}, nombre)), dato = (nombre, valor, nota) => h('div', { class: 'fila' }, h('span', {}, nombre, nota && h('small', {}, nota)), h('b', {}, valor));
  return [
    h('div', { class: 'cifras' }, cifra(u.mxn == null ? 'Sin dato' : pesos(u.mxn), 'Pesos este mes, calculado'), u.tope && u.mxn != null && cifra(`${Math.round(100 * u.mxn / u.tope)} %`, 'Del tope')),
    h('button', { class: `fila ${u.aviso ? 'vencido' : ''}`, onclick: () => cambiarTope(u, alCambiar) }, h('span', {}, 'Tope del mes', h('small', {}, u.aviso ? `${u.aviso} JARVIS sigue funcionando.` : 'Avisa al 80 % y al 100 %. No detiene a JARVIS.')), h('b', {}, u.tope ? pesos(u.tope) : 'Sin tope')),
    dato('Peticiones al modelo', miles(u.peticiones)), dato('Herramientas usadas', miles(u.herramientas), 'Consultas, cambios y búsquedas en internet'),
    dato('Tokens', miles(u.entrada + u.salida), `${miles(u.entrada)} de entrada y ${miles(u.salida)} de salida`),
    h('a', { class: 'fila', href: 'https://dev.meta.ai/usage', target: '_blank', rel: 'noopener' }, h('span', {}, 'Ver el cobro real en Meta'), h('b', { 'aria-hidden': 'true' }, '›')),
  ];
}
