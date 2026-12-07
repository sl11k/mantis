/* MANTIS Insight — turns raw telemetry into plain-language answers:
   1) Is the machine OK?  2) Is this inspection trustworthy?
   3) Predictive maintenance: where is this machine heading, and when to act?
   4) What the signals suggest (likely causes, in words, not numbers).
   Reads the dashboard's global `state`, `db`, `ISO`, `machineById` (shared
   global scope of classic scripts). Pure read-only: never changes app data. */
(function () {
  'use strict';
  const AR = () => (document.documentElement.lang || 'ar').startsWith('ar');
  const L = (ar, en) => (AR() ? ar : en);
  const DAY = 86400000;

  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  function ctx() {
    try {
      return {
        st: state, meas: (db && db.meas) || [],
        mc: typeof machineById === 'function' ? machineById(state.machineId) : null,
        iso: ISO[state.isoClass] || ISO[2],
      };
    } catch (e) { return null; }
  }

  // ---------- 1. verdict ----------
  function limits(c) {
    const base = c.mc && c.mc.baselineId ? c.meas.find((m) => m.id === c.mc.baselineId) : null;
    if (base && base.vel > 0) return { warn: base.vel * 1.6, danger: base.vel * 2.5, ref: L('مقارنةً بالمرجع السليم لهذه المعدة', 'vs this machine\'s healthy reference') };
    return { warn: c.iso[1], danger: c.iso[2], ref: L('حسب معيار ISO 10816', 'per ISO 10816') };
  }

  function verdict(c, recent) {
    const vels = recent.filter((r) => r.vel != null).map((r) => r.vel);
    if (!vels.length) return { lvl: 'idle', icon: '⏳', title: L('بانتظار أول قراءة', 'Waiting for the first reading'), sub: L('ثبّت MANTIS على المعدة وشغّلها', 'Mount MANTIS on the machine and run it') };
    const v = mean(vels.slice(-5));
    const lim = limits(c);
    const last = recent[recent.length - 1];
    const hot = last.ir != null && last.ir >= 90;
    if (v < 0.3) return { lvl: 'idle', icon: '⏸', title: L('المعدة متوقفة أو لا تهتز', 'Machine stopped or not vibrating'), sub: L('شغّل المحرك ليبدأ التقييم', 'Start the engine to begin the assessment') };
    if (v >= lim.danger || (last.ir != null && last.ir >= 110)) return { lvl: 'bad', icon: '⛔', title: L('خطر — أوقف المعدة وافحصها', 'Danger — stop and inspect'), sub: lim.ref };
    const crestNow = mean(recent.filter((r) => r.crest != null).map((r) => r.crest).slice(-5));
    if (v >= lim.warn || hot || (crestNow != null && crestNow > 5)) return { lvl: 'warn', icon: '⚠️', title: L('تحتاج انتباه قريبًا', 'Needs attention soon'), sub: lim.ref };
    return { lvl: 'ok', icon: '✅', title: L('المعدة تعمل بشكل سليم', 'Machine is running healthy'), sub: lim.ref };
  }

  // ---------- 2. inspection quality ----------
  function quality(c, recent) {
    const last = recent[recent.length - 1];
    const checks = [];
    const age = last ? Date.now() - (c.st.lastRx || last.time || 0) : Infinity;
    checks.push([age < 3000, L('الجهاز متصل والبيانات تصل لحظيًا', 'Device connected, data streaming live')]);
    const fs = last && last.fs;
    checks.push([fs == null || (fs > 850 && fs < 1050), L('حساس الاهتزاز يعمل بسرعته الصحيحة', 'Vibration sensor sampling at the right rate')]);
    checks.push([!recent.some((r) => r.clipped || r.overrun), L('لا تشبّع ولا فقد في عينات الاهتزاز', 'No clipping or lost vibration samples')]);
    const vels = recent.filter((r) => r.vel != null).map((r) => r.vel).slice(-10);
    const m = mean(vels), sd = vels.length > 2 ? Math.sqrt(mean(vels.map((x) => (x - m) * (x - m)))) : 0;
    checks.push([vels.length >= 3 && (m < 0.3 || sd / m < 0.35), L('التثبيت ثابت والقراءات مستقرة', 'Mount is firm, readings are stable')]);
    const irSeen = recent.some((r) => r.ir != null);
    checks.push([irSeen || !(last && last.ir_status), L('حساس الحرارة يقرأ بشكل موثوق', 'Temperature sensor reading reliably')]);
    const pass = checks.filter((x) => x[0]).length;
    return { checks, pct: Math.round((pass / checks.length) * 100) };
  }

  // ---------- 3. predictive maintenance ----------
  function forecast(c) {
    if (!c.mc) return { kind: 'none', text: L('اختر معدة لتفعيل التنبؤ بحالتها المستقبلية', 'Select a machine to enable condition forecasting') };
    const hist = c.meas.filter((m) => m.machineId === c.mc.id && m.vel != null).sort((a, b) => a.time - b.time);
    const lim = limits(c);
    if (hist.length < 3) {
      return { kind: 'learn', n: hist.length, text: L(`MANTIS يتعلّم هذه المعدة: ${hist.length} من 3 فحوص محفوظة. بعد 3 فحوص يبدأ التنبؤ بموعد الصيانة.`, `MANTIS is learning this machine: ${hist.length} of 3 inspections saved. Forecasting starts after 3.`) };
    }
    // least-squares trend of vibration over time
    const t0 = hist[0].time, xs = hist.map((m) => (m.time - t0) / DAY), ys = hist.map((m) => m.vel);
    const mx = mean(xs), my = mean(ys);
    const sxx = xs.reduce((a, x) => a + (x - mx) * (x - mx), 0);
    const slope = sxx > 0 ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0; // mm/s per day
    const lastV = ys[ys.length - 1];
    const first = ys[0];
    const change = first > 0 ? Math.round(((lastV - first) / first) * 100) : 0;
    if (lastV >= lim.warn) return { kind: 'now', change, text: L('الاهتزاز تجاوز حد الانتباه الآن — جدولة صيانة مطلوبة', 'Vibration is past the attention limit now — schedule maintenance') };
    if (slope <= 0.0005) return { kind: 'stable', change, text: L('الاتجاه مستقر أو يتحسن — لا يوجد تدهور ملحوظ. استمر بالفحص الدوري.', 'Trend is stable or improving — no notable degradation. Keep routine checks.') };
    const days = Math.max(1, Math.round((lim.warn - lastV) / slope));
    return { kind: 'trend', days, change, text: L(`بنفس معدل التدهور الحالي، يُتوقع بلوغ حد الانتباه خلال ~${days} يوم. يُنصح بجدولة الصيانة قبلها.`, `At the current degradation rate, the attention limit is expected in ~${days} days. Schedule maintenance before then.`) };
  }

  // ---------- 4. what the signals suggest ----------
  function findings(c, recent) {
    const out = [];
    const last = recent[recent.length - 1];
    if (!last || last.vel == null || last.vel < 0.3) return out;
    const crest = mean(recent.filter((r) => r.crest != null).map((r) => r.crest).slice(-5));
    if (crest != null && crest > 5) out.push(['🔩', L('صدمات قصيرة متكررة', 'Repeated short impacts'), L('نمط يرتبط عادةً بتآكل الرولمان أو ارتخاء قطعة. افحص المحامل والتثبيت.', 'Pattern often linked to bearing wear or a loose part. Check bearings and mounts.')]);
    const rpm = c.mc && c.mc.rpm;
    const vNow = mean(recent.filter((r) => r.vel != null).map((r) => r.vel).slice(-5));
    // only call a 1x/2x pattern a fault when the level is actually elevated
    if (rpm && last.f && vNow >= limits(c).warn * 0.75) {
      const x = last.f / (rpm / 60);
      if (Math.abs(x - 1) < 0.08) out.push(['⚖️', L('اهتزاز عند سرعة الدوران', 'Vibration at running speed'), L('يشير غالبًا إلى عدم اتزان في الأجزاء الدوّارة.', 'Usually points to rotating unbalance.')]);
      else if (Math.abs(x - 2) < 0.1) out.push(['📐', L('اهتزاز عند ضعف سرعة الدوران', 'Vibration at 2× running speed'), L('يشير غالبًا إلى عدم محاذاة بين المحرك والحِمل.', 'Usually points to shaft misalignment.')]);
    }
    if (last.ir != null && last.ir >= 90) out.push(['🔥', L('سخونة عالية على السطح', 'High surface temperature'), L('تحقق من التبريد والتزييت ومستوى الزيت.', 'Check cooling, lubrication and oil level.')]);
    if (last.snd != null && last.snd >= 90) out.push(['🔊', L('ضجيج مرتفع', 'High noise level'), L('الضجيج العالي مع الاهتزاز قد يدل على احتكاك أو تلف ميكانيكي.', 'High noise with vibration may indicate friction or mechanical damage.')]);
    if (!out.length) out.push(['🛡️', L('لا أنماط أعطال ظاهرة', 'No fault patterns detected'), L('الاهتزاز والحرارة والصوت ضمن نمط طبيعي في هذه اللحظة.', 'Vibration, temperature and sound look normal right now.')]);
    return out;
  }

  // ---------- health score 0..100 ----------
  function health(c, recent) {
    const vels = recent.filter((r) => r.vel != null).map((r) => r.vel).slice(-5);
    if (!vels.length) return null;
    const v = mean(vels), lim = limits(c), last = recent[recent.length - 1];
    if (v < 0.3) return null;
    let s = v <= lim.warn ? 100 - 30 * (v / lim.warn) : v <= lim.danger ? 70 - 40 * ((v - lim.warn) / (lim.danger - lim.warn)) : Math.max(5, 30 - 25 * ((v - lim.danger) / lim.danger));
    const crest = mean(recent.filter((r) => r.crest != null).map((r) => r.crest).slice(-5));
    if (crest != null && crest > 5) s -= 12;
    if (last.ir != null && last.ir >= 90) s -= 15;
    return Math.max(1, Math.min(100, Math.round(s)));
  }

  // ---------- smart readings: derived from the on-board sensors ----------
  function smart(c, recent) {
    const last = recent[recent.length - 1];
    if (!last) return [];
    const out = [];
    if (last.f && last.f >= 5 && last.f <= 110 && last.vel >= 0.3) out.push(['⚙️', L('سرعة دوران مقدّرة من الاهتزاز', 'Speed estimated from vibration'), Math.round(last.f * 60) + ' RPM']);
    if (last.ir != null && last.ira != null) { const d = last.ir - last.ira; out.push(['🌡️', L('حرارة الآلة فوق المحيط', 'Machine above ambient'), (d >= 0 ? '+' : '') + d.toFixed(1) + ' °C']); }
    const hist = c.mc ? c.meas.filter((m) => m.machineId === c.mc.id) : [];
    const lastInsp = hist.sort((a, b) => b.time - a.time)[0];
    if (lastInsp) { const d = Math.round((Date.now() - lastInsp.time) / DAY); out.push(['🗓️', L('آخر فحص محفوظ', 'Last saved inspection'), d === 0 ? L('اليوم', 'Today') : L('قبل ' + d + ' يوم', d + ' days ago')]); }
    if (last.tilt != null) out.push(['📏', L('زاوية تثبيت الجهاز', 'Mount angle'), Math.round(last.tilt) + '°' + (last.tilt > 20 ? L(' — مائل', ' — tilted') : L(' — مستوٍ', ' — level'))]);
    if (last.mag != null) out.push(['🧲', L('التثبيت المغناطيسي', 'Magnetic mount'), last.mag > 300 ? L('مثبّت على معدن', 'On steel') : Math.round(last.mag) + ' µT']);
    if (last.ir_settling) out.push(['⏳', L('حساس الحرارة', 'Thermal sensor'), L('يستقر… القراءة معلّقة', 'Settling… reading held')]);
    // light baseline is taken per connection, so demo values never leak into a real session
    if (c.st.luxSrc !== c.st.source) { c.st.luxSrc = c.st.source; c.st.luxBase = null; }
    if (last.lux != null && c.st.luxBase == null) c.st.luxBase = last.lux;
    if (last.lux != null && c.st.luxBase != null && last.lux > c.st.luxBase * 4 + 50) out.push(['🔓', L('حماية الجهاز', 'Enclosure'), L('ضوء داخل العلبة — الغطاء مفتوح؟', 'Light inside — lid open?')]);
    if (last.rh != null) out.push(['💧', L('رطوبة بيئة التشغيل', 'Operating humidity'), Math.round(last.rh) + '%' + (last.rh > 70 ? L(' — خطر تآكل', ' — corrosion risk') : '')]);
    return out;
  }

  // ---------- render ----------
  let box;
  function render() {
    const c = ctx();
    const dash = document.getElementById('liveDash');
    if (!c || !dash || dash.hidden) return;
    if (!box || !box.isConnected) {
      box = el('section', 'mx-insight');
      // First thing on the live screen: answers before numbers.
      const first = document.getElementById('firstReadingCard');
      first ? first.after(box) : dash.prepend(box);
    }
    const recent = (c.st.readings || []).filter((r) => !r.backfill).slice(-30);
    const v = verdict(c, recent), q = quality(c, recent), f = forecast(c), fx = findings(c, recent);
    const qLvl = q.pct >= 80 ? 'ok' : q.pct >= 60 ? 'warn' : 'bad';
    const hs = health(c, recent), sm = smart(c, recent);
    box.innerHTML = `
      <div class="mx-verdict mx-${v.lvl}">
        <div class="mx-v-icon">${v.icon}</div>
        <div class="mx-v-text"><span class="mx-kicker">${L('الحكم الآن', 'Verdict now')}</span><h2>${esc(v.title)}</h2><p>${esc(v.sub)}</p></div>
        ${hs == null ? '' : `<div class="mx-ring" style="--p:${hs}"><b>${hs}</b><small>${L('مؤشر الصحة', 'Health score')}</small></div>`}
      </div>
      ${sm.length ? `<div class="mx-smart">${sm.map(([ic, k, val]) => `<div><span>${ic}</span><small>${esc(k)}</small><b>${esc(val)}</b></div>`).join('')}</div>` : ''}
      <div class="mx-grid">
        <article class="mx-card">
          <header><span class="mx-kicker">${L('الصيانة التنبؤية', 'Predictive maintenance')}</span><b class="mx-badge mx-${f.kind === 'now' ? 'bad' : f.kind === 'trend' ? 'warn' : 'ok'}">${f.kind === 'trend' ? '~' + f.days + L(' يوم', ' days') : f.kind === 'now' ? L('الآن', 'Now') : f.kind === 'learn' ? f.n + '/3' : f.kind === 'stable' ? L('مستقر', 'Stable') : '—'}</b></header>
          <p class="mx-big">${esc(f.text)}</p>
          ${f.change != null && f.kind !== 'learn' && f.kind !== 'none' ? `<p class="mx-note">${L('تغيّر الاهتزاز منذ أول فحص:', 'Vibration change since first inspection:')} <b>${f.change > 0 ? '+' : ''}${f.change}%</b></p>` : ''}
        </article>
        <article class="mx-card">
          <header><span class="mx-kicker">${L('هل الفحص موثوق؟', 'Is this inspection reliable?')}</span><b class="mx-badge mx-${qLvl}">${q.pct}%</b></header>
          <ul class="mx-checks">${q.checks.map(([ok, txt]) => `<li class="${ok ? 'ok' : 'no'}"><i>${ok ? '✓' : '✕'}</i>${esc(txt)}</li>`).join('')}</ul>
        </article>
        <article class="mx-card mx-wide">
          <header><span class="mx-kicker">${L('ماذا تقول الإشارات؟', 'What the signals say')}</span></header>
          <div class="mx-finds">${fx.map(([ic, t, d]) => `<div class="mx-find"><span>${ic}</span><div><b>${esc(t)}</b><p>${esc(d)}</p></div></div>`).join('')}</div>
        </article>
      </div>`;
  }
  // shared with features.js (report, guided inspection, voice alerts)
  window.MXInsight = { ctx, limits, verdict, quality, forecast, findings, health, smart, mean,
    recent: (c) => (c.st.readings || []).filter((r) => !r.backfill).slice(-30) };
  setInterval(render, 1000);
  document.addEventListener('visibilitychange', render);
})();
