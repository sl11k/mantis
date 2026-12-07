/* MANTIS features: inspection report (print / save as PDF), guided smart
   inspection, and spoken alerts. Built on window.MXInsight, so the report,
   the wizard and the voice all agree with the on-screen verdict.
   Works the same with the real device and the demo simulator. */
(function () {
  'use strict';
  const AR = () => (document.documentElement.lang || 'ar').startsWith('ar');
  const L = (ar, en) => (AR() ? ar : en);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const X = () => window.MXInsight;
  const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '—' : Number(v).toFixed(d));

  function snapshot() {
    const I = X(); if (!I) return null;
    const c = I.ctx(); if (!c) return null;
    const recent = I.recent(c);
    return { c, recent, last: recent[recent.length - 1] || null, v: I.verdict(c, recent), q: I.quality(c, recent),
      f: I.forecast(c), fx: I.findings(c, recent), hs: I.health(c, recent), sm: I.smart(c, recent) };
  }

  // =====================================================================
  // 1. Inspection report — a print-ready page; the browser saves it as PDF
  // =====================================================================
  function openReport(extra) {
    const s = snapshot();
    if (!s) return;
    const { c, last, v, q, f, fx, hs, sm } = s;
    const mc = c.mc;
    const now = new Date();
    const color = { ok: '#00a65a', warn: '#c98a00', bad: '#d6334f', idle: '#0094b8' }[v.lvl];
    const recs = [];
    if (v.lvl === 'bad') recs.push(L('إيقاف المعدة وفحصها ميدانيًا قبل إعادة التشغيل.', 'Stop the machine and inspect it before restarting.'));
    if (v.lvl === 'warn') recs.push(L('جدولة صيانة وقائية قريبة ومتابعة الاهتزاز يوميًا.', 'Schedule preventive maintenance soon and monitor vibration daily.'));
    for (const [, t, d] of fx) if (!/لا أنماط|No fault/.test(t)) recs.push(t + ': ' + d);
    if (f.kind === 'trend') recs.push(L(`جدولة الصيانة خلال ${f.days} يوم كحد أقصى.`, `Schedule maintenance within ${f.days} days at most.`));
    if (f.kind === 'learn' || f.kind === 'none') recs.push(L('سجّل فحوصًا دورية لهذه المعدة لتفعيل التنبؤ بموعد الصيانة.', 'Save periodic inspections to enable maintenance forecasting.'));
    if (!recs.length) recs.push(L('لا إجراء مطلوب الآن. يُنصح بإعادة الفحص بعد 30 يومًا.', 'No action needed now. Re-inspect in 30 days.'));
    const src = c.st.source === 'demo' ? L('محاكاة (عرض تجريبي)', 'Simulation (demo)') : c.st.source === 'usb' ? 'USB' : c.st.source === 'ble' ? 'Bluetooth LE' : L('غير متصل', 'Offline');
    const hist = mc ? c.meas.filter((m) => m.machineId === mc.id).sort((a, b) => b.time - a.time).slice(0, 6) : [];
    const id = 'MX-' + now.toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    const rows = [
      [L('سرعة الاهتزاز (RMS)', 'Vibration velocity (RMS)'), fmt(last && last.vel, 2) + ' mm/s'],
      [L('التسارع (RMS)', 'Acceleration (RMS)'), fmt(last && last.arms, 1) + ' mg'],
      [L('التردد الغالب', 'Dominant frequency'), fmt(last && last.f, 1) + ' Hz'],
      [L('حرارة السطح', 'Surface temperature'), fmt(last && last.ir, 1) + ' °C'],
      [L('مستوى الصوت', 'Sound level'), fmt(last && last.snd, 0) + ' dB(A)'],
      [L('حرارة / رطوبة الجهاز', 'Device temp / humidity'), fmt(last && last.t, 1) + ' °C / ' + fmt(last && last.rh, 0) + '%'],
    ];
    const html = `<!DOCTYPE html><html lang="${AR() ? 'ar' : 'en'}" dir="${AR() ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<title>${L('تقرير فحص MANTIS', 'MANTIS inspection report')} — ${esc(mc ? mc.name : '')}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&family=JetBrains+Mono:wght@500;700&display=swap">
<style>
 @page { size:A4; margin:14mm; }
 * { box-sizing:border-box; } body { font-family:"IBM Plex Sans Arabic",system-ui,sans-serif; color:#0b1a1c; margin:0; font-size:12.5px; line-height:1.7; }
 .mono { font-family:"JetBrains Mono",monospace; }
 header { display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #0b1a1c; padding-bottom:12px; }
 .logo { display:flex; align-items:center; gap:10px; } .logo b { font-family:"JetBrains Mono",monospace; font-size:22px; letter-spacing:.25em; }
 .logo i { width:34px; height:34px; border-radius:9px; background:#0b1a1c; display:grid; place-items:center; color:#3dfc9c; font-style:normal; font-weight:700; }
 .meta { text-align:end; color:#45585a; font-size:11px; }
 h1 { font-size:20px; margin:16px 0 4px; } h2 { font-size:14px; margin:18px 0 8px; border-inline-start:4px solid #3dfc9c; padding-inline-start:8px; }
 .verdict { display:flex; align-items:center; gap:18px; border:2px solid ${color}; border-radius:14px; padding:14px 18px; margin-top:10px; }
 .verdict .t { font-size:19px; font-weight:700; color:${color}; } .ring { width:74px; height:74px; border-radius:50%; border:6px solid ${color}; display:grid; place-content:center; text-align:center; flex:none; }
 .ring b { font-size:22px; font-family:"JetBrains Mono",monospace; color:${color}; line-height:1; } .ring small { font-size:8px; color:#45585a; }
 .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
 .box { border:1px solid #d6e2df; border-radius:10px; padding:10px 12px; }
 table { width:100%; border-collapse:collapse; } td, th { padding:6px 8px; border-bottom:1px solid #e3ebe9; text-align:start; } th { background:#eef3f1; font-size:11px; }
 td.v { font-family:"JetBrains Mono",monospace; text-align:end; }
 ul { margin:4px 0; padding-inline-start:18px; } li { margin:3px 0; }
 .ok { color:#00a65a; } .no { color:#d6334f; }
 footer { margin-top:20px; border-top:1px solid #d6e2df; padding-top:8px; color:#6c7f80; font-size:10px; display:flex; justify-content:space-between; }
 .sign { display:flex; gap:30px; margin-top:22px; } .sign div { flex:1; border-top:1px solid #0b1a1c; padding-top:4px; color:#45585a; font-size:11px; }
 .toolbar { position:fixed; top:10px; inset-inline-end:10px; display:flex; gap:8px; } .toolbar button { font:inherit; padding:8px 16px; border-radius:10px; border:0; background:#0b1a1c; color:#3dfc9c; cursor:pointer; font-weight:700; }
 @media print { .toolbar { display:none; } }
</style></head><body>
<div class="toolbar"><button onclick="print()">${L('حفظ PDF / طباعة', 'Save PDF / Print')}</button></div>
<header><div class="logo"><i>M</i><div><b>MANTIS</b><div style="font-size:10px;color:#45585a">${L('نظام الفحص الفني متعدد الحساسات', 'Multimodal technical inspection system')}</div></div></div>
<div class="meta"><div>${L('رقم التقرير', 'Report no.')}: <span class="mono">${id}</span></div><div>${now.toLocaleString(AR() ? 'ar-SA' : 'en-GB')}</div><div>${L('مصدر البيانات', 'Data source')}: ${esc(src)}</div></div></header>
<h1>${L('تقرير فحص حالة معدة', 'Equipment condition report')}</h1>
<div class="grid"><div class="box"><b>${esc(mc ? mc.name : L('معدة غير محددة', 'No machine selected'))}</b><br>${esc(mc ? (mc.location || '') : '')} ${mc && mc.makeModel ? ' · ' + esc(mc.makeModel) : ''}</div>
<div class="box">${L('نقطة القياس', 'Measuring point')}: ${esc(mc ? mc.point || '—' : '—')}<br>${L('ظروف التشغيل', 'Operating load')}: ${esc(mc ? mc.load || '—' : '—')}${mc && mc.rpm ? ' · ' + mc.rpm + ' RPM' : ''}</div></div>
<div class="verdict">${hs == null ? '' : `<div class="ring"><b>${hs}</b><small>${L('مؤشر الصحة', 'Health')}</small></div>`}<div><div class="t">${esc(v.title)}</div><div>${esc(v.sub)}</div></div></div>
${extra ? `<h2>${L('نتيجة الفحص الذكي', 'Smart inspection result')}</h2><div class="box">${extra}</div>` : ''}
<h2>${L('الصيانة التنبؤية', 'Predictive maintenance')}</h2><div class="box">${esc(f.text)}${f.change != null && f.kind !== 'learn' && f.kind !== 'none' ? `<br>${L('تغيّر الاهتزاز منذ أول فحص', 'Vibration change since first inspection')}: <b class="mono">${f.change > 0 ? '+' : ''}${f.change}%</b>` : ''}</div>
<h2>${L('التشخيص والتوصيات', 'Findings & recommendations')}</h2>
<div class="grid"><div class="box"><b>${L('ما تقوله الإشارات', 'What the signals say')}</b><ul>${fx.map(([ic, t, d]) => `<li>${ic} <b>${esc(t)}</b> — ${esc(d)}</li>`).join('')}</ul></div>
<div class="box"><b>${L('الإجراءات الموصى بها', 'Recommended actions')}</b><ul>${recs.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div></div>
<h2>${L('القياسات', 'Measurements')}</h2>
<div class="grid"><table><tr><th>${L('القياس', 'Measure')}</th><th style="text-align:end">${L('القيمة', 'Value')}</th></tr>${rows.map(([k, val]) => `<tr><td>${k}</td><td class="v">${val}</td></tr>`).join('')}</table>
<table><tr><th>${L('مؤشرات ذكية', 'Derived indicators')}</th><th style="text-align:end"></th></tr>${sm.map(([, k, val]) => `<tr><td>${esc(k)}</td><td class="v">${esc(val)}</td></tr>`).join('')}</table></div>
<h2>${L('موثوقية الفحص', 'Inspection reliability')} — <span class="mono">${q.pct}%</span></h2>
<div class="box"><ul style="list-style:none;padding:0;columns:2">${q.checks.map(([ok, t]) => `<li class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '✕'} <span style="color:#0b1a1c">${esc(t)}</span></li>`).join('')}</ul></div>
${hist.length ? `<h2>${L('سجل الفحوص السابقة', 'Inspection history')}</h2><table><tr><th>${L('التاريخ', 'Date')}</th><th>${L('الاهتزاز', 'Vibration')}</th><th>${L('الحرارة', 'Temp')}</th><th>${L('ملاحظة', 'Note')}</th></tr>${hist.map((m) => `<tr><td>${new Date(m.time).toLocaleDateString(AR() ? 'ar-SA' : 'en-GB')}</td><td class="v">${fmt(m.vel, 2)} mm/s</td><td class="v">${fmt(m.ir, 1)} °C</td><td>${esc(m.note || '')}</td></tr>`).join('')}</table>` : ''}
<div class="sign"><div>${L('الفني المسؤول', 'Technician')}</div><div>${L('التوقيع', 'Signature')}</div><div>${L('التاريخ', 'Date')}</div></div>
<footer><span>MANTIS · ${L('فحص فني غير تدخلي', 'Non-invasive technical inspection')}</span><span>${L('التقييم مساعد للقرار ولا يغني عن الفحص الميداني', 'Decision support; does not replace field inspection')}</span></footer>
</body></html>`;
    // In-page viewer (no pop-up blockers, works on phones); printing the
    // frame gives a clean A4 page that the browser can save as PDF.
    let ov = document.getElementById('mxReport');
    if (ov) ov.remove();
    ov = document.createElement('div');
    ov.id = 'mxReport'; ov.className = 'mx-report';
    ov.innerHTML = `<div class="mx-rbar"><b>📄 ${L('تقرير الفحص', 'Inspection report')}</b><span></span>
      <button class="btn primary" data-r="print">${L('حفظ PDF / طباعة', 'Save PDF / Print')}</button><button class="btn" data-r="close">✕</button></div>
      <iframe title="report"></iframe>`;
    document.body.append(ov);
    const fr = ov.querySelector('iframe');
    fr.srcdoc = html.replace('<div class="toolbar">', '<div class="toolbar" style="display:none">');
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      if (b.dataset.r === 'close') ov.remove();
      if (b.dataset.r === 'print') { fr.contentWindow.focus(); fr.contentWindow.print(); }
    });
  }

  // =====================================================================
  // 2. Guided smart inspection
  // =====================================================================
  const MEASURE_S = 15;
  let wiz = null;
  function wizardDialog() {
    let d = document.getElementById('mxWizard');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'mxWizard'; d.className = 'mx-wiz';
    document.body.append(d);
    d.addEventListener('close', () => { if (wiz) { clearInterval(wiz.timer); wiz = null; } });
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-w]'); if (!b) return;
      const a = b.dataset.w;
      if (a === 'close') d.close();
      if (a === 'report') openReport(wiz && wiz.resultHtml);
      if (a === 'again') startWizard();
      if (a === 'skip' && wiz) { wiz.skip = true; }
    });
    return d;
  }

  function stepsHtml(cur) {
    const S = [L('الاتصال', 'Connect'), L('التثبيت', 'Mount'), L('التشغيل', 'Run'), L('القياس', 'Measure'), L('النتيجة', 'Result')];
    return `<ol class="mx-wsteps">${S.map((s, i) => `<li class="${i < cur ? 'done' : i === cur ? 'cur' : ''}"><i>${i < cur ? '✓' : i + 1}</i><span>${s}</span></li>`).join('')}</ol>`;
  }

  function startWizard() {
    const d = wizardDialog();
    if (wiz) clearInterval(wiz.timer);
    wiz = { step: 0, t0: 0, samples: [], skip: false, resultHtml: '' };
    if (!d.open) d.showModal();
    wiz.timer = setInterval(tickWizard, 500);
    tickWizard();
  }

  function tickWizard() {
    const d = document.getElementById('mxWizard');
    if (!wiz || !d) return;
    const s = snapshot();
    const st = s && s.c.st;
    const last = s && s.last;
    const fresh = st && last && Date.now() - (st.lastRx || 0) < 3500;
    let body = '', icon = '', title = '', foot = `<button class="btn" data-w="close">${L('إلغاء', 'Cancel')}</button>`;

    if (wiz.step === 0) {
      icon = '📡'; title = L('وصّل جهاز MANTIS', 'Connect MANTIS');
      body = L('اضغط «اتصال» في الأعلى (USB أو بلوتوث)، أو شغّل البث التجريبي من مختبر العرض.', 'Press Connect at the top (USB or Bluetooth), or start the live simulation from the demo lab.');
      if (fresh) wiz.step = 1;
    }
    if (wiz.step === 1) {
      icon = '🧲'; title = L('ثبّت الجهاز على المعدة', 'Mount the device on the machine');
      const checks = [];
      if (last && last.mag != null) checks.push([last.mag > 300, L('الجهاز ملتصق على سطح معدني', 'Device is on a steel surface')]);
      if (last && last.tilt != null) checks.push([last.tilt < 25, L('الجهاز مستوٍ (زاوية ' + Math.round(last.tilt) + '°)', 'Device is level (' + Math.round(last.tilt) + '°)')]);
      checks.push([fresh, L('البيانات تصل لحظيًا', 'Data is streaming')]);
      body = L('ألصق MANTIS بالمغناطيس على جسم المحرك قرب المحمل، بشكل مستوٍ وثابت.', 'Stick MANTIS on the engine body near the bearing, level and firm.') +
        `<ul class="mx-checks" style="margin-top:12px">${checks.map(([ok, t]) => `<li class="${ok ? 'ok' : 'no'}"><i>${ok ? '✓' : '…'}</i>${esc(t)}</li>`).join('')}</ul>`;
      foot += `<button class="btn" data-w="skip">${L('متابعة', 'Continue')}</button>`;
      if (checks.every((x) => x[0])) { wiz.okSince = wiz.okSince || Date.now(); if (Date.now() - wiz.okSince > 2000) wiz.step = 2; } else wiz.okSince = 0;
      if (wiz.skip) { wiz.skip = false; wiz.step = 2; }
    }
    if (wiz.step === 2) {
      icon = '⚙️'; title = L('شغّل المعدة', 'Start the machine');
      const running = last && last.vel != null && last.vel >= 0.3;
      body = L('شغّل المحرك على سرعة وحمل ثابتين. سيكتشف MANTIS التشغيل من الاهتزاز تلقائيًا.', 'Run the engine at steady speed and load. MANTIS detects running from vibration automatically.') +
        `<div class="mx-wbig ${running ? 'ok' : ''}">${running ? L('✓ تم اكتشاف التشغيل', '✓ Running detected') : L('بانتظار اهتزاز التشغيل…', 'Waiting for running vibration…')}</div>`;
      foot += `<button class="btn" data-w="skip">${L('القياس الآن', 'Measure now')}</button>`;
      if (running) { wiz.runSince = wiz.runSince || Date.now(); if (Date.now() - wiz.runSince > 2000) { wiz.step = 3; wiz.t0 = Date.now(); } } else wiz.runSince = 0;
      if (wiz.skip) { wiz.skip = false; wiz.step = 3; wiz.t0 = Date.now(); }
    }
    if (wiz.step === 3) {
      icon = '📈'; title = L('جاري القياس…', 'Measuring…');
      if (last && (!wiz.lastSeq || last.seq !== wiz.lastSeq)) { wiz.lastSeq = last.seq; if (last.vel != null) wiz.samples.push(last); }
      const el = (Date.now() - wiz.t0) / 1000, pct = Math.min(100, Math.round((el / MEASURE_S) * 100));
      body = L('لا تحرّك الجهاز. نسجّل الاهتزاز والحرارة والصوت.', 'Do not move the device. Recording vibration, temperature and sound.') +
        `<div class="mx-wprog"><div style="width:${pct}%"></div></div><div class="mx-wbig">${Math.max(0, Math.ceil(MEASURE_S - el))} ${L('ث', 's')}</div>`;
      if (el >= MEASURE_S) wiz.step = 4;
    }
    if (wiz.step === 4) {
      if (!wiz.final) {
        const I = X(), sm = wiz.samples, m = (k) => I.mean(sm.map((r) => r[k]).filter((x) => x != null));
        const vel = m('vel'), vmax = Math.max(...sm.map((r) => r.vel || 0)), ir = m('ir'), snd = m('snd');
        const cv = sm.length > 2 && vel ? Math.sqrt(I.mean(sm.map((r) => (r.vel - vel) ** 2))) / vel : 0;
        wiz.final = { vel, vmax, ir, snd, cv, n: sm.length, v: s.v, hs: s.hs, f: s.f, fx: s.fx };
        wiz.resultHtml = `${L('مدة القياس', 'Duration')}: ${MEASURE_S} ${L('ث', 's')} · ${L('عدد القراءات', 'Readings')}: ${sm.length}<br>` +
          `${L('متوسط الاهتزاز', 'Mean vibration')}: <b>${fmt(vel, 2)} mm/s</b> · ${L('الأقصى', 'Max')}: ${fmt(vmax, 2)} · ${L('الثبات', 'Stability')}: ${cv < 0.2 ? L('ممتاز', 'Excellent') : cv < 0.35 ? L('جيد', 'Good') : L('متذبذب', 'Unsteady')}<br>` +
          `${L('حرارة السطح', 'Surface temperature')}: ${fmt(ir, 1)} °C · ${L('الصوت', 'Sound')}: ${fmt(snd, 0)} dB(A)`;
        speak(L('اكتمل الفحص. ', 'Inspection complete. ') + s.v.title, true);
      }
      const r = wiz.final;
      icon = { ok: '✅', warn: '⚠️', bad: '⛔', idle: '⏸' }[r.v.lvl]; title = r.v.title;
      body = `<div class="mx-wres">${r.hs == null ? '' : `<div class="mx-ring mx-${r.v.lvl}" style="--p:${r.hs}"><b>${r.hs}</b><small>${L('مؤشر الصحة', 'Health')}</small></div>`}<div>${wiz.resultHtml}</div></div>
        <p style="margin:12px 0 0"><b>${L('الصيانة التنبؤية', 'Predictive maintenance')}:</b> ${esc(r.f.text)}</p>
        <ul class="mx-wfx">${r.fx.map(([ic, t, dd]) => `<li>${ic} <b>${esc(t)}</b> — ${esc(dd)}</li>`).join('')}</ul>`;
      foot = `<button class="btn" data-w="again">${L('فحص جديد', 'New inspection')}</button><button class="btn primary" data-w="report">📄 ${L('تقرير PDF', 'PDF report')}</button>`;
      clearInterval(wiz.timer);
    }
    d.innerHTML = `<div class="mx-whead"><span class="mx-kicker">${L('الفحص الذكي', 'Smart inspection')}</span><button class="btn icon" data-w="close" aria-label="close">✕</button></div>
      ${stepsHtml(wiz.step)}<div class="mx-wbody"><div class="mx-wicon">${icon}</div><h2>${esc(title)}</h2><div>${body}</div></div><div class="mx-wfoot">${foot}</div>`;
  }

  // =====================================================================
  // 3. Spoken alerts (Web Speech API)
  // =====================================================================
  let voiceOn = localStorage.getItem('mantis.voice') === '1';
  let lastLvl = null, lastSpoke = 0;
  function speak(text, force) {
    if ((!voiceOn && !force) || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = AR() ? 'ar-SA' : 'en-US';
    const vs = speechSynthesis.getVoices();
    const v = vs.find((x) => x.lang && x.lang.toLowerCase().startsWith(AR() ? 'ar' : 'en'));
    if (v) u.voice = v;
    u.rate = 1; speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  function voiceTick() {
    const s = snapshot();
    if (!s || !s.last) return;
    const lvl = s.v.lvl, name = s.c.mc ? s.c.mc.name : L('المعدة', 'the machine');
    if (lvl === lastLvl) {
      if (voiceOn && lvl === 'bad' && Date.now() - lastSpoke > 20000) { lastSpoke = Date.now(); speak(L(`تحذير مستمر: خطر في ${name}`, `Ongoing danger on ${name}`)); }
      return;
    }
    const prev = lastLvl; lastLvl = lvl;
    if (prev == null || !voiceOn) return;
    lastSpoke = Date.now();
    if (lvl === 'bad') speak(L(`خطر! ${name}: ${s.v.title}`, `Danger! ${name}: ${s.v.title}`));
    else if (lvl === 'warn') {
      const fx = s.fx[0] ? s.fx[0][1] : '';
      speak(L(`تنبيه: ${name} تحتاج انتباه. ${fx}`, `Attention: ${name} needs attention. ${fx}`));
    } else if (lvl === 'ok' && (prev === 'warn' || prev === 'bad')) speak(L(`${name} عادت للوضع السليم`, `${name} is back to healthy`));
  }
  setInterval(voiceTick, 1000);
  if ('speechSynthesis' in window) speechSynthesis.getVoices();

  // =====================================================================
  // toolbar above the insight panel
  // =====================================================================
  function toolbar() {
    const ins = document.querySelector('.mx-insight');
    if (!ins) return;
    let bar = document.getElementById('mxTools');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'mxTools'; bar.className = 'mx-tools';
      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[data-t]'); if (!b) return;
        if (b.dataset.t === 'wizard') startWizard();
        if (b.dataset.t === 'report') openReport();
        if (b.dataset.t === 'voice') {
          voiceOn = !voiceOn; localStorage.setItem('mantis.voice', voiceOn ? '1' : '0');
          if (voiceOn) speak(L('تم تفعيل التنبيه الصوتي', 'Voice alerts on'), true);
          bar.dataset.sig = '';
        }
      });
    }
    if (bar.nextElementSibling !== ins) ins.before(bar);
    const sig = [voiceOn, AR()].join('|');
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    bar.innerHTML = `<button class="btn primary" data-t="wizard">🧭 ${L('ابدأ فحصًا ذكيًا', 'Start smart inspection')}</button>
      <button class="btn" data-t="report">📄 ${L('تقرير PDF', 'PDF report')}</button>
      <button class="btn ${voiceOn ? 'on' : ''}" data-t="voice" aria-pressed="${voiceOn}">${voiceOn ? '🔊' : '🔈'} ${voiceOn ? L('التنبيه الصوتي: مفعّل', 'Voice alerts: on') : L('تفعيل التنبيه الصوتي', 'Enable voice alerts')}</button>`;
  }
  setInterval(toolbar, 800);

  window.MXFeatures = { openReport, startWizard, speak };
})();
