// Modo medir (se activa con ?medir en la URL).
// Haz clic alrededor de un objeto de la foto y copia los puntos para zonas.js.
// Las coordenadas salen en píxeles de la foto original, igual que en zonas.js.

const NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('zonas');
let pts = [];

document.head.insertAdjacentHTML('beforeend', `<style>
  body.midiendo .zona { pointer-events: none; }
  body.midiendo .zona polygon { stroke-opacity: .7; stroke-dasharray: 6 5; }
  body.midiendo .escena { cursor: crosshair; }
  .medida polygon { fill: rgba(80,200,255,.18); stroke: #50c8ff; stroke-width: 2; vector-effect: non-scaling-stroke; }
  .medida circle { fill: #50c8ff; stroke: #fff; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  .panel-medir {
    position: fixed; left: 12px; bottom: 12px; z-index: 50; max-width: min(520px, calc(100vw - 24px));
    background: rgba(13,19,34,.92); color: #eef; border: 1px solid #50c8ff55; border-radius: 10px;
    padding: 12px 14px; font: 14px/1.4 var(--sans, system-ui); box-shadow: 0 8px 30px rgba(0,0,0,.4);
  }
  .panel-medir p { margin: 0 0 6px; }
  .panel-medir code { display: block; background: #0006; padding: 6px 8px; border-radius: 6px;
    word-break: break-all; min-height: 1.4em; user-select: all; font-size: 13px; }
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
  <p><strong>Medir zona</strong> · foto <span data-foto></span>: <span data-n>0</span> puntos.
     Haz clic siguiendo el borde del objeto.</p>
  <code data-salida></code>
  <div class="botones">
    <button data-accion="copiar">Copiar</button>
    <button data-accion="deshacer">Deshacer punto</button>
    <button data-accion="limpiar">Limpiar</button>
    <button data-accion="salir">Salir</button>
  </div>`;
document.body.append(panel);
const $p = sel => panel.querySelector(sel);

function pintar() {
  const texto = pts.map(([x, y]) => `${x},${y}`).join(' ');
  $p('[data-salida]').textContent = texto ? `${document.body.dataset.escena}: '${texto}',` : '';
  $p('[data-n]').textContent = pts.length;
  $p('[data-foto]').textContent = document.body.dataset.escena;
  // tamaño de los puntos: ~5 px en pantalla sin importar el zoom
  const escala = svg.getScreenCTM()?.a || 1;
  capa.replaceChildren();
  if (pts.length > 1) {
    const pol = document.createElementNS(NS, 'polygon');
    pol.setAttribute('points', texto);
    capa.append(pol);
  }
  for (const [x, y] of pts) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 5 / escala);
    capa.append(c);
  }
}

document.addEventListener('click', e => {
  if (panel.contains(e.target) || !e.target.closest('#escena') || document.body.classList.contains('en-vista')) return;
  e.preventDefault(); e.stopPropagation();
  const p = svg.createSVGPoint();
  p.x = e.clientX; p.y = e.clientY;
  const q = p.matrixTransform(svg.getScreenCTM().inverse());
  pts.push([Math.round(q.x), Math.round(q.y)]);
  pintar();
}, true);

panel.addEventListener('click', async e => {
  const accion = e.target.dataset?.accion;
  if (accion === 'deshacer') pts.pop();
  if (accion === 'limpiar') pts = [];
  if (accion === 'salir') { location.href = location.pathname; return; }
  if (accion === 'copiar' && pts.length) {
    const texto = pts.map(p => p.join(',')).join(' ');
    try { await navigator.clipboard.writeText(texto); e.target.textContent = '¡Copiado!'; }
    catch { getSelection().selectAllChildren($p('[data-salida]')); e.target.textContent = 'Selecciónalo y copia'; }
    setTimeout(() => { e.target.textContent = 'Copiar'; }, 1500);
  }
  pintar();
});

// Si cambia la foto (giras el celular), los puntos ya no aplican.
new MutationObserver(() => { pts = []; pintar(); })
  .observe(document.body, { attributes: true, attributeFilter: ['data-escena'] });
addEventListener('resize', pintar);
pintar();
