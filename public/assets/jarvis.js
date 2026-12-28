// JARVIS — landing del cuarto.
// Una sola página: el cuarto (foto con zonas) y sus vistas. Al tocar un objeto,
// la foto hace zoom hacia él y aparece su vista, sin recargar. La URL cambia a
// #/pizarron, #/servidor, #/herramientas, #/libros o #/platica para que "atrás" funcione.

import { ZONAS } from '../zonas.js';
import { markdown } from './markdown.js';
import { pideBusqueda } from './pide-busqueda.js';

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

/** Crea un elemento: h('li', {class: 'x', onclick: fn}, 'texto', otroNodo) */
function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') {
      // Las variables CSS (--algo) solo se pueden asignar con setProperty.
      for (const [prop, valor] of Object.entries(v)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, valor); else el.style[prop] = valor;
      }
    }
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...hijos.flat().filter(x => x != null && x !== false));
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

async function api(metodo, ruta, cuerpo) {
  const r = await fetch('/api' + ruta, {
    method: metodo,
    headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (!r.ok) {
    let detalle = `El servidor respondió ${r.status}.`;
    try {
      const d = await r.json();
      if (typeof d.detail === 'string') detalle = d.detail;
    } catch { /* respuesta sin JSON */ }
    throw new Error(detalle);
  }
  return r.status === 204 ? null : r.json();
}

let avisoTimer;
function aviso(texto) {
  const el = $('#aviso');
  el.textContent = texto;
  el.classList.add('visible');
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => el.classList.remove('visible'), 4000);
}

/** Ejecuta una acción contra la API y muestra el error si falla. */
async function intentar(fn, mensaje) {
  try { return await fn(); }
  catch (e) { aviso(`${mensaje} ${e.message}`); throw e; }
}

const reducirMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esperar = ms => new Promise(r => setTimeout(r, reducirMovimiento ? 0 : ms));

// ============================================================== Navegación

const escena = $('#escena');
const capaZonas = $('#zonas');
const volver = $('#volver');
const vistas = {
  pizarron: { cargar: cargarPizarron },
  servidor: { cargar: abrirServidor, salir: cerrarServidor },
  herramientas: { cargar: cargarHerramientas },
  libros: { cargar: cargarLibros },
  platica: { cargar: cargarPlatica },
};
let vistaActual = null;
let pushPropio = false;

// Las zonas se crean a partir de zonas.js (ahí se agregan o editan).
const DESTINOS_VISTA = /^#\/(.+)$/;
for (const [i, z] of ZONAS.entries()) {
  const vista = z.destino.match(DESTINOS_VISTA)?.[1];
  const esLuz = z.destino === 'luz';
  const a = s('a', { class: 'zona', href: esLuz ? '#' : z.destino, 'aria-label': z.nombre, 'data-id': z.id });
  if (vista) a.dataset.vista = vista;
  else if (esLuz) { a.dataset.accion = 'luz'; a.setAttribute('role', 'button'); a.setAttribute('aria-pressed', 'true'); }
  else { a.dataset.enlace = ''; if (z.nuevaPestana) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); } }
  a.style.setProperty('--i', i);
  const titulo = s('title'); titulo.textContent = z.nombre;
  a.append(titulo, s('polygon'));
  capaZonas.append(a);
}

function zonaDe(nombre) { return $(`.zona[data-vista="${nombre}"]:not([hidden])`); }

/** Calcula el transform que lleva la zona al centro de la pantalla. */
function transformZoom(zona) {
  if (typeof zona === 'string') zona = zonaDe(zona);
  if (!zona) return '';
  const r = zona.getBoundingClientRect();
  const vw = innerWidth, vh = innerHeight;
  const escala = Math.min(6, Math.max(1.3, Math.min(vw / r.width, vh / r.height) * 0.85));
  const tx = vw / 2 - escala * (r.left + r.width / 2);
  const ty = vh / 2 - escala * (r.top + r.height / 2);
  return `translate(${tx}px, ${ty}px) scale(${escala})`;
}

async function abrir(nombre, { animar = true } = {}) {
  if (!vistas[nombre] || vistaActual === nombre) return;
  if (vistaActual) await cerrar({ animar: false });
  vistaActual = nombre;
  pausarParalaje();
  document.body.classList.add('en-vista');
  document.body.classList.toggle('en-platica', nombre === 'platica');
  $('#pista').classList.add('oculta');

  if (!animar) escena.style.transition = 'none';
  escena.style.transform = transformZoom(nombre);
  escena.classList.add('enfocada');
  if (!animar) { escena.offsetHeight; escena.style.transition = ''; }

  const vista = $(`#vista-${nombre}`);
  vistas[nombre].cargar();
  await esperar(animar ? 480 : 0);
  if (vistaActual !== nombre) return;
  vista.hidden = false;
  volver.hidden = false;
  requestAnimationFrame(() => {
    vista.classList.add('visible');
    volver.classList.add('visible');
  });
  vista.scrollTop = 0;
  // En la plática el foco se queda en la barra, donde ya se está escribiendo.
  if (document.activeElement !== inPlatica) volver.focus({ preventScroll: true });
}

async function cerrar({ animar = true } = {}) {
  if (!vistaActual) return;
  const nombre = vistaActual;
  vistaActual = null;
  vistas[nombre].salir?.();
  if (nombre === 'platica') inPlatica.blur();
  const vista = $(`#vista-${nombre}`);
  vista.classList.remove('visible');
  volver.classList.remove('visible');
  await esperar(animar ? 260 : 0);
  vista.hidden = true;
  volver.hidden = true;
  if (!animar) escena.style.transition = 'none';
  escena.style.transform = '';
  escena.classList.remove('enfocada');
  if (!animar) { escena.offsetHeight; escena.style.transition = ''; }
  document.body.classList.remove('en-vista', 'en-platica');
  if (animar) zonaDe(nombre)?.focus({ preventScroll: true });
}

function vistaDelHash() {
  const nombre = location.hash.replace(/^#\/?/, '');
  return vistas[nombre] ? nombre : null;
}

addEventListener('popstate', () => {
  const nombre = vistaDelHash();
  if (nombre) abrir(nombre); else cerrar();
});

$$('.zona[data-vista]').forEach(zona => {
  zona.addEventListener('click', e => {
    e.preventDefault();
    const nombre = zona.dataset.vista;
    history.pushState(null, '', '#/' + nombre);
    pushPropio = true;
    abrir(nombre);
  });
});

// Zonas que llevan a otra página: zoom hacia el objeto y luego se navega.
$$('.zona[data-enlace]').forEach(zona => {
  zona.addEventListener('click', async e => {
    if (zona.getAttribute('target') || e.ctrlKey || e.metaKey || e.shiftKey) return; // otra pestaña: normal
    e.preventDefault();
    $('#pista').classList.add('oculta');
    if (!reducirMovimiento) {
      pausarParalaje();
      escena.style.transform = transformZoom(zona);
      escena.classList.add('enfocada');
      await esperar(420);
    }
    location.href = zona.getAttribute('href');
  });
});
// Al volver con "atrás" el navegador puede restaurar la página tal cual: quitar el zoom.
addEventListener('pageshow', e => {
  if (e.persisted && !vistaActual) { escena.style.transform = ''; escena.classList.remove('enfocada'); }
});

function regresarAlCuarto() {
  if (pushPropio) { pushPropio = false; history.back(); }
  else { history.replaceState(null, '', location.pathname); cerrar(); }
}
volver.addEventListener('click', regresarAlCuarto);
addEventListener('keydown', e => {
  if (e.key === 'Escape' && vistaActual && !$('dialog[open]')) regresarAlCuarto();
});

// ================================================================ El cuarto

// Una foto por orientación. Todas las coordenadas están en píxeles de la foto original.
// Si se cambia una foto, hay que volver a medir superficies, luz y las zonas (en zonas.js).
//   superficies: esquinas (sup-izq, sup-der, inf-der, inf-izq) donde se dibujan las vistas previas
//   luz:         la tira LED y el área que ilumina
const ESCENAS = {
  horizontal: {
    foto: 'assets/cuarto-h-4k.webp', fondo: 'assets/cuarto-h-fondo.webp', ancho: 5504, alto: 3072,
    superficies: {
      pizarron: [[1658, 853], [2212, 878], [2274, 1750], [1761, 1760]],
      laptop: [[1995.5, 1481], [2294.6, 1453.5], [2311.5, 1608], [2015, 1658]],
      monitor: [[3153, 1379], [3692, 1479], [3675, 1938], [3146, 1738]],
      monitorIzq: [[2694, 1335], [3148, 1378], [3140, 1710], [2698, 1650]],
    },
    luz: {
      tira: '2480,990 3745,918 3748,936 2482,1008', cx: 3150, cy: 1260, rx: 1050, ry: 600,
      pantallas: ['2694,1335 3148,1378 3140,1710 2698,1650', '1995,1481 2295,1453 2312,1608 2015,1658',
                  '3153,1379 3692,1479 3675,1938 3146,1738'],
    },
  },
  vertical: {
    foto: 'assets/cuarto-v-4k.webp', fondo: 'assets/cuarto-v-fondo.webp', ancho: 3600, alto: 6400,
    superficies: {
      pizarron: [[102, 2152], [882, 2233], [937, 3340], [255, 3355]],
      laptop: [[558, 3017], [975, 2980], [993, 3190], [592, 3262]],
      monitor: [[2078, 2923], [2765, 3083], [2731, 3679], [2050, 3352]],
      monitorIzq: [[1491, 2845], [2073, 2923], [2052, 3350], [1491, 3228]],
    },
    luz: {
      tira: '1235,2385 2885,2330 2887,2352 1237,2407', cx: 2100, cy: 2820, rx: 1200, ry: 760,
      pantallas: ['1491,2845 2073,2923 2052,3350 1491,3228', '558,3017 975,2980 993,3190 592,3262',
                  '2078,2923 2765,3083 2731,3679 2050,3352'],
    },
  },
};

let escenaActual = null;   // nombre de la escena cargada
let encuadre = null;       // {x, y, s}: la pantalla muestra la foto desde (x, y) con escala s

const puntos = txt => txt.split(' ').map(p => p.split(',').map(Number));

/** Carga la foto, zonas y luz de una escena. */
function cargarEscena(nombre) {
  const e = ESCENAS[nombre];
  escenaActual = nombre;
  const img = $('#foto-img');
  img.setAttribute('href', e.foto);
  img.setAttribute('width', e.ancho);
  img.setAttribute('height', e.alto);
  // URL absoluta: dentro de una variable CSS, url() se resolvería desde jarvis.css (assets/assets/…).
  document.body.style.setProperty('--fondo', `url("${new URL(e.fondo, location.href)}")`);
  document.body.dataset.escena = nombre;
  for (const zona of $$('.zona')) {
    const limites = ZONAS.find(z => z.id === zona.dataset.id)?.[nombre]?.trim();
    zona.hidden = !limites;   // sin límites para esta foto: no aparece
    zona.querySelector('polygon').setAttribute('points', limites || '');
  }
  const { luz } = e;
  $('#luz-tira').setAttribute('points', luz.tira);
  for (const rect of [$('#mascara-fondo'), $('#ambiente')]) {
    rect.setAttribute('width', e.ancho); rect.setAttribute('height', e.alto);
  }
  $('#mascara-pantallas').replaceChildren(...luz.pantallas.map(p => s('polygon', { points: p })));
  for (const [id, f] of [['#luz-sombra', 1], ['#luz-brillo', 0.85]]) {
    const el = $(id);
    el.setAttribute('cx', luz.cx); el.setAttribute('cy', luz.cy);
    el.setAttribute('rx', luz.rx * f); el.setAttribute('ry', luz.ry * f);
  }
}

/** Elige la foto según la orientación y la encuadra llenando la pantalla
 *  sin dejar fuera ningún objeto interactivo. */
function maquetar() {
  const W = innerWidth, H = innerHeight;
  const nombre = W / H >= 1 ? 'horizontal' : 'vertical';
  if (nombre !== escenaActual) cargarEscena(nombre);
  const e = ESCENAS[nombre];

  // Caja que contiene todas las zonas, con margen
  const todos = ZONAS.map(z => z[nombre]?.trim()).filter(Boolean).flatMap(puntos);
  if (!todos.length) todos.push([0, 0], [e.ancho, e.alto]);
  const xs = todos.map(p => p[0]), ys = todos.map(p => p[1]);
  const caja = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const bw = (caja.x1 - caja.x0) * 1.12, bh = (caja.y1 - caja.y0) * 1.2;
  const cx = (caja.x0 + caja.x1) / 2, cy = (caja.y0 + caja.y1) / 2;

  // Llenar la pantalla (cover), salvo que eso recorte alguna zona
  const sCover = Math.max(W / e.ancho, H / e.alto);
  const s = Math.min(sCover, W / bw, H / bh);
  const vw = W / s, vh = H / s;
  const eje = (v, img, c) => v >= img ? (img - v) / 2 : Math.min(Math.max(c - v / 2, 0), img - v);
  encuadre = { x: eje(vw, e.ancho, cx), y: eje(vh, e.alto, cy), s };

  const viewBox = `${encuadre.x} ${encuadre.y} ${vw} ${vh}`;
  $('#foto').setAttribute('viewBox', viewBox);
  capaZonas.setAttribute('viewBox', viewBox);
  colocarCapas();
}

// --- Perspectiva: homografía que lleva un rectángulo w×h a un cuadrilátero ---

function resolver(A, b) { // eliminación gaussiana con pivoteo parcial
  const n = b.length;
  const M = A.map((fila, i) => [...fila, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let f = c + 1; f < n; f++) if (Math.abs(M[f][c]) > Math.abs(M[p][c])) p = f;
    [M[c], M[p]] = [M[p], M[c]];
    for (let f = 0; f < n; f++) {
      if (f === c) continue;
      const k = M[f][c] / M[c][c];
      for (let j = c; j <= n; j++) M[f][j] -= k * M[c][j];
    }
  }
  return M.map((fila, i) => fila[n] / fila[i]);
}

function matrizPerspectiva(w, h, q) {
  const origen = [[0, 0], [w, 0], [w, h], [0, h]];
  const A = [], b = [];
  origen.forEach(([x, y], i) => {
    const [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  });
  const [a, bb, c, d, e, f, g, hh] = resolver(A, b);
  return `matrix3d(${a},${d},0,${g},${bb},${e},0,${hh},0,0,1,0,${c},${f},0,1)`;
}

const CAPAS = { pizarron: '#capa-pizarron', laptop: '#capa-laptop', monitor: '#capa-monitor', monitorIzq: '#capa-monitor-izq' };

function colocarCapas() {
  const e = ESCENAS[escenaActual];
  const { x, y, s } = encuadre;
  for (const [nombre, sel] of Object.entries(CAPAS)) {
    const capa = $(sel);
    const q = e.superficies[nombre].map(([px, py]) => [(px - x) * s, (py - y) * s]);
    capa.style.transform = matrizPerspectiva(capa.offsetWidth, capa.offsetHeight, q);
    capa.classList.add('lista');
  }
}

maquetar();

// Si cambia el tamaño u orientación, se vuelve a encuadrar y, con una vista abierta, a hacer zoom.
addEventListener('resize', () => {
  maquetar();
  if (!vistaActual) return;
  escena.style.transition = 'none';
  escena.style.transform = transformZoom(vistaActual);
  escena.offsetHeight;
  escena.style.transition = '';
});

// ================================================================ Paralaje
// El cuarto se inclina un poco hacia donde apunta el mouse, o según cómo se sostiene el
// teléfono (giroscopio). Todas las capas están dentro de #plano, así que zonas y overlays
// siguen alineados con la foto. Se desactiva con una vista abierta o con movimiento reducido.

const plano = $('#plano');
const paralaje = { x: 0, y: 0, ox: 0, oy: 0, raf: 0, base: null };
const limitar = v => Math.max(-1, Math.min(1, v));

function pintarParalaje() {
  paralaje.raf = 0;
  paralaje.ox += (paralaje.x - paralaje.ox) * 0.1;
  paralaje.oy += (paralaje.y - paralaje.oy) * 0.1;
  const { ox, oy } = paralaje;
  plano.style.transform =
    `scale(1.06) translate3d(${(-ox * 1.2).toFixed(3)}%, ${(-oy * 1).toFixed(3)}%, 0) rotateY(${(ox * 1.2).toFixed(3)}deg) rotateX(${(-oy * 1).toFixed(3)}deg)`;
  if (Math.abs(paralaje.x - ox) > 0.002 || Math.abs(paralaje.y - oy) > 0.002) paralaje.raf = requestAnimationFrame(pintarParalaje);
}

function moverParalaje(x, y) {
  if (reducirMovimiento || vistaActual) return;
  paralaje.x = limitar(x);
  paralaje.y = limitar(y);
  if (!paralaje.raf) paralaje.raf = requestAnimationFrame(pintarParalaje);
}

/** Endereza el cuarto de golpe (antes de hacer zoom, para que el zoom calce). */
function pausarParalaje() {
  cancelAnimationFrame(paralaje.raf);
  Object.assign(paralaje, { x: 0, y: 0, ox: 0, oy: 0, raf: 0 });
  plano.style.transform = '';
}

addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') moverParalaje(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1);
});
document.documentElement.addEventListener('pointerleave', () => moverParalaje(0, 0));

// Giroscopio. iOS pide permiso con un toque (botón "Mover con el teléfono"); Android no.
function escucharGiroscopio() {
  addEventListener('deviceorientation', e => {
    if (e.beta == null || e.gamma == null) return;
    const angulo = screen.orientation?.angle ?? window.orientation ?? 0;
    let gx = e.gamma, gy = e.beta;
    if (angulo === 90) [gx, gy] = [e.beta, -e.gamma];
    else if (angulo === -90 || angulo === 270) [gx, gy] = [-e.beta, e.gamma];
    // La posición "neutra" sigue despacio a la mano: funciona sin importar cómo sostengas el teléfono.
    paralaje.base ??= { gx, gy };
    paralaje.base.gx += (gx - paralaje.base.gx) * 0.02;
    paralaje.base.gy += (gy - paralaje.base.gy) * 0.02;
    moverParalaje((gx - paralaje.base.gx) / 14, (gy - paralaje.base.gy) / 14);
  });
}

const tactil = matchMedia('(hover: none) and (pointer: coarse)').matches;
if (tactil && !reducirMovimiento && 'DeviceOrientationEvent' in window) {
  const pidePermiso = typeof DeviceOrientationEvent.requestPermission === 'function';
  if (!pidePermiso) escucharGiroscopio();
  else {
    const chip = $('#chip-giro');
    const activar = async () => {
      try {
        if (await DeviceOrientationEvent.requestPermission() !== 'granted') return false;
        localStorage.setItem('jarvis.giroscopio', '1');
        chip.hidden = true;
        escucharGiroscopio();
        return true;
      } catch { return false; }
    };
    if (localStorage.getItem('jarvis.giroscopio') === '1') {
      // Ya se dio permiso antes: iOS lo confirma sin preguntar, pero solo durante un toque.
      addEventListener('pointerdown', () => activar().then(ok => { chip.hidden = ok; }), { once: true });
    } else {
      chip.hidden = false;
    }
    chip.addEventListener('click', activar);
  }
}

// ================================================================ Ambiente
// La foto es de noche con la luz del escritorio prendida. Según la hora real del amanecer y
// el atardecer (de /api/info), se aclara de día, se entibia en la hora dorada y se oscurece
// de noche. La máscara de la luz deja intactas las pantallas.

let infoDia = null;
const MEDIA_HORA_DORADA = 45 * 60e3;

function faseDelDia(ahora = Date.now()) {
  const c = infoDia?.clima;
  const amanecer = c?.amanecer ? new Date(c.amanecer).getTime() : null;
  const atardecer = c?.atardecer ? new Date(c.atardecer).getTime() : null;
  if (!amanecer || !atardecer) { // sin datos: por la hora local
    const hora = new Date(ahora).getHours();
    return hora === 6 || hora === 18 ? 'dorada' : hora > 6 && hora < 18 ? 'dia' : 'noche';
  }
  if (Math.abs(ahora - amanecer) < MEDIA_HORA_DORADA || Math.abs(ahora - atardecer) < MEDIA_HORA_DORADA) return 'dorada';
  return ahora > amanecer && ahora < atardecer ? 'dia' : 'noche';
}

function pintarAmbiente() {
  escena.dataset.ambiente = new URLSearchParams(location.search).get('ambiente') || faseDelDia();
}

// ======================================================= Monitor izquierdo
// Un widget de escritorio sobre el wallpaper real: hora, fecha y clima.

const fmtReloj = new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit' });
const fmtFechaLarga = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

function previaWidget() {
  const ahora = new Date();
  const c = infoDia?.clima;
  const fecha = fmtFechaLarga.format(ahora);
  $('#previa-monitor-izq').replaceChildren(
    h('div', { class: 'pv-hora' }, fmtReloj.format(ahora)),
    h('div', { class: 'pv-fecha' }, fecha[0].toUpperCase() + fecha.slice(1)),
    c ? h('div', { class: 'pv-clima' },
      h('b', {}, `${Math.round(c.actual.temperature_2m)}°`),
      h('span', {}, CLIMA[c.actual.weather_code] ?? 'Clima'),
      h('small', {}, c.lugar)) : null,
  );
}

async function refrescarDia() {
  try { infoDia = await api('GET', '/info'); } catch { /* sin datos: se usa la hora local */ }
  pintarAmbiente();
  previaWidget();
}

// Única animación automática: los objetos se iluminan una vez al entrar.
function revelarZonas() {
  if (reducirMovimiento) return;
  capaZonas.classList.add('revelando');
  setTimeout(() => capaZonas.classList.remove('revelando'), 2600);
}

// Apagador(es) de la luz del escritorio: toda zona con destino 'luz'
const apagadores = $$('.zona[data-accion="luz"]');
function pintarLuz(encendida) {
  escena.classList.toggle('apagada', !encendida);
  for (const a of apagadores) {
    a.setAttribute('aria-pressed', String(encendida));
    a.setAttribute('aria-label', `${a.querySelector('title').textContent} (luz ${encendida ? 'prendida' : 'apagada'})`);
  }
}
apagadores.forEach(a => a.addEventListener('click', async e => {
  e.preventDefault();
  $('#pista').classList.add('oculta');
  const nueva = escena.classList.contains('apagada');
  pintarLuz(nueva);
  try { await api('PUT', '/luz', { encendida: nueva }); }
  catch (err) { pintarLuz(!nueva); aviso(`No se pudo cambiar la luz. ${err.message}`); }
}));

// --- Contenido de las vistas previas ---

const nivel = p => p >= .9 ? 'critico' : p >= .75 ? 'alto' : '';

// Linux da la carga promedio; Windows, el porcentaje ocupado.
const usoCpu = c => c.uso ?? Math.min(1, c.carga_1m / c.nucleos);

function previaLaptop(sis) {
  const filas = [
    ['Memoria', 1 - sis.memoria.disponible / sis.memoria.total],
    ['Procesador', usoCpu(sis.cpu),
      sis.cpu.temp_c != null ? `${Math.round(sis.cpu.temp_c)} °C` : null],
    ['Disco', sis.disco.usado / sis.disco.total],
  ];
  $('#previa-laptop').replaceChildren(
    h('div', { class: 'pv-barra-titulo' }, h('i'), 'JARVIS'),
    ...filas.flatMap(([nombre, p, valor]) => [
      h('div', { class: 'pv-fila' }, h('span', {}, nombre), h('b', {}, valor ?? `${Math.round(p * 100)}%`)),
      h('div', { class: 'pv-medidor' }, h('span', { class: nivel(p), style: { width: `${Math.round(p * 100)}%` } })),
    ]),
  );
}

// SHParro nombra sus iconos ("globe", "map"…) del sprite /shparro/assets/icons.svg.
// Un icono que no sea un nombre así (un símbolo como "◎") se muestra como texto.
const SPRITE_SHPARRO = '/shparro/assets/icons.svg';
function iconoApp(icono) {
  if (!icono || !/^[a-z][a-z0-9-]*$/.test(icono)) return icono || '◇';
  const svg = s('svg', { class: 'icono-svg', 'aria-hidden': 'true' });
  svg.append(s('use', { href: `${SPRITE_SHPARRO}#i-${icono}` }));
  return svg;
}

function previaMonitor(apps) {
  $('#previa-monitor').replaceChildren(...apps.slice(0, 8).map(a =>
    h('div', { class: 'pv-app' }, h('span', {}, iconoApp(a.icono)), h('b', {}, a.nombre))));
}

let proximoRecordatorio = null;

function previaPizarron(pendientes) {
  const abiertos = pendientes.filter(p => !p.hecho).slice(0, 6);
  const r = proximoRecordatorio;
  $('#previa-pizarron').replaceChildren(
    h('div', { class: 'pv-titulo' }, 'Pendientes'),
    abiertos.length
      ? h('ul', {}, abiertos.map(p => h('li', {}, p.texto)))
      : h('div', { class: 'pv-nada' }, 'Nada pendiente'),
    r ? h('div', { class: 'pv-recordar' }, `${cuandoTexto(r.cuando)}: ${r.texto}`) : '',
  );
}

function elegirProximoRecordatorio(lista) {
  proximoRecordatorio = lista.filter(r => !r.hecho).sort((a, b) => a.cuando.localeCompare(b.cuando))[0] ?? null;
}

async function refrescarPrevias() {
  const [sis, pend, rec] = await Promise.allSettled([
    api('GET', '/sistema'), api('GET', '/pendientes'), api('GET', '/recordatorios')]);
  if (rec.status === 'fulfilled') elegirProximoRecordatorio(rec.value);
  if (sis.status === 'fulfilled') previaLaptop(sis.value);
  if (pend.status === 'fulfilled') previaPizarron(pend.value);
}

async function estadoServidor() {
  const chip = $('#chip-estado');
  try {
    await api('GET', '/salud');
    chip.className = 'chip-estado ok';
    chip.title = 'El servidor responde';
  } catch {
    chip.className = 'chip-estado mal';
    chip.title = 'La API no responde';
  }
}

// ================================================================ Pizarrón

const fmtHora = new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit' });
const fmtDia = new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });

function cuandoTexto(iso) {
  const f = new Date(iso);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dia = new Date(f); dia.setHours(0, 0, 0, 0);
  const dif = Math.round((dia - hoy) / 864e5);
  const nombre = dif === 0 ? 'Hoy' : dif === 1 ? 'Mañana' : dif === -1 ? 'Ayer' : fmtDia.format(f);
  return `${nombre[0].toUpperCase()}${nombre.slice(1)}, ${fmtHora.format(f)}`;
}

function haceTexto(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 6e4));
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 48) return `hace ${horas} h`;
  return `hace ${Math.round(horas / 24)} días`;
}

function botonBorrar(etiqueta, accion) {
  return h('button', { type: 'button', class: 'borrar', 'aria-label': etiqueta, title: etiqueta, onclick: accion }, '×');
}

// --- Pendientes ---
let pendientes = [];

function pintarPendientes() {
  const ul = $('#lista-pendientes');
  ul.replaceChildren(...pendientes.map(p => h('li', { class: p.hecho ? 'hecho' : '' },
    h('input', {
      type: 'checkbox', checked: !!p.hecho, 'aria-label': `Hecho: ${p.texto}`,
      onchange: async e => {
        const r = await intentar(() => api('PATCH', `/pendientes/${p.id}`, { hecho: e.target.checked }),
          'No se pudo marcar el pendiente.').catch(() => null);
        if (r) { Object.assign(p, r); pintarPendientes(); }
      },
    }),
    h('span', { class: 'txt' }, p.texto),
    botonBorrar(`Borrar pendiente: ${p.texto}`, async () => {
      await intentar(() => api('DELETE', `/pendientes/${p.id}`), 'No se pudo borrar el pendiente.');
      pendientes = pendientes.filter(x => x !== p);
      pintarPendientes();
    }),
  )));
  if (!pendientes.length) ul.append(h('li', { class: 'pz-vacio' }, 'Nada pendiente. Escribe arriba lo próximo que tengas que hacer.'));
  previaPizarron(pendientes);
}

$('#form-pendiente').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('#in-pendiente');
  const p = await intentar(() => api('POST', '/pendientes', { texto: input.value }), 'No se pudo agregar el pendiente.');
  pendientes.unshift(p);
  input.value = '';
  pintarPendientes();
});

// --- Recordatorios ---
let recordatorios = [];

function pintarRecordatorios() {
  const ul = $('#lista-recordatorios');
  const ahora = Date.now();
  elegirProximoRecordatorio(recordatorios);
  previaPizarron(pendientes);
  ul.replaceChildren(...recordatorios.map(r => {
    const vencido = !r.hecho && new Date(r.cuando) < ahora;
    const pronto = new Date(r.cuando) - ahora < 864e5;
    return h('li', { class: r.hecho ? 'hecho' : '' },
      h('input', {
        type: 'checkbox', checked: !!r.hecho, 'aria-label': `Hecho: ${r.texto}`,
        onchange: async e => {
          const n = await intentar(() => api('PATCH', `/recordatorios/${r.id}`, { hecho: e.target.checked }),
            'No se pudo marcar el recordatorio.').catch(() => null);
          if (n) { Object.assign(r, n); pintarRecordatorios(); }
        },
      }),
      h('span', { class: 'txt' },
        h('span', { class: `cuando${vencido || pronto ? '' : ' futuro'}` }, (vencido ? 'Venció: ' : '') + cuandoTexto(r.cuando)),
        r.texto),
      botonBorrar(`Borrar recordatorio: ${r.texto}`, async () => {
        await intentar(() => api('DELETE', `/recordatorios/${r.id}`), 'No se pudo borrar el recordatorio.');
        recordatorios = recordatorios.filter(x => x !== r);
        pintarRecordatorios();
      }),
    );
  }));
  if (!recordatorios.length) ul.append(h('li', { class: 'pz-vacio' }, 'Sin recordatorios. Agrega uno con fecha y hora.'));
}

function proximaHora() {
  const d = new Date(Date.now() + 36e5);
  d.setMinutes(0, 0, 0);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
}

$('#form-recordatorio').addEventListener('submit', async e => {
  e.preventDefault();
  const texto = $('#in-recordatorio'), cuando = $('#in-cuando');
  const r = await intentar(() => api('POST', '/recordatorios', { texto: texto.value, cuando: cuando.value }),
    'No se pudo agregar el recordatorio.');
  recordatorios.push(r);
  recordatorios.sort((a, b) => a.hecho - b.hecho || a.cuando.localeCompare(b.cuando));
  texto.value = '';
  cuando.value = proximaHora();
  pintarRecordatorios();
});

// --- Notas ---
const COLORES_NOTA = { amarillo: 'Papel amarillo', rosa: 'Papel rosa', azul: 'Papel azul', verde: 'Papel verde' };
let notas = [];

function pintarNotas(enfocarId) {
  const cont = $('#notas');
  cont.replaceChildren(...notas.map(n => {
    let timer;
    const guardar = () => intentar(() => api('PUT', `/notas/${n.id}`, { texto: n.texto, color: n.color }),
      'No se pudo guardar la nota.').catch(() => {});
    const area = h('textarea', {
      'aria-label': 'Texto de la nota', maxLength: 4000, value: n.texto, placeholder: 'Escribe aquí…',
      oninput: e => { n.texto = e.target.value; clearTimeout(timer); timer = setTimeout(guardar, 700); },
      onblur: () => { if (timer) { clearTimeout(timer); timer = null; guardar(); } },
    });
    const nota = h('div', { class: 'nota', 'data-color': n.color, style: { '--giro': `${((n.id * 37) % 5 - 2) * 0.6}deg` } },
      area,
      h('div', { class: 'nota-pie' },
        Object.entries(COLORES_NOTA).map(([color, etiqueta]) => h('button', {
          type: 'button', class: 'color-papel', 'data-color': color, 'aria-label': etiqueta, title: etiqueta,
          'aria-pressed': String(n.color === color),
          onclick: () => { n.color = color; nota.dataset.color = color; guardar(); pintarNotas(); },
        })),
        h('span', { class: 'espacio' }),
        botonBorrar('Borrar nota', async () => {
          if (n.texto.trim() && !confirm('¿Borrar esta nota?')) return;
          await intentar(() => api('DELETE', `/notas/${n.id}`), 'No se pudo borrar la nota.');
          notas = notas.filter(x => x !== n);
          pintarNotas();
        }),
      ));
    if (n.id === enfocarId) requestAnimationFrame(() => area.focus());
    return nota;
  }));
  if (!notas.length) cont.append(h('p', { class: 'pz-vacio' }, 'Sin notas. Usa “Nueva nota” para pegar una en el pizarrón.'));
}

$('#nueva-nota').addEventListener('click', async () => {
  const n = await intentar(() => api('POST', '/notas', { texto: '', color: 'amarillo' }), 'No se pudo crear la nota.');
  notas.unshift(n);
  pintarNotas(n.id);
});

// --- Hoy (clima, dólar, sismos) ---
const CLIMA = {
  0: 'Despejado', 1: 'Mayormente despejado', 2: 'Parcialmente nublado', 3: 'Nublado',
  45: 'Niebla', 48: 'Niebla', 51: 'Llovizna ligera', 53: 'Llovizna', 55: 'Llovizna intensa',
  56: 'Llovizna helada', 57: 'Llovizna helada', 61: 'Lluvia ligera', 63: 'Lluvia', 65: 'Lluvia fuerte',
  66: 'Lluvia helada', 67: 'Lluvia helada', 71: 'Nevada ligera', 73: 'Nevada', 75: 'Nevada fuerte',
  77: 'Granizo fino', 80: 'Chubascos', 81: 'Chubascos', 82: 'Chubascos fuertes',
  85: 'Chubascos de nieve', 86: 'Chubascos de nieve', 95: 'Tormenta', 96: 'Tormenta con granizo', 99: 'Tormenta con granizo',
};

function lugarSismo(texto) {
  const m = texto.match(/^([\d.]+) km ([NSEW]{1,3}) of (.+)$/);
  const limpio = t => t.replace(/, Mexico$/, '');
  if (!m) return limpio(texto);
  return `A ${m[1]} km al ${m[2].replace(/W/g, 'O')} de ${limpio(m[3])}`;
}

function pintarHoy(info) {
  const cont = $('#hoy-contenido');
  const partes = [];
  const c = info.clima;
  if (c) {
    const a = c.actual;
    partes.push(
      h('div', { class: 'hoy-clima' },
        h('div', { class: 'hoy-temp' }, `${Math.round(a.temperature_2m)}°`),
        h('div', {},
          h('div', { class: 'hoy-desc' }, CLIMA[a.weather_code] ?? 'Clima'),
          h('div', { class: 'hoy-sub' },
            `Sensación ${Math.round(a.apparent_temperature)}°. Máx ${Math.round(c.max)}°, mín ${Math.round(c.min)}°. Lluvia ${c.lluvia_prob ?? 0}%.`))),
      lugarEditable(c.lugar),
    );
  } else {
    partes.push(h('p', { class: 'pz-vacio' }, 'No se pudo consultar el clima. Se reintentará en unos minutos.'));
  }
  partes.push(h('div', { class: 'hoy-bloque' },
    h('h3', {}, 'Dólar'),
    info.cambio
      ? h('div', {}, h('span', { class: 'hoy-dolar' }, `$${info.cambio.usd_mxn.toFixed(2)}`), ' pesos por dólar')
      : h('p', { class: 'pz-vacio' }, 'Sin dato del tipo de cambio por ahora.')));
  partes.push(h('div', { class: 'hoy-bloque' },
    h('h3', {}, 'Sismos (3 días)'),
    info.sismos?.length
      ? h('ul', { class: 'sismos' }, info.sismos.slice(0, 5).map(q => h('li', {},
          h('span', { class: 'mag' }, q.magnitud.toFixed(1)),
          h('span', {}, lugarSismo(q.lugar), h('span', { class: 'hace' }, haceTexto(q.hora))))))
      : h('p', { class: 'pz-vacio' }, info.sismos ? 'Sin sismos de magnitud 3.5 o más.' : 'No se pudo consultar el reporte de sismos.')));
  cont.replaceChildren(...partes);
}

function lugarEditable(nombre) {
  const caja = h('div', { class: 'hoy-lugar' });
  const mostrar = () => caja.replaceChildren(
    h('span', {}, nombre),
    h('button', { type: 'button', class: 'boton-texto', onclick: editar }, 'Cambiar ciudad'));
  const editar = () => {
    const input = h('input', { 'aria-label': 'Ciudad', value: '', placeholder: 'Ciudad', required: true });
    caja.replaceChildren(h('form', {
      onsubmit: async e => {
        e.preventDefault();
        await intentar(() => api('PUT', '/ajustes/ubicacion', { ciudad: input.value }), 'No se pudo cambiar la ciudad.');
        pintarHoy(await api('GET', '/info'));
      },
    }, input, h('button', { type: 'submit', class: 'boton-texto' }, 'Guardar'),
       h('button', { type: 'button', class: 'boton-texto', onclick: mostrar }, 'Cancelar')));
    input.focus();
  };
  mostrar();
  return caja;
}

async function cargarPizarron() {
  if (!$('#in-cuando').value) $('#in-cuando').value = proximaHora();
  const [p, r, n, i] = await Promise.allSettled([
    api('GET', '/pendientes'), api('GET', '/recordatorios'), api('GET', '/notas'), api('GET', '/info')]);
  if (p.status === 'fulfilled') { pendientes = p.value; pintarPendientes(); }
  if (r.status === 'fulfilled') { recordatorios = r.value; pintarRecordatorios(); }
  if (n.status === 'fulfilled') { notas = n.value; pintarNotas(); }
  if (i.status === 'fulfilled') pintarHoy(i.value);
  else $('#hoy-contenido').replaceChildren(h('p', { class: 'pz-vacio' }, 'No se pudo cargar la información del día.'));
  if ([p, r, n].some(x => x.status === 'rejected')) aviso('No se pudo cargar parte del pizarrón. Revisa que la API esté en marcha.');
}

// ================================================================ Servidor

const GB = 1024 ** 3;
const gb = b => (b / GB).toFixed(1);
let timerServidor;

function duracion(seg) {
  const d = Math.floor(seg / 86400), hh = Math.floor(seg % 86400 / 3600), mm = Math.floor(seg % 3600 / 60);
  return d ? `${d} d ${hh} h` : hh ? `${hh} h ${mm} min` : `${mm} min`;
}

function medidor(nombre, valor, pct, nota) {
  const nivel = pct >= .9 ? 'critico' : pct >= .75 ? 'alto' : '';
  return h('div', { class: 'medidor' },
    h('div', { class: 'medidor-fila' }, h('span', {}, nombre), h('span', { class: 'medidor-valor' }, valor)),
    h('div', { class: 'barra', role: 'meter', 'aria-label': nombre, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct * 100) },
      h('span', { class: nivel, style: { width: `${Math.round(Math.min(1, pct) * 100)}%` } })),
    nota && h('div', { class: 'medidor-nota' }, nota));
}

function calidadSenal(dbm) {
  return dbm >= -60 ? 'buena' : dbm >= -70 ? 'regular' : 'débil';
}

function pintarServidor(sis) {
  const m = sis.memoria, b = sis.bateria;
  const usada = m.total - m.disponible;
  $('#srv-encendido').textContent = `${sis.equipo}. Encendido desde hace ${duracion(sis.encendido_seg)}. Última lectura: ${fmtHora.format(new Date())}`;
  $('#srv-medidores').replaceChildren(
    medidor('Memoria', `${gb(usada)} de ${gb(m.total)} GB`, usada / m.total, `Libre para usar: ${gb(m.disponible)} GB`),
    medidor('Swap', `${gb(m.swap_usada)} de ${gb(m.swap_total)} GB`, m.swap_total ? m.swap_usada / m.swap_total : 0,
      m.zram_datos ? `zram: ${gb(m.zram_datos)} GB guardados en ${gb(m.zram_comprimido)} GB` : null),
    medidor('Procesador', sis.cpu.temp_c != null ? `${Math.round(sis.cpu.temp_c)} °C` : `${Math.round(usoCpu(sis.cpu) * 100)}%`,
      usoCpu(sis.cpu), sis.cpu.uso != null ? `${sis.cpu.nucleos} núcleos` : `Carga ${sis.cpu.carga_1m.toFixed(2)} en ${sis.cpu.nucleos} núcleos`),
    medidor('Disco', `${gb(sis.disco.usado)} de ${gb(sis.disco.total)} GB`, sis.disco.usado / sis.disco.total,
      sis.disco.temp_c != null ? `Temperatura: ${Math.round(sis.disco.temp_c)} °C` : null),
    b ? medidor('Batería', `${b.porcentaje}%`, b.porcentaje / 100,
      [b.conectada ? 'Conectada' : 'Usando batería',
       b.conservacion ? 'modo conservación activo' : b.conservacion === false ? 'modo conservación apagado' : null,
       b.salud != null ? `salud ${b.salud}%` : null].filter(Boolean).join(', ')) : '',
  );
  // La barra de batería no indica "uso" sino carga: sin colores de alerta.
  if (b) $('#srv-medidores .medidor:last-child .barra span').className = '';

  const servicios = Object.entries(sis.servicios).map(([nombre, ok]) => h('li', {},
    h('span', { class: `punto ${ok ? 'ok' : 'mal'}` }), `${nombre}: ${ok ? 'en marcha' : 'detenido'}`));
  const w = sis.wifi;
  $('#srv-detalles').replaceChildren(
    h('div', {}, h('h2', {}, 'Servicios'), h('ul', {}, servicios)),
    h('div', {}, h('h2', {}, 'Red'), h('ul', {}, w
      ? [h('li', {}, `Wi-Fi: ${w.red}${w.banda ? ` (${w.banda})` : ''}`),
         h('li', {}, w.senal_pct != null ? `Señal: ${w.senal_pct}%` : `Señal ${calidadSenal(w.senal_dbm)}: ${w.senal_dbm} dBm`)]
      : [h('li', {}, 'Sin Wi-Fi (por cable o desconectada)')])),
  );
  previaLaptop(sis);
}

async function actualizarServidor() {
  try { pintarServidor(await api('GET', '/sistema')); }
  catch (e) { aviso(`No se pudo leer el estado del servidor. ${e.message}`); }
}
function abrirServidor() {
  actualizarServidor();
  clearInterval(timerServidor);
  timerServidor = setInterval(actualizarServidor, 5000);
}
function cerrarServidor() { clearInterval(timerServidor); }

// ============================================================ Herramientas

function tarjetaApp({ href, icono, nombre, descripcion, disponible = true }) {
  return h('a', { class: `app${disponible ? '' : ' no-disponible'}`, href },
    h('span', { class: 'app-icono', 'aria-hidden': 'true' }, iconoApp(icono)),
    h('strong', {}, nombre),
    descripcion && h('span', { class: 'app-desc' }, descripcion),
    !disponible && h('span', { class: 'estado-app' }, 'En desarrollo'));
}

let herramientasCargadas = false;
async function cargarHerramientas() {
  if (herramientasCargadas) return;
  const [sh, otros] = await Promise.allSettled([
    fetch('/shparro/tools.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()),
    fetch('herramientas.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject()),
  ]);
  const base = new URL('/shparro/', location.origin);
  $('#apps-shparro').replaceChildren(...(sh.status === 'fulfilled'
    ? sh.value.map(t => tarjetaApp({
        href: new URL(t.path, base).pathname, icono: t.icon, nombre: t.name,
        descripcion: t.description, disponible: t.status === 'available' }))
    : [h('p', { class: 'vacio' }, 'No se pudo leer la lista de herramientas de SHParro.')]));
  const lista = otros.status === 'fulfilled' ? otros.value : [];
  $('#apps-otros').replaceChildren(...(lista.length
    ? lista.map(t => tarjetaApp({ href: t.ruta, icono: t.icono, nombre: t.nombre, descripcion: t.descripcion }))
    : [h('p', { class: 'vacio' }, 'Aquí aparecerán tus próximos proyectos. Para agregar uno, añádelo a public/herramientas.json.')]));
  herramientasCargadas = sh.status === 'fulfilled';
}

async function previaHerramientas() {
  try {
    const [sh, otros] = await Promise.all([
      fetch('/shparro/tools.json').then(r => r.json()),
      fetch('herramientas.json').then(r => r.json())]);
    previaMonitor([
      ...sh.map(t => ({ icono: t.icon, nombre: t.shortName || t.name })),
      ...otros.map(t => ({ icono: t.icono, nombre: t.nombre })),
    ]);
  } catch { previaMonitor([]); }
}

// ================================================================== Libros

const REPISAS = [
  ['leyendo', 'Leyendo'],
  ['por-leer', 'Por leer'],
  ['leido', 'Leídos'],
  ['abandonado', 'Abandonados'],
];
const COLORES_LOMO = [
  ['#7a2e3a', '#fff'], ['#2f4a7a', '#fff'], ['#2f6b55', '#fff'], ['#8a6a2a', '#fff'], ['#4d3a78', '#fff'],
  ['#9a4b2f', '#fff'], ['#2d5f6e', '#fff'], ['#6b2f5a', '#fff'], ['#e8d9b5', '#2a2418'], ['#d7dde3', '#1f2328'],
];
let libros = [];
let libroEditando = null;

function hash(texto) {
  let x = 0;
  for (const ch of texto) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return x;
}

function lomo(libro) {
  const n = hash(libro.titulo + libro.autor);
  const [color, letra] = COLORES_LOMO[n % COLORES_LOMO.length];
  // La altura depende del largo del título (como un librero real); el autor solo si cabe.
  const largo = libro.titulo.length + (libro.autor ? libro.autor.length * 0.85 + 2 : 0);
  const conAutor = libro.autor && 44 + largo * 7.4 <= 260;
  const alto = Math.max(160 + (n >> 4) % 4 * 8, Math.min(260, 44 + (conAutor ? largo : libro.titulo.length) * 7.4));
  return h('button', {
    type: 'button', class: 'lomo',
    'aria-label': `${libro.titulo}${libro.autor ? ', de ' + libro.autor : ''}. Editar`,
    title: libro.autor ? `${libro.titulo}, de ${libro.autor}` : libro.titulo,
    style: { '--color': color, '--letra': letra, '--ancho': `${38 + n % 4 * 3}px`, '--alto': `${Math.round(alto)}px` },
    onclick: () => editarLibro(libro),
  }, h('span', { class: 'lomo-titulo' }, libro.titulo), conAutor && h('small', {}, libro.autor));
}

function pintarLibros() {
  const repisas = REPISAS
    .filter(([estado]) => estado !== 'abandonado' || libros.some(l => l.estado === estado))
    .map(([estado, titulo]) => {
      const aqui = libros.filter(l => l.estado === estado);
      return h('section', { class: 'repisa', 'aria-label': titulo },
        h('h2', {}, `${titulo} `, h('span', {}, `(${aqui.length})`)),
        h('div', { class: 'lomos' }, aqui.length ? aqui.map(lomo) : h('p', { class: 'vacio' }, 'Aún no hay libros en esta repisa.')),
        h('div', { class: 'tabla', 'aria-hidden': 'true' }));
    });
  $('#repisas').replaceChildren(...repisas);
}

const dialogo = $('#dialogo-libro');
const formLibro = $('#form-libro');

function editarLibro(libro) {
  libroEditando = libro;
  formLibro.reset();
  $('#t-dialogo-libro').textContent = libro ? 'Editar libro' : 'Agregar libro';
  $('#borrar-libro').hidden = !libro;
  if (libro) for (const k of ['titulo', 'autor', 'estado', 'notas']) formLibro.elements[k].value = libro[k];
  else formLibro.elements.estado.value = 'por-leer';
  dialogo.showModal();
}

$('#nuevo-libro').addEventListener('click', () => editarLibro(null));
$('#cancelar-libro').addEventListener('click', () => dialogo.close());
formLibro.addEventListener('submit', async e => {
  e.preventDefault();
  const datos = Object.fromEntries(new FormData(formLibro));
  const r = await intentar(() => libroEditando
    ? api('PUT', `/libros/${libroEditando.id}`, datos)
    : api('POST', '/libros', datos), 'No se pudo guardar el libro.');
  if (libroEditando) Object.assign(libroEditando, r); else libros.unshift(r);
  dialogo.close();
  pintarLibros();
});
$('#borrar-libro').addEventListener('click', async () => {
  if (!libroEditando || !confirm(`¿Quitar «${libroEditando.titulo}» del librero?`)) return;
  await intentar(() => api('DELETE', `/libros/${libroEditando.id}`), 'No se pudo quitar el libro.');
  libros = libros.filter(l => l !== libroEditando);
  dialogo.close();
  pintarLibros();
});

async function cargarLibros() {
  try { libros = await api('GET', '/libros'); pintarLibros(); }
  catch (e) { aviso(`No se pudieron cargar los libros. ${e.message}`); }
}

// ================================================================= Plática

// La plática vive solo aquí: sobrevive a volver al cuarto, pero no a recargar.
let mensajes = [];
let platicaId; // cuándo empezó; el servidor lo usa para su resumen
let resumidos = 0; // mensajes que ya van en el resumen
let esperandoRespuesta = false;
let buscarManual = false; // botón del globo; vale para un solo mensaje
let buscando = false;
const formPlatica = $('#form-platica');
const inPlatica = $('#in-platica');
const logPlatica = $('#pl-mensajes');

function pintarPlatica() {
  logPlatica.replaceChildren(...(mensajes.length
    ? mensajes.map(m => m.role === 'user'
      ? h('p', { class: 'pl-mensaje pl-mio' }, h('span', { class: 'sr' }, 'Usted: '), m.content)
      : h('div', { class: 'pl-mensaje pl-jarvis' }, h('span', { class: 'sr' }, 'JARVIS: '), markdown(m.content), fuentes(m), acciones(m)))
    : [h('p', { class: 'vacio' }, 'Escriba para empezar. Al cerrar solo queda un resumen breve, que puede borrar en Memoria.')]));
  if (esperandoRespuesta) logPlatica.append(h('p', { class: 'pl-mensaje pl-espera' }, h('span', { class: 'pl-reactor', 'aria-hidden': 'true' }), buscando ? 'Buscando en internet…' : 'Pensando…'));
  $('#pl-enviar').disabled = $('#pl-nueva').disabled = inPlatica.readOnly = esperandoRespuesta;
  $('#pl-nueva').hidden = !mensajes.length;
  verUltimoTurno();
}

/** Al pie de una respuesta con búsqueda: de dónde salió, o que no hay fuentes. */
function fuentes(m) {
  if (!m.buscar) return null;
  if (!m.fuentes.length) return h('p', { class: 'pl-fuentes' }, m.busquedas ? 'Buscó en internet, pero no dio ninguna fuente.' : 'No llegó a buscar en internet.');
  return h('div', { class: 'pl-fuentes' }, m.citadas ? 'Fuentes citadas' : 'Páginas consultadas (no indicó cuáles usó)', h('ol', {}, m.fuentes.map(f =>
    h('li', {}, h('a', { href: f.url, target: '_blank', rel: 'noopener' }, f.titulo), ` ${new URL(f.url).hostname.replace(/^www\./, '')}`))));
}

/** Lo que JARVIS hizo (con Deshacer) o propone (espera el botón). Viene del servidor, no del texto del modelo. */
function acciones(m) {
  if (!m.acciones?.length) return null;
  return h('ul', { class: 'pl-acciones' }, m.acciones.map(a => h('li', {}, h('span', {}, a.texto),
    a.usada ? h('strong', {}, a.listo)
      : h('button', { type: 'button', class: a.boton === 'Deshacer' ? '' : 'pl-confirmar', onclick: e => usarAccion(a, e.target) }, a.boton))));
}

// Ubicación: se lee al enviar, solo si el navegador ya tiene el permiso. Nunca se pide sola:
// si JARVIS la necesita, aparece un botón.
let ubicacionPermitida = false; // Safari puede seguir diciendo "prompt" después de aceptar
const leerPosicion = espera => new Promise((ok, mal) => {
  if (!navigator.geolocation) return mal(new Error('Este navegador no da la ubicación (hace falta HTTPS).'));
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => { ubicacionPermitida = true; ok({ lat: c.latitude, lon: c.longitude, precision_m: c.accuracy }); },
    e => mal(new Error(e.code === 1 ? 'El navegador no dio permiso. Revise los ajustes del sitio.' : 'No hubo señal de ubicación. Intente de nuevo.')),
    { enableHighAccuracy: true, timeout: espera, maximumAge: 60000 });
});

async function posicionParaEnviar() {
  let permiso = 'prompt';
  try { permiso = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { /* navegador viejo */ }
  if (permiso === 'denied') return { sin_posicion: 'denegada' };
  if (permiso !== 'granted' && !ubicacionPermitida) return { sin_posicion: 'sin-permiso' };
  try { return { posicion: await leerPosicion(6000) }; } catch { return { sin_posicion: 'sin-senal' }; }
}

async function usarAccion(a, boton) {
  boton.disabled = true;
  try {
    await intentar(async () => {
      if (a.metodo === 'UBICACION') {
        await leerPosicion(20000);
        // La pregunta vuelve al cuadro para enviarla de nuevo, ya con la ubicación.
        if (!inPlatica.value) inPlatica.value = mensajes.findLast(m => m.role === 'user')?.content ?? '';
        pintarBuscar();
        inPlatica.focus();
        return;
      }
      if (a.revisar) {
        const x = (await api('GET', a.revisar.ruta)).find(e => e.id === a.revisar.id);
        if (!x || Object.entries(a.revisar.valor).some(([k, v]) => x[k] !== v)) {
          throw new Error('Ese elemento cambió o ya no existe; no toqué nada.');
        }
      }
      return api(a.metodo, a.ruta, a.cuerpo);
    }, `No se pudo ${a.boton.toLowerCase()}.`);
    a.usada = true;
    boton.replaceWith(h('strong', {}, a.listo));
    refrescarTrasAccion();
  } catch { boton.disabled = false; }
}

function refrescarTrasAccion() {
  refrescarPrevias();
  api('GET', '/luz').then(r => pintarLuz(r.encendida)).catch(() => {});
}

// Memoria: lo que JARVIS recuerda entre pláticas. Aquí se ve, se edita y se borra.
const CATEGORIAS = { preferencia: 'Preferencia', proyecto: 'Proyecto', decision: 'Decisión', rutina: 'Rutina', persona_lugar: 'Persona o lugar', temporal: 'Temporal', general: 'General' };
const fmtGuardado = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const dia = s => fmtGuardado.format(new Date(`${s.slice(0, 10)}T12:00`));

async function pintarMemoria() {
  const [recuerdos, resumenes, yo] = await intentar(() => Promise.all(['/recuerdos', '/platica/resumenes', '/platica/personalidad'].map(r => api('GET', r))), 'No se pudo leer la memoria.');
  const fila = (texto, nota, boton, alTocar) => h('li', {},
    h('div', {}, texto, h('small', {}, nota)),
    boton && h('button', { type: 'button', 'aria-label': `${boton}: ${texto}`, onclick: alTocar }, boton));
  const lista = (titulo, items, vacio) => [h('h2', {}, titulo), items.length ? h('ul', {}, items) : h('p', { class: 'vacio' }, vacio)];
  $('#pl-memoria').replaceChildren(
    ...lista('Recuerdos', recuerdos.map(r => fila(r.texto,
      [CATEGORIAS[r.categoria], r.etiquetas, `guardado el ${dia(r.guardado)}`, r.caduca && (r.vigente ? `hasta el ${dia(r.caduca)}` : `caducó el ${dia(r.caduca)}, ya no lo usa`)].filter(Boolean).join(' · '),
      'Editar', () => editarRecuerdo(r))), 'Todavía no hay nada guardado.'),
    ...lista('Resúmenes de pláticas', resumenes.map(r => fila(r.texto, dia(r.actualizado), 'Borrar', async () => {
      if (!confirm('¿Borrar este resumen?')) return;
      await intentar(() => api('DELETE', `/platica/resumenes/${r.platica}`), 'No se pudo borrar.');
      pintarMemoria();
    })), 'Todavía no hay resúmenes. Duran 30 días.'),
    ...lista('Personalidad', yo.perillas.map(p => fila(`${p.nombre[0].toUpperCase()}${p.nombre.slice(1)}: ${p.valor} de 100`, p.significa))),
    h('h2', {}, 'Perfil'),
    h('p', { class: 'vacio' }, 'Lo escribe usted en data/perfil.md; JARVIS solo lo lee.'),
    h('details', {}, h('summary', {}, 'Ver perfil'), h('div', { class: 'pl-jarvis' }, yo.perfil ? markdown(yo.perfil) : 'Está vacío.')));
}

let recuerdoEditando;
const dialogoRecuerdo = $('#dialogo-recuerdo');
const formRecuerdo = $('#form-recuerdo');
const campoRecuerdo = formRecuerdo.elements;
campoRecuerdo.categoria.append(...Object.entries(CATEGORIAS).map(([k, v]) => new Option(v, k)));
const exigirFecha = () => { campoRecuerdo.caduca.required = campoRecuerdo.categoria.value === 'temporal'; };
campoRecuerdo.categoria.addEventListener('change', exigirFecha);

function editarRecuerdo(r) {
  recuerdoEditando = r;
  for (const k of ['texto', 'categoria', 'etiquetas', 'caduca']) campoRecuerdo[k].value = r[k];
  exigirFecha();
  dialogoRecuerdo.showModal();
}
$('#cancelar-recuerdo').addEventListener('click', () => dialogoRecuerdo.close());
formRecuerdo.addEventListener('submit', async e => {
  e.preventDefault();
  await intentar(() => api('PUT', `/recuerdos/${recuerdoEditando.id}`, Object.fromEntries(new FormData(formRecuerdo))), 'No se pudo guardar.');
  dialogoRecuerdo.close();
  pintarMemoria();
});
$('#olvidar-recuerdo').addEventListener('click', async () => {
  if (!confirm(`¿Olvidar «${recuerdoEditando.texto}»? También se borran los resúmenes de pláticas desde que se guardó.`)) return;
  await intentar(() => api('DELETE', `/recuerdos/${recuerdoEditando.id}`), 'No se pudo borrar.');
  dialogoRecuerdo.close();
  pintarMemoria();
});
function verMemoria(abierta) {
  $('#pl-memoria').hidden = !abierta;
  logPlatica.hidden = abierta;
  $('#pl-ver-memoria').setAttribute('aria-expanded', abierta);
  if (abierta) pintarMemoria().catch(() => verMemoria(false)); else verUltimoTurno();
}
$('#pl-ver-memoria').addEventListener('click', () => verMemoria($('#pl-memoria').hidden));

/** Manda la plática a resumir. `keepalive` deja que termine aunque se cierre la página (máximo 64 KB). */
function resumirPlatica() {
  if (mensajes.length < 4 || mensajes.length <= resumidos) return; // un solo turno no da para resumen
  resumidos = mensajes.length;
  // Lo que salió de internet no entra: una página no debe poder escribir en la memoria.
  const lista = mensajes.slice(-40).map(m => ({ role: m.role, content: m.buscar ? '(Contestó con una búsqueda en internet.)' : m.content, eventos: eventosDe(m) }));
  const cuerpo = () => JSON.stringify({ platica: platicaId, mensajes: lista });
  while (lista.length > 1 && new Blob([cuerpo()]).size > 60000) lista.shift();
  fetch('/api/platica/resumen', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: cuerpo() }).catch(() => { resumidos = 0; });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) resumirPlatica(); });

/** Lo que el modelo debe saber de sus acciones anteriores. */
const eventosDe = m => (m.acciones ?? []).slice(0, 50).map(a => a.texto + (a.boton === 'Deshacer'
  ? (a.usada ? ' [el usuario lo deshizo]' : ' [hecho]')
  : (a.usada ? ' [el usuario lo confirmó: hecho]' : ' [sin confirmar: no se ha hecho]')));

function pintarBuscar() {
  const activo = buscarManual || pideBusqueda(inPlatica.value);
  $('#pl-buscar').setAttribute('aria-pressed', activo);
  inPlatica.placeholder = activo ? '¿Qué busco en internet?' : 'Platicar con JARVIS';
  return activo;
}
$('#pl-buscar').addEventListener('click', () => {
  buscarManual = !buscarManual;
  pintarBuscar();
  inPlatica.focus();
  abrirPlatica();
});

/** Deja la última pregunta arriba: una respuesta larga se lee desde su inicio. */
function verUltimoTurno() {
  logPlatica.scrollTop = ($$('.pl-mio', logPlatica).at(-1)?.offsetTop ?? 0) - 14;
}

async function pintarUso() {
  try {
    const u = await api('GET', '/platica/uso');
    const dinero = (n, moneda) => `${n > 0 && n < 0.01 ? 'menos de $0.01' : `$${n.toFixed(2)}`} ${moneda}`;
    // Sin tipo de cambio se muestra solo en dólares, que es como cobra el proveedor.
    $('#uso-gasto').textContent = u.usd == null ? 'Costo desconocido' : u.mxn == null ? dinero(u.usd, 'USD') : dinero(u.mxn, 'MXN');
    $('#uso-usd').textContent = u.mxn == null ? '' : `(${dinero(u.usd, 'USD')})`;
    for (const k of ['entrada', 'salida', 'peticiones', 'herramientas']) $(`#uso-${k}`).textContent = u[k].toLocaleString('es-MX');
    $('#pl-ver-uso').hidden = false;
  } catch { verUso(false); $('#pl-ver-uso').hidden = true; }
}
function verUso(abierto) {
  $('#pl-uso').hidden = !abierto;
  $('#pl-ver-uso').setAttribute('aria-expanded', abierto);
}
$('#pl-ver-uso').addEventListener('click', () => verUso($('#pl-uso').hidden));

function cargarPlatica() {
  pintarPlatica();
  posicionParaEnviar(); // si ya hay permiso, deja lista la señal para el primer mensaje
  pintarUso();
  // La vista sigue oculta mientras dura el zoom: acomodar cuando ya se vea.
  setTimeout(verUltimoTurno, 520);
}

// La barra vive en el cuarto. Se abre al tocarla o escribir, no al pasar con Tab.
function abrirPlatica() {
  if (vistaActual) return;
  history.pushState(null, '', '#/platica');
  pushPropio = true;
  abrir('platica');
}
inPlatica.addEventListener('click', abrirPlatica);
inPlatica.addEventListener('input', () => { pintarBuscar(); abrirPlatica(); });

// El panel termina donde empieza la barra, que crece con el texto y sube con el teclado del celular.
const medidaPlatica = (nombre, px) => document.documentElement.style.setProperty(nombre, `${Math.max(0, px)}px`);
new ResizeObserver(() => medidaPlatica('--barra', formPlatica.offsetHeight)).observe(formPlatica);
const vv = window.visualViewport;
const medirTeclado = () => medidaPlatica('--teclado', vv.scale > 1.01 ? 0 : innerHeight - vv.height - vv.offsetTop);
vv?.addEventListener('resize', medirTeclado);
vv?.addEventListener('scroll', medirTeclado);

formPlatica.addEventListener('submit', async e => {
  e.preventDefault();
  const texto = inPlatica.value.trim();
  if (!texto || esperandoRespuesta) return;
  buscando = pintarBuscar();
  const manual = buscarManual;
  if (!mensajes.length) platicaId = Date.now(); // empieza al escribir, no al cargar la página
  mensajes.push({ role: 'user', content: texto });
  inPlatica.value = '';
  buscarManual = false;
  pintarBuscar();
  esperandoRespuesta = true;
  verMemoria(false);
  pintarPlatica();
  try {
    const posicion = buscando ? {} : await posicionParaEnviar();
    // Con pláticas larguísimas basta el final; el servidor recorta aún más.
    const r = await api('POST', '/platica', {
      mensajes: mensajes.slice(-200).map(m => ({ role: m.role, content: m.content, eventos: eventosDe(m) })), platica: platicaId, buscar: buscando, ...posicion,
    });
    mensajes.push({ role: 'assistant', content: r.texto, buscar: buscando, fuentes: r.fuentes, citadas: r.citadas, busquedas: r.busquedas, acciones: r.acciones });
    if (r.acciones.length) refrescarTrasAccion();
  } catch (err) {
    mensajes.pop(); // sin respuesta no cuenta: el texto vuelve al cuadro para reintentar
    inPlatica.value = texto;
    buscarManual = manual;
    pintarBuscar();
    // Si se cortó la red, el servidor pudo alcanzar a crear o cambiar algo.
    aviso(err instanceof TypeError ? 'Se cortó la conexión. Puede que sí se haya hecho: revise antes de reenviar.'
      : `No hubo respuesta. ${err.message}`);
  }
  esperandoRespuesta = false;
  pintarPlatica();
  pintarUso();
});
// Enter envía y Mayús+Enter baja de línea; en el celular Enter solo baja de línea.
inPlatica.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || matchMedia('(hover: none)').matches) return;
  e.preventDefault();
  formPlatica.requestSubmit();
});
$('#pl-nueva').addEventListener('click', () => {
  resumirPlatica();
  mensajes = [];
  resumidos = 0;
  verMemoria(false);
  pintarPlatica();
  inPlatica.focus();
});

// ================================================================== Inicio

const inicial = vistaDelHash();
if (inicial) abrir(inicial, { animar: false }); else revelarZonas();

// ?medir → herramienta para sacar los límites de una zona nueva
if (new URLSearchParams(location.search).has('medir')) { formPlatica.hidden = true; import('./medir.js'); }

api('GET', '/luz').then(r => pintarLuz(r.encendida)).catch(() => {});
estadoServidor();
refrescarPrevias();
previaHerramientas();
pintarAmbiente();
previaWidget();
refrescarDia();
setInterval(() => { if (!document.hidden && !vistaActual) refrescarPrevias(); }, 30000);
setInterval(() => { if (!document.hidden) { previaWidget(); pintarAmbiente(); } }, 15000);
setInterval(() => { if (!document.hidden) refrescarDia(); }, 15 * 60000);
setInterval(estadoServidor, 60000);
