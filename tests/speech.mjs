// node tests/speech.mjs
import assert from 'node:assert/strict';
import { frases } from '../public/assets/speech.js';

const RESTO = 'El resto está en pantalla.';
assert.deepEqual(frases('Son las **8:25** y el dólar está en $18.40, señor. 😀'), ['Son las 8:25 y el dólar está en $18.40, señor.']);
assert.deepEqual(frases('## Pendientes\n- Plano\n- [Notas](/notas) y `luz`'), ['Pendientes. Plano. Notas y luz.']);
assert.deepEqual(frases('Vea https://inegi.org.mx ahora.'), ['Vea ahora.', RESTO]);
assert.deepEqual(frases('| a | b |\n|---|---|\n| 1 | 2 |'), ['La respuesta está en pantalla.']);
assert.deepEqual(frases('Listo:\n```\nrm x\n```'), ['Listo:', RESTO]);
assert.deepEqual(frases(''), []);
const larga = frases('Esta es una frase de prueba que mide poco más de sesenta letras, señor. '.repeat(9));
assert.equal(larga.length, 5); assert.equal(larga.at(-1), RESTO);
const sola = frases('palabra '.repeat(100));                                   // una sola frase enorme también se recorta
assert.ok(sola[0].length <= 301 && sola[0].endsWith('palabra…') && sola[1] === RESTO);
const texto = 'Esta es una frase de prueba que mide poco más de sesenta letras, señor. '.repeat(9), leido = [0, 1, 2, 3].map(n => frases(texto, n));   // «sigue leyendo»
assert.deepEqual(leido.map(t => t.filter(x => x !== RESTO).length), [4, 4, 1, 0]); assert.equal(leido[2].at(-1).includes(RESTO), false);
console.log('ok');
