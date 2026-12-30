// Markdown mínimo para las respuestas de JARVIS: títulos, listas, tablas, citas,
// código, negritas, cursivas y enlaces. Nunca usa innerHTML: el HTML que mande el
// modelo se ve como texto. Prueba: node tests/markdown.mjs

const LISTA = /^(\s*)([-*+]|\d{1,2}[.)])\s+(.*)/;
const LINEA = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TITULO = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/;
const CODIGO = /^\s*(```|~~~)/;
const SEPARADOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const EN_LINEA = /\\([\\`*_#|~[\]])|(`+)(.+?)\2|\*\*(.+?)\*\*|(?<![\w*])\*(?![\s*])(.+?)(?<!\s)\*(?!\w)|\[([^\]]+)\]\(((?:https?:\/\/|\/(?![\/\\]))[^\s)]+)\)|(https?:\/\/[^\s<>)]*[^\s<>).,;:])/;

const esTabla = (l, i) => l[i].includes('|') && l[i + 1]?.includes('|') && SEPARADOR.test(l[i + 1]);
const empiezaBloque = (l, i) => LISTA.test(l[i]) || LINEA.test(l[i]) || TITULO.test(l[i])
  || CODIGO.test(l[i]) || /^\s*>/.test(l[i]) || esTabla(l, i);
// Se aceptan direcciones completas y rutas de este servidor (/shparro/…), nada más.
const enlace = (url, hijos) => ['a', { href: url, target: '_blank', rel: 'noopener' }, ...hijos];

function enLinea(texto) {
  const salida = [];
  for (let m; (m = EN_LINEA.exec(texto)); texto = texto.slice(m.index + m[0].length)) {
    if (m.index) salida.push(texto.slice(0, m.index));
    if (m[1]) salida.push(m[1]);
    else if (m[2]) salida.push(['code', m[3].trim()]);
    else if (m[4]) salida.push(['strong', ...enLinea(m[4])]);
    else if (m[5]) salida.push(['em', ...enLinea(m[5])]);
    else if (m[6]) salida.push(enlace(m[7], enLinea(m[6])));
    else salida.push(enlace(m[8], [m[8]]));
  }
  if (texto) salida.push(texto);
  return salida;
}

const celdas = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => enLinea(c.trim()));

/** Convierte el texto en un árbol: cada nodo es texto o [etiqueta, atributos?, ...hijos]. */
export function arbol(texto) {
  const l = texto.replace(/\r/g, '').split('\n');
  const salida = [];
  let i = 0;
  while (i < l.length) {
    let m;
    if (!l[i].trim()) i++;
    else if ((m = l[i].match(CODIGO))) {
      const codigo = [];
      for (i++; i < l.length && !l[i].trim().startsWith(m[1]); i++) codigo.push(l[i]);
      i++;
      salida.push(['pre', { tabIndex: 0 }, ['code', codigo.join('\n')]]);
    } else if ((m = l[i].match(TITULO))) {
      salida.push([m[1].length < 3 ? 'h2' : 'h3', ...enLinea(m[2])]);
      i++;
    } else if (LINEA.test(l[i])) { salida.push(['hr']); i++; }
    else if (esTabla(l, i)) {
      const cabeza = celdas(l[i]);
      const filas = [];
      for (i += 2; i < l.length && l[i].includes('|'); i++) filas.push(celdas(l[i]));
      salida.push(['div', { className: 'md-tabla', tabIndex: 0 }, ['table',
        ['thead', ['tr', ...cabeza.map(c => ['th', ...c])]],
        ['tbody', ...filas.map(f => ['tr', ...f.map(c => ['td', ...c])])]]]);
    } else if (/^\s*>/.test(l[i])) {
      const cita = [];
      for (; i < l.length && /^\s*>/.test(l[i]); i++) cita.push(l[i].replace(/^\s*> ?/, ''));
      salida.push(['blockquote', ...arbol(cita.join('\n'))]);
    } else if ((m = l[i].match(LISTA))) {
      const base = m[1].length;
      const numerada = /\d/.test(m[2]);
      const items = [];
      let sangria = 0;
      for (; i < l.length; i++) {
        const n = l[i].match(LISTA);
        if (n && n[1].length <= base) {
          if (/\d/.test(n[2]) !== numerada) break;
          sangria = n[1].length + n[2].length + 1;
          items.push([n[3]]);
        } else if (!l[i].trim()) {
          // Una línea en blanco solo sigue la lista si después viene algo de ella.
          const sig = l.slice(i).find(x => x.trim());
          if (!sig || !(/^\s{2,}/.test(sig) || LISTA.test(sig))) break;
          items.at(-1).push('');
        } else if (/^\s/.test(l[i]) && l[i].search(/\S/) > base) {
          items.at(-1).push(l[i].replace(new RegExp(`^\\s{0,${sangria}}`), ''));
        } else break;
      }
      salida.push([numerada ? 'ol' : 'ul', numerada ? { start: parseInt(m[2], 10) } : {},
        ...items.map(x => {
          const [primero, ...resto] = arbol(x.join('\n'));
          return ['li', ...(primero?.[0] === 'p' ? primero.slice(1) : primero ? [primero] : []), ...resto];
        })]);
    } else {
      const parrafo = ['p', ...enLinea(l[i++].trim())];
      for (; i < l.length && l[i].trim() && !empiezaBloque(l, i); i++) parrafo.push(['br'], ...enLinea(l[i].trim()));
      salida.push(parrafo);
    }
  }
  return salida;
}

function aNodo(x, externos) {
  if (typeof x === 'string') return x;
  const [etiqueta, ...resto] = x;
  if (etiqueta === 'a' && !externos && !resto[0].href.startsWith('/')) return document.createTextNode(sinEnlace(resto));
  const el = document.createElement(etiqueta);
  if (resto[0]?.constructor === Object) Object.assign(el, resto.shift());
  el.append(...resto.map(y => aNodo(y, externos)));
  return el;
}

const soloTexto = x => typeof x === 'string' ? x : x.slice(1).filter(y => y.constructor !== Object).map(soloTexto).join('');
export function sinEnlace([{ href }, ...hijos]) {
  const texto = hijos.map(soloTexto).join('');
  return texto === href ? href : `${texto} (${href})`;
}

/** Sin `externos`, los enlaces a otros sitios quedan como texto: así un archivo no puede armar uno que se lleve datos al tocarlo. */
export const markdown = (texto, externos = true) => arbol(texto).map(x => aNodo(x, externos));
