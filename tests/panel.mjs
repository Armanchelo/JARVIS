// node tests/panel.mjs
import assert from 'node:assert/strict';
import { faseLuna, hacia, revisarAjustes, sectorEn, siguiente } from '../public/panel/logic.js';

for (const n of [3, 6, 7, 8]) for (let i = 0; i < n; i++) for (const desde of [0, 100, -725]) {
  const meta = hacia(i, desde, n);
  assert.equal(sectorEn(meta, n), i);
  assert.ok(Math.abs(meta - desde) <= 180);
}

const r = (cuando, hecho = 0) => ({ texto: cuando, cuando, hecho }), ahora = new Date('2026-12-28T12:00');
assert.equal(siguiente([], ahora), null);
assert.equal(siguiente([r('2026-12-30T09:00'), r('2026-12-28T13:00', 1), r('2026-12-29T09:00'), r('2026-12-27T09:00')], ahora).cuando, '2026-12-29T09:00');
assert.deepEqual(siguiente([r('2026-12-27T09:00'), r('2026-12-26T09:00')], ahora), { ...r('2026-12-27T09:00'), vencido: true });

assert.equal(faseLuna(new Date('2026-12-24T01:28Z')), 'Llena');
assert.equal(faseLuna(new Date('2026-12-09T00:52Z')), 'Nueva');

const fabrica = { orden: [...'abcdefghij'], fuera: ['j'], rotar: 20, descanso: 300 }, revisa = g => revisarAjustes(g, fabrica, [0, 20], [0, 300]);
assert.deepEqual(revisa(null).fuera, ['j', 'i']);                              // nunca más de 8
assert.deepEqual(revisa({ orden: ['c', 'zz', 'a', 'c'], fuera: ['b', 'zz', 'j'], rotar: 0, descanso: 7 }),
  { orden: [...'cabdefghij'], fuera: ['b', 'j'], rotar: 0, descanso: 300 });
assert.deepEqual(revisa({ fuera: [...'abcdefghij'] }).fuera, ['j', 'i']);      // ni menos de 3
assert.deepEqual(revisa({ orden: 'x', fuera: 5 }).orden, fabrica.orden);
console.log('ok');
