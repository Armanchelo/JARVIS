// Portada: un círculo graduado con las secciones; si una tiene más adentro, le sale un segundo círculo.
import { api, CLIMA, cuandoTexto, diaDe, diasTexto, duracion, faltan, faltanEventos, fechaDe, h, haceTexto, horaDe, lugarSismo } from '../assets/common.js';
import { faseLuna, siguiente, vuelta } from '../panel/logic.js';
import { crearFondo, crearNube, formaNotas, formaSismos, proyectar } from './cloud.js';
import { crearPlatica } from '../panel/chat.js';
import { editar } from './editor.js';
import { crearTablero } from './gauges.js';
import { areaEn, AREAS, crearMaqueta, enArea, enCuarto, formaCasa, rotulos } from './house.js';
import { crearHojaVoz, crearMemoria, crearPermisos, crearPersonalidad, crearSobreMi, hojaUso, resumenPerfil, resumenPermisos, resumenUso, resumenVoz } from './jarvis.js';

const $ = s => document.querySelector(s), svg = t => `<svg viewBox="0 0 24 24" aria-hidden="true">${t}</svg>`;
const datos = {};

// ---------------------------------------------------------------- Piezas
const fila = (nombre, valor, detalle, clase = '') => h('div', { class: `fila ${clase}` }, h('span', {}, nombre, detalle && h('small', {}, detalle)), valor != null && h('b', {}, valor));
const cifra = (valor, nombre) => h('div', { class: 'cifra' }, h('b', {}, valor), h('span', {}, nombre));
const vacio = t => h('p', { class: 'vacio' }, t);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const vivos = nombre => datos[nombre].filter(t => !t.hecho || t.reciente);
const porVenir = () => faltanEventos(datos.calendario);
function evento(e, hoy) {
  const unDia = e.inicio.slice(0, 10) === e.fin.slice(0, 10), sigue = e.inicio.slice(0, 10) < hoy;   // sigue: empezó otro día
  const fin = !unDia ? `Hasta: ${diaDe(e.fin)}${e.todo_el_dia ? '' : `, ${horaDe(e.fin)}`}` : e.fin !== e.inicio && `Hasta las ${horaDe(e.fin)}`;
  return fila(e.titulo, e.todo_el_dia ? 'Todo el día' : sigue ? 'En curso' : horaDe(e.inicio), [fin, e.lugar].filter(Boolean).join(' · '));
}
/** Lo que falta del calendario, por día. */
function hojaCalendario() {
  const c = datos.calendario, hoy = fechaDe(new Date()), dias = new Map();
  if (!c) return [vacio('No se pudo leer el calendario.')];
  if (!c.configurado) return [vacio('Falta la dirección del calendario: CALENDAR_URL en api/.env.')];
  if (!c.leido && !c.falla) return [vacio('Leyendo el calendario…')];
  for (const e of porVenir()) { const d = e.inicio.slice(0, 10) < hoy ? hoy : e.inicio.slice(0, 10); dias.set(d, [...dias.get(d) ?? [], evento(e, hoy)]); }
  return [c.falla && vacio(c.leido ? `No se pudo actualizar. Esto es de ${haceTexto(c.leido)}.` : 'No se pudo leer el calendario. Revise la dirección o la conexión.'),
    ...[...dias].flatMap(([d, filas]) => [h('h2', {}, diaDe(d)), ...filas]), !dias.size && c.leido && vacio('Nada en los próximos 30 días.')];
}
/** Un temporizador con su cuenta atrás, o una alarma que se prende y se apaga. */
function alarma(a) {
  const cambia = (...x) => api(...x).then(() => pedir(seccion()), () => estado(false));
  if (a.tipo === 'temporizador') return h('div', { class: 'fila tarea' }, h('span', {}, a.texto || 'Temporizador', h('small', {}, `Termina a las ${horaDe(a.cuando)}`)), h('b', { 'data-fin': a.cuando }, faltan(a.cuando)),
    h('button', { class: 'lapiz', title: 'Cancelar', 'aria-label': `Cancelar: ${a.texto || 'temporizador'}`, innerHTML: svg('<path d="M6 6l12 12M18 6L6 18"/>'), onclick: () => cambia('DELETE', `/alarmas/${a.id}`) }));
  const hora = horaDe(a.cuando), cuando = a.dias ? diasTexto(a.dias) : a.proxima ? diaDe(a.proxima) : a.activa ? 'Ya pasó' : 'Una vez';
  return h('div', { class: 'fila tarea' }, h('button', { role: 'switch', 'aria-checked': String(!!a.proxima), onclick: () => cambia('PATCH', `/alarmas/${a.id}`, { activa: !a.proxima }) }, h('span', {}, hora, h('small', {}, [a.texto, cuando].filter(Boolean).join(' · '))), h('i', { class: 'interruptor' })),
    h('button', { class: 'lapiz', 'aria-label': `Cambiar: ${a.texto || hora}`, innerHTML: LAPIZ, onclick: () => EDITA.alarmas(a) }));
}
/** Lo que suena o se pospuso en la tablet: se atiende desde aquí y ella obedece en segundos. */
const sonando = () => (datos['alarmas/tablet']?.avisos ?? []).map(a => {
  const ya = orden => api('POST', '/alarmas/atender', { orden, claves: [a.clave] }).then(d => { datos['alarmas/tablet'] = d; armarSub(); pintar(); }, () => estado(false)).finally(() => pedir(seccion()));
  const nombre = a.texto || { alarma: 'Alarma', temporizador: 'Temporizador', recordatorio: 'Recordatorio' }[a.tipo];
  const como = a.orden === 'posponer' || a.estado === 'ESPERA' ? `Vuelve a sonar a las ${horaDe(a.toca)}` : a.estado === 'SUENA' ? 'Sonando' : 'Nadie la atendió';
  return h('div', { class: 'fila sonando' }, h('span', {}, nombre, h('small', {}, como)),
    a.estado === 'SUENA' && !a.orden && h('button', { onclick: () => ya('posponer'), 'aria-label': `Posponer 10 minutos: ${nombre}` }, 'Posponer'), h('button', { onclick: () => ya('apagar'), 'aria-label': `Apagar: ${nombre}` }, a.estado === 'PERDIDO' ? 'Quitar' : 'Apagar'));
});
function tabletLista() {
  const t = datos['alarmas/tablet'];
  return !t || t.lista === null ? 'Todavía no suenan' : t.lista ? 'Suenan en la tablet' : `Quizá no suenen: la tablet no responde, ${haceTexto(t.visto)}`;
}
const lasAlarmas = () => datos.alarmas.filter(a => a.tipo === 'alarma' || a.proxima);
function tarea(nombre, t) {
  const vence = t.cuando && !t.hecho && new Date(t.cuando) < new Date();
  return h('div', { class: `fila tarea ${vence ? 'vencido' : ''}` }, h('button', { role: 'checkbox', 'aria-checked': String(!!t.hecho), async onclick() {
    t.hecho = t.hecho ? 0 : 1; t.reciente = true; pintar();
    try { await api('PATCH', `/${nombre}/${t.id}`, { hecho: !!t.hecho }); } catch { t.hecho = t.hecho ? 0 : 1; pintar(); estado(false); }
  } }, h('i', { class: 'casilla' }), h('span', {}, t.texto, t.cuando && h('small', {}, (vence ? 'Venció: ' : '') + cuandoTexto(t.cuando)))), h('button', { class: 'lapiz', 'aria-label': `Cambiar: ${t.texto}`, innerHTML: LAPIZ, onclick: () => EDITA[nombre](t) }));
}

// Agregar (sin `x`) o cambiar. La API usa PATCH en pendientes y recordatorios, y PUT en notas y libros.
const LAPIZ = svg('<path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19zM14 6.500l3.500 3.500"/>');
const edita = (nombre, titulo, campos, base = () => ({})) => x => editar({ titulo: `${x?.id ? 'Cambiar' : titulo[0]} ${titulo[1]}`, campos, valores: { ...base(), ...x },
  async guardar(v) { const extra = nombre === 'notas' ? { color: x?.color ?? 'amarillo' } : {}; await (x?.id ? api(nombre === 'notas' || nombre === 'libros' ? 'PUT' : 'PATCH', `/${nombre}/${x.id}`, { ...v, ...extra }) : api('POST', `/${nombre}`, { ...v, ...extra })); pedir(seccion()); },
  borrar: x?.id && (async () => { await api('DELETE', `/${nombre}/${x.id}`); pedir(seccion()); }) });
const ESTADOS = { leyendo: 'Leyendo', 'por-leer': 'Por leer', leido: 'Leído', abandonado: 'Abandonado' };
const proximaHora = () => { const f = new Date(Date.now() + 36e5), dos = n => String(n).padStart(2, '0'); return `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}T${dos(f.getHours())}:00`; };
const EDITA = {
  pendientes: edita('pendientes', ['Agregar', 'pendiente'], [{ id: 'texto', nombre: 'Qué hay que hacer', max: 500, requerido: true }]),
  recordatorios: edita('recordatorios', ['Agregar', 'recordatorio'], [{ id: 'texto', nombre: 'Qué recordar', max: 500, requerido: true }, { id: 'cuando', nombre: 'Cuándo', tipo: 'datetime-local', requerido: true }], () => ({ cuando: proximaHora() })),
  alarmas: edita('alarmas', ['Agregar', 'alarma'], [{ id: 'hora', nombre: 'Hora', tipo: 'time', requerido: true }, { id: 'dias', nombre: 'Se repite (si no marca ninguno, suena una vez)', tipo: 'dias' }, { id: 'texto', nombre: 'Para qué (opcional)', max: 200 }], () => ({ hora: proximaHora().slice(11) })),
  temporizadores: () => editar({ titulo: 'Poner temporizador', campos: [{ id: 'minutos', nombre: 'Minutos', tipo: 'number', requerido: true, mas: { min: 0.1, max: 1440, step: 'any', inputMode: 'decimal' } }, { id: 'texto', nombre: 'Para qué (opcional)', max: 200 }], valores: { minutos: 10 },
    async guardar(v) { await api('POST', '/alarmas', { ...v, minutos: +v.minutos }); pedir(seccion()); } }),
  notas: edita('notas', ['Agregar', 'nota'], [{ id: 'texto', nombre: 'Nota', tipo: 'largo', renglones: 9, max: 4000, requerido: true }]),
  libros: edita('libros', ['Agregar', 'libro'], [{ id: 'titulo', nombre: 'Título', max: 300, requerido: true }, { id: 'autor', nombre: 'Autor', max: 200 }, { id: 'estado', nombre: 'Estado', tipo: ESTADOS }, { id: 'notas', nombre: 'Notas', tipo: 'largo', renglones: 3, max: 4000 }]),
};
const agregar = (nombre, texto, base) => h('button', { class: 'agregar', onclick: () => EDITA[nombre](base) }, h('span', { innerHTML: svg('<path d="M12 5v14M5 12h14"/>') }), texto);
const cambiarCiudad = () => editar({ titulo: 'Cambiar ciudad', campos: [{ id: 'ciudad', nombre: 'Ciudad para el clima', requerido: true, max: 100, ejemplo: clima()?.lugar }], async guardar(v) { await api('PUT', '/ajustes/ubicacion', v); pedir(seccion()); } });

let caja;
function conversor(cambio) {                                                   // se conserva entre refrescos: no borra lo que se está escribiendo
  if (caja?.cambio === cambio) return caja;
  const campo = (nombre, valor) => h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: valor, 'aria-label': nombre }), usd = campo('Dólares', '100'), mxn = campo('Pesos', (100 * cambio).toFixed(2));
  const une = (de, a, k) => { de.oninput = () => { const n = parseFloat(de.value.replace(/,/g, '')); a.value = Number.isFinite(n) ? (n * k).toFixed(2) : ''; }; };
  une(usd, mxn, cambio); une(mxn, usd, 1 / cambio);
  return caja = { cambio, nodo: h('div', { class: 'conversor' }, h('label', {}, usd, h('span', {}, 'Dólares')), h('i', { 'aria-hidden': 'true' }, '='), h('label', {}, mxn, h('span', {}, 'Pesos'))) };
}
const tablero = crearTablero();
async function cambiarLuz() { try { datos.luz = await api('PUT', '/luz', { encendida: !datos.luz.encendida }); pintar(); } catch { estado(false); } }
const aparato = a => a.luz ? h('button', { class: 'fila', role: 'switch', 'aria-checked': String(datos.luz.encendida), onclick: cambiarLuz }, h('span', {}, a.nombre), h('b', {}, datos.luz.encendida ? 'Encendida' : 'Apagada'), h('i', { class: 'interruptor' }))
  : a.abre ? h('button', { class: 'fila', onclick: () => girarA(mayor, SECCIONES.findIndex(s => s.id === a.abre)) }, h('span', {}, a.nombre), h('b', {}, '›')) : fila(a.nombre, null, 'Aún no informa su estado');

const releer = () => pedir(seccion()), personalidad = crearPersonalidad(releer), sobreMi = crearSobreMi(releer), permisos = crearPermisos(releer), memoria = crearMemoria(releer), hojaVoz = crearHojaVoz(releer, (...x) => platica.decir(...x));

// ---------------------------------------------------------------- Secciones. `sub` abre el segundo círculo; `forma` es el objeto de la nube
const hechos = n => vivos(n).filter(t => !t.hecho).length, clima = () => datos.info.clima;
const abrir = (href, texto) => h('a', { class: 'abrir', href }, texto, h('span', { innerHTML: svg('<path d="M5 12h14M13 6l6 6-6 6"/>') }));
const ir_a = (href, nombre, valor, detalle, clase = '') => h('a', { class: `fila ${clase}`, href }, h('span', {}, nombre, detalle && h('small', {}, detalle)), h('b', {}, valor ?? '›'));
const caidos = () => Object.entries(datos.sistema.servicios).filter(([, v]) => !v).map(([n]) => n);
/** La página principal: un poco de todo. Lo de `extra` puede faltar y lo demás se ve igual. */
function hojaHoy() {
  const c = clima(), { cambio, sismos } = datos.info, { sistema, luz, notas, libros } = datos, grados = n => `${Math.round(n)}°`;
  const fechas = vivos('recordatorios').sort((a, b) => a.cuando.localeCompare(b.cuando)), sueltos = vivos('pendientes'), leyendo = libros?.filter(l => l.estado === 'leyendo') ?? [];
  const caben = 6 - Math.min(3, fechas.length);                                // las dos listas suman seis: así cabe sin desplazarse
  const cabeza = (nombre, titulo, href, faltan, agrega) => h('header', {}, h('h2', {}, titulo), faltan > 0 && h('a', { href }, `Ver ${faltan} más`), h('button', { class: 'mas', 'aria-label': agrega, title: agrega, innerHTML: svg('<path d="M12 5v14M5 12h14"/>'), onclick: () => EDITA[nombre]() }));
  const m = sistema?.memoria, d = sistema?.disco, pct = (parte, total) => `${Math.round(100 * parte / total)} %`;
  const sinTablet = datos['alarmas/tablet']?.en_riesgo;
  return [
    ...sonando(),
    h('div', { class: 'cifras cuatro' }, c && cifra(grados(c.actual.temperature_2m), CLIMA[c.actual.weather_code] ?? 'Clima'), c && cifra(`${grados(c.max)} / ${grados(c.min)}`, 'Máxima y mínima'), c && cifra(`${c.lluvia_prob ?? 0} %`, 'Lluvia'), cambio && cifra(cambio.usd_mxn.toFixed(2), 'Pesos por dólar')),
    h('div', { class: 'columnas' },
      h('section', {},
        cabeza('recordatorios', 'Recordatorios', '#agenda', fechas.length - 3, 'Agregar recordatorio'), ...fechas.slice(0, 3).map(r => tarea('recordatorios', r)), !fechas.length && vacio('Sin recordatorios.'),
        cabeza('pendientes', 'Pendientes', '#agenda/pendientes', sueltos.length - caben, 'Agregar pendiente'), ...sueltos.slice(0, caben).map(p => tarea('pendientes', p)), !sueltos.length && vacio('Sin pendientes.')),
      h('section', {},
        h('h2', {}, 'Afuera'),
        c ? ir_a('#hoy/cielo', 'Sol', `${c.amanecer.slice(11, 16)} a ${c.atardecer.slice(11, 16)}`, `Viento de ${Math.round(c.actual.wind_speed_10m)} km/h. ${faseLuna(new Date())}.`) : vacio('No se pudo consultar el clima.'),
        ...(sismos?.length ? sismos.slice(0, 1).map(q => ir_a('#hoy/sismos', lugarSismo(q.lugar), q.magnitud.toFixed(1), `Sismo ${haceTexto(q.hora)}`)) : [ir_a('#hoy/sismos', 'Sismos', sismos ? 'Ninguno' : 'Sin dato')]),
        h('h2', {}, 'En casa'),
        datos['platica/uso']?.aviso && ir_a('#jarvis/uso', 'Gasto de JARVIS', resumenUso(datos['platica/uso']).replace(' este mes', ''), datos['platica/uso'].aviso, 'vencido'),
        sistema ? ir_a('#servidor', 'Servidor', caidos().length ? 'Con fallas' : 'Bien', caidos().length ? `Detenido: ${caidos().join(', ')}` : `Memoria ${pct(m.total - m.disponible, m.total)}, disco ${pct(d.usado, d.total)}`, caidos().length ? 'vencido' : '') : ir_a('#servidor', 'Servidor', 'Sin dato'),
        sinTablet && ir_a('#agenda/alarmas', 'Alarmas', 'Quizá no suenen', `La tablet no responde, ${haceTexto(datos['alarmas/tablet'].visto)}`, 'vencido'),
        luz && aparato(enArea('cuarto').find(a => a.luz)),
        leyendo.length > 0 && ir_a('#libros', leyendo[0].titulo, null, leyendo.length > 1 ? `Leyendo, y ${leyendo.length - 1} más` : 'Leyendo'),
        notas?.length > 0 && ir_a('#notas', notas[0].texto.split('\n')[0] || 'Sin texto', null, plural(notas.length, 'nota', 'notas')))),
  ];
}
const SECCIONES = [
  { id: 'hoy', nombre: 'Hoy', usa: ['info', 'pendientes', 'recordatorios'], extra: ['sistema', 'luz', 'notas', 'libros', 'platica/uso', 'alarmas/tablet'], icono: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', sub: () => [
    { id: 'resumen', nombre: 'Resumen', titulo: 'Hoy', ancho: true, vistaDe: 'nada', resumen: () => [hechos('recordatorios') && plural(hechos('recordatorios'), 'recordatorio', 'recordatorios'), hechos('pendientes') && plural(hechos('pendientes'), 'pendiente', 'pendientes')].filter(Boolean).join(' y ') || 'Todo al día', hoja: hojaHoy },
    { id: 'cielo', nombre: 'Cielo', forma: 'cielo', resumen: () => clima() ? CLIMA[clima().actual.weather_code] ?? 'Clima' : 'No se pudo consultar el clima',
      hoja() { const c = clima(); return [c && h('div', { class: 'cifras' }, cifra(`${Math.round(c.actual.temperature_2m)}°`, 'Ahora'), cifra(`${Math.round(c.max)}°`, 'Máxima'), cifra(`${Math.round(c.min)}°`, 'Mínima')),
        c && fila('Lluvia', `${c.lluvia_prob ?? 0} %`), c && fila('Sol', `${c.amanecer.slice(11, 16)} a ${c.atardecer.slice(11, 16)}`), fila('Luna', faseLuna(new Date())), h('button', { class: 'fila', onclick: cambiarCiudad }, h('span', {}, 'Ciudad'), h('b', {}, `${c?.lugar ?? ''} ›`))]; } },
    { id: 'sismos', nombre: 'Sismos', forma: () => formaSismos(datos.info.sismos ?? []), vistaDe: 'mapa', resumen: () => 'México, últimos 3 días', hoja() { const s = datos.info.sismos; return s?.length ? s.map(q => fila(lugarSismo(q.lugar), q.magnitud.toFixed(1), haceTexto(q.hora))) : [vacio(s ? 'Ninguno de magnitud 3.5 o más.' : 'No se pudo consultar el reporte.')]; } },
    { id: 'dolar', nombre: 'Dólar', forma: 'dolar', resumen: () => 'Tipo de cambio', hoja() { const c = datos.info.cambio; return c ? [h('div', { class: 'cifras' }, cifra(c.usd_mxn.toFixed(2), 'Pesos por dólar')), conversor(c.usd_mxn).nodo] : [vacio('Sin dato por ahora.')]; } }] },
  { id: 'agenda', nombre: 'Agenda', usa: ['pendientes', 'recordatorios', 'alarmas'], extra: ['calendario', 'alarmas/tablet'], icono: '<path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 15l2 2 5-4"/>', sub: () => [
    { id: 'recordatorios', nombre: 'Con fecha', titulo: 'Recordatorios', forma: 'reloj', resumen: () => `${hechos('recordatorios')} por venir o vencidos`, hoja: () => [agregar('recordatorios', 'Agregar recordatorio'), ...vivos('recordatorios').sort((a, b) => a.cuando.localeCompare(b.cuando)).map(r => tarea('recordatorios', r))] },
    { id: 'pendientes', nombre: 'Sin fecha', titulo: 'Pendientes', forma: 'lista', resumen: () => `${hechos('pendientes')} por hacer`, hoja: () => [agregar('pendientes', 'Agregar pendiente'), ...vivos('pendientes').map(p => tarea('pendientes', p))] },
    { id: 'alarmas', nombre: 'Alarmas', forma: 'reloj', resumen: tabletLista,
      hoja: () => [...sonando(), agregar('alarmas', 'Agregar alarma'), agregar('temporizadores', 'Poner temporizador'), ...lasAlarmas().map(alarma)] },
    { id: 'calendario', nombre: 'Calendario', forma: 'reloj', resumen: () => datos.calendario?.leido ? `${plural(porVenir().length, 'evento', 'eventos')} en 30 días` : 'Solo lectura', hoja: hojaCalendario },
    { id: 'hechas', nombre: 'Hechas', forma: 'lista', resumen: () => 'Quite la marca para regresar una a la lista', hoja() { const l = ['recordatorios', 'pendientes'].flatMap(n => datos[n].filter(t => t.hecho || t.reciente).map(t => tarea(n, t))); return l.length ? l : [vacio('Nada por aquí.')]; } }] },
  { id: 'notas', nombre: 'Notas', usa: ['notas'], icono: '<path d="M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h6"/>', forma: () => formaNotas(datos.notas.length), resumen: () => plural(datos.notas.length, 'nota', 'notas'), hoja: () => [agregar('notas', 'Agregar nota'), ...(datos.notas.length ? datos.notas.map(n => { const [uno, ...mas] = n.texto.split('\n'); return h('button', { class: 'nota', onclick: () => EDITA.notas(n) }, h('span', {}, uno || 'Sin texto'), mas.length > 0 && h('span', { class: 'mas' }, mas.join('\n'))); }) : [vacio('Sin notas.')])] },
  { id: 'shparro', nombre: 'SHParro', usa: ['herramientas'], icono: '<path d="M12 3v3M6 6h12v7H6zM9 9.500h6M8 13l-3 8M16 13l3 8M12 13v8"/>', sub: () => datos.herramientas.filter(t => t.status === 'available').map(t => (
    { id: t.id, nombre: t.shortName, titulo: t.name, forma: t.id, grande: true, resumen: () => t.description, hoja: () => [abrir(new URL(t.path, location.origin + '/shparro/').pathname, 'Abrir herramienta'), h('a', { class: 'portal', href: '/shparro/' }, 'Ver todo SHParro'), h('p', { class: 'vacio tipo' }, t.category + (t.offline ? '. Funciona sin internet.' : '.'))] })) },
  { id: 'servidor', nombre: 'Servidor', usa: ['sistema'], icono: '<path d="M4 4h16v7H4zM4 13h16v7H4zM8 7.500h.01M8 16.500h.01M12 7.500h5M12 16.500h5"/>', forma: 'servidor',
    resumen() { return caidos().length ? `Detenido: ${caidos().join(', ')}` : `Funciona bien. Encendido hace ${duracion(datos.sistema.encendido_seg)}`; },
    ancho: true, cada: 4, hoja() { tablero.pon(datos.sistema); return [tablero.nodo]; } },
  { id: 'libros', nombre: 'Libros', usa: ['libros'], icono: '<path d="M4 4h5v16H4zM9 4h5v16H9zM14.500 5l4.500-1 3 15.500-4.500 1z"/>', sub: () => [['leyendo', 'Leyendo'], ['por-leer', 'Por leer'], ['leido', 'Leídos'], ['abandonado', 'Abandonados']].map(([e, nombre]) => { const l = datos.libros.filter(x => x.estado === e);
    return { id: e, nombre, forma: 'libros:' + e, resumen: () => plural(l.length, 'libro', 'libros'), hoja: () => [agregar('libros', 'Agregar libro', { estado: e }), ...(l.length ? l.map(x => h('button', { class: 'fila', onclick: () => EDITA.libros(x) }, h('span', {}, x.titulo, x.autor && h('small', {}, x.autor)), h('b', { 'aria-hidden': 'true' }, '›'))) : [vacio('Aún no hay libros aquí.')])] }; }) },
  { id: 'casa', nombre: 'Casa', usa: ['luz'], icono: '<path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6"/>', sub: () => [
    { id: 'toda', nombre: 'Toda', titulo: 'Casa', forma: () => formaCasa('toda', datos.luz.encendida), vistaDe: 'casa', resumen: () => `${datos.luz.encendida ? 'Una luz encendida' : 'Todo apagado'}. Elija un área para ver qué hay en ella.`, hoja: () => [] },
    ...AREAS.map(a => ({ id: a.id, nombre: a.nombre, forma: () => formaCasa(a.id, datos.luz.encendida), vistaDe: 'casa', resumen: () => { const n = enArea(a.id).length; return n ? plural(n, 'aparato', 'aparatos') : 'Aún no hay aparatos en esta área'; }, hoja: () => enArea(a.id).map(aparato) }))] },
  { id: 'jarvis', nombre: 'JARVIS', usa: ['platica/personalidad', 'perfil', 'platica/permisos', 'recuerdos', 'platica/resumenes', 'platica/voz', 'platica/uso'], icono: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.500"/><path d="M12 3v5.500M4.200 16.500l4.800-2.750M19.800 16.500l-4.800-2.750"/>', sub: () => [
    { id: 'personalidad', nombre: 'Personalidad', forma: 'jarvis', ancho: true, resumen: () => datos['platica/personalidad'].modos.find(m => m.activo)?.nombre ?? 'A su medida', hoja() { personalidad.pon(datos['platica/personalidad']); return [personalidad.nodo]; } },
    { id: 'sobre-mi', nombre: 'Sobre mí', forma: 'jarvis', resumen: () => resumenPerfil(datos.perfil), hoja() { sobreMi.pon(datos.perfil); return [sobreMi.nodo]; } },
    { id: 'permisos', nombre: 'Permisos', forma: 'jarvis', resumen: () => resumenPermisos(datos['platica/permisos']), hoja() { permisos.pon(datos['platica/permisos']); return [permisos.nodo]; } },
    { id: 'memoria', nombre: 'Memoria', forma: 'jarvis', resumen: () => `${plural(datos.recuerdos.length, 'recuerdo', 'recuerdos')} y ${plural(datos['platica/resumenes'].length, 'resumen', 'resúmenes')}`, hoja() { memoria.pon({ recuerdos: datos.recuerdos, resumenes: datos['platica/resumenes'] }); return [memoria.nodo]; } },
    { id: 'voz', nombre: 'Voz', forma: 'jarvis', resumen: () => resumenVoz(datos['platica/voz']), hoja() { hojaVoz.pon(datos['platica/voz']); return [hojaVoz.nodo]; } },
    { id: 'uso', nombre: 'Uso', forma: 'jarvis', resumen: () => resumenUso(datos['platica/uso']), hoja: () => hojaUso(datos['platica/uso'], releer) }] },
];
const N = SECCIONES.length, SERVIDOR = SECCIONES.find(s => s.id === 'servidor');

// ---------------------------------------------------------------- Datos y hoja
const estado = bien => { $('#enlace').textContent = bien ? 'JARVIS en línea' : 'JARVIS no responde'; $('#enlace').className = bien ? '' : 'caido'; };
async function pedir(s) {
  const foto = () => JSON.stringify([...s.usa, ...s.extra ?? []].map(n => datos[n]));
  s.pedida = Date.now(); const antes = foto(), fallaba = s.falla;
  try {
    await Promise.all([...(s.extra ?? []).map(n => api('GET', '/' + n, undefined, AbortSignal.timeout(3e3)).then(d => { datos[n] = d; }, () => { delete datos[n]; })), ...s.usa.map(async n => { datos[n] = n === 'herramientas' ? await fetch('/shparro/tools.json').then(r => { if (!r.ok) throw Error(r.status); return r.json(); }) : await api('GET', '/' + n, undefined, AbortSignal.timeout(20e3)); })]);
    estado(true); s.falla = false;
  } catch { estado(false); s.falla = true; }
  if (s !== seccion() || !s.falla && !fallaba && $('#contenido').contains(document.activeElement) && antes === foto()) return;   // sin novedad, quien va con el teclado no pierde su lugar
  armarSub(); pintar();
}
const seccion = () => SECCIONES[actual], listo = s => s.usa.every(n => datos[n] !== undefined);
const hojaActual = () => subs[sub.cual] ?? seccion();
let descifra = 0;
function descifrar(e, texto) {                                                 // las letras se resuelven, como en Mary
  cancelAnimationFrame(descifra); e.setAttribute('aria-label', texto);
  const inicio = performance.now();
  (function paso() {
    const x = calma.matches ? 1 : Math.min(1, (performance.now() - inicio) / 380);
    e.textContent = [...texto].map((l, i) => i < x * texto.length || l === ' ' ? l : 'ABCDEFHKLNRSTXZ0123456789'[Math.random() * 25 | 0]).join('');
    if (x < 1) descifra = requestAnimationFrame(paso);
  })();
}
let forma = 0, modo = '', letreros = [], pisado = false;
/** Letreros sobre la casa: sus áreas o los aparatos del área elegida. */
function rotular(id) {
  if (id === pisado) return;
  pisado = id;
  letreros = id == null ? [] : rotulos(id).map(r => {
    const area = !!r.lados, n = area && enArea(r.id).length;
    const e = h('button', { type: 'button', class: area ? 'area' : r.luz ? 'aparato luz' : 'aparato', onclick() { area ? girarA(sub, subs.findIndex(s => s.id === r.id)) : r.luz ? cambiarLuz() : r.abre && girarA(mayor, SECCIONES.findIndex(s => s.id === r.abre)); } }, r.nombre, area && n > 0 && h('small', {}, n));
    return { e, punto: r.punto };
  });
  $('#letreros').replaceChildren(...letreros.map(l => l.e));
}
function pintar(entra = false) {
  if (platicando) {
    modo = 'platica'; document.body.classList.remove('grande', 'en-casa', 'ancho'); rotular(null);
    clearTimeout(forma); nube?.forma('jarvis', calma.matches); vista.meta = metaVista(); return;
  }
  const s = seccion(), bien = listo(s) && (!s.sub || subs.length), v = hojaActual(), c = $('#contenido');
  const titulo = v.titulo ?? v.nombre;
  if (entra || $('#titulo').getAttribute('aria-label') !== titulo) descifrar($('#titulo'), titulo);
  $('#ruta').textContent = s.sub ? s.nombre : 'JARVIS';
  $('#resumen').textContent = bien ? v.resumen() : s.falla ? 'No se pudo consultar. Se vuelve a intentar solo.' : 'Cargando';
  c.className = entra ? 'entra' : '';
  const nodos = bien ? v.hoja().filter(Boolean) : [];
  if (nodos.length !== c.children.length || nodos.some((n, i) => n !== c.children[i])) c.replaceChildren(...nodos);   // lo que se conserva no pierde el foco ni su animación
  if (entra) { [...c.children].forEach((e, i) => { e.style.animationDelay = `${60 + Math.min(i, 8) * 32}ms`; }); $('#hoja').scrollTop = 0; }
  modo = v.vistaDe ?? (v.grande ? 'grande' : v.ancho ? 'ancho' : ''); document.body.classList.toggle('grande', modo === 'grande' || modo === 'casa'); document.body.classList.toggle('en-casa', modo === 'casa'); document.body.classList.toggle('ancho', !!v.ancho);
  rotular(bien && modo === 'casa' ? v.id : null);
  clearTimeout(forma); forma = setTimeout(() => { const f = v.forma, cual = typeof f === 'function' ? bien && f() : f ?? (bien && 'estacion'); if (cual && modo !== 'nada') nube?.forma(cual, calma.matches); vista.meta = metaVista(); }, entra ? 110 : 0);
}

// ---------------------------------------------------------------- Círculos
const calma = matchMedia('(prefers-reduced-motion: reduce)'), TAU = 2 * Math.PI, RAD = Math.PI / 180;
const circulo = $('#circulo'), limbo = $('#limbo'), ctx = limbo.getContext('2d');
let actual = -1, vueltas = 2, movil = false, W = 0, H = 0, dpr = 1, cx = 0, cy = 0, R = 0, abre = 0, abreMeta = 0, subs = [], subDe = null, abreEn = 0;
const mayor = { angulo: 0, destino: 0, paso: 1, velo: 0 }, sub = { angulo: 0, destino: 0, paso: 14, velo: 0, cual: 0 };
const marcas = Array.from({ length: 3 * N }, (_, i) => { const s = SECCIONES[i % N], b = h('button', { type: 'button', innerHTML: svg(s.icono) + `<span>${s.nombre}</span>` }); b.onclick = e => { if (e.detail === 0) girarA(mayor, i); }; return $('#marcas').appendChild(b); });
let submarcas = [];

function radios() { const a = abre; return movil ? { uno: 360 - 66 * a, dos: 300 + 92 * a } : { uno: R * (1 - .2 * a), dos: R * (.86 + .46 * a) }; }
function medir() {
  W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1); movil = W < 900 || W < H;
  R = movil ? 360 : Math.min(.47 * H, .268 * W); cx = movil ? W / 2 : R * .36; cy = movil ? H + 172 : H / 2;
  const f = $('#fondo'), q = Math.min(1.25, dpr); f.width = W * q; f.height = H * q;
  for (const c of [limbo, $('#nube'), $('#maqueta')]) { c.width = W * dpr; c.height = H * dpr; }
  document.body.classList.toggle('movil', movil);
  circulo.style.transform = `translate(${cx}px,${cy}px)`;
  if (!movil) { $('#centro').style.left = `${cx}px`; $('#centro').style.top = `${cy}px`; $('#centro').style.setProperty('--n', `${R * .29}px`); } else $('#centro').style.cssText = '';
  vueltas = movil ? 3 : 2; mayor.paso = 360 / N / vueltas; mayor.angulo = mayor.destino = -Math.max(0, actual) * mayor.paso; mayor.anim = null;
  vista.meta = metaVista(); sucio = true;
}
// La nube es protagonista donde hay poco texto; donde hay lista se hace a un lado y baja la voz.
const eje = () => W * .47 + Math.min(780, W * .48) / 2;                         // el centro de la barra de plática
const metaVista = () => {
  const v = { inc: .3, gira: 0, vaiven: .55 };
  if (modo === 'casa') Object.assign(v, { inc: .74, gira: .42, vaiven: .1 }); else if (modo === 'mapa') Object.assign(v, { inc: .85, gira: 0, vaiven: .22 });
  if (modo === 'platica') {
    Object.assign(v, { inc: .12, gira: 0, vaiven: .5 });
    if (platica.hay()) return { ...v, ...(movil ? { x: 46, y: 84, escala: 19, alfa: .16 } : { x: W * .47 + 30, y: $('#platica header').offsetTop + $('#platica').offsetTop + 32, escala: 29, alfa: .2 }) };
    return { ...v, x: movil ? W / 2 : W * .68, y: H * (movil ? .52 : .56), escala: Math.min(H * .19, W * (movil ? .36 : .3)), alfa: .9 };
  }
  if (modo === 'nada' || seccion()?.falla && !listo(seccion())) return { ...v, x: W * .865, y: H * .5, escala: W * .09, alfa: 0 };
  const dentro = pisado && pisado !== 'toda';
  if (movil && (modo === 'casa' || modo === 'grande')) {                       // en el hueco que deja el texto: Safari quita hasta 150 px de alto
    const borde = q => $(q).getBoundingClientRect(), casa = modo === 'casa';
    const desde = borde(casa ? '#contenido' : '#hoja > header').bottom, hueco = (casa ? borde('#hoja').bottom : borde('#contenido').top) - desde;
    return { ...v, x: W / 2, y: desde + hueco * .5, escala: Math.max(1, Math.min(W * .3, hueco * (casa ? .4 : .38))), alfa: hueco < 50 ? 0 : casa ? .45 : .95 };
  }
  if (movil) return { ...v, x: W * .8, y: H * (modo === 'ancho' ? .135 : .15), escala: modo === 'ancho' ? 54 : 74, alfa: .55 };
  if (modo === 'ancho' && W < 1600) return { ...v, x: W * .87, y: H * .19, escala: Math.min(H * .115, W * .07), alfa: .85 };
  return { ...v, ...(modo === 'casa' ? { x: eje(), y: H * (dentro ? .48 : .5), escala: Math.min(H * .27, W * .148) * (dentro ? .9 : 1), alfa: .5 } : modo === 'ancho' ? { x: W * .875, y: H * .175, escala: Math.min(H * .125, W * .07), alfa: .85 } : { x: W * .865, y: H * .48, escala: Math.min(H * .24, W * (modo === 'grande' ? .105 : .092)), alfa: modo === 'grande' ? 1 : .85 }) };
};
const vista = { x: 0, y: 0, escala: 1, alfa: 0, inc: .3, gira: 0, vaiven: .55, meta: null, giro: 0, patada: 0, mx: 0, my: 0 };

const acomodo = new ResizeObserver(() => { if (movil) vista.meta = metaVista(); });   // el título se descifra y el texto llega después
acomodo.observe($('#hoja > header')); acomodo.observe($('#contenido'));

function armarSub() {                                                          // los botones del segundo círculo
  const s = seccion(), nuevas = s.sub && listo(s) ? s.sub() : [];
  const igual = subDe === s && nuevas.length === subs.length;
  subs = nuevas;
  if (igual) return;
  subDe = s; sub.anim = null; sub.cual = Math.max(0, subs.findIndex(x => location.hash === `#${s.id}/${x.id}`));
  sub.angulo = sub.destino = -sub.cual * sub.paso;
  $('#submarcas').setAttribute('aria-label', s.nombre);
  submarcas = subs.map((x, i) => { const b = h('button', { type: 'button' }, x.nombre); b.onclick = e => { if (e.detail === 0) girarA(sub, i); }; return b; });
  $('#submarcas').replaceChildren(...submarcas);
  sucio = true;
}
function elegir(i) {
  if (actual >= 0 && platicando) verPlatica(false, true);
  actual = i; subs = []; subDe = null; submarcas = []; $('#submarcas').replaceChildren(); sub.cual = 0; abreMeta = 0; abreEn = performance.now() + 170;
  armarSub(); pintar(true); pedir(seccion());
}
let sucio = true;
function colocar() {                                                           // etiquetas sobre los círculos
  const base = movil ? -90 : 0, { uno, dos } = radios(), total = vueltas * N, cual = ((Math.round(-mayor.angulo / mayor.paso) % total) + total) % total;
  if (cual % N !== actual) elegir(cual % N);
  const pon = (b, a, r, lejos, elegido) => { a = (base + a) * RAD; b.style.transform = `translate(${(r * Math.cos(a)).toFixed(1)}px,${(r * Math.sin(a)).toFixed(1)}px) translate(${movil ? '-50%' : '-100%'},-50%)`; b.style.visibility = lejos ? 'hidden' : ''; b.setAttribute('aria-current', elegido); };
  const r1 = movil ? uno * .75 : uno - R * .2;
  marcas.forEach((b, i) => { const d = vuelta(i * mayor.paso + mayor.angulo); pon(b, d, r1, i >= total || Math.abs(d) > (movil ? 43 : 84), i === cual); });
  circulo.classList.toggle('doble', abreMeta === 1);
  if (subs.length) {
    const s = Math.min(subs.length - 1, Math.max(0, Math.round(-sub.angulo / sub.paso)));
    if (s !== sub.cual) { sub.cual = s; if (platicando) verPlatica(false, true); pintar(true); }
    submarcas.forEach((b, i) => { const d = i * sub.paso + sub.angulo; pon(b, d, movil ? dos - 46 : dos - R * .15, abre < .5 || Math.abs(d) > (movil ? 30 : 60), i === s); b.style.opacity = Math.max(0, abre * 2 - 1); });
  }
  $('#agarre').style.setProperty('--d', `${2 * (abre > .5 ? dos + 14 : uno + 14)}px`);
  const g = ((-(subs.length && abre > .5 ? sub : mayor).angulo % 360) + 360) % 360, m = g % 1 * 60, dos2 = x => String(Math.floor(x)).padStart(2, '0');
  $('#grados').textContent = `${String(Math.floor(g)).padStart(3, '0')}° ${dos2(m)}′ ${dos2(m % 1 * 60)}″`;
}
const cian = a => `rgba(77,189,255,${a})`, acero = a => `rgba(120,165,195,${a})`;
/** Graduación: las rayas crecen y se encienden al pasar por el índice, como bajo la lupa del limbo. */
function graduar(r, giro, alfa, { cada = 1, largo = 10, numeros = true, dentro = 1, desde = 0, hasta = 360 } = {}) {
  ctx.lineWidth = 1.2;
  for (let g = desde; g < hasta; g += cada) {
    const d = vuelta(g + giro); if (!movil && Math.abs(d) > 118 || movil && Math.abs(d) > 48) continue;
    const lupa = Math.exp(-((d / 7) ** 2)), diez = g % 10 === 0, cinco = g % 5 === 0, l = largo * (diez ? 2.2 : cinco ? 1.55 : 1) * (1 + .75 * lupa), a = d * RAD, c = Math.cos(a), s = Math.sin(a);
    ctx.strokeStyle = lupa > .03 ? cian(alfa * (.3 + .7 * lupa)) : acero(alfa * (diez ? .55 : cinco ? .34 : .2));
    ctx.beginPath(); ctx.moveTo(r * c, r * s); ctx.lineTo((r - dentro * l) * c, (r - dentro * l) * s); ctx.stroke();
    if (numeros && diez) { ctx.save(); ctx.rotate(a); ctx.translate(r - dentro * (largo * 2.2 + 17 + 7 * lupa), 0); ctx.rotate(Math.PI / 2); ctx.fillStyle = lupa > .03 ? `rgba(200,235,255,${alfa * (.5 + .5 * lupa)})` : acero(alfa * .55); ctx.font = `${11 + 3 * lupa}px "Atkinson Hyperlegible Next"`; ctx.fillText(g, 0, 4); ctx.restore(); }
  }
}
const aro = (r, color, ancho = 1, a0 = 0, a1 = TAU) => { ctx.strokeStyle = color; ctx.lineWidth = ancho; ctx.beginPath(); ctx.arc(0, 0, Math.max(0, r), a0, a1); ctx.stroke(); };
function brilla(r, medio, fuerza) { for (const [w, a] of [[14, .07], [6, .16], [2, .95]]) for (let k = 0; k < 10; k++) aro(r, cian(a * fuerza * (1 - k / 10) ** 1.5), w, -(k + 1) / 10 * medio, -k / 10 * medio), aro(r, cian(a * fuerza * (1 - k / 10) ** 1.5), w, k / 10 * medio, (k + 1) / 10 * medio); }
function dibujar(t, entrada) {
  const { uno, dos } = radios(), s = t / 1000;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.translate(cx, cy); if (movil) ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center';
  if (abre > .01) {                                                            // el segundo círculo y la cuña que lo une con el primero
    const f = ctx.createRadialGradient(0, 0, uno, 0, 0, dos); f.addColorStop(0, cian(.2 * abre)); f.addColorStop(1, cian(.02 * abre));
    ctx.fillStyle = f; ctx.beginPath(); ctx.arc(0, 0, dos, -6.4 * RAD, 6.4 * RAD); ctx.arc(0, 0, uno, 6.4 * RAD, -6.4 * RAD, true); ctx.fill();
    aro(dos, acero(.32 * abre)); aro(dos + 7, acero(.14 * abre), 1);
    graduar(dos, sub.angulo, abre, { cada: .5, largo: 6, numeros: false, desde: -20, hasta: (subs.length - 1) * sub.paso + 20 });
    for (let i = 0; i < subs.length; i++) { const a = (i * sub.paso + sub.angulo) * RAD, cerca = Math.exp(-((a / RAD / 5) ** 2)); ctx.save(); ctx.rotate(a); ctx.translate(dos - 22, 0); ctx.rotate(Math.PI / 4); ctx.fillStyle = cian(abre * (.35 + .65 * cerca)); const q = 5 + 3 * cerca; ctx.fillRect(-q / 2, -q / 2, q, q); ctx.restore(); }
    brilla(dos + 7, 15 * RAD, abre);
  }
  ctx.save(); if (entrada < 1) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 2000, -Math.PI * entrada, Math.PI * entrada); ctx.clip(); }
  aro(uno, acero(.4)); aro(uno - (movil ? 34 : R * .115), acero(.16)); graduar(uno, mayor.angulo, 1, { largo: movil ? 9 : R * .026, numeros: !(movil && abre > .5) });
  ctx.restore();
  brilla(uno, (18 - 6 * abre) * RAD, 1 - .45 * abre);
  ctx.setLineDash([54, 220, 16, 90]); ctx.lineDashOffset = -s * 11 - mayor.angulo * 3; aro(uno - (movil ? 34 : R * .115), cian(.5), 3); ctx.setLineDash([]);
  if (!movil) {                                                                // núcleo del reactor: la luz corre por sus diez gajos
    const n = R * .29, giro = -s * .05 - mayor.angulo * RAD * .35;
    const f = ctx.createRadialGradient(0, 0, n * .2, 0, 0, n * 1.7); f.addColorStop(0, cian(.13)); f.addColorStop(1, cian(0)); ctx.fillStyle = f; ctx.fillRect(-n * 2, -n * 2, n * 4, n * 4);
    aro(n * .98, 'rgba(200,235,255,.75)', 1.5); aro(n * 1.27, cian(.75), 1.5);
    for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + giro, luz = (.5 + .5 * Math.cos(a - giro - s * 1.1)) ** 3; ctx.beginPath(); ctx.arc(0, 0, n * 1.21, a - .23, a + .23); ctx.arc(0, 0, n * 1.05, a + .19, a - .19, true); ctx.closePath(); ctx.fillStyle = cian(.16 + .6 * luz * entrada); ctx.fill(); ctx.strokeStyle = cian(.55); ctx.lineWidth = 1; ctx.stroke(); }
    ctx.setLineDash([2.500, 6]); ctx.lineDashOffset = s * 5 + mayor.angulo * 4; aro(n * 1.36, cian(.5), 5); ctx.setLineDash([]);
  }
  const r = abre > .5 ? dos + 7 : uno, l = 15;                       // índice
  ctx.strokeStyle = '#bfe9ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(r - 12, 0); ctx.lineTo(r + l, 0); ctx.stroke();
  ctx.fillStyle = '#bfe9ff'; ctx.beginPath(); ctx.moveTo(r + 5, 0); ctx.lineTo(r + 15, -6); ctx.lineTo(r + 15, 6); ctx.fill();
}

// ---------------------------------------------------------------- Movimiento
const ruta = () => platicando || history.replaceState(null, '', '#' + seccion().id + (subs[sub.cual] && sub.cual ? '/' + subs[sub.cual].id : ''));
function ir(d, meta) {
  if (d === sub) meta = Math.max(-(subs.length - 1) * sub.paso, Math.min(0, meta));
  d.destino = meta; d.anim = { desde: d.angulo, inicio: performance.now(), dura: calma.matches ? 0 : 320 + Math.min(480, Math.abs(meta - d.angulo) * 5) };
}
const girarA = (d, i) => ir(d, d === sub ? -i * d.paso : d.angulo + vuelta(-i * d.paso - d.angulo)), avanzar = (d, n) => ir(d, (Math.round(d.destino / d.paso) - n) * d.paso);
function mover(d, t) {
  if (d.anim) { const x = d.anim.dura ? Math.min(1, Math.max(0, t - d.anim.inicio) / d.anim.dura) : 1; d.angulo = d.anim.desde + (d.destino - d.anim.desde) * (1 - (1 - x) ** 3); if (x === 1) { d.anim = null; sucio = true; setTimeout(ruta); } }
  if (d.angulo !== d.visto) { vista.patada += (d.angulo - (d.visto ?? d.angulo)) * .012; d.visto = d.angulo; sucio = true; }
}
const nace = performance.now();
let previo = nace;
function bucle(t) {
  requestAnimationFrame(bucle);
  const dt = Math.min(60, t - previo); previo = t;
  mover(mayor, t); mover(sub, t);
  if (t > abreEn && !dedo) abreMeta = subs.length > 1 ? 1 : 0;
  if (abre !== abreMeta) { abre += (abreMeta - abre) * (calma.matches ? 1 : 1 - Math.exp(-dt / 95)); if (Math.abs(abre - abreMeta) < .002) abre = abreMeta; sucio = true; }
  if (sucio) { sucio = false; colocar(); }
  if (calma.matches && !sucio && t - nace > 1500 && t - (bucle.ultimo ?? 0) < 500) return; bucle.ultimo = t;
  const x = calma.matches ? 1 : Math.min(1, (t - nace) / 1300);
  dibujar(calma.matches ? 0 : t, 1 - (1 - x) ** 3);
  const k = 1 - Math.exp(-dt / 220); for (const q of ['x', 'y', 'escala', 'alfa', 'inc', 'gira', 'vaiven']) vista[q] += (vista.meta[q] - vista[q]) * k;
  vista.patada *= Math.exp(-dt / 500);
  Object.assign(vista, { giro: vista.gira + (calma.matches ? .3 : Math.sin(t / 3800)) * vista.vaiven + vista.patada + vista.mx * .3, inclina: vista.inc + vista.my * .18 });
  nube?.pinta(t, { ...vista, dpr });
  document.body.classList.toggle('prendida', !!datos.luz?.encendida); maqueta(dt, vista, dpr, { id: pisado, luz: datos.luz?.encendida, sobre, quieta: calma.matches });
  for (const l of letreros) { const [x, y] = proyectar(l.punto, vista); l.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; }
  if ((bucle.par = !bucle.par) || calma.matches) fondo?.(calma.matches ? 0 : t, 3 + mayor.angulo * .011 + sub.angulo * .006 + t * 4e-6, 5 + abre * .12 - t * 2e-6);
}

let dedo = null;
const direccion = e => Math.atan2(e.clientY - cy, e.clientX - cx) / RAD, cualDial = e => abre > .5 && Math.hypot(e.clientX - cx, e.clientY - cy) > radios().uno + 4 ? sub : mayor;
circulo.onpointerdown = e => { if (dedo) return; const d = cualDial(e); d.anim = null; circulo.setPointerCapture(e.pointerId); dedo = { d, id: e.pointerId, a: direccion(e), t: e.timeStamp, x: e.clientX, y: e.clientY, vel: 0, movio: false, boton: e.target.closest('button') }; };
circulo.onpointermove = e => {
  if (e.pointerId !== dedo?.id || !dedo.movio && Math.hypot(e.clientX - dedo.x, e.clientY - dedo.y) < 8) return;
  const a = direccion(e), g = vuelta(a - dedo.a), dt = Math.max(1, e.timeStamp - dedo.t), { d } = dedo;
  if (dedo.movio) { const fuera = d === sub && (d.angulo > 0 || d.angulo < -(subs.length - 1) * d.paso); d.angulo += g * (fuera ? .3 : 1); d.destino = d.angulo; dedo.vel = .7 * g / dt + .3 * dedo.vel; }
  Object.assign(dedo, { a, t: e.timeStamp, movio: true });
};
circulo.onpointerup = circulo.onpointercancel = e => {
  if (e.pointerId !== dedo?.id) return;
  const { d, movio, boton, vel, t } = dedo; dedo = null; abreEn = Math.max(abreEn, performance.now() + 60);
  if (!movio && boton) { const i = submarcas.indexOf(boton); return i >= 0 ? girarA(sub, i) : girarA(mayor, marcas.indexOf(boton)); }
  ir(d, Math.round((d.angulo + (e.timeStamp - t < 80 ? Math.max(-90, Math.min(90, vel * 160)) : 0)) / d.paso) * d.paso);
};
let ultima = 0;
circulo.addEventListener('wheel', e => { e.preventDefault(); if (performance.now() - ultima > 150) { ultima = performance.now(); avanzar(cualDial(e), e.deltaY > 0 ? 1 : -1); } }, { passive: false });
addEventListener('keydown', e => {
  if (platicando && e.key === 'Escape' && !e.target.closest('dialog')) return cerrarPlatica();
  if (platicando || e.target.closest('input, textarea, select, dialog')) return;
  const n = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (n && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); avanzar(/Left|Right/.test(e.key) && subs.length > 1 ? sub : mayor, n); }   // arriba y abajo, secciones; a los lados, lo de adentro
});
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { vista.mx = e.clientX / W - .5; vista.my = e.clientY / H - .5; }
  sobre = pisado === 'toda' && !e.target.closest?.('#circulo, #platicar') ? areaEn(e.clientX, e.clientY, vista) : null; document.body.style.cursor = sobre ? 'pointer' : '';
});

function reloj() { const f = new Date(); $('#hora').textContent = `${f.getHours()}:${String(f.getMinutes()).padStart(2, '0')}`; $('#fecha').textContent = f.toLocaleDateString('es-MX', movil ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' }); }
let nube = null, fondo = null, sobre = null;
const maqueta = crearMaqueta($('#maqueta'));
try { fondo = crearFondo($('#fondo')); nube = crearNube($('#nube'), innerWidth < 900 ? 14000 : 26000); } catch (e) { console.error(e); }                    // sin WebGL la portada sirve igual
$('#nube').addEventListener('webglcontextlost', () => { nube = null; });

// ---------------------------------------------------------------- Plática: la barra de abajo siempre está (en el teléfono, un botón la abre); al usarla, la hoja le deja su lugar
let platicando = false, propia = false;
const platica = crearPlatica({
  pinta() { if (platicando) { document.body.classList.toggle('con-mensajes', platica.hay()); pintar(); } ajustarRenglones(); },
  cambio: () => pedir(seccion()), enReposo: () => false, llevar: () => platicando, varias: true, adjuntos: true, voz: true, salir: () => cerrarPlatica(),
  textos: { escribe: 'Pregúntele a JARVIS', archivo: '¿Qué quiere saber?', revisa: 'revise', terminar: 'Nueva plática' },
});
function ajustarRenglones() { platica.inp.style.height = 'auto'; platica.inp.style.height = `${Math.min(platica.inp.scrollHeight, 180)}px`; }
/** `gira`: se sale porque se giró el círculo, y entonces él escribe la dirección. */
function verPlatica(si, gira) {
  if (platicando === si) return;
  platicando = si; document.body.classList.toggle('platicando', si); $('#platica').hidden = !si; $('#hoja').inert = si;
  if (si) { document.body.classList.toggle('con-mensajes', platica.hay()); ajustarRenglones(); platica.alUltimo(); }
  else { propia = false; platica.callar(); if (!gira) pintar(true); }
  if (si) pintar();
}
function abrirPlatica() { if (platicando) return; history.pushState(null, '', '#platica'); propia = true; verPlatica(true); }
function cerrarPlatica() { platica.inp.blur(); if (propia) history.back(); else { verPlatica(false); ruta(); } }
$('#opciones').append(platica.bocina, h('a', { href: '#jarvis/memoria' }, 'Memoria'), platica.nodos[0], h('button', { type: 'button', onclick: cerrarPlatica }, 'Cerrar'));
$('#platica').append(platica.nodos[1], platica.nodos[2]); $('#platicar').append(platica.nodos[3]);
platica.nodos[3].lastChild.setAttribute('aria-label', 'Enviar'); platica.nodos[3].lastChild.innerHTML = svg('<path d="M5 12h14M13 6l6 6-6 6"/>');
$('#hablar').onclick = () => { abrirPlatica(); platica.inp.focus(); };           // en el mismo toque: si no, el iPhone no saca el teclado
platica.inp.addEventListener('click', abrirPlatica); platica.inp.addEventListener('input', () => { abrirPlatica(); ajustarRenglones(); });
for (const e of ['drop', 'change']) platica.nodos[3].addEventListener(e, x => { if (x.target.type === 'file' || e === 'drop') abrirPlatica(); }, true);   // al adjuntar también se abre
platica.nodos[3].addEventListener('submit', abrirPlatica, true);
platica.nodos[3].addEventListener('click', e => e.target.closest('.micro') && abrirPlatica(), true);   // si algo falla al grabar, el aviso sale en la plática
const vv = window.visualViewport, teclado = () => document.documentElement.style.setProperty('--teclado', `${vv.scale > 1.01 ? 0 : Math.max(0, innerHeight - vv.height - vv.offsetTop)}px`);
vv?.addEventListener('resize', teclado); vv?.addEventListener('scroll', teclado);
new ResizeObserver(() => document.documentElement.style.setProperty('--crece', `${Math.max(0, $('#platicar').offsetHeight - 58)}px`)).observe($('#platicar'));   // la plática sube si la barra crece

// Las direcciones de la portada anterior (#/pizarron) siguen sirviendo
const ANTES = { pizarron: 'agenda', herramientas: 'shparro' }, lugar = () => { const [a, b] = location.hash.replace(/^#\/?/, '').split('/'); return [ANTES[a] ?? a, b]; };
addEventListener('popstate', async () => {
  const [a, b] = lugar(); if (a === 'platica') return verPlatica(true);
  const i = SECCIONES.findIndex(s => s.id === a), a_donde = location.hash;
  if (b && i >= 0 && !listo(SECCIONES[i])) { await pedir(SECCIONES[i]); if (location.hash !== a_donde) return; }   // sin sus datos no hay partes a las que girar
  verPlatica(false);
  if (i >= 0 && i !== actual) girarA(mayor, i); else if (subs.length) girarA(sub, Math.max(0, subs.findIndex(s => s.id === b)));
});

medir(); addEventListener('resize', () => { medir(); reloj(); });
const inicial = Math.max(0, SECCIONES.findIndex(s => s.id === lugar()[0]));
mayor.angulo = mayor.destino = -inicial * mayor.paso; colocar(); if (lugar()[0] === 'platica') verPlatica(true); platica.pintar(); Object.assign(vista, vista.meta, { alfa: 0 });
function cuentasAtras() {
  for (const e of document.querySelectorAll('[data-fin]')) {
    if (new Date(e.dataset.fin) <= new Date()) { e.removeAttribute('data-fin'); e.textContent = 'Terminó'; } else e.textContent = faltan(e.dataset.fin);
  }
}
reloj(); setInterval(() => { reloj(); cuentasAtras(); }, 1000); requestAnimationFrame(bucle);
setInterval(() => { const s = seccion(); if (!document.hidden && Date.now() - (s.pedida ?? 0) >= 1000 * (s.cada ?? 15)) pedir(s);
  if (!document.hidden && s !== SERVIDOR && Date.now() - (SERVIDOR.pedida ?? 0) >= 9000) pedir(SERVIDOR).then(() => datos.sistema && tablero.pon(datos.sistema)); }, 1000);   // la historia se junta desde que abre la portada
// Tocar el piso de un área entra; adentro, tocar un aparato lo usa y tocar fuera regresa a toda la casa
addEventListener('click', e => {
  if (modo !== 'casa' || e.target.closest('button, a, input, dialog, #circulo, #platicar, #contenido')) return;
  if (pisado === 'toda') { const a = areaEn(e.clientX, e.clientY, vista); if (a) girarA(sub, subs.findIndex(s => s.id === a)); return; }
  const cerca = letreros.map(l => { const [x, y] = proyectar(l.punto, vista); return { l, d: Math.hypot(e.clientX - x, e.clientY - y - 14) }; }).sort((a, b) => a.d - b.d)[0];
  if (cerca?.d < 46) cerca.l.e.click(); else if (!enCuarto(pisado, e.clientX, e.clientY, vista)) girarA(sub, 0);
});
