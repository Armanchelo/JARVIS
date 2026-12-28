// node tests/search-request.mjs
import assert from 'node:assert/strict';
import { pideBusqueda } from '../public/assets/search-request.js';

for (const t of ['Busca en internet el precio del F9P', 'búscalo en internet', 'Oye, búscame en la web la norma', '¿Puedes buscar en internet la versión de RTKLIB?',
  'busca el precio del ZED-F9P en internet', 'quiero que busques en internet', 'investígalo en línea', 'googlea RTKLIB', 'Revisa en google cuánto cuesta', 'búscalo', 'Sí, búscalo por favor', 'si buscalo'])
  assert.ok(pideBusqueda(t), t);
for (const t of ['¿Cuánto cuesta un F9P?', 'no busques en internet', 'No, no lo busques en internet', 'quiero una app que busca en internet', '¿cómo se busca en internet con Python?',
  'busca el error en la línea de comandos', 'ESP32 sin internet', 'busca otra forma de hacerlo', '¿Qué opinas de Google?', 'no googlea bien', 'no lo busques', 'búscalo en el código', 'sí'])
  assert.ok(!pideBusqueda(t), t);
console.log('ok');
