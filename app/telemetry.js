/* Transport validation shared by the dashboard and its Node tests. */
(function (root) {
  'use strict';
  const finite = (v, lo = -Infinity, hi = Infinity) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
  const uint = (v, hi = 0xffffffff) => Number.isInteger(v) && v >= 0 && v <= hi ? v : null;
  function normalizeUsb(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || uint(input.seq, 65535) == null || uint(input.sens, 63) == null) return null;
    const o = { ...input };
    for (const key of ['vel','arms','apk','f','fv','snd','pzp','pzr','pzi','fs']) o[key] = finite(input[key], 0);
    o.t = finite(input.t, -40, 120); o.rh = finite(input.rh, 0, 100); o.p = finite(input.p, 260, 1260);
    o.ir = finite(input.ir, -70, 380); o.ira = finite(input.ira, -40, 125);
    o.axis = uint(input.axis, 2); o.zone = uint(input.zone, 4); o.cls = uint(input.cls, 4);
    if (!o.cls) o.cls = 2;
    for (const key of ['ms','up','ir_ms','ir_age_ms','analysis_seq','analysis_ms','ir_pec_errors','ir_range_errors','ir_io_errors','ir_good','ir_bad','ir_recoveries','imu_io_errors','imu_age_ms','cmd_errors','ble_busy_drops','ovr']) o[key] = uint(input[key]);
    o.ir_status = uint(input.ir_status, 4);
    if (input.ir_ok === 0 || (o.ir_status != null && o.ir_status !== 1)) o.ir = o.ira = null;
    o.spec = Array.isArray(input.spec) && input.spec.length === 64 && input.spec.every(v => uint(v, 255) != null) ? input.spec : null;
    return o;
  }
  function freshAnalysis(current, previous) {
    if (typeof current.analysisFresh === 'boolean') return current.analysisFresh;
    return current.analysis_seq == null || !previous || previous.analysis_seq !== current.analysis_seq ||
      (current.ms != null && previous.ms != null && current.ms < previous.ms);
  }
  function thermalHealth(r) {
    if (r.ir_status != null && r.ir_status !== 1) return ['absent','valid','io','pec','range'][r.ir_status];
    if (r.ir_age_ms != null && r.ir_age_ms > 1000) return 'stale';
    return finite(r.ir, -70, 380) != null ? 'valid' : 'absent';
  }
  const api = { normalizeUsb, freshAnalysis, thermalHealth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MantisTelemetry = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
