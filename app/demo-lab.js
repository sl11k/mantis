/* MANTIS Demo Lab — reviewer-ready demonstration.
   - Seeds three demo machines with months of inspection history so the
     predictive-maintenance forecast, trends and machine log are populated.
   - Live fault scenarios on top of the built-in simulator (healthy,
     bearing wear, unbalance, misalignment, overheating/danger) so reviewers
     can watch the verdict, findings and alerts react in real time.
   Demo data is marked demo:true and can be removed in one click.
   Uses the dashboard's globals (db, state, saveDb, demoReading, startDemo...). */
(function () {
  'use strict';
  const AR = () => (document.documentElement.lang || 'ar').startsWith('ar');
  const L = (ar, en) => (AR() ? ar : en);
  const DAY = 86400000;
  const RPM = 1776; // simulator runs at 29.6 Hz

  // ---------------- live scenarios ----------------
  const SCEN = {
    healthy:  { ar: 'سليمة', en: 'Healthy', ic: '✅' },
    bearing:  { ar: 'تآكل رولمان', en: 'Bearing wear', ic: '🔩' },
    unbalance:{ ar: 'عدم اتزان', en: 'Unbalance', ic: '⚖️' },
    misalign: { ar: 'عدم محاذاة', en: 'Misalignment', ic: '📐' },
    danger:   { ar: 'سخونة وخطر', en: 'Overheat / danger', ic: '🔥' },
  };
  window.MX_SCENARIO = 'healthy';

  function scaleSpec(sp, k, harmonic) {
    if (!sp || !sp.bands) return;
    sp.bands = sp.bands.map((v) => v * k);
    if (harmonic != null) {
      const i = Math.min(sp.bands.length - 1, Math.max(0, harmonic));
      sp.bands[i] += (sp.bands[i] || 0.1) * 4;
    }
  }

  const original = window.demoReading;
  if (typeof original === 'function') {
    window.demoReading = function (tSec, seq, time) {
      const d = original(tSec, seq, time);
      const r = d.r, s = window.MX_SCENARIO;
      const f1 = 29.6;
      if (s === 'healthy') {
        r.vel = 0.78 + Math.random() * 0.08; r.arms = r.vel * 19 + 2; r.apk = r.arms * 3.1; r.f = f1; r.ir = 41 + Math.random() * 0.3; r.snd -= 4;
        scaleSpec(d.spectrum, 0.55);
      } else if (s === 'bearing') {
        r.vel = 1.35 + Math.random() * 0.1; r.arms = r.vel * 36; r.apk = r.arms * (6.2 + Math.random()); r.f = 163.4; r.snd += 9; r.ir = 52 + Math.random() * 0.5;
        scaleSpec(d.spectrum, 1.25, 40);
      } else if (s === 'unbalance') {
        r.vel = 2.0 + Math.random() * 0.15; r.arms = r.vel * 19; r.apk = r.arms * 3.2; r.f = f1; r.fv = r.vel * 0.9; r.snd += 4;
        scaleSpec(d.spectrum, 2.2, 3);
      } else if (s === 'misalign') {
        r.vel = 1.9 + Math.random() * 0.15; r.arms = r.vel * 19; r.apk = r.arms * 3.4; r.f = 2 * f1; r.fv = r.vel * 0.8; r.snd += 3; r.ir = 55;
        scaleSpec(d.spectrum, 2.0, 6);
      } else if (s === 'danger') {
        r.vel = 8.4 + Math.random() * 0.6; r.arms = r.vel * 20; r.apk = r.arms * 5.5; r.f = f1; r.ir = 96 + Math.random() * 1.5; r.snd = 93 + Math.random() * 2;
        scaleSpec(d.spectrum, 5.5, 3);
      }
      r.tilt = 3.2 + Math.random() * 0.4; r.mag = 412 + Math.random() * 6; r.lux = 4; r.prox = 210;
      if (d.spectrum) { d.spectrum.f = r.f; d.spectrum.fv = r.fv; }
      return d;
    };
  }

  // ---------------- seeded history ----------------
  function uidX() { return 'demo-' + Math.random().toString(36).slice(2, 10); }
  function meas(mc, daysAgo, vel, extra) {
    const arms = vel * 19 + 2;
    return Object.assign({
      id: uidX(), machineId: mc.id, time: Date.now() - daysAgo * DAY - 3600000, dur: 15, n: 14,
      vel: +vel.toFixed(3), velMax: +(vel * 1.12).toFixed(3), cv: 0.06, arms: +arms.toFixed(1), apk: +(arms * 3.2).toFixed(1), crest: 3.2,
      f: 29.6, fv: +(vel * 0.72).toFixed(3), axis: 2, ir: 44, t: 31, snd: 72, spec: null, fs: 928.4,
      point: mc.point, load: mc.load, rpm: RPM, clipped: false, overrun: false, qualityKnown: true, demo: true, note: '',
    }, extra || {});
  }
  function machine(name, location, model) {
    return { id: uidX(), created: Date.now() - 120 * DAY, baselineId: null, demo: true, makeModel: model, engineType: 'electric', mode: 'industrial',
      point: L('محمل الجهة الأمامية، محور Z', 'Drive-end bearing, Z axis'), load: L('حمل تشغيل ثابت', 'Steady running load'), name, location, cls: 2, rpm: RPM };
  }

  function seed() {
    unseed(true);
    const A = machine(L('ضاغط الهواء A-1', 'Air compressor A-1'), L('ورشة الإنتاج', 'Production hall'), 'Atlas Copco GA30');
    const B = machine(L('مضخة التبريد P-3', 'Cooling pump P-3'), L('محطة التبريد', 'Cooling plant'), 'Grundfos NK 65');
    const C = machine(L('مولد الديزل G-2', 'Diesel generator G-2'), L('غرفة الطاقة', 'Power room'), 'Cummins C150');
    const m = [];
    // A: healthy and stable
    [1.12, 1.18, 1.1, 1.15, 1.2, 1.14].forEach((v, i) => m.push(meas(A, 100 - i * 18, v)));
    // B: slowly degrading bearing — forecast should give a date
    [1.0, 1.06, 1.13, 1.2, 1.29, 1.38].forEach((v, i) => m.push(meas(B, 100 - i * 18, v, { crest: 3.2 + i * 0.45, ir: 44 + i * 1.6, snd: 72 + i })));
    // C: past the attention limit now
    [1.1, 1.25, 1.5, 1.85, 2.3, 2.9].forEach((v, i) => m.push(meas(C, 100 - i * 18, v, { f: i > 3 ? 59.2 : 29.6, ir: 46 + i * 4 })));
    for (const mc of [A, B, C]) {
      const first = m.filter((x) => x.machineId === mc.id).sort((a, b) => a.time - b.time)[0];
      first.baselineVerified = true; first.note = L('مرجع سليم بعد الصيانة', 'Healthy reference after service');
      mc.baselineId = first.id;
    }
    db.machines.push(A, B, C);
    db.meas.push(...m);
    saveDb();
    selectMachine(B.id);
    toast2(L('تم تحميل 3 معدات عرض مع 18 فحصًا سابقًا', 'Loaded 3 demo machines with 18 past inspections'));
  }

  function unseed(silent) {
    const ids = new Set(db.machines.filter((x) => x.demo).map((x) => x.id));
    db.machines = db.machines.filter((x) => !x.demo);
    db.meas = db.meas.filter((x) => !x.demo || !ids.has(x.machineId)).filter((x) => !String(x.id).startsWith('demo-'));
    if (ids.has(state.machineId)) state.machineId = null;
    saveDb();
    if (!silent) toast2(L('تم حذف بيانات العرض', 'Demo data removed'));
  }

  function selectMachine(id) {
    const sel = document.getElementById('machineSel');
    state.machineId = id;
    try { store.set('machine', id); } catch (e) {}
    if (sel) {
      if (typeof scheduleRender === 'function') scheduleRender();
      setTimeout(() => { if ([...sel.options].some((o) => o.value === id)) { sel.value = id; sel.dispatchEvent(new Event('change', { bubbles: true })); } }, 150);
    }
  }

  function toast2(msg) { try { toast(msg); } catch (e) { console.log(msg); } }

  async function ensureDemo() {
    if (state.source !== 'demo') { try { await startDemo(); } catch (e) {} }
  }

  // ---------------- UI ----------------
  let panel;
  function render() {
    const host = document.querySelector('main');
    if (!host) return;
    if (!panel || !panel.isConnected) {
      panel = document.createElement('section');
      panel.className = 'mx-lab';
      const after = document.getElementById('overview');
      after ? after.after(panel) : host.prepend(panel);
      panel.addEventListener('click', onClick);
    }
    const seeded = db.machines.some((x) => x.demo);
    const live = state.source === 'demo';
    const real = state.source === 'ble' || state.source === 'usb';
    const sig = [seeded, live, real, window.MX_SCENARIO, AR()].join('|');
    if (panel.dataset.sig === sig) return;
    panel.dataset.sig = sig;
    panel.innerHTML = `
      <div class="mx-lab-head">
        <div><span class="mx-kicker">${L('مختبر العرض', 'Demo lab')}</span>
        <h3>${L('جرّب MANTIS بدون جهاز — أو شاهد كيف يكتشف الأعطال', 'Try MANTIS without hardware — watch it catch faults')}</h3></div>
        <div class="mx-lab-actions">
          ${seeded
            ? `<button class="btn" data-mx="unseed">${L('حذف بيانات العرض', 'Remove demo data')}</button>`
            : `<button class="btn primary" data-mx="seed">${L('تحميل معدات وسجل فحوص للعرض', 'Load demo machines & history')}</button>`}
          ${real ? '' : live ? '' : `<button class="btn" data-mx="live">${L('تشغيل بث حي تجريبي', 'Start live simulation')}</button>`}
        </div>
      </div>
      ${real ? `<p class="mx-note">${L('الجهاز الحقيقي متصل — السيناريوهات متاحة في وضع المحاكاة فقط.', 'Real device connected — scenarios are available in simulation only.')}</p>` : `
      <div class="mx-scen">
        <span>${L('سيناريو العطل الحي:', 'Live fault scenario:')}</span>
        ${Object.entries(SCEN).map(([k, v]) => `<button class="mx-chip${window.MX_SCENARIO === k ? ' on' : ''}" data-mx="scen" data-k="${k}">${v.ic} ${AR() ? v.ar : v.en}</button>`).join('')}
      </div>`}`;
  }

  async function onClick(e) {
    const b = e.target.closest('[data-mx]');
    if (!b) return;
    const a = b.dataset.mx;
    if (a === 'seed') { seed(); await ensureDemo(); location.hash = '#live'; }
    else if (a === 'unseed') unseed();
    else if (a === 'live') { await ensureDemo(); location.hash = '#live'; }
    else if (a === 'scen') { window.MX_SCENARIO = b.dataset.k; await ensureDemo(); location.hash = '#live'; }
    panel.dataset.sig = '';
    render();
  }

  setInterval(render, 700);
  render();
})();
