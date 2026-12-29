// La casa: una maqueta con áreas y aparatos. Es un plano de ejemplo; cambia aquí nombres, medidas y dónde está cada cosa.
import { bola, li, poli, proyectar, sup } from './cloud.js';

const PISO = -.3, ALTO = .1, MEDIO = -.1;                                       // muros de afuera y divisiones cortadas, para ver adentro
/** Cada área es un rectángulo [x0, x1, z0, z1], en el orden del círculo. */
export const AREAS = [
  { id: 'cuarto', nombre: 'Cuarto', lados: [-1.2, -.25, -.85, 0] },
  { id: 'comedor', nombre: 'Comedor', lados: [-.25, .5, -.85, 0] },
  { id: 'cocina', nombre: 'Cocina', lados: [.5, 1.2, -.85, 0] },
  { id: 'bano', nombre: 'Baño', lados: [-1.2, -.6, 0, .85] },
  { id: 'sala', nombre: 'Sala', lados: [-.6, 1.2, 0, .85] },
];
const DEL_FONDO = ['cocina', 'comedor', 'cuarto', 'sala', 'bano'].map(id => AREAS.find(a => a.id === id));   // así se tapan bien al dibujarlas
/** `luz` es la única que hoy responde; `abre` lleva a otra sección. */
export const APARATOS = [
  { id: 'luz', nombre: 'Luz del escritorio', area: 'cuarto', lugar: [-.36, .02, -.72], luz: true },
  { id: 'jarvis', nombre: 'Servidor JARVIS', area: 'cuarto', lugar: [-.86, -.04, -.72], abre: 'servidor' },
  { id: 'tablet', nombre: 'Panel de pared', area: 'sala', lugar: [.6, -.1, .03] },
];
export const enArea = id => APARATOS.filter(a => a.area === id);

// Todo lo sólido es un prisma: planta [x, z], de y0 a y1. `tipo`: muro, tapete, aparato, luz o mueble.
const S = [], prisma = (area, tipo, planta, y0, y1) => S.push({ area, tipo, planta, y0, y1 });
const caja = (area, x0, x1, z0, z1, y0, y1, tipo = 'mueble') => prisma(area, tipo, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0, y1);
const redondo = (area, x, z, r, y0, y1, tipo = 'mueble') => prisma(area, tipo, Array.from({ length: 20 }, (_, i) => [x + r * Math.cos(i * Math.PI / 10), z + r * Math.sin(i * Math.PI / 10)]), y0, y1);
const muro = (area, x0, x1, z0, z1, y1) => caja(area, x0, x1, z0, z1, PISO, y1, 'muro');
const patas = (area, x0, x1, z0, z1, y1) => { for (const x of [x0, x1 - .02]) for (const z of [z0, z1 - .02]) caja(area, x, x + .02, z, z + .02, PISO, y1); };
muro('cocina', .5, 1.2, -.87, -.85, ALTO); muro('comedor', -.25, .5, -.87, -.85, ALTO); muro('cuarto', -1.2, -.25, -.87, -.85, ALTO); muro('cocina', 1.2, 1.22, -.87, 0, ALTO); muro('sala', 1.2, 1.22, 0, .85, ALTO);
muro('comedor', .49, .51, -.85, -.32, MEDIO); muro('cuarto', -.26, -.24, -.85, -.3, MEDIO); muro('bano', -.61, -.59, .3, .85, MEDIO);
muro('bano', -1.2, -.6, -.01, .01, MEDIO); muro('sala', -.3, 0, -.01, .01, MEDIO); muro('sala', .32, 1.2, -.01, .01, MEDIO);

caja('cuarto', -1.15, -.66, -.42, -.06, PISO, -.25); caja('cuarto', -1.14, -.67, -.41, -.07, -.25, -.2); caja('cuarto', -1.12, -1.02, -.39, -.26, -.2, -.17); caja('cuarto', -1.12, -1.02, -.22, -.09, -.2, -.17); caja('cuarto', -.92, -.68, -.415, -.065, -.2, -.19);
patas('cuarto', -1.02, -.3, -.83, -.58, -.16); caja('cuarto', -1.03, -.29, -.84, -.57, -.16, -.14);
for (const x of [-.72, -.54]) { caja('cuarto', x + .06, x + .1, -.79, -.75, -.14, -.11); caja('cuarto', x, x + .165, -.78, -.765, -.11, 0); }
caja('cuarto', -.95, -.77, -.75, -.63, -.14, -.13, 'aparato'); caja('cuarto', -.95, -.77, -.765, -.75, -.13, -.03, 'aparato');
redondo('cuarto', -.36, -.72, .035, -.14, -.13, 'luz'); redondo('cuarto', -.36, -.72, .006, -.13, -.04, 'luz'); redondo('cuarto', -.36, -.72, .05, -.04, 0, 'luz');
redondo('cuarto', -.56, -.47, .07, -.22, -.2); redondo('cuarto', -.56, -.47, .012, PISO, -.22); caja('cuarto', -.63, -.49, -.41, -.395, -.19, -.08);
caja('comedor', -.12, .38, -.62, -.18, PISO, -.297, 'tapete'); redondo('comedor', .13, -.4, .03, PISO, -.17); redondo('comedor', .13, -.4, .19, -.17, -.15);
for (const [x, z] of [[-.13, -.4], [.39, -.4], [.13, -.68], [.13, -.12]]) { patas('comedor', x - .05, x + .05, z - .05, z + .05, -.21); caja('comedor', x - .05, x + .05, z - .05, z + .05, -.21, -.195); }
caja('cocina', .53, .96, -.84, -.64, PISO, -.13); caja('cocina', .53, .96, -.845, -.74, -.01, .08); caja('cocina', .99, 1.18, -.84, -.62, PISO, .06); redondo('cocina', .64, -.74, .045, -.13, -.127); redondo('cocina', .77, -.74, .045, -.13, -.127);
caja('cocina', .68, 1.02, -.36, -.2, PISO, -.14); for (const x of [.76, .94]) { redondo('cocina', x, -.1, .045, -.2, -.185); redondo('cocina', x, -.1, .01, PISO, -.2); }
caja('sala', -.25, .75, .16, .72, PISO, -.297, 'tapete'); caja('sala', -.2, .7, .56, .76, PISO, -.21); caja('sala', -.2, .7, .73, .79, PISO, -.1); caja('sala', -.24, -.18, .55, .79, PISO, -.16); caja('sala', .68, .74, .55, .79, PISO, -.16);
patas('sala', .04, .46, .28, .42, -.23); caja('sala', .03, .47, .27, .43, -.23, -.215); caja('sala', .9, 1.08, .3, .54, PISO, -.21); caja('sala', 1.05, 1.1, .28, .56, PISO, -.1); redondo('sala', 1.08, .13, .05, PISO, -.22); redondo('sala', 1.08, .13, .085, -.17, -.02);
caja('sala', .52, .68, .012, .022, -.22, -.12, 'aparato');
caja('bano', -1.17, -.95, .08, .7, PISO, -.19); caja('bano', -1.14, -.98, .11, .67, -.19, -.188); caja('bano', -.82, -.66, .04, .16, PISO, -.17); redondo('bano', -.74, .1, .045, -.17, -.167); redondo('bano', -.76, .62, .065, PISO, -.21); caja('bano', -.69, -.64, .55, .69, PISO, -.12);

const area = id => AREAS.find(x => x.id === id);
const encuadre = id => { const a = area(id); if (!a) return [0, 0, 0, .92]; const [x0, x1, z0, z1] = a.lados; return [(x0 + x1) / 2, -.12, (z0 + z1) / 2, 2.1 / Math.max(x1 - x0, 1.2 * (z1 - z0), 1.3)]; };
const lleva = ([cx, cy, cz, k], [x, y, z]) => [(x - cx) * k, (y - cy) * k, (z - cz) * k];

function piezas() {                                                             // las mismas aristas, en puntos: la nube se posa sobre la maqueta
  const p = [], con = (tag, ...l) => p.push(...l.map(([peso, f, amb]) => [peso, f, amb, tag]));
  for (const s of S) for (const y of s.tipo === 'muro' ? [s.y0, s.y1] : [s.y1]) con(s.area, ...poli(s.planta.map(([x, z]) => [x, y, z])).map(([w, ...r]) => [w * (s.tipo === 'muro' ? 1 : .5), ...r]));
  con('luz', bola([-.36, -.02, -.72], .04, .3), sup(1.2, (a, b) => { const r = .26 * Math.sqrt(a) * b, g = 2 * Math.PI * Math.random(); return [-.36 + r * Math.cos(g), -.03 - .12 * b, -.7 + r * .5 * Math.sin(g)]; }));
  return p;
}
/** La forma para la nube: las mismas piezas siempre, así cambiar de área es acercarse y no volver a armar. */
export function formaCasa(id, luz) {
  const e = encuadre(id);
  return { id: `casa:${id}:${luz}`, base: 'casa', piezas, marca: tag => tag === 'luz' ? (luz ? (area(id) && id !== 'cuarto' ? -3 : 1) : -4) : area(id) && tag !== id ? -3 : 0, mueve: p => lleva(e, p) };
}
/** Lo que se rotula sobre la maqueta: las áreas o, dentro de una, sus aparatos. */
export const rotulos = id => area(id) ? enArea(id).map(x => ({ ...x, punto: lleva(encuadre(id), x.lugar) })) : AREAS.map(x => ({ ...x, punto: lleva(encuadre(id), [(x.lados[0] + x.lados[1]) / 2, -.06, (x.lados[2] + x.lados[3]) / 2]) }));
const sobreRect = ({ lados: [x0, x1, z0, z1] }, y, id, px, py, vista) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => proyectar(lleva(encuadre(id), [x, y, z]), vista))
  .reduce((si, [x, y], i, l) => { const [a, b] = l[(i + 3) % 4]; return (y > py) !== (b > py) && px < (a - x) * (py - y) / (b - y) + x ? !si : si; }, false);
/** El área cuyo piso está bajo el puntero, viendo la casa completa. */
export const areaEn = (px, py, vista) => AREAS.find(a => sobreRect(a, PISO, 'toda', px, py, vista))?.id;
/** Si el puntero cae en el área abierta, contando lo que se levanta del piso. */
export const enCuarto = (id, px, py, vista) => [0, .25, .5, .75, 1].some(k => sobreRect(area(id), PISO + (ALTO - PISO) * k, id, px, py, vista));

/** Dibuja la maqueta en un <canvas> 2D. pinta(dt, vista, { id, luz, sobre }) con id null para desvanecerla. */
export function crearMaqueta(lienzo) {
  const c = lienzo.getContext('2d'), e = encuadre('toda'), foco = Object.fromEntries(AREAS.map(a => [a.id, 1])), brillo = { ...foco };
  let alza = 0, visto = 0, prende = 0, limpio = true, ultimo = 'toda';
  return (dt, vista, dpr, { id, luz, sobre, quieta }) => {
    const paso = ms => quieta ? 1 : 1 - Math.exp(-dt / ms), hay = id != null;
    if (hay) ultimo = id;
    visto += ((hay ? 1 : 0) - visto) * paso(hay ? 420 : 90); alza += ((hay && visto > .3 ? 1 : 0) - alza) * paso(hay ? 260 : 200); prende += ((luz ? 1 : 0) - prende) * paso(180);
    if (!hay && visto < .01) { visto = alza = 0; encuadre('toda').forEach((v, i) => { e[i] = v; }); if (!limpio) { c.clearRect(0, 0, lienzo.width, lienzo.height); limpio = true; } return; }
    limpio = false;
    encuadre(ultimo).forEach((v, i) => { e[i] += (v - e[i]) * paso(230); });
    for (const { id: a } of AREAS) { foco[a] += ((!area(ultimo) || ultimo === a ? 1 : 0) - foco[a]) * paso(200); brillo[a] += ((sobre === a || ultimo === a ? 1 : 0) - brillo[a]) * paso(120); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, lienzo.width / dpr, lienzo.height / dpr); c.lineJoin = 'round';
    const P = (x, y, z) => proyectar(lleva(e, [x, y, z]), vista), sg = Math.sin(vista.giro), cg = Math.cos(vista.giro), hondo = (x, z) => z * cg - x * sg;
    const cara = (ps, relleno, borde, ancho = 1) => { c.beginPath(); ps.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); if (relleno) { c.fillStyle = relleno; c.fill(); } if (borde) { c.strokeStyle = borde; c.lineWidth = ancho; c.stroke(); } };
    const sube = y => PISO + (y - PISO) * alza;
    for (const { id: a, lados: [x0, x1, z0, z1] } of DEL_FONDO) {
      const f = foco[a], q = brillo[a]; if (f < .02) continue;
      c.globalAlpha = visto * f;
      const piso = [P(x0, PISO, z0), P(x1, PISO, z0), P(x1, PISO, z1), P(x0, PISO, z1)];
      cara(piso, `rgba(${10 + 8 * q},${34 + 24 * q},${54 + 34 * q},.82)`, '#3f9fdc', 1.2);
      c.beginPath(); for (let x = Math.ceil(x0 * 10 + .1) / 10; x < x1 - .01; x += .1) { c.moveTo(...P(x, PISO, z0)); c.lineTo(...P(x, PISO, z1)); } for (let z = Math.ceil(z0 * 10 + .1) / 10; z < z1 - .01; z += .1) { c.moveTo(...P(x0, PISO, z)); c.lineTo(...P(x1, PISO, z)); }
      c.strokeStyle = 'rgba(95,180,235,.11)'; c.lineWidth = 1; c.stroke();
      if (a === 'cuarto' && prende > .01) {                                      // el charco de luz, recortado al piso
        const [lx, ly] = P(-.36, PISO, -.62), r = .62 * e[3] * vista.escala, g = c.createRadialGradient(lx, ly, 0, lx, ly, r); g.addColorStop(0, `rgba(255,190,92,${.5 * prende})`); g.addColorStop(1, 'rgba(255,190,92,0)'); cara(piso, g);
      }
      const suyos = S.filter(s => s.area === a).map(s => { const n = s.planta.length, x = s.planta.reduce((t, p) => t + p[0], 0) / n, z = s.planta.reduce((t, p) => t + p[1], 0) / n; return { s, d: ({ muro: -9, tapete: -6 }[s.tipo] ?? 0) + hondo(x, z) * Math.cos(vista.inclina) + (s.y0 + s.y1) / 2 * Math.sin(vista.inclina) }; }).sort((m, n) => m.d - n.d);
      for (const { s } of suyos) {
        const muro = s.tipo === 'muro', y0 = sube(s.y0), y1 = sube(s.y1), fino = s.planta.length > 4;
        const tibio = a === 'cuarto' && !muro ? prende * Math.max(0, 1 - Math.hypot(s.planta[0][0] + .36, s.planta[0][1] + .72) / .8) : 0, vivo = s.tipo === 'aparato', lampara = s.tipo === 'luz' ? prende : 0;
        const tono = k => { const m = Math.min(1, tibio * .55 + lampara); return `rgba(${(15 + (s.tipo === 'tapete' ? 2 : 13) * k) * (1 - m) + (120 + 135 * lampara) * k * m | 0},${(40 + (s.tipo === 'tapete' ? 6 : 34) * k) * (1 - m) + (78 + 137 * lampara) * k * m | 0},${(60 + (s.tipo === 'tapete' ? 10 : 46) * k) * (1 - m) + (36 + 124 * lampara) * k * m | 0},${muro ? .34 : .96})`; };
        const borde = lampara > .3 ? '#ffdc9c' : vivo ? '#e4f6ff' : tibio > .3 ? '#ffc877' : muro ? 'rgba(110,195,245,.75)' : '#5fb8ee', ancho = vivo ? 1.6 : 1;
        s.planta.forEach(([x, z], i) => {
          const [u, v] = s.planta[(i + 1) % s.planta.length], nx = v - z, nz = x - u, l = Math.hypot(nx, nz) || 1, frente = hondo(nx, nz) / l;
          if (frente > 0) cara([P(x, y0, z), P(u, y0, v), P(u, y1, v), P(x, y1, z)], tono(.1 + .4 * frente), fino ? null : borde, ancho);
        });
        cara(s.planta.map(([x, z]) => P(x, y1, z)), tono(1), borde, ancho);
      }
      if (a === 'cuarto' && prende > .01) { const [lx, ly] = P(-.36, sube(-.03), -.72), r = .3 * e[3] * vista.escala, g = c.createRadialGradient(lx, ly, 0, lx, ly, r); g.addColorStop(0, `rgba(255,190,110,${.34 * prende})`); g.addColorStop(.25, `rgba(255,190,92,${.2 * prende})`); g.addColorStop(1, 'rgba(255,190,92,0)'); c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.fillRect(lx - r, ly - r, 2 * r, 2 * r); c.globalCompositeOperation = 'source-over'; }
    }
    c.globalAlpha = 1;
  };
}
