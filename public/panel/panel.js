// Panel de pared: una rueda de herramientas con datos de JARVIS. Plan: docs/plan-panel.md

import { CLIMA, api, cuandoTexto, diaDe, duracion, enRed, faltan, faltanEventos, fechaDe, fmtHora, gb, h, haceTexto, horaDe, lugarSismo, usoCpu } from '../assets/common.js';
import { crearPlatica } from './chat.js';
import { MAX, MIN, faseLuna, hacia, revisarAjustes, sectorEn, siguiente, temporizador, vuelta } from './logic.js';

const $ = s => document.querySelector(s);
const RADIO = 245;
const icono = trazos => `<svg class="icono" viewBox="0 0 24 24" aria-hidden="true">${trazos}</svg>`;

// ---------------------------------------------------------------- Datos
// `cada` va en segundos; las de `aLaVista` solo se piden mientras se ve un sector que las usa.
const fuentes = {
  info: { cada: 900 }, pendientes: { cada: 60 }, recordatorios: { cada: 60 }, alarmas: { cada: 60 }, calendario: { cada: 300, valor: null }, notas: { cada: 60, aLaVista: true },
  luz: { cada: 10, aLaVista: true }, sistema: { cada: 10, aLaVista: true },
};
const REINTENTO = 15;
const dato = nombre => fuentes[nombre].valor;

function actualizar() {
  if (document.hidden || document.body.classList.contains('reposo')) return;
  for (const [nombre, f] of Object.entries(fuentes)) {
    if (f.pidiendo || f.cambiando || performance.now() < (f.sigue ?? 0) || f.aLaVista && !enRueda[actual].fuentes.includes(nombre)) continue;
    pedir(nombre, f);
  }
}
async function pedir(nombre, f) {                                              // 20 s: la API espera hasta 15 a los servicios externos
  f.pidiendo = true;
  const antes = JSON.stringify([f.valor, f.falla]), cambios = f.cambios;
  let nuevo;
  try {
    nuevo = await api('GET', '/' + nombre, undefined, AbortSignal.timeout(20e3));
    f.falla = false;
  } catch { f.falla = true; }
  f.pidiendo = false;
  if (f.cambios !== cambios) return;                                           // salió antes de un cambio: trae lo viejo; se vuelve a pedir
  if (!f.falla) { f.hora = new Date(); if (JSON.stringify(nuevo) !== JSON.stringify(f.valor)) f.valor = nuevo; }  // sin cambios se conserva: los botones apuntan a esos objetos
  f.sigue = performance.now() + 1000 * (f.falla ? REINTENTO : f.cada);
  $('#enlace').textContent = f.falla ? 'JARVIS no responde' : 'JARVIS en línea';
  $('#enlace').className = f.falla ? 'caido' : '';
  if (JSON.stringify([f.valor, f.falla]) === antes) return;
  if (nombre === 'recordatorios' || nombre === 'alarmas') { proximo(); window.tablet?.sincronizar?.(); }   // la app instalada puede ser anterior
  if (enRueda[actual].fuentes.includes(nombre)) refrescar();
}

// Cambia algo en JARVIS. Se ve al tocar; si falla, regresa a como estaba, lo dice y vuelve a preguntar.
const enviando = new Set();
let aviso = '';
async function cambiar(nombre, metodo, ruta, que, objeto, cambio) {
  if (enviando.has(ruta)) return;
  const f = fuentes[nombre], antes = { ...objeto };
  const pinta = () => { proximo(); refrescar(); };
  enviando.add(ruta); f.cambiando = (f.cambiando ?? 0) + 1; f.cambios = (f.cambios ?? 0) + 1;
  aviso = ''; Object.assign(objeto, cambio); pinta();
  try { Object.assign(objeto, await api(metodo, ruta, cambio, AbortSignal.timeout(10e3))); }
  catch (e) {
    Object.assign(objeto, antes); f.sigue = 0;
    const cual = que.length > 40 ? que.slice(0, 39) + '…' : que;
    aviso = e instanceof TypeError || e.name === 'TimeoutError' ? `JARVIS no respondió al cambiar «${cual}». Puede que sí se haya hecho.` : `No se pudo cambiar «${cual}». ${e.message}`;
  }
  enviando.delete(ruta); f.cambiando--;
  if (nombre === 'recordatorios') window.tablet?.sincronizar?.();
  pinta(); actualizar();
}
function proximo() {
  const ahora = new Date(), t = temporizador(dato('alarmas') ?? [], ahora), r = siguiente(dato('recordatorios') ?? [], ahora);
  const texto = t ? `${t.texto || 'Temporizador'}: ${faltan(t.cuando, ahora)}` : !dato('recordatorios') ? '' : r ? `${r.vencido ? 'Venció' : 'Sigue'}: ${cuandoTexto(r.cuando)} · ${r.texto}` : 'Sin recordatorios próximos';
  if ($('#proximo').textContent !== texto) $('#proximo').textContent = texto;
}

// ---------------------------------------------------------------- Sectores
const fila = (nombre, valor, clase = '') => h('div', { class: `renglon ${clase}` }, h('span', {}, nombre), valor != null && h('span', { class: 'dato' }, valor));
const nota = texto => h('p', { class: 'nota' }, texto);
const medidor = (nombre, valor, parte) => h('div', {},
  h('div', { class: 'lectura' }, h('span', {}, nombre), h('span', { class: 'dato' }, valor)),
  h('div', { class: 'medidor' }, h('i', { class: parte >= .9 ? 'critico' : parte >= .75 ? 'alto' : '', style: { width: `${Math.min(100, parte * 100)}%` } })));
const recien = new Set();                                                      // lo marcado en esta visita sigue a la vista, para corregir un toque
const tarea = (nombre, t, detalle, clase = '') => {
  const ruta = `/${nombre}/${t.id}`;
  return h('button', { class: `fila marco ${clase}`, role: 'checkbox', 'aria-checked': String(!!t.hecho), 'aria-busy': String(enviando.has(ruta)), 'data-ruta': ruta,
    onclick() { recien.add(ruta); cambiar(nombre, 'PATCH', ruta, t.texto, t, { hecho: !t.hecho }); } },
  h('i', { class: 'casilla' }), h('span', {}, t.texto, detalle && h('small', {}, detalle)));
};
const platica = crearPlatica({
  voz: true,
  enReposo: () => quieta(),
  pinta() { if (enRueda && !quieta()) { refrescar(); programar(); } },
  cambio() {                                                                   // JARVIS pudo tocar cualquiera de estos
    for (const n of ['pendientes', 'recordatorios', 'alarmas', 'notas', 'luz']) { fuentes[n].cambios = (fuentes[n].cambios ?? 0) + 1; fuentes[n].sigue = 0; }
    refrescar(); actualizar();
  },
});
platica.nodos[3].firstChild.after(platica.bocina);
const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

const minutos = iso => { const [hh, mm] = iso.slice(11, 16).split(':'); return 60 * hh + +mm; };
const hm = m => `${m / 60 | 0}:${String(m % 60).padStart(2, '0')}`;
function arcoSol(sale, mete) {                                                 // dónde va el Sol entre amanecer y anochecer
  const f = new Date(), x = (f.getHours() * 60 + f.getMinutes() - sale) / (mete - sale), dia = x >= 0 && x <= 1, a = Math.PI * (1 - x);
  return h('div', { style: { marginTop: 'auto' }, innerHTML: `<svg viewBox="0 0 432 176" role="img" aria-label="Amanece ${hm(sale)}, anochece ${hm(mete)}" fill="none" stroke-width="3">
    <path d="M76 136A140 116 0 0 1 356 136" stroke="#14507a" stroke-dasharray="4 9"/><path d="M20 136H412" stroke="#14507a"/>
    ${dia ? `<circle cx="${216 + 140 * Math.cos(a)}" cy="${136 - 116 * Math.sin(a)}" r="15" fill="#ffbe5c"/>` : ''}
    <g fill="#e2f4ff" font-size="26" font-weight="600" text-anchor="middle"><text x="76" y="170">${hm(sale)}</text><text x="356" y="170">${hm(mete)}</text></g></svg>` });
}

/** El calendario completo, solo para leer: no se marca como las tareas. */
function eventos(c, ahora) {
  const hoy = fechaDe(ahora);
  return !c ? [] : [c.configurado && c.falla && nota(c.leido ? `Calendario de ${haceTexto(c.leido)}: no se pudo actualizar.` : 'No se pudo leer el calendario.'),
    ...faltanEventos(c, ahora).map(e => {
      const sigue = e.inicio.slice(0, 10) < hoy, unDia = e.inicio.slice(0, 10) === e.fin.slice(0, 10);
      const cuando = sigue ? `Hasta: ${diaDe(e.fin)}` : diaDe(e.inicio) + (unDia ? '' : ` a ${diaDe(e.fin)}`);
      return h('div', { class: 'renglon' }, h('span', {}, e.titulo, h('small', {}, [cuando, e.lugar].filter(Boolean).join(' · '))), h('span', { class: 'dato' }, e.todo_el_dia ? 'Todo el día' : sigue ? 'En curso' : horaDe(e.inicio)));
    })].filter(Boolean);
}

const APPS = [
  ['navegador', 'Navegador', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>'],
  ['ajustes', 'Ajustes de la tablet', '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>'],
  ['tailscale', 'Tailscale', '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4"/>'],
  ['otras', 'Otras apps', '<path d="M4 6h16M4 12h16M4 18h16"/>'],
];
// Un sector: de qué fuentes vive, qué va en el centro ([grande, chico]) y qué lleva el panel.
const SECTORES = [
  { id: 'casa', nombre: 'Casa', fuentes: ['luz'], icono: '<path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6"/>',
    centro: () => dato('luz').encendida ? ['1', 'luz encendida'] : ['0', 'luces encendidas'],
    panel: () => [
      h('button', { class: 'fila luz marco', 'aria-pressed': String(dato('luz').encendida), 'aria-busy': String(enviando.has('/luz')), 'data-ruta': '/luz',
        onclick() { const l = dato('luz'); cambiar('luz', 'PUT', '/luz', 'Luz del escritorio', l, { encendida: !l.encendida }); },
        innerHTML: `${icono('<path d="M9 18h6M10 21h4M8.5 15a6 6 0 1 1 7 0v1h-7z"/>')}<span>Luz del escritorio: ${dato('luz').encendida ? 'encendida' : 'apagada'}</span>` }),
      nota('Aquí irán apareciendo los demás aparatos conforme los conecte.')] },
  { id: 'agenda', nombre: 'Agenda', fuentes: ['pendientes', 'recordatorios', 'calendario'], icono: '<path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 15l2 2 5-4"/>',
    centro() { const n = dato('pendientes').filter(p => !p.hecho).length; return [n, n === 1 ? 'pendiente' : 'pendientes']; },
    panel() {
      const ahora = new Date(), visibles = nombre => dato(nombre).filter(t => !t.hecho || recien.has(`/${nombre}/${t.id}`)), filas = [
        ...visibles('recordatorios').sort((a, b) => a.cuando.localeCompare(b.cuando)).map(r => {
          const vencido = !r.hecho && new Date(r.cuando) < ahora;
          return tarea('recordatorios', r, (vencido ? 'Venció: ' : '') + cuandoTexto(r.cuando), vencido ? 'vencido' : '');
        }),
        ...visibles('pendientes').sort((a, b) => b.id - a.id).map(p => tarea('pendientes', p)), ...eventos(dato('calendario'), ahora)];
      return filas.length ? filas : [nota('Todo al día.')];
    } },
  { id: 'platica', nombre: 'Plática', fuentes: [], icono: '<path d="M4 4h16v12H11l-5 4v-4H4zM8 9h8M8 12h5"/>',
    centro: platica.centro, panel: () => platica.nodos },
  { id: 'cielo', nombre: 'Cielo', fuentes: ['info'], icono: '<circle cx="9" cy="9" r="3.5"/><path d="M9 2v1.5M2 9h1.5M4 4l1 1M14 4l-1 1M8 20h9a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10 2A3 3 0 0 0 8 20z"/>',
    centro() { const c = dato('info').clima; return c ? [`${Math.round(c.actual.temperature_2m)}°`, (CLIMA[c.actual.weather_code] ?? 'Clima').toLowerCase()] : ['--', 'sin clima']; },
    panel() {
      const c = dato('info').clima, luna = fila('Luna', faseLuna(new Date()));
      return c ? [fila('Máxima y mínima', `${Math.round(c.max)}° / ${Math.round(c.min)}°`), fila('Lluvia', `${c.lluvia_prob ?? 0} %`), luna, arcoSol(minutos(c.amanecer), minutos(c.atardecer))]
        : [nota('No se pudo consultar el clima.'), luna];
    } },
  { id: 'servidor', nombre: 'Servidor', fuentes: ['sistema'], icono: '<path d="M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01M12 7.5h5M12 16.5h5"/>',
    centro() {
      const s = dato('sistema'), caidos = Object.values(s.servicios).some(x => !x);
      const lleno = Math.max(1 - s.memoria.disponible / s.memoria.total, s.disco.usado / s.disco.total) >= .9;
      return [caidos ? 'Falla' : lleno ? 'Lleno' : 'Bien', `encendido hace ${duracion(s.encendido_seg)}`];
    },
    panel() {
      const { memoria: m, disco: d, cpu, bateria: b, servicios, tailscale: red } = dato('sistema'), usada = m.total - m.disponible;
      return [
        ...Object.entries(servicios).filter(([, vivo]) => !vivo).map(([n]) => fila(n, 'Detenido', 'vencido')),
        medidor('Procesador', `${Math.round(usoCpu(cpu) * 100)} %`, usoCpu(cpu)),
        medidor('Memoria', `${gb(usada)} de ${gb(m.total)} GB`, usada / m.total),
        medidor('Disco', `${Math.round(gb(d.usado))} de ${Math.round(gb(d.total))} GB`, d.usado / d.total),
        cpu.temp_c != null && fila('Temperatura', `${Math.round(cpu.temp_c)} °C`),
        b && fila('Batería', `${b.porcentaje} %${b.conectada ? '' : ', sin cargador'}`, b.conectada ? '' : 'vencido'),
        red && fila('Equipos en Tailscale', `${red.filter(e => e.en_linea).length} de ${red.length}`), ...(red ?? []).map(e => h('div', { class: 'renglon' }, h('span', {}, e.nombre, h('small', {}, enRed(e)))))];
    } },
  { id: 'sismos', nombre: 'Sismos', fuentes: ['info'], icono: '<path d="M2 12h4l2-6 4 13 3-10 2 3h5"/>',
    centro() { const s = dato('info').sismos; return !s ? ['--', 'sin reporte'] : s.length ? [Math.max(...s.map(q => q.magnitud)).toFixed(1), 'el más fuerte en 3 días'] : ['0', 'sismos en 3 días']; },
    panel() {
      const s = dato('info').sismos;
      return s?.length ? s.map(q => h('div', { class: 'renglon' }, h('span', {}, lugarSismo(q.lugar), h('small', {}, haceTexto(q.hora))), h('span', { class: 'dato' }, q.magnitud.toFixed(1))))
        : [nota(s ? 'Sin sismos de magnitud 3.5 o más.' : 'No se pudo consultar el reporte de sismos.')];
    } },
  { id: 'dolar', nombre: 'Dólar', fuentes: ['info'], icono: '<circle cx="12" cy="12" r="9"/><path d="M15 9c-.5-1.2-1.6-1.8-3-1.8-1.7 0-3 .8-3 2.3 0 3.2 6 1.7 6 4.900 0 1.5-1.300 2.4-3 2.4-1.5 0-2.7-.7-3.2-2M12 5.500v13"/>',
    centro() { const c = dato('info').cambio; return c ? [c.usd_mxn.toFixed(2), 'pesos por dólar'] : ['--', 'sin dato']; },
    panel() {
      const c = dato('info').cambio;
      return c ? [fila('100 dólares', pesos.format(100 * c.usd_mxn)), fila('500 pesos', `${(500 / c.usd_mxn).toFixed(2)} USD`), nota(`Tipo de cambio del ${c.fecha.split('-').reverse().join('/')}.`)]
        : [nota('Sin dato del tipo de cambio por ahora.')];
    } },
  { id: 'notas', nombre: 'Notas', fuentes: ['notas'], icono: '<path d="M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h6"/>',
    centro() { const n = dato('notas').length; return [n, n === 1 ? 'nota' : 'notas']; },
    panel: () => dato('notas').length ? dato('notas').map(n => h('div', { class: 'renglon nota-texto' }, n.texto)) : [nota('Sin notas.')] },
  ...(window.tablet ? [{ id: 'apps', nombre: 'Apps', fuentes: [], icono: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',  // solo en la app de la tablet (android/Panel.java)
    centro: () => [APPS.length, 'para abrir'],
    panel: () => APPS.map(([cual, nombre, trazos]) => h('button', { class: 'fila marco', onclick() { window.tablet.abrir(cual); }, innerHTML: icono(trazos) + nombre })) }] : []),
];

// ---------------------------------------------------------------- Ajustes de este equipo
const ROTAR = [[0, 'No'], [10, 'Cada 10 s'], [20, 'Cada 20 s'], [60, 'Cada minuto']];
const DESCANSO = [[60, 'Tras 1 min'], [300, 'Tras 5 min'], [900, 'Tras 15 min'], [0, 'Nunca']];
const DE_FABRICA = { orden: SECTORES.map(s => s.id), fuera: ['notas'], rotar: 20, descanso: 300 };  // notas: a la vista de quien pase
let guardado;
try { guardado = JSON.parse(localStorage.getItem('panel')); } catch { /* sin almacenamiento o dañado: los de fábrica */ }
const ajustes = revisarAjustes(guardado, DE_FABRICA, ROTAR.map(o => o[0]), DESCANSO.map(o => o[0]));
const guardar = () => { try { localStorage.setItem('panel', JSON.stringify(ajustes)); } catch { /* se usa sin guardar */ } };

// ---------------------------------------------------------------- Rueda
let N, PASO, enRueda;                                                          // enRueda: los sectores visibles, en orden

// Segmentos del reactor
const cuna = (r1, r2, g1, g2) => { const p = (r, g) => `${(r * Math.cos(g * Math.PI / 180)).toFixed(1)} ${(r * Math.sin(g * Math.PI / 180)).toFixed(1)}`;
  return `<path d="M${p(r1, -g1)}L${p(r2, -g2)}A${r2} ${r2} 0 0 1 ${p(r2, g2)}L${p(r1, g1)}A${r1} ${r1} 0 0 0 ${p(r1, -g1)}Z"/>`; };
const diez = d => Array.from({ length: 10 }, (_, i) => `<g transform="rotate(${i * 36})">${d}</g>`).join('');
$('#segmentos').innerHTML = diez(cuna(128, 161, 10, 13.5));
$('#nucleos').innerHTML = diez(cuna(133, 156, 7, 10));

let angulo = 0, actual = -1, giro = null, descifra = 0;
const rueda = $('#rueda'), calma = matchMedia('(prefers-reduced-motion: reduce)');
const botones = SECTORES.map((s, i) => {
  const b = Object.assign(document.createElement('button'), { className: 'sector', innerHTML: icono(s.icono) + s.nombre });
  b.onclick = e => { if (e.detail === 0) girarA(enRueda.indexOf(s)); };                         // teclado; el dedo lo atiende la rueda
  return rueda.appendChild(b);
});
function armar() {                                                             // rehace la rueda según los ajustes
  detener();
  const antes = actual >= 0 && enRueda[actual];
  enRueda = ajustes.orden.filter(id => !ajustes.fuera.includes(id)).map(id => SECTORES.find(s => s.id === id));
  N = enRueda.length; PASO = 360 / N;
  SECTORES.forEach((s, i) => { botones[i].hidden = !enRueda.includes(s); });
  enRueda.forEach(s => rueda.appendChild(botones[SECTORES.indexOf(s)]));       // el tabulador sigue el orden elegido
  angulo = -Math.max(0, enRueda.indexOf(antes)) * PASO; actual = -1; colocar(); elegir();
}
const boton = i => botones[SECTORES.indexOf(enRueda[i])];

function colocar() {
  enRueda.forEach((_, i) => {
    const b = boton(i), r = (i * PASO + angulo) * Math.PI / 180;
    b.style.transform = `translate(${(RADIO * Math.cos(r)).toFixed(1)}px,${(RADIO * Math.sin(r)).toFixed(1)}px)`;
  });
  $('#corona').style.transform = `rotate(${(-1.6 * angulo).toFixed(2)}deg)`;
}
const marcar = i => botones.forEach(b => b.setAttribute('aria-current', b === boton(i)));
function elegir(i = sectorEn(angulo, N)) { marcar(i); if (i !== actual) { actual = i; pintar(); } }

function pintar() {                                                            // al llegar a un sector
  $('#contenido').className = 'entra';
  recien.clear(); aviso = '';
  llenar(); $('#contenido').scrollTop = 0;
  if (!calma.matches) $('#pulso').animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(64px)', opacity: 0 }], { duration: 450, fill: 'forwards' });
  if (enRueda[actual].id === 'platica') platica.alUltimo();
  titular(true);
  actualizar();
  programarTurno();
}
function refrescar() {                                                         // llegaron datos: sin animar ni perder el lugar
  const c = $('#contenido'), y = c.scrollTop, foco = c.contains(document.activeElement) && document.activeElement.dataset.ruta;
  c.className = '';
  llenar(); c.scrollTop = y;
  if (foco) c.querySelector(`[data-ruta="${foco}"]`)?.focus({ preventScroll: true });
  titular(false);
}
function llenar() {
  const s = enRueda[actual], f = fuentes[s.fuentes.find(n => fuentes[n].falla)], falta = s.fuentes.some(n => fuentes[n].valor === undefined);
  const c = $('#contenido'), nodos = falta ? [h('p', { class: 'nota' }, f ? 'JARVIS no respondió. Se vuelve a intentar solo.' : 'Cargando…')] : s.panel().filter(Boolean);
  if (nodos.length !== c.children.length || nodos.some((n, i) => n !== c.children[i])) c.replaceChildren(...nodos);  // la plática es siempre la misma: moverla cerraría el teclado
  $('#viejo').hidden = !aviso && (!f || falta);
  if (aviso) $('#viejo').textContent = aviso;
  else if (f && !falta) $('#viejo').textContent = `No se pudo actualizar. Datos de las ${fmtHora.format(f.hora)}`;
}
function titular(anima) {
  if (document.body.classList.contains('reposo')) return;
  const s = enRueda[actual], falta = s.fuentes.some(n => fuentes[n].valor === undefined);
  const [grande, chico] = falta ? ['--', 'sin datos'] : s.centro();
  $('#centro span').textContent = chico;
  if (anima) return descifrar([[$('#panel h1'), s.nombre], [$('#centro b'), String(grande)]]);
  cancelAnimationFrame(descifra); $('#panel h1').textContent = s.nombre; $('#centro b').textContent = grande;
}

function descifrar(textos) {                                                   // como en Mary: las letras se resuelven
  cancelAnimationFrame(descifra);
  const inicio = performance.now(), dura = calma.matches ? 0 : 320;
  (function paso() {
    const listo = Math.min(1, (performance.now() - inicio) / (dura || 1));
    for (const [e, texto] of textos)
      e.textContent = [...texto].map((l, i) => i < listo * texto.length || l === ' ' ? l : 'ABCDEFHKLNRSTXZ0123456789'[Math.random() * 25 | 0]).join('');
    if (listo < 1) descifra = requestAnimationFrame(paso);
  })();
}

function girarA(i) { detener(); ir(hacia(i, angulo, N)); }
// El giro lo anima el navegador aparte (Web Animations): cuadro por cuadro desde aquí, la tablet bajaba a 5 cuadros/s.
const frena = x => 1 - (1 - x) ** 3;                                           // la misma curva que cubic-bezier(.33,1,.68,1)
function detener() {                                                           // se queda donde va
  if (!giro) return;
  const { desde, meta, inicio, dura, anims, relojes } = giro;
  giro = null; relojes.forEach(clearTimeout);
  angulo = desde + (meta - desde) * frena(Math.min(1, (performance.now() - inicio) / dura));
  colocar(); anims.forEach(a => a.cancel());
}
function ir(meta) {
  detener();
  const desde = angulo, largo = Math.abs(meta - desde), dura = calma.matches || largo < .1 ? 0 : 250 + Math.min(450, largo * 2);
  const llegar = () => { giro = null; history.replaceState(null, '', '#' + enRueda[actual].id); };
  angulo = meta; colocar();
  if (!dura) { elegir(); return llegar(); }
  const anima = (e, t) => e.animate([{ transform: t(desde) }, { transform: t(meta) }], { duration: dura, easing: 'cubic-bezier(.33,1,.68,1)' });
  const anims = enRueda.map((_, i) => anima(boton(i), a => `rotate(${i * PASO + a}deg) translate(${RADIO}px) rotate(${-i * PASO - a}deg)`));
  anims.push(anima($('#corona'), a => `rotate(${-1.6 * a}deg)`));
  const cruce = largo > PASO / 2 ? dura * (1 - Math.cbrt(PASO / 2 / largo)) : 0;  // al entrar al sector final; los de paso no se dibujan
  giro = { desde, meta, inicio: performance.now(), dura, anims, relojes: [setTimeout(elegir, cruce, sectorEn(meta, N)), setTimeout(llegar, dura)] };
}

// Arrastre con inercia. Un toque corto elige el sector tocado.
let dedo = null;
const direccion = (e, r) => {
  return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI;
};
rueda.onpointerdown = e => {
  if (dedo || document.body.classList.contains('reposo')) return;
  detener();
  rueda.setPointerCapture(e.pointerId);
  const caja = rueda.getBoundingClientRect();
  dedo = { id: e.pointerId, caja, a: direccion(e, caja), t: e.timeStamp, vel: 0, x: e.clientX, y: e.clientY, movio: false, toco: enRueda.findIndex((_, i) => boton(i) === e.target.closest('.sector')) };
};
rueda.onpointermove = e => {
  if (!dedo || e.pointerId !== dedo.id) return;
  if (!dedo.movio && Math.hypot(e.clientX - dedo.x, e.clientY - dedo.y) < 10) return;
  const a = direccion(e, dedo.caja), d = vuelta(a - dedo.a), dt = Math.max(1, e.timeStamp - dedo.t);
  if (dedo.movio) { angulo += d; dedo.vel = .7 * d / dt + .3 * dedo.vel; colocar(); marcar(sectorEn(angulo, N)); }
  Object.assign(dedo, { a, t: e.timeStamp, movio: true });
};
rueda.onpointerup = rueda.onpointercancel = e => {
  if (!dedo || e.pointerId !== dedo.id) return;
  const { movio, toco, vel, t } = dedo;
  dedo = null;
  if (!movio && toco >= 0 && e.type === 'pointerup') return girarA(toco);
  const impulso = movio && e.timeStamp - t < 80 ? Math.max(-150, Math.min(150, vel * 180)) : 0;
  ir(Math.round((angulo + impulso) / PASO) * PASO);
};
rueda.addEventListener('wheel', e => { e.preventDefault(); if (!document.body.classList.contains('reposo') && performance.now() - ultima > 180) { ultima = performance.now(); girarA((actual + (e.deltaY > 0 ? 1 : N - 1)) % N); } }, { passive: false });
let ultima = 0;

// Sin uso: rota entre herramientas y, más tarde, reposa. La barra de abajo muestra cuánto falta para rotar.
let espera, turno, tocado = 0;
const abierto = () => !$('#personalizar').hidden, quieta = () => document.body.classList.contains('reposo');
const platicando = () => enRueda[actual].id === 'platica' && platica.enUso();     // mientras se platica no rota
function programarTurno() {
  const barra = $('#turno i');
  clearTimeout(turno); barra.getAnimations().forEach(a => a.cancel());
  $('#turno').hidden = !ajustes.rotar || platicando();
  if ($('#turno').hidden || quieta() || abierto()) return;
  barra.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], ajustes.rotar * 1000);
  turno = setTimeout(() => { if (!dedo && !platicando()) girarA((actual + 1) % N); programarTurno(); }, ajustes.rotar * 1000);
}
function programar() {
  clearTimeout(espera);
  espera = setTimeout(() => {
    if (platica.esperando()) return programar();
    if (!ajustes.descanso) return platica.cerrar();                            // sin reposo, la plática igual se cierra
    if (abierto()) personalizar(false);
    reposo(true);
  }, (ajustes.descanso || 300) * 1000);
  programarTurno();
}
function reposo(si) {
  document.body.classList.toggle('reposo', si);
  if (si) { platica.cerrar(); recien.clear(); aviso = ''; cancelAnimationFrame(descifra); $('#panel h1').textContent = enRueda[actual].nombre; reloj(); } else { llenar(); actualizar(); titular(true); }
  programarTurno();
}
let desperto = false;                                                          // el toque que despierta no aprieta lo que había debajo
function despertar(e) {
  desperto = quieta(); tocado = performance.now();
  if (desperto) { e.preventDefault(); e.stopPropagation(); reposo(false); }
  programar();
}
addEventListener('pointerdown', despertar, true);
$('#panel').addEventListener('pointerdown', () => girarA(actual));                // si apenas empezaba a girar sola, se queda en lo que se tocó
addEventListener('click', e => { if (desperto) { desperto = false; e.preventDefault(); e.stopPropagation(); } }, true);
addEventListener('keydown', despertar, true);
addEventListener('input', programar, true);
$('#reposar').onclick = () => reposo(true);
addEventListener('keydown', e => {
  if (abierto()) { if (e.key === 'Escape') personalizar(false); return; }
  const lado = { ArrowDown: 1, ArrowRight: 1, ArrowUp: N - 1, ArrowLeft: N - 1 }[e.key];
  if (lado && e.target.tagName !== 'INPUT') { e.preventDefault(); girarA((actual + lado) % N); }
});

// Personalizar
function personalizar(si) {
  $('#personalizar').hidden = !si;
  for (const e of $('#lienzo').children) if (e.id !== 'personalizar') e.inert = si;
  if (si) { detener(); listar(); $('#cerrar').focus(); } else { armar(); $('#ajustar').focus(); }
  programar();
}
$('#ajustar').onclick = () => personalizar(true);
$('#cerrar').onclick = () => personalizar(false);
function listar(foco) {
  const { orden, fuera } = ajustes, puestas = orden.length - fuera.length;
  $('#cupo').textContent = `Herramientas en la rueda: ${puestas}` + (puestas === MAX ? ' (máximo)' : puestas === MIN ? ' (mínimo)' : '');
  $('#lista').innerHTML = orden.map((id, i) => {
    const s = SECTORES.find(x => x.id === id), dentro = !fuera.includes(id);
    return `<li><button class="marco" role="checkbox" aria-checked="${dentro}" ${puestas === (dentro ? MIN : MAX) ? 'disabled' : ''}>${icono(s.icono)}${s.nombre}<i class="casilla"></i></button>
      <button class="marco mueve" aria-label="Subir ${s.nombre}" ${i ? '' : 'disabled'}>${icono('<path d="M5 15l7-7 7 7"/>')}</button>
      <button class="marco mueve" aria-label="Bajar ${s.nombre}" ${i < orden.length - 1 ? '' : 'disabled'}>${icono('<path d="M5 9l7 7 7-7"/>')}</button></li>`;
  }).join('');
  [...$('#lista').children].forEach((li, i) => {
    const [marca, sube, baja] = li.children, id = orden[i];
    const mover = (a, cual) => { orden.splice(i, 1); orden.splice(a, 0, id); guardar(); listar([a, cual]); };
    marca.onclick = () => { ajustes.fuera = fuera.includes(id) ? fuera.filter(x => x !== id) : [...fuera, id]; guardar(); listar([i, 0]); };
    sube.onclick = () => mover(i - 1, 1);
    baja.onclick = () => mover(i + 1, 2);
  });
  for (const [caja, lista, clave] of [['#rotar', ROTAR, 'rotar'], ['#descanso', DESCANSO, 'descanso']])
    $(caja).replaceChildren(...lista.map(([valor, texto]) => {
      const b = Object.assign(document.createElement('button'), { className: 'marco', textContent: texto });
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', ajustes[clave] === valor);
      b.onclick = () => { ajustes[clave] = valor; guardar(); listar(); [...$(caja).children].find(x => x.textContent === texto).focus(); programar(); };
      return b;
    }));
  if (foco) { const li = $('#lista').children[foco[0]], b = li.children[foco[1]]; (b.disabled ? li.querySelector(':enabled') : b)?.focus(); }
}

function reloj() {
  actualizar();
  const f = new Date(), hora = `${f.getHours()}:${String(f.getMinutes()).padStart(2, '0')}`;
  const fecha = f.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  if (!quieta()) proximo();                                                    // la cuenta atrás
  if ($('#hora').textContent !== hora) { if (!quieta()) refrescar(); }  // «hace 2 h», «Hoy», «Venció»
  $('#hora').textContent = hora; $('#fecha').textContent = fecha;
  if (document.body.classList.contains('reposo')) { $('#centro b').textContent = hora; $('#centro span').textContent = fecha; }
}
// Al escribir, el teclado tapa la parte de abajo: el lienzo no se encoge y el panel se acomoda en lo que queda libre.
let ancho = 0, alto = 0;
function escalar() {
  const escribe = document.activeElement?.tagName === 'INPUT', v = visualViewport;
  if (!escribe || innerWidth !== ancho) { ancho = innerWidth; alto = innerHeight; }
  const e = Math.min(ancho / 1280, alto / 800), tapa = escribe && v.scale < 1.01 ? (alto - v.height - v.offsetTop - (alto - 800 * e) / 2) / e : 0;
  $('#lienzo').style.top = `${alto / 2}px`;
  $('#lienzo').style.transform = `scale(${e}) translate(-50%,-50%)`;
  document.body.classList.toggle('escribe', tapa > 80);
  $('#panel').style.setProperty('--teclado', `${Math.round(tapa)}px`);
  if (tapa > 80) platica.alUltimo();
}
addEventListener('resize', escalar); for (const e of ['focusin', 'focusout']) addEventListener(e, () => setTimeout(() => { escalar(); programarTurno(); }));
visualViewport.addEventListener('resize', escalar); visualViewport.addEventListener('scroll', escalar);
escalar();

// La tablet deja el panel abierto por días: si cambió en el servidor, se recarga cuando nadie lo usa.
const versiones = {};                                                          // la primera ETag vista de cada archivo
let vista;
const libre = () => quieta() || !dedo && !abierto() && !platicando() && !enviando.size && performance.now() - tocado > 60e3;
async function revisarVersion() {
  const rutas = [location.pathname, ...performance.getEntriesByType('resource').map(r => new URL(r.name)).filter(u => u.origin === location.origin && !u.pathname.startsWith('/api/')).map(u => u.pathname)];
  let ahora;
  try {
    ahora = await Promise.all([...new Set(rutas)].map(async ruta => {
      const r = await fetch(ruta, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(20e3) });
      if (!r.ok) throw Error(r.status);
      return [ruta, r.headers.get('ETag')];
    }));
  } catch { return; }
  const cambios = ahora.filter(([ruta, etag]) => etag !== (versiones[ruta] ??= etag)).join();
  if (cambios && cambios === vista && libre()) {                                 // igual en dos revisiones: la actualización ya terminó
    history.replaceState(null, '', '#' + (quieta() ? 'reposo' : enRueda[actual].id));
    location.reload();
  }
  vista = cambios;
}
revisarVersion(); setInterval(revisarVersion, 120e3);

platica.pintar(); armar();
const inicial = enRueda.findIndex(s => '#' + s.id === location.hash);
if (inicial > 0) { angulo = -inicial * PASO; colocar(); elegir(); }
reloj(); setInterval(reloj, 1000);
programar();
if (location.hash === '#reposo') reposo(true);
if (location.hash === '#personalizar') personalizar(true);

if (location.search === '?fps') {                                              // para medir la fluidez en la tablet
  const m = $('#lienzo').appendChild(Object.assign(document.createElement('div'), { id: 'cuadros' }));
  let n = 0, peor = 0, previo = performance.now(), desde = previo;
  requestAnimationFrame(function paso(t) {
    n++; peor = Math.max(peor, t - previo); previo = t;
    if (t - desde >= 1000) { m.textContent = `${Math.round(n * 1000 / (t - desde))} cuadros/s · peor ${Math.round(peor)} ms`; n = peor = 0; desde = t; }
    requestAnimationFrame(paso);
  });
}
