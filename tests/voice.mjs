// node tests/voice.mjs
import assert from 'node:assert/strict';
import { aWav } from '../public/assets/voice.js';

const v = new DataView(aWav(new Float32Array([0, 1, -2, .5])));
assert.equal(v.byteLength, 52);
assert.deepEqual([v.getUint32(4, true), v.getUint32(24, true), v.getUint32(40, true)], [44, 16000, 8]);
assert.deepEqual([44, 46, 48, 50].map(i => v.getInt16(i, true)), [0, 32767, -32767, 16383]);
console.log('ok');
