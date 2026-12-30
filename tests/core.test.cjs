const test = require('node:test'), assert = require('node:assert/strict');
const { decodeVib, decodeEnv, createCheck, assess, NEED } = require('../app/core.js');
const packet = (o) => { const d = new DataView(new ArrayBuffer(20)); for (const [k, v] of Object.entries(o)) k === '19' ? d.setUint8(19, v) : d.setUint16(+k, v & 0xFFFF, true); return d; };
const run = (vel, extra = {}) => { const c = createCheck(); let r; for (let i = 0; i < 60; i++) { c.env({ ir: 40, snd: 70 }); r = c.vib({ vel: typeof vel === 'function' ? vel(i) : vel, ...extra }); if (r.done) return { ...r, n: i + 1 }; } return r; };

test('decodes packets and missing values', () => {
  const v = decodeVib(packet({ 2: 283, 19: 0x80 | 0x20 | 8 }));
  assert.ok(Math.abs(v.vel - 2.83) < 1e-9); assert.equal(v.fresh, true); assert.equal(v.clipped, false);
  assert.equal(decodeVib(packet({ 2: 0xFFFF, 19: 0x90 })).vel, null);
  assert.equal(decodeVib(packet({ 19: 0x80 })).fresh, false);
  const e = decodeEnv(packet({ 8: -550, 12: 0x7FFF }));
  assert.ok(Math.abs(e.ir + 5.5) < 1e-9); assert.equal(e.snd, null);
  assert.equal(decodeVib(new DataView(new ArrayBuffer(4))), null);
});
test('check: steady, restarted by movement, stopped, clipped, unsteady', () => {
  const ok = run(2); assert.equal(ok.n, NEED); assert.equal(ok.result.vel, 2); assert.equal(ok.result.ir, 40);
  assert.equal(run((i) => i === 5 ? null : 2).n, NEED + 6);
  assert.equal(run(0.1).result.error, 'stopped');
  assert.equal(run(2, { clipped: true }).result.error, 'clipped');
  assert.equal(run((i) => i % 2 ? 1 : 4).result.error, 'unsteady');
  assert.equal(run(null).result.error, 'unsteady');
});
test('verdict: engines need a healthy reference; sized machines use fixed limits', () => {
  assert.equal(assess({ vel: 9 }, {}).level, null);
  const ref = { vel: 2, ir: 50, snd: 70 };
  const L = (m, x = {}) => assess({ vel: 2, ir: 50, snd: 70, ...m }, { ref, ...x }).level;
  assert.equal(L({}), 0); assert.equal(L({ vel: 2.6 }), 1); assert.equal(L({ vel: 3 }), 2);
  assert.equal(L({ ir: 61 }), 1); assert.equal(L({ ir: 71 }), 2); assert.equal(L({ snd: 81 }), 2); assert.equal(L({ ir: null, snd: null }), 0);
  assert.equal(assess({ vel: 1 }, { size: 's' }).level, 0);
  assert.equal(assess({ vel: 2 }, { size: 's' }).level, 1);
  assert.equal(assess({ vel: 5 }, { size: 's' }).level, 2);
  assert.equal(assess({ vel: 0.6 }, { size: 's', ref: { vel: 0.35 } }).level, 0);
});
