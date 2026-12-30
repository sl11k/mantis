/* MANTIS core: packet decoding, the 15-second check, and the verdict. No UI here. */
(function (root) {
  'use strict';
  const num = (v) => typeof v === 'number' && Number.isFinite(v);

  // Layout is documented at the top of firmware/MANTIS/MANTIS.ino
  function decodeVib(dv) {
    if (dv.byteLength < 20) return null;
    const u = (o, k) => { const v = dv.getUint16(o, true); return v === 0xFFFF ? null : v * k; };
    const fl = dv.getUint8(19);
    return {
      vel: u(2, 0.01), overrun: !!(fl & 1), clipped: !!(fl & 0x10),
      fresh: fl & 0x80 ? !!(fl & 8) : null,
      sig: [2, 4, 6, 8, 10].map((o) => dv.getUint16(o, true)).join(),
    };
  }
  function decodeEnv(dv) {
    if (dv.byteLength < 20) return null;
    const i = (o, k) => { const v = dv.getInt16(o, true); return v === 0x7FFF ? null : v * k; };
    return { ir: i(8, 0.01), snd: i(12, 0.1), inside: i(2, 0.01) };
  }

  const NEED = 14, USE = 8, MAX_TRIES = 45;
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

  // Feed it analysis windows (~1.1 s each). The firmware averages ~6 windows, so
  // the first ones only let the reading settle; the last USE windows are the result.
  function createCheck() {
    let win = [], ir = [], snd = [], tries = 0;
    return {
      env(e) { if (num(e.ir)) ir.push(e.ir); if (num(e.snd)) snd.push(e.snd); },
      vib(v) {
        tries++;
        if (!num(v.vel)) { win = []; ir = []; snd = []; }
        else if (!v.overrun) win.push(v);
        if (win.length >= NEED) return { done: true, result: finish(win.slice(-USE), ir, snd) };
        if (tries >= MAX_TRIES) return { done: true, result: { error: 'unsteady' } };
        return { done: false, hold: !num(v.vel), progress: win.length / NEED };
      },
    };
  }
  function finish(w, ir, snd) {
    const v = w.map((x) => x.vel), vel = mean(v);
    if (w.filter((x) => x.clipped).length > 1) return { error: 'clipped' };
    if (vel < 0.3) return { error: 'stopped' };
    if (Math.sqrt(mean(v.map((x) => (x - vel) ** 2))) / vel > 0.25) return { error: 'unsteady' };
    return { vel, ir: ir.length ? mean(ir) : null, snd: snd.length ? mean(snd) : null };
  }

  // ISO 10816-1 limits (B/C, C/D) in mm/s for stationary electric machines.
  // Engines have no such fixed limit: they are only compared with themselves.
  const LIMITS = { s: [1.8, 4.5], m: [2.8, 7.1], l: [4.5, 11.2] };

  // level: 0 fine, 1 watch, 2 needs inspection, null = nothing to compare with yet.
  // Comparison steps are screening values, not manufacturer limits.
  function assess(m, machine) {
    const ref = machine.ref || null, lim = LIMITS[machine.size] || null, why = [];
    let vib = null;
    if (lim) {
      vib = m.vel > lim[1] ? 2 : m.vel > lim[0] ? 1 : 0;
      if (vib) why.push({ k: 'limit', level: vib });
    }
    if (ref && num(ref.vel) && ref.vel > 0) {
      const r = m.vel / ref.vel, big = m.vel - ref.vel >= (lim ? lim[0] * 0.25 : 0.3);
      const l = !big ? 0 : r >= 1.5 ? 2 : r >= 1.25 ? 1 : 0;
      if (l) why.push({ k: 'vib', level: l, pct: Math.round((r - 1) * 100) });
      vib = Math.max(vib || 0, l);
    }
    const rise = (key, a, b) => {
      if (!ref || !num(ref[key]) || !num(m[key])) return null;
      const d = m[key] - ref[key], l = d >= b ? 2 : d >= a ? 1 : 0;
      if (l) why.push({ k: key, level: l, d: Math.round(d) });
      return l;
    };
    const ir = rise('ir', 10, 20), snd = rise('snd', 6, 10);
    why.sort((a, b) => b.level - a.level);
    return { level: vib == null ? null : Math.max(vib, ir || 0, snd || 0), vib, ir, snd, why };
  }

  const api = { decodeVib, decodeEnv, createCheck, assess, NEED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
