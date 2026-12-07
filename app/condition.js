/* Relative screening only. These thresholds are provisional, not OEM limits. */
(function (root) {
  'use strict';
  const valid = v => typeof v === 'number' && Number.isFinite(v);
  function quality(m) {
    return !!m && valid(m.vel) && m.vel >= 0 && !m.demo && !m.clipped && !m.overrun &&
      m.qualityKnown === true && (m.cv == null || (valid(m.cv) && m.cv >= 0 && m.cv <= 0.25));
  }
  function comparable(m, b) {
    return !!m && !!b && m.machineId === b.machineId &&
      typeof m.point === 'string' && !!m.point.trim() && m.point === b.point &&
      typeof m.load === 'string' && !!m.load.trim() && m.load === b.load &&
      valid(m.rpm) && m.rpm > 0 && valid(b.rpm) && b.rpm > 0 && Math.abs(m.rpm / b.rpm - 1) <= 0.05;
  }
  function assess(m, base) {
    const out = { score: null, level: 'unknown', reason: 'reference', ratio: null, repairDate: null, confidence: 'low' };
    if (!quality(m)) return { ...out, reason: 'quality' };
    if (m.vel < 0.3) return { ...out, reason: 'stopped' };
    if (!base || !base.baselineVerified || !quality(base) || base.vel < 0.3) return out;
    if (!comparable(m, base)) return { ...out, reason: 'conditions' };
    const ratio = m.vel / base.vel;
    // 100 at/below reference; 75 at +25%, 50 at +50%, 0 at +100%.
    return { ...out, ratio, score: Math.round(Math.max(0, Math.min(100, 100 - Math.max(0, ratio - 1) * 100))),
      level: ratio >= 2 ? 'urgent' : ratio >= 1.5 ? 'inspect' : ratio >= 1.25 ? 'watch' : 'stable',
      reason: 'relative', confidence: 'screening' };
  }
  const api = { quality, comparable, assess };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MantisCondition = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
