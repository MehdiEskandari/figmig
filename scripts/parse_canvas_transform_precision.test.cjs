const assert = require('node:assert/strict');
const test = require('node:test');

const { summarizeMatrix } = require('../parse_canvas.cjs');

test('decoded affine matrices retain float32 precision needed by gradient inversion', () => {
  assert.deepEqual(summarizeMatrix({
    m00: 0.254321426,
    m01: 0.126789421,
    m02: 0.491234571,
    m10: -0.126789421,
    m11: 0.123456791,
    m12: -0,
  }), {
    m00: 0.254321,
    m01: 0.126789,
    m02: 0.491235,
    m10: -0.126789,
    m11: 0.123457,
    m12: 0,
  });
});
