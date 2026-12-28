// Modo medir (se activa con ?medir en la URL).
// Sirve para trazar una zona nueva o corregir los límites de una existente,
// y copiar el resultado a zones.js. Las coordenadas salen en píxeles de la
// foto original, igual que en zones.js.
//
//   Clic en la foto ............ agrega un punto (en el borde más cercano)
//   Arrastrar un punto ......... lo mueve
//   Tocar un punto + "Borrar" .. lo quita (o tecla Supr)
//   Rueda del mouse ............ zoom;  arrastrar la foto: mover el encuadre
//   En el celular: pellizca para hacer zoom.

import { ZONAS } from '../zones.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('zonas');
const escena = document.getElementById('escena');
let pts = [];          // [[x, y], ...] en píxeles de la foto
let sel = -1;          // punto seleccionado
let zonaId = '';       // '' = zona nueva
const vista = { s: 1, tx: 0, ty: 0 };   // zoom propio del modo medir

document.head.insertAdjacentHTML('beforeend', `<style>
  body.midiendo .zona { pointer-events: none; }
  body.midiendo .zona polygon { stroke-opacity: .7; stroke-dasharray: 6 5; }
  body.midiendo .zona.editando polygon { stroke-opacity: .35; }
  body.midiendo .escena { cursor: crosshair; transition: none; touch-action: pinch-zoom; }
  body.midiendo .pista { display: none; }
  .medida polygon { fill: rgba(80,200,255,.18); stroke: #50c8ff; stroke-width: 2; vector-effect: non-scaling-stroke; pointer-events: none; }
  .medida circle { fill: #50c8ff; stroke: #fff; stroke-width: 1.5; vector-effect: non-scaling-stroke;
    pointer-events: auto; cursor: grab; touch-action: none; }
  .medida circle.sel { fill: #ff5a7a; }
  .panel-medir {
    position: fixed; left: 12px; bottom: 12px; z-index: 50; width: min(540px, calc(100vw - 24px));
    background: rgba(13,19,34,.94); color: #eef; border: 1px solid #50c8ff55; border-radius: 10px;
    padding: 12px 14px; font: 14px/1.4 var(--sans, system-ui); box-shadow: 0 8px 30px rgba(0,0,0,.4);
  }
  .panel-medir p { margin: 0 0 6px; }
  .panel-medir label { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
  .panel-medir select { font: inherit; flex: 1; padding: 4px 6px; border-radius: 6px; background: #0008; color: inherit; border: 1px solid #50c8ff55; }
  .panel-medir code { display: block; background: #0006; padding: 6px 8px; border-radius: 6px;
    word-break: break-all; min-height: 1.4em; user-select: all; font-size: 13px; }
  .panel-medir .ayuda { color: #b9c2dd; font-size: 13px; }
  .panel-medir .botones { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
  .panel-medir button { font: inherit; padding: 6px 10px; border-radius: 6px; border: 1px solid #50c8ff88;
    background: #50c8ff22; color: inherit; cursor: pointer; }
  .panel-medir button:hover { background: #50c8ff44; }
</style>`);
document.body.classList.add('midiendo');

const capa = document.createElementNS(NS, 'g');
capa.setAttribute('class', 'medida');
svg.append(capa);

const panel = document.createElement('div');
panel.className = 'panel-medir';
panel.innerHTML = `
  <label>Zona
    <select data-zona>
      <option value="">Nueva (empezar de cero)</option>
      ${ZONAS.map(z => `<option value="${z.id}">${z.id}: ${z.nombre}</option>`).join('')}
    </select>
  </label>
  <p class="ayuda" data-ayuda></p>
  <code data-salida></code>
  <div class="botones">
    <button data-accion="copiar">Copiar</button>
    <button data-accion="borrar">Borrar punto</button>
    <button data-accion="limpiar">Limpiar</button>
    <button data-accion="encuadre">Quitar zoom</button>
    <button data-accion="salir">Salir</button>
  </div>`;
document.body.append(panel);
const $p = sel => panel.querySelector(sel);
const escenaActual = () => document.body.dataset.escena;
const textoPuntos = () => pts.map(p => p.join(',')).join(' ');

function cargarZona() {
  zonaId = $p('[data-zona]').value;
  const z = ZONAS.find(z => z.id === zonaId);
  pts = z?.[escenaActual()]?.trim() ? z[escenaActual()].trim().split(/\s+/).map(p => p.split(',').map(Number)) : [];
  sel = -1;
  document.querySelectorAll('.zona').forEach(a => a.classList.toggle('editando', a.dataset.id === zonaId));
  pintar();
}

function pintar() {
  const texto = textoPuntos();
  const foto = escenaActual();
  $p('[data-salida]').textContent = texto ? `${foto}: '${texto}',` : '';
  $p('[data-ayuda]').textContent = !texto
    ? `Foto ${foto}. Haz clic siguiendo el borde del objeto.`
    : zonaId
      ? `Foto ${foto}, ${pts.length} puntos. Copia y reemplaza la línea "${foto}:" de la zona "${zonaId}" en zones.js.`
      : `Foto ${foto}, ${pts.length} puntos. Copia y pégalo en la zona nueva de zones.js.`;
  const escala = svg.getScreenCTM()?.a || 1;   // para que los puntos midan lo mismo en pantalla
  capa.replaceChildren();
  if (pts.length > 1) {
    const pol = document.createElementNS(NS, 'polygon');
    pol.setAttribute('points', texto);
    capa.append(pol);
  }
  pts.forEach(([x, y], i) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 7 / escala);
    c.dataset.i = i;
    if (i === sel) c.classList.add('sel');
    capa.append(c);
  });
}

function aFoto(e) {
  const p = svg.createSVGPoint();
  p.x = e.clientX; p.y = e.clientY;
  const q = p.matrixTransform(svg.getScreenCTM().inverse());
  return [Math.round(q.x), Math.round(q.y)];
}

/** Con 3+ puntos, el nuevo se inserta en el lado del polígono más cercano. */
function agregar(p) {
  if (pts.length < 3) { pts.push(p); sel = pts.length - 1; return; }
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let mejor = 0, costo = Infinity;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const c = d(a, p) + d(p, b) - d(a, b);
    if (c < costo) { costo = c; mejor = i + 1; }
  });
  pts.splice(mejor, 0, p);
  sel = mejor;
}

function aplicarVista() {
  escena.style.transform = vista.s === 1 ? '' : `translate(${vista.tx}px, ${vista.ty}px) scale(${vista.s})`;
  pintar();
}

// --- Puntero: clic agrega, arrastrar un punto lo mueve, arrastrar la foto mueve el encuadre
let gesto = null;
const dentro = e => !panel.contains(e.target) && e.target.closest?.('#escena') && !document.body.classList.contains('en-vista');

document.addEventListener('pointerdown', e => {
  if (!dentro(e) || e.button !== 0) return;
  const i = e.target.dataset?.i;
  if (i != null) { sel = +i; gesto = { tipo: 'punto', i: +i }; pintar(); }
  else gesto = { tipo: 'quizas', x: e.clientX, y: e.clientY, tx: vista.tx, ty: vista.ty };
  e.preventDefault();
}, true);

addEventListener('pointermove', e => {
  if (!gesto) return;
  if (gesto.tipo === 'punto') { pts[gesto.i] = aFoto(e); pintar(); return; }
  const dx = e.clientX - gesto.x, dy = e.clientY - gesto.y;
  if (gesto.tipo === 'quizas' && Math.hypot(dx, dy) > 6 && vista.s > 1) gesto.tipo = 'mover';
  if (gesto.tipo === 'mover') { vista.tx = gesto.tx + dx; vista.ty = gesto.ty + dy; aplicarVista(); }
});

addEventListener('pointerup', e => {
  if (gesto?.tipo === 'quizas' && Math.hypot(e.clientX - gesto.x, e.clientY - gesto.y) <= 6) { agregar(aFoto(e)); pintar(); }
  gesto = null;
});
addEventListener('pointercancel', () => { gesto = null; });

// Ningún clic dentro de la foto debe navegar mientras se mide.
document.addEventListener('click', e => { if (dentro(e)) { e.preventDefault(); e.stopPropagation(); } }, true);

// Zoom con la rueda, hacia donde apunta el cursor
escena.addEventListener('wheel', e => {
  e.preventDefault();
  const s = Math.min(16, Math.max(1, vista.s * Math.exp(-e.deltaY * 0.0015)));
  vista.tx = e.clientX - (e.clientX - vista.tx) * (s / vista.s);
  vista.ty = e.clientY - (e.clientY - vista.ty) * (s / vista.s);
  vista.s = s;
  if (s === 1) { vista.tx = 0; vista.ty = 0; }
  aplicarVista();
}, { passive: false });

function borrarPunto() {
  if (!pts.length) return;
  pts.splice(sel >= 0 ? sel : pts.length - 1, 1);
  sel = Math.min(sel, pts.length - 1);
  pintar();
}
addEventListener('keydown', e => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && e.target === document.body) { e.preventDefault(); borrarPunto(); }
});

panel.addEventListener('change', e => { if (e.target.matches('[data-zona]')) cargarZona(); });
panel.addEventListener('click', async e => {
  const accion = e.target.dataset?.accion;
  if (accion === 'borrar') borrarPunto();
  if (accion === 'limpiar') { pts = []; sel = -1; pintar(); }
  if (accion === 'encuadre') { Object.assign(vista, { s: 1, tx: 0, ty: 0 }); aplicarVista(); }
  if (accion === 'salir') { location.href = location.pathname; return; }
  if (accion === 'copiar' && pts.length) {
    const texto = $p('[data-salida]').textContent;
    try { await navigator.clipboard.writeText(texto); e.target.textContent = '¡Copiado!'; }
    catch { getSelection().selectAllChildren($p('[data-salida]')); e.target.textContent = 'Selecciónalo y copia'; }
    setTimeout(() => { e.target.textContent = 'Copiar'; }, 1500);
  }
});

// Si cambia la foto (giras el celular), se cargan los límites de esa foto.
new MutationObserver(cargarZona).observe(document.body, { attributes: true, attributeFilter: ['data-escena'] });
addEventListener('resize', pintar);
cargarZona();
