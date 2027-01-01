// La sección JARVIS: su personalidad, lo que sabe de usted, lo que tiene permitido, lo que recuerda entre pláticas y lo que se ha gastado.
import { api, h } from '../assets/common.js';
import { markdown } from '../assets/markdown.js';
import { ajusteVoz, cambiarAjusteVoz } from '../assets/speech.js';
import { editar } from './editor.js';

const CATEGORIAS = { preferencia: 'Preferencia', proyecto: 'Proyecto', decision: 'Decisión', rutina: 'Rutina', persona_lugar: 'Persona o lugar', temporal: 'Temporal', general: 'General' };
const fecha = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }), dia = s => fecha.format(new Date(`${s.slice(0, 10)}T12:00`));
const miles = n => n.toLocaleString('es-MX'), vacio = t => h('p', { class: 'vacio' }, t);
export const pesos = n => n > 0 && n < .01 ? 'menos de $0.01' : `$${n.toFixed(2)}`;
const llano = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ---------------------------------------------------------------- Personalidad
const opcion = (grupo, id, nombre, alElegir) => { const i = h('input', { type: 'radio', name: grupo, value: id, onchange: alElegir }); return { i, nodo: h('label', {}, i, h('span', {}, nombre)) }; };
function crearEnvio(alCambiar) {
  const falla = h('p', { class: 'falla', role: 'status' }); let mandando = 0;
  return { falla, ocupado: () => mandando > 0, async mandar(ruta, cuerpo) {
    mandando++; falla.textContent = '';
    try { await api('PUT', ruta, cuerpo); } catch (e) { falla.textContent = `No se pudo cambiar. ${e.message}`; } finally { mandando--; }
    alCambiar();
  } };
}

/** Se arma una vez y luego solo se actualiza: así quien usa el teclado no pierde su lugar. */
export function crearPersonalidad(alCambiar) {
  const nodo = h('div', { class: 'perillas' }), { falla, mandar, ocupado } = crearEnvio(alCambiar);
  let grupos = null, modos;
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
    if (ocupado()) return;                                                     // lo que venía en camino es anterior al toque
    if (!grupos) armar(yo);
    yo.modos.forEach((m, k) => { modos[k].i.checked = m.activo; });
    for (const g of grupos) { const p = yo.perillas.find(x => x.id === g.id); p.niveles.forEach((n, k) => { g.niveles[k].i.checked = k === p.nivel; }); g.ejemplo.textContent = `«${p.niveles[p.nivel].ejemplo}»`; }
  } };
}

// ---------------------------------------------------------------- Permisos
export const resumenPermisos = lista => { const n = lista.filter(t => t.nivel < t.niveles.length - 1).length; return n ? `${n} de ${lista.length} con límite` : 'Sin límites'; };
export function crearPermisos(alCambiar) {
  const nodo = h('div'), { falla, mandar, ocupado } = crearEnvio(alCambiar);
  let grupos = null;
  function armar(lista) {
    grupos = lista.map(t => t.niveles.map((n, k) => opcion(`permiso-${t.id}`, k, n, () => mandar(`/platica/permisos/${t.id}`, { nivel: k }))));
    nodo.append(vacio('Lo que JARVIS puede hacer en la plática, en todos sus equipos. Él no puede cambiarlo.'), falla,
      ...lista.map((t, k) => h('fieldset', { class: 'niveles' }, h('legend', {}, t.nombre), h('div', {}, grupos[k].map(o => o.nodo)), h('p', { class: 'ejemplo' }, t.abarca))),
      vacio('Después de leer un archivo, esa plática solo consulta, sin importar lo que elija aquí.'));
  }
  return { nodo, pon(lista) {
    if (ocupado()) return;
    if (!grupos) armar(lista);
    lista.forEach((t, k) => grupos[k].forEach((o, n) => { o.i.checked = n === t.nivel; }));
  } };
}

// ---------------------------------------------------------------- Voz
const hora = new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit' }), a_las = t => hora.format(new Date(`2026-01-01T${t}`));
const textoSilencio = s => s ? `De ${a_las(s.desde)} a ${a_las(s.hasta)}` : 'Sin horas de silencio';
export const resumenVoz = v => `${ajusteVoz('hablar') === 'si' ? 'Encendida' : 'Apagada'} en este equipo${v.silencio ? `. Silencio: ${textoSilencio(v.silencio).toLowerCase()}` : ''}`;
const cambiarSilencio = (s, alCambiar) => editar({ titulo: 'Horas de silencio', campos: [{ id: 'desde', nombre: 'Desde', tipo: 'time' }, { id: 'hasta', nombre: 'Hasta (vacías las dos: sin silencio)', tipo: 'time' }], valores: s ?? { desde: '22:00', hasta: '07:00' },
  async guardar(v) { if (!v.desde !== !v.hasta) throw Error('Ponga las dos horas, o ninguna.'); await api('PUT', '/platica/voz', v.desde ? v : null); alCambiar(); } });
/** decir(texto, true) habla aunque la voz esté apagada o en horas de silencio. */
export function crearHojaVoz(alCambiar, decir) {
  const conVolumen = (() => { const a = new Audio(); a.volume = .5; return a.volume === .5; })();   // en el iPhone solo mandan sus botones
  const grupos = [['hablar', 'Leer las respuestas en este equipo', [['no', 'No'], ['si', 'Sí']]], ['voz-velocidad', 'Velocidad', [['0.9', 'Lenta'], ['1', 'Normal'], ['1.15', 'Rápida']]],
    ...(conVolumen ? [['voz-volumen', 'Volumen', [['0.35', 'Bajo'], ['0.65', 'Medio'], ['1', 'Alto']]]] : [])].map(([clave, nombre, opciones]) => ({ clave, nombre, opciones: opciones.map(([v, t]) => opcion(clave, v, t, () => { cambiarAjusteVoz(clave, v); alCambiar(); })) }));
  const silencio = h('div'), falla = h('p', { class: 'falla', role: 'status' });
  const nodo = h('div', {}, vacio('Lee las primeras frases de cada respuesta; el resto queda en pantalla. La voz se hace en casa y no sale a internet.'),
    grupos.map(g => h('fieldset', { class: 'niveles' }, h('legend', {}, g.nombre), h('div', {}, g.opciones.map(o => o.nodo)))),
    h('button', { type: 'button', class: 'portal', async onclick() { falla.textContent = ''; falla.textContent = await decir('Buenas noches, señor. Así me oirá en este equipo.', true) ?? ''; } }, 'Probar la voz'), falla, silencio);
  return { nodo, pon(v) {
    for (const g of grupos) for (const o of g.opciones) o.i.checked = o.i.value === ajusteVoz(g.clave);
    silencio.replaceChildren(fila('Horas de silencio', `${textoSilencio(v.silencio)}, en todos los equipos`, () => cambiarSilencio(v.silencio, alCambiar)));
  } };
}

// ---------------------------------------------------------------- Sobre mí
export const resumenPerfil = p => { const n = p.apartados.filter(a => a.texto).length; return n ? `${n} de ${p.apartados.length} apartados` : 'Está vacío'; };
export function crearSobreMi(alCambiar) {
  const lista = h('div'), falla = h('p', { class: 'falla', role: 'status' }), lee = h('div', { class: 'suyo' });
  const recuperar = h('button', { type: 'button', class: 'portal', async onclick() {
    recuperar.disabled = true; falla.textContent = '';
    try { await api('POST', '/perfil/recuperar', { version: datos.version }); } catch (e) { falla.textContent = `No se pudo recuperar. ${e.message}`; }
    recuperar.disabled = false; alCambiar();
  } }, 'Regresar a la versión anterior');
  const nodo = h('div', { class: 'sobre-mi' }, lista, falla, recuperar, h('details', {}, h('summary', {}, 'Ver cómo lo lee JARVIS'), lee));
  let datos = null;
  const cambiar = (a, n) => { const { version } = datos; editar({ titulo: a.titulo, valores: a, campos: [{ id: 'texto', nombre: 'JARVIS lo lee en cada mensaje', tipo: 'largo', renglones: 7, max: 2000, ejemplo: a.ejemplo && `Ejemplo: ${a.ejemplo}` }],
    async guardar(v) { await api('PUT', `/perfil/apartados/${n}`, { version, texto: v.texto }); alCambiar(); } }); };
  return { nodo, pon(d) {
    if (d.version === datos?.version && d.hay_anterior === datos.hay_anterior) return;
    datos = d; recuperar.hidden = !d.hay_anterior;
    lista.replaceChildren(...d.apartados.map((a, n) => h('button', { class: 'nota', onclick: () => cambiar(a, n) }, h('span', {}, a.titulo), h('span', { class: 'mas' }, a.texto || 'Sin escribir'))));
    lee.replaceChildren(d.como_lo_lee ? markdown(d.como_lo_lee) : vacio('Nada: está vacío.'));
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
      ...parte('Resúmenes de pláticas', datos.resumenes.filter(r => va(r.texto)).map(r => fila(r.texto, dia(r.actualizado), () => verResumen(r, alCambiar))), 'Todavía no hay resúmenes. Duran 30 días.'));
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
