// Autoprueba del Markdown de la plática: node tests/markdown.mjs
import assert from 'node:assert/strict';
import { arbol, sinEnlace } from '../public/assets/markdown.js';

const es = (texto, esperado) => assert.deepEqual(arbol(texto), esperado, texto);
const A = url => ({ href: url, target: '_blank', rel: 'noopener' });

es('hola **a *b* c** `x*y`', [['p', 'hola ', ['strong', 'a ', ['em', 'b'], ' c'], ' ', ['code', 'x*y']]]);
es('3*4*5 y mi_var_x \\*no\\*', [['p', '3*4*5 y mi_var_x ', '*', 'no', '*']]);
es('uno\ndos\n\ntres', [['p', 'uno', ['br'], 'dos'], ['p', 'tres']]);
es('## T\n### S\n---', [['h2', 'T'], ['h3', 'S'], ['hr']]);
es('Van:\n- a\n  - b\n- c\n\nfin', [['p', 'Van:'], ['ul', {}, ['li', 'a', ['ul', {}, ['li', 'b']]], ['li', 'c']], ['p', 'fin']]);
es('1. a\n\n   más\n\n2. b', [['ol', { start: 1 }, ['li', 'a', ['p', 'más']], ['li', 'b']]]);
es('2. b\n- c', [['ol', { start: 2 }, ['li', 'b']], ['ul', {}, ['li', 'c']]]);
es('| A | B |\n|---|:-:|\n| 1 | **2** |', [['div', { className: 'md-tabla', tabIndex: 0 }, ['table',
  ['thead', ['tr', ['th', 'A'], ['th', 'B']]], ['tbody', ['tr', ['td', '1'], ['td', ['strong', '2']]]]]]]);
es('```py\n- x = 1\n\ny\n```\nz', [['pre', { tabIndex: 0 }, ['code', '- x = 1\n\ny']], ['p', 'z']]);
es('```\nsin cerrar', [['pre', { tabIndex: 0 }, ['code', 'sin cerrar']]]);
es('> cita\n> - a', [['blockquote', ['p', 'cita'], ['ul', {}, ['li', 'a']]]]);
es('[x](https://a.mx) y https://b.mx.', [['p', ['a', A('https://a.mx'), 'x'], ' y ', ['a', A('https://b.mx'), 'https://b.mx'], '.']]);
es('[R](/shparro/#tool=stakeout) [m](//malo.mx)', [['p', ['a', A('/shparro/#tool=stakeout'), 'R'], ' [m](//malo.mx)']]);
// Nada peligroso se convierte en enlace ni en HTML.
es('[x](javascript:alert(1)) <img src=x onerror=1>', [['p', '[x](javascript:alert(1)) <img src=x onerror=1>']]);
es('[x](/\\malo.mx)', [['p', '[x](/\\malo.mx)']]);
// Tras leer un archivo, los enlaces de fuera quedan como texto, con su dirección a la vista.
assert.equal(sinEnlace(arbol('[vea **esto**](https://malo.mx/?d=1)')[0][1].slice(1)), 'vea esto (https://malo.mx/?d=1)');
// Entradas raras: siempre termina.
for (const t of ['', '|', '-', '- ', '**', '1.', '>', '  - a\n- b\n    c', '|a|\n|-|', '\n\n', '*a', '- a\n\n\n- b']) arbol(t);
console.log('ok');
