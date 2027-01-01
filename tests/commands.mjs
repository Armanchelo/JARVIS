// node tests/commands.mjs
import assert from 'node:assert/strict';
import { orden } from '../public/assets/commands.js';

for (const [id, ...textos] of [['deshacer', 'Deshaz eso', 'deshazlo.', 'Jarvis, deshaz lo último, por favor'], ['seguir', 'Sigue leyendo', 'Continúa', 'lee lo que falta'], ['callar', '¡Cállate!', 'Silencio.'],
  ['apagar', 'Apaga la voz'], ['encender', 'Enciende la voz', 'léeme en voz alta'], ['lento', 'Habla más despacio', 'más lento'], ['rapido', 'Oye Jarvis, habla más rápido'],
  ['fuerte', 'Habla más fuerte', 'súbele a la voz'], ['quedo', 'más bajito', 'Baja el volumen'], ['nueva', 'Nueva plática', 'empieza una nueva plática'], ['cerrar', 'Cierra la plática']])
  for (const t of textos) assert.equal(orden(t), id, t);
for (const t of ['Deshaz el nudo', 'sigue lloviendo', 'Silencio en la obra', 'apaga la luz', 'más corto', 'anota: nueva plática con Pedro', 'no apagues la voz', 'dime deshaz eso', 'cancela', ''])
  assert.equal(orden(t), undefined, t);
console.log('ok');
