// Tablero del servidor: tres carátulas y la historia de los últimos minutos. Los nodos no se rehacen; solo cambian sus valores.
import { duracion, enRed, gb, h, usoCpu } from '../assets/common.js';

const NS = 'http://www.w3.org/2000/svg', VENTANA = 180e3, MINIMA = 40e3, RAD = Math.PI / 180, ALTO = .8;
const s = (tag, a = {}, ...hijos) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...hijos); return e; };
const p = (r, g) => `${(r * Math.cos(g * RAD)).toFixed(2)} ${(r * Math.sin(g * RAD)).toFixed(2)}`, curva = (r, a, b) => `M${p(r, a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${p(r, b)}`;

function caratula(nombre) {
  const rayas = Array.from({ length: 55 }, (_, i) => { const g = 135 + i * 5; return `M${p(92, g)}L${p(i % 9 ? 86 : 81, g)}`; }).join('');
  const lleno = s('path', { d: curva(72, 135, 405), class: 'lleno', pathLength: 100, 'stroke-dasharray': '0 200' }), aguja = s('path', { d: 'M62 0H96', class: 'aguja' });
  const valor = h('b'), detalle = h('small');
  return { nodo: h('div', { class: 'caratula' }, h('div', { class: 'esfera' }, s('svg', { viewBox: '-100 -100 200 200', 'aria-hidden': 'true' }, s('path', { d: rayas, class: 'rayas' }), s('path', { d: curva(72, 135, 405), class: 'canal' }), lleno, aguja), valor), h('span', {}, nombre), detalle),
    pon(parte, texto) { valor.textContent = `${Math.round(parte * 100)} %`; detalle.textContent = (parte >= ALTO ? 'Alto: ' : '') + texto; lleno.setAttribute('stroke-dasharray', `${Math.max(.5, parte * 100)} 200`); aguja.style.transform = `rotate(${135 + 270 * parte}deg)`; lleno.classList.toggle('alto', parte >= ALTO); } };
}
/** Una serie por gráfica: nombre arriba, valor al pasar el cursor. */
function historia(nombre) {
  const W = 440, H = 130, datos = [], area = s('path', { class: 'area' }), linea = s('path', { class: 'linea', 'vector-effect': 'non-scaling-stroke' }), cruz = s('path', { class: 'cruz', 'vector-effect': 'non-scaling-stroke' }), punta = h('i', { class: 'punta' }), leyenda = h('span', { class: 'leyenda' });
  const x = t => W * (1 - (ahora - t) / ancha), y = v => H * (1 - v), hace = t => { const q = Math.round((ahora - t) / 1000); return q < 3 ? 'ahora' : `hace ${q < 60 ? `${q} s` : `${Math.floor(q / 60)} min ${q % 60} s`}`; };
  let ahora = 0, ancha = MINIMA, cursor = null;
  const inicio = h('span');
  const rejilla = s('path', { class: 'rejilla', d: [0, .5, 1].map(v => `M0 ${y(v)}H${W}`).join(''), 'vector-effect': 'non-scaling-stroke' });
  const lienzo = h('div', { class: 'lienzo' }, s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, rejilla, area, linea, cruz), punta);
  const lee = () => {
    if (!datos.length) return;
    const d = cursor == null ? datos.at(-1) : datos.reduce((a, b) => Math.abs(x(b.t) - cursor) < Math.abs(x(a.t) - cursor) ? b : a);
    leyenda.textContent = `${Math.round(d.v * 100)} %, ${hace(d.t)}`; punta.style.left = `${Math.max(0, x(d.t)) / W * 100}%`; punta.style.top = `${y(d.v) / H * 100}%`; cruz.setAttribute('d', cursor == null ? '' : `M${x(d.t)} 0V${H}`);
  };
  lienzo.onpointermove = e => { const r = lienzo.getBoundingClientRect(); cursor = (e.clientX - r.left) / r.width * W; lee(); };
  lienzo.onpointerleave = () => { cursor = null; lee(); };
  return { nodo: h('section', { class: 'historia' }, h('header', {}, h('h2', {}, nombre), leyenda), lienzo, h('footer', { 'aria-hidden': 'true' }, inicio, h('span', {}, 'Ahora'))),
    pon(v, t) {
      ahora = t; datos.push({ t, v }); while (datos.length > 2 && datos[1].t < t - VENTANA) datos.shift();
      ancha = Math.min(VENTANA, Math.max(MINIMA, t - datos[0].t)); inicio.textContent = hace(t - ancha).replace('h', 'H').replace(' 0 s', '');
      const d = datos.map((q, i) => `${i ? 'L' : 'M'}${x(q.t).toFixed(1)} ${y(q.v).toFixed(1)}`).join('');
      linea.setAttribute('d', d); area.setAttribute('d', `${d}L${W} ${H}L${x(datos[0].t).toFixed(1)} ${H}Z`); lee();
    } };
}
export function crearTablero() {
  const [cpu, mem, disco] = ['Procesador', 'Memoria', 'Disco'].map(caratula), hCpu = historia('Procesador'), hMem = historia('Memoria'), estado = h('div', { class: 'estados' }), red = h('section', { class: 'red' });
  const dato = (nombre, valor, mal) => h('div', { class: mal ? 'mal' : '' }, h('span', {}, nombre), h('b', {}, valor));
  let visto;
  return { nodo: h('div', { class: 'tablero' }, h('div', { class: 'caratulas' }, cpu.nodo, mem.nodo, disco.nodo), h('div', { class: 'historias' }, hCpu.nodo, hMem.nodo), estado, red),
    pon(d) {
      if (d === visto) return; visto = d;
      const { memoria: m, disco: k, bateria: b, wifi: w } = d, usada = m.total - m.disponible, t = Date.now();
      cpu.pon(usoCpu(d.cpu), `${d.cpu.nucleos} núcleos${d.cpu.temp_c != null ? `, ${Math.round(d.cpu.temp_c)} °C` : ''}`); mem.pon(usada / m.total, `${gb(usada)} de ${gb(m.total)} GB`); disco.pon(k.usado / k.total, `${Math.round(gb(k.usado))} de ${Math.round(gb(k.total))} GB`);
      hCpu.pon(usoCpu(d.cpu), t); hMem.pon(usada / m.total, t);
      estado.replaceChildren(...Object.entries(d.servicios).map(([n, vivo]) => dato(n, vivo ? 'Activo' : 'Detenido', !vivo)), ...(m.swap_total ? [dato('Swap', `${gb(m.swap_usada)} de ${gb(m.swap_total)} GB`, m.swap_usada / m.swap_total >= .8)] : []), ...(m.zram_datos ? [dato('Zram', `${gb(m.zram_datos)} GB en ${gb(m.zram_comprimido)} GB`)] : []), ...(k.temp_c != null ? [dato('Disco', `${Math.round(k.temp_c)} °C`)] : []),
        ...(b ? [dato('Batería', `${b.porcentaje} %${b.conectada ? '' : ', sin cargador'}${b.salud != null ? `, salud ${b.salud} %` : ''}`, !b.conectada)] : []), ...(b?.conservacion != null ? [dato('Conservación', b.conservacion ? 'Activo' : 'Apagado')] : []),
        ...(w ? [dato('Wi-Fi', [w.red, w.banda, w.senal_pct != null ? `${w.senal_pct} %` : w.senal_dbm != null && `${w.senal_dbm} dBm`].filter(Boolean).join(', ') || 'Conectado')] : []), dato('Encendido', duracion(d.encendido_seg)));
      red.replaceChildren(...(d.tailscale ? [h('h2', {}, `Equipos en Tailscale: ${d.tailscale.filter(e => e.en_linea).length} de ${d.tailscale.length} en línea`), h('div', { class: 'estados' }, d.tailscale.map(e => dato(e.nombre + (e.este ? ' (este)' : ''), enRed(e))))] : []));
    } };
}
