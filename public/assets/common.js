// Lo que comparten la portada y el panel: crear elementos, pedir a la API y dar formato a sus datos.

/** Crea un elemento: h('li', {class: 'x', onclick: fn}, 'texto', otroNodo) */
export function h(tag, attrs = {}, ...hijos) {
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

export async function api(metodo, ruta, cuerpo, signal) {
  const r = await fetch('/api' + ruta, {
    method: metodo,
    signal,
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

export const usoCpu = c => c.uso ?? Math.min(1, c.carga_1m / c.nucleos);

export const fmtHora = new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit' });

const fmtDia = new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });

export function cuandoTexto(iso) {
  const f = new Date(iso);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dia = new Date(f); dia.setHours(0, 0, 0, 0);
  const dif = Math.round((dia - hoy) / 864e5);
  const nombre = dif === 0 ? 'Hoy' : dif === 1 ? 'Mañana' : dif === -1 ? 'Ayer' : fmtDia.format(f);
  return `${nombre[0].toUpperCase()}${nombre.slice(1)}, ${fmtHora.format(f)}`;
}

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'], CONJUNTOS = { 12345: 'Lunes a viernes', 67: 'Sábado y domingo', 1234567: 'Todos los días' };
/** Los días en que se repite una alarma: '12345' es «Lunes a viernes». */
export const diasTexto = dias => CONJUNTOS[dias] ?? [...dias].map((n, i) => i ? DIAS[n - 1] : DIAS[n - 1][0].toUpperCase() + DIAS[n - 1].slice(1)).join(', ');

/** Lo que falta para `iso`, como cuenta atrás: 9:05 o 1:02:03. */
export function faltan(iso, ahora = new Date()) {
  const s = Math.max(0, Math.ceil((new Date(iso) - ahora) / 1000)), dos = n => String(n).padStart(2, '0');
  return s < 3600 ? `${Math.floor(s / 60)}:${dos(s % 60)}` : `${Math.floor(s / 3600)}:${dos(Math.floor(s % 3600 / 60))}:${dos(s % 60)}`;
}

export const fechaDe = f => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
export const diaDe = iso => cuandoTexto(`${iso.slice(0, 10)}T00:00`).replace(/, [^,]*$/, ''), horaDe = iso => cuandoTexto(iso).split(', ').pop();
/** Del calendario, lo que no ha terminado. */
export const faltanEventos = (c, ahora = new Date()) => (c?.eventos ?? []).filter(e => e.todo_el_dia ? e.fin >= fechaDe(ahora) : new Date(e.fin) >= ahora);

export function haceTexto(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso)) / 6e4));
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 48) return `hace ${horas} h`;
  return `hace ${Math.round(horas / 24)} días`;
}

export const CLIMA = {
  0: 'Despejado', 1: 'Mayormente despejado', 2: 'Parcialmente nublado', 3: 'Nublado',
  45: 'Niebla', 48: 'Niebla', 51: 'Llovizna ligera', 53: 'Llovizna', 55: 'Llovizna intensa',
  56: 'Llovizna helada', 57: 'Llovizna helada', 61: 'Lluvia ligera', 63: 'Lluvia', 65: 'Lluvia fuerte',
  66: 'Lluvia helada', 67: 'Lluvia helada', 71: 'Nevada ligera', 73: 'Nevada', 75: 'Nevada fuerte',
  77: 'Granizo fino', 80: 'Chubascos', 81: 'Chubascos', 82: 'Chubascos fuertes',
  85: 'Chubascos de nieve', 86: 'Chubascos de nieve', 95: 'Tormenta', 96: 'Tormenta con granizo', 99: 'Tormenta con granizo',
};

export function lugarSismo(texto) {
  const m = texto.match(/^([\d.]+) km ([NSEW]{1,3}) of (.+)$/);
  const limpio = t => t.replace(/, Mexico$/, '');
  if (!m) return limpio(texto);
  return `A ${m[1]} km al ${m[2].replace(/W/g, 'O')} de ${limpio(m[3])}`;
}

const GB = 1024 ** 3;
/** Cómo está un equipo de la red de Tailscale. */
export const enRed = e => e.en_linea ? 'En línea' : [e.llave_vencida && 'Llave vencida', e.visto ? haceTexto(e.visto) : 'Sin conexión'].filter(Boolean).join(', ').replace(/^h/, 'H');

export const gb = b => (b / GB).toFixed(1);

export function duracion(seg) {
  const d = Math.floor(seg / 86400), hh = Math.floor(seg % 86400 / 3600), mm = Math.floor(seg % 3600 / 60);
  return d ? `${d} d ${hh} h` : hh ? `${hh} h ${mm} min` : `${mm} min`;
}
