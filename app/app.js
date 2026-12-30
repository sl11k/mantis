/* MANTIS app. One question, one answer: is my machine fine? */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s), view = $('#view'), sheet = $('#sheet');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const I = {
    back: svg('<path d="M9 5l7 7-7 7"/>'), ok: svg('<path d="M4 13l5 5L20 6"/>'),
    eye: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    fix: svg('<path d="M15 6a4.5 4.5 0 0 1 5.6-1.400l-3 3 .8 2 2 .8 3-3A4.500 4.500 0 0 1 17 13L8 22l-4-4 9-9a4.500 4.500 0 0 1 2-3z" transform="translate(-1.500 -1)"/>'),
    one: svg('<path d="M6 21V4l12 4.500L6 13"/>'),
    power: svg('<path d="M12 3v9M6.500 6.500a8 8 0 1 0 11 0"/>'),
    magnet: svg('<path d="M5 4v8a7 7 0 0 0 14 0V4h-4.500v8a2.500 2.500 0 0 1-5 0V4zM5 8.500h4.500M14.500 8.500H19"/>'),
    hand: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>'),
  };
  const KINDS = {
    motor: ['ماتور كهرباء', svg('<rect x="4" y="7" width="13" height="10" rx="2"/><path d="M17 12h5M8 7v10M12.500 7v10M6 17v3M15 17v3"/>')],
    pump: ['مضخة', svg('<circle cx="11" cy="13" r="6.500"/><path d="M11 6.500h9v4h-3.500M2 13h2.500M7 19l-1.500 2.500M15 19l1.500 2.500"/><circle cx="11" cy="13" r="1.500"/>')],
    fan: ['مروحة أو مكيف', svg('<circle cx="12" cy="12" r="2"/><path d="M12 10c-3-6 3-9 4-6s-2 5-4 6zM14 12c6-3 9 3 6 4s-5-2-6-4zM12 14c3 6-3 9-4 6s2-5 4-6zM10 12c-6 3-9-3-6-4s5 2 6 4z"/>')],
    engine: ['محرك سيارة أو معدة', svg('<path d="M7 9V6h7v3h2l2 2.500h3v7h-3L16 20H8l-3-3H3v-6h2l2-2zM10.500 6V4M8.500 4h4"/>')],
    gen: ['مولد كهرباء', svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M12.500 8.500L10 12.500h4l-2.500 3.500M6 18v2.500M18 18v2.500"/>')],
    other: ['شيء ثاني', svg('<circle cx="12" cy="12" r="3.500"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>')],
  };
  const SIZED = ['motor', 'pump', 'fan'];       // stationary electric machines: fixed limits apply
  const SIZES = { s: 'صغيرة', m: 'متوسطة', l: 'كبيرة' };
  const WORD = ['سليمة', 'راقبها', 'تحتاج فني'], SIGN = [I.ok, I.eye, I.fix];
  const tag = (l) => `<span class="tag ${num(l) ? 'l' + l : ''}">${num(l) ? WORD[l] : 'بدون حكم'}</span>`;

  // ------------------------------------------------------------- storage ---
  const KEY = 'mantis-simple';
  let real = [], demo = null;
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.machines)) real = d.machines; } catch (e) { /* first run */ }
  const list = () => demo || real, find = (id) => list().find((m) => m.id === id);
  const last = (m) => m.checks[m.checks.length - 1];
  function save() {
    if (demo) return;
    try { localStorage.setItem(KEY, JSON.stringify({ machines: real })); }
    catch (e) { toast('ما قدرنا نحفظ. مساحة المتصفح ممتلئة أو الحفظ مقفل'); }
  }

  function demoData() {
    const mk = (id, name, kind, size, place, rows) => {
      const m = { id, name, kind, size, place, ref: null, checks: [] };
      rows.forEach(([vel, ir, snd], i) => {
        const c = { id: id + i, t: Date.now() - (rows.length - 1 - i) * 6048e5 - 72e5, vel, ir, snd };
        c.level = i ? Core.assess(c, m).level : 0;
        if (!i) m.ref = { ...c };
        m.checks.push(c);
      });
      return m;
    };
    return [
      mk('d1', 'مضخة الخزان', 'pump', 's', 'جنب الماتور', [[0.9, 41, 66], [1.0, 42, 66], [0.95, 41, 67], [1.0, 42, 66]]),
      mk('d2', 'مولد الاستراحة', 'gen', null, 'على القاعدة', [[3.1, 58, 80], [3.2, 59, 80], [3.6, 62, 81], [4.1, 65, 82]]),
      mk('d3', 'مروحة الشفط', 'fan', 'm', 'على جسم المروحة', [[1.6, 39, 70], [2.1, 41, 71], [3.4, 47, 74], [4.9, 55, 78]]),
    ];
  }

  // ---------------------------------------------------------------- words ---
  function ago(t) {
    const m = Math.round((Date.now() - t) / 6e4), f = new Intl.RelativeTimeFormat('ar-u-nu-latn', { numeric: 'auto' });
    return m < 1 ? 'الآن' : m < 60 ? f.format(-m, 'minute') : m < 1440 ? f.format(-Math.round(m / 60), 'hour') : f.format(-Math.round(m / 1440), 'day');
  }
  const date = (t) => new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(t);
  const WHY = {
    limit: (w) => w.level > 1 ? 'الاهتزاز قوي على آلة بهذا الحجم' : 'الاهتزاز أعلى من المريح لآلة بهذا الحجم',
    vib: (w) => w.pct >= 100 ? 'الاهتزاز أكثر من ضعف وضعها السليم' : `الاهتزاز أعلى من وضعها السليم بـ ${w.pct}%`,
    ir: (w) => `أسخن من وضعها السليم بـ ${w.d}°`,
    snd: () => 'صوتها أعلى من وضعها السليم بشكل واضح',
  };
  const heat = (v) => v >= 60 ? 'ساخنة، لا تلمسها' : v >= 40 ? 'دافئة' : 'عادية';
  const noise = (v) => v >= 85 ? 'عالي، البس واقي أذن' : v >= 70 ? 'مزعج' : v >= 50 ? 'عادي' : 'هادئ';
  const shake = (v) => v < 0.3 ? 'شبه ساكنة' : v < 1.8 ? 'خفيف' : v < 4.5 ? 'واضح' : 'قوي';
  const ERR = {
    stopped: ['الآلة شكلها طافية', 'ما حسّينا باهتزاز. شغّل الآلة وتأكد إن الجهاز لاصق عليها.'],
    unsteady: ['القراءة ما ثبتت', 'ثبّت الجهاز زين على سطح معدني، وخلّ سرعة الآلة ثابتة.'],
    clipped: ['الاهتزاز فوق قدرة الجهاز', 'جرّب مكان ثاني على الآلة يكون أثبت. وإذا كانت تهتز بقوة غير معتادة، أوقفها.'],
  };

  // ---------------------------------------------------------------- pages ---
  const connText = () => Link.demo ? 'تجربة' : { off: 'غير متصل', connecting: 'جاري الاتصال', retry: 'نرجع الاتصال', live: 'متصل' }[Link.state];
  const pill = () => `<button class="pill ${Link.state}" data-do="device"><i></i>${connText()}</button>`;
  const backBtn = (to) => `<a class="back" href="${to}" aria-label="رجوع">${I.back}</a>`;
  const STEPS = `<ol class="steps">
    <li><span class="ic">${I.power}</span><span><b>شغّل الآلة</b><span class="dim">على سرعتها المعتادة</span></span></li>
    <li><span class="ic">${I.magnet}</span><span><b>ثبّت الجهاز عليها</b><span class="dim">المغناطيس يمسك بالمعدن</span></span></li>
    <li><span class="ic">${I.hand}</span><span><b>انتظر ربع دقيقة</b><span class="dim">ويطلع لك الجواب</span></span></li></ol>`;

  function home() {
    const ms = [...list()].sort((a, b) => ((last(b) || {}).level || 0) - ((last(a) || {}).level || 0));
    const bad = ms.filter((m) => last(m) && last(m).level > 0).length, live = Link.state === 'live';
    const title = !live ? 'وصّل جهازك وابدأ' : !ms.length ? 'الجهاز جاهز' : bad === 0 ? 'جاهز للفحص' : bad === 1 ? 'آلة وحدة تبي انتباهك' : bad === 2 ? 'آلتين تبي انتباهك' : `${bad} آلات تبي انتباهك`;
    const text = live ? 'اضغط افحص، ثبّت الجهاز، وانتظر النتيجة.' : 'شغّل جهاز MANTIS وخلّه قريب من جوالك.';
    view.innerHTML = `<section class="hero"><div class="top"><span class="brand">MANTIS</span>${pill()}</div>
      <img src="device.png" alt="جهاز MANTIS" width="620" height="534"><h1>${title}</h1><p>${text}</p>
      ${live ? '' : '<button class="btn" data-do="connect">اتصل بالجهاز</button>'}</section>
      <section class="pad">${ms.length ? `<div class="head"><h2>آلاتي</h2><button class="link" data-do="add">أضف آلة</button></div>
        ${ms.map((m) => { const c = last(m); return `<a class="row" href="#/m/${m.id}"><span class="ic">${KINDS[m.kind][1]}</span>
          <span class="grow"><b>${esc(m.name)}</b><span class="dim">${c ? 'آخر فحص ' + ago(c.t) : 'ما انفحصت'}</span></span>${c ? tag(c.level) : ''}</a>`; }).join('')}`
      : `<h2>كيف يشتغل؟</h2>${STEPS}<button class="btn soft" data-do="demo">جرّبه بدون جهاز</button>`}</section>`;
  }

  let hist = [], cur = { vib: null, env: null };
  function live() {
    view.innerHTML = `<section class="pad stack"><div class="top"><h1>مباشر</h1>${pill()}</div>
      ${Link.state === 'live' ? `<div class="meter sky"><p>الاهتزاز</p><div class="big"><b id="v">--</b><span>ملم/ث</span></div><p id="vw"></p><svg id="wave" viewBox="0 0 300 80" preserveAspectRatio="none" aria-hidden="true"><path style="vector-effect:non-scaling-stroke;stroke-width:4"/></svg></div>
      <div class="meter"><p>حرارة السطح</p><div class="big"><b id="t">--</b><span>درجة</span></div><p id="tw"></p></div>
      <div class="meter"><p>الصوت</p><div class="big"><b id="s">--</b><span>ديسبل تقريباً</span></div><p id="sw"></p></div>`
      : `<div class="stack"><p class="dim">وصّل الجهاز عشان تشوف القراءات لحظة بلحظة.</p><button class="btn go" data-do="connect">اتصل بالجهاز</button></div>`}</section>`;
    paint();
  }
  function paint() {
    if (!$('#v')) return;
    const put = (n, v, w) => { $(n).textContent = v; $(n + 'w').textContent = w; };
    const stale = Date.now() - Link.lastRx > 5000, v = cur.vib, e = cur.env;
    if (stale) { put('#v', '--', 'ننتظر الإشارة'); put('#t', '--', ''); put('#s', '--', ''); return; }
    if (v) num(v.vel) ? put('#v', v.vel.toFixed(1), shake(v.vel)) : put('#v', '--', 'الجهاز يتحرك، ثبّته');
    if (e) {
      num(e.ir) ? put('#t', Math.round(e.ir), heat(e.ir)) : put('#t', '--', 'حساس الحرارة مو شغال');
      num(e.snd) ? put('#s', Math.round(e.snd), noise(e.snd)) : put('#s', '--', 'ما فيه قراءة صوت');
    }
    if (hist.length > 1) {
      const top = Math.max(1, ...hist) * 1.15;
      $('#wave path').setAttribute('d', 'M' + hist.map((h, i) => `${(i * 300 / (hist.length - 1)).toFixed(1)} ${(77 - h / top * 72).toFixed(1)}`).join('L'));
    }
  }

  function machine(m) {
    const c = last(m), cs = m.checks.slice(-12), top = Math.max(...cs.map((x) => x.vel), 0.1);
    view.innerHTML = `<section class="pad stack"><div class="top">${backBtn('#/')}<button class="link" data-do="edit" data-id="${m.id}">تعديل</button></div>
      <div><h1>${esc(m.name)}</h1><p class="dim">${KINDS[m.kind][0]}${m.place ? '، الجهاز يثبت: ' + esc(m.place) : ''}</p></div>
      <a class="btn go" href="#/check/${m.id}">افحص الآن</a></section>
      ${c ? `<section class="pad" style="padding-top:0"><h2>الاهتزاز مع الوقت</h2>
        <div class="bars" role="img" aria-label="الاهتزاز في آخر ${cs.length} فحوصات، الأحدث على اليسار">${cs.map((x) => `<i class="${num(x.level) ? 'l' + x.level : ''}" style="height:${Math.max(6, x.vel / top * 100)}%"></i>`).join('')}</div>
        <p class="dim" style="font-size:14px;margin:6px 0 22px">الأقدم يمين والأحدث يسار. كل ما طال العمود زاد الاهتزاز.</p>
        <h2>الفحوصات</h2>${[...m.checks].reverse().map((x) => `<a class="row" href="#/r/${m.id}/${x.id}"><span class="grow"><b>${date(x.t)}</b>
          <span class="dim">${m.ref && m.ref.id === x.id ? 'هذا وضعها السليم اللي نقارن عليه' : 'اهتزاز ' + x.vel.toFixed(1) + (num(x.ir) ? '، حرارة ' + Math.round(x.ir) + '°' : '')}</span></span>${tag(x.level)}</a>`).join('')}</section>`
      : `<section class="pad" style="padding-top:0"><p class="dim">ما فيه فحوصات للحين. افحصها أول مرة وهي سليمة، عشان نقارن عليها بعدين.</p></section>`}`;
  }

  // ---------------------------------------------------------------- check ---
  let run = null, lock = null;
  function prep(m) {
    stop();
    view.innerHTML = `<section class="stage sky"><div class="top">${backBtn('#/m/' + m.id)}${pill()}</div>
      <div class="mid"><img src="device.png" alt="" width="620" height="534"><h1>${esc(m.name)}</h1>${STEPS}
      <p>${m.place ? `ثبّته في نفس المكان: <b>${esc(m.place)}</b>` : 'كل مرة ثبّته في نفس المكان عشان المقارنة تكون صحيحة.'}</p></div>
      ${Link.state === 'live' ? `<button class="btn go" data-do="start" data-id="${m.id}">ابدأ الفحص</button>` : '<button class="btn" data-do="connect">اتصل بالجهاز</button>'}</section>`;
  }
  function start(m) {
    if (Link.state !== 'live') return prep(m);
    run = { m, check: Core.createCheck(), seen: Date.now() };
    view.innerHTML = `<section class="stage sky"><div class="mid"><div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="45"/><circle id="arc" cx="50" cy="50" r="45"/></svg><b id="left">${Core.NEED + 1}</b></div>
      <h1 id="say" role="status">نسمع للآلة</h1><p id="sub">لا تلمس الجهاز ولا تحركه</p></div>
      <button class="btn" data-do="cancel" data-id="${m.id}">إلغاء</button></section>`;
    run.timer = setInterval(() => {
      if (Date.now() - run.seen > 5000) { $('#say').textContent = 'انقطعت الإشارة'; $('#sub').textContent = 'قرّب جوالك من الجهاز، ونكمل أول ما يرجع'; }
    }, 1000);
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { if (run) lock = l; else l.release(); }).catch(() => {});
  }
  function stop() { if (run) clearInterval(run.timer); run = null; if (lock) { lock.release().catch(() => {}); lock = null; } }
  function step(v) {
    run.seen = Date.now();
    const r = run.check.vib(v), m = run.m;
    if (!r.done) {
      $('#arc').style.strokeDashoffset = 283 * (1 - r.progress);
      $('#left').textContent = Math.max(1, Math.round((1 - r.progress) * Core.NEED * 1.1));
      $('#say').textContent = r.hold ? 'ثبّت الجهاز' : r.progress > 0.6 ? 'قربنا نخلص' : 'نسمع للآلة';
      $('#sub').textContent = r.hold ? 'حسّينا إنه يتحرك، نبدأ من جديد لما يثبت' : 'لا تلمس الجهاز ولا تحركه';
      return;
    }
    stop();
    if (navigator.vibrate) navigator.vibrate(120);
    if (r.result.error) {
      const [h, p] = ERR[r.result.error];
      view.innerHTML = `<section class="stage sky"><div class="mid"><h1>${h}</h1><p>${p}</p></div><div class="stack">
        <button class="btn go" data-do="start" data-id="${m.id}">أعد الفحص</button><a class="btn soft" href="#/m/${m.id}">رجوع</a></div></section>`;
      return;
    }
    const c = { id: uid(), t: Date.now(), ...r.result };
    const a = Core.assess(c, m);
    c.level = a.level; c.why = a.why; c.parts = [a.vib, a.ir, a.snd];
    m.checks.push(c);
    if (m.checks.length > 300) m.checks.shift();
    save();
    location.replace('#/r/' + m.id + '/' + c.id);
  }

  function result(m, c) {
    const l = c.level, isRef = m.ref && m.ref.id === c.id, first = !m.ref;
    const why = c.why || Core.assess(c, m).why, parts = c.parts || (({ vib, ir, snd }) => [vib, ir, snd])(Core.assess(c, m));
    const say = isRef ? 'هذا وضعها السليم. كل فحص جاي نقارنه فيه.' : !num(l) ? 'ما عندنا وضع سليم نقارن فيه للحين.' : l === 0 ? 'ما لاحظنا شيء غير معتاد في اهتزازها.' : why.length ? WHY[why[0].k](why[0]) + '.' : 'تغيّرت عن وضعها السليم.';
    const f = (i, name, val, word) => `<div class="${!isRef && parts[i] ? 'f' + parts[i] : ''}">${name}<b>${val}</b><small>${word}</small></div>`;
    view.innerHTML = `<section class="verdict ${num(l) ? 'l' + l : 'ln'}"><div class="top">${backBtn('#/m/' + m.id)}<span>${esc(m.name)}</span></div>
      <div class="mid"><span class="sign">${num(l) ? SIGN[l] : I.one}</span><h1>${num(l) ? WORD[l] : 'محفوظ'}</h1><p>${say}</p></div></section>
      <section class="pad stack"><div class="facts">
        ${f(0, 'الاهتزاز', c.vel.toFixed(1), shake(c.vel))}
        ${f(1, 'الحرارة', num(c.ir) ? Math.round(c.ir) + '°' : '--', num(c.ir) ? heat(c.ir) : 'ما انقاست')}
        ${f(2, 'الصوت', num(c.snd) ? Math.round(c.snd) : '--', num(c.snd) ? noise(c.snd) : 'ما انقاس')}</div>
      ${first && !(l > 0) ? `<div class="ask"><h2>هل الآلة سليمة الآن؟</h2><p>إذا إيه، نحفظ قراءتها ونعلمك إذا تغيّرت.</p>
        <div class="two"><button class="btn" data-do="ref" data-id="${m.id}" data-c="${c.id}">إيه، سليمة</button><a class="btn soft" href="#/m/${m.id}">مو متأكد</a></div></div>` : ''}
      ${l > 0 ? `${why.length > 1 ? `<div><h2>لاحظنا بعد</h2><ul class="todo">${why.slice(1).map((w) => `<li>${WHY[w.k](w)}</li>`).join('')}</ul></div>` : ''}
        <div><h2>وش أسوي؟</h2><ul class="todo"><li>تأكد من مسامير التثبيت والسيور والتشحيم والآلة طافية</li><li>أعد الفحص بنفس السرعة ونفس المكان</li>${l > 1 ? '<li>خلّ فني يشوفها قبل ما تعتمد عليها</li>' : ''}</ul></div>` : ''}
      <button class="btn soft" data-do="share" data-id="${m.id}" data-c="${c.id}">شارك النتيجة</button>
      ${!first && !isRef && !why.some((w) => w.k === 'limit') ? `<button class="link" data-do="ref" data-id="${m.id}" data-c="${c.id}">اعتمد هذا الفحص كوضعها السليم</button>` : ''}
      <p class="dim" style="font-size:14px">النتيجة فرز أولي يساعدك تنتبه بدري، وما تغني عن فحص الفني.</p></section>`;
  }

  // --------------------------------------------------------------- sheets ---
  function open(html) { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
  const close = () => sheet.open && sheet.close();
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });

  function form(m) {
    const d = { kind: m ? m.kind : 'motor', size: (m && m.size) || 's' };
    const kinds = () => Object.entries(KINDS).map(([k, [n, i]]) => `<button type="button" class="kind" data-kind="${k}" aria-pressed="${d.kind === k}">${i}${n}</button>`).join('');
    const sizes = () => Object.entries(SIZES).map(([k, n]) => `<button type="button" class="kind" data-size="${k}" aria-pressed="${d.size === k}">${n}</button>`).join('');
    open(`<form class="stack" id="f" style="gap:18px"><h2>${m ? 'تعديل الآلة' : 'آلة جديدة'}</h2>
      <div><label for="f-name">وش اسمها؟</label><input id="f-name" required maxlength="40" autocomplete="off" placeholder="مثال: مضخة الخزان" value="${m ? esc(m.name) : ''}"></div>
      <div><span class="lbl">وش نوعها؟</span><div class="kinds" id="f-kind">${kinds()}</div></div>
      <div id="f-sz"><span class="lbl">حجمها؟</span><div class="kinds small" id="f-size">${sizes()}</div><p class="dim" style="font-size:14px;margin-top:6px">صغيرة مثل مضخة بيت (أقل من 15 كيلوواط)، متوسطة إلى 75، والكبيرة أكثر.</p></div>
      <div><label for="f-place">وين تثبّت الجهاز عليها؟ (اختياري)</label><input id="f-place" maxlength="60" autocomplete="off" placeholder="مثال: فوق، جنب الماتور" value="${m ? esc(m.place || '') : ''}"></div>
      <button class="btn go">${m ? 'حفظ' : 'أضف وافحص'}</button>
      ${m ? `<button type="button" class="link" style="color:var(--bad)" data-do="del" data-id="${m.id}">احذف الآلة وفحوصاتها</button>` : ''}</form>`);
    const sync = () => { $('#f-kind').innerHTML = kinds(); $('#f-size').innerHTML = sizes(); $('#f-sz').hidden = !SIZED.includes(d.kind); };
    sync();
    $('#f').addEventListener('click', (e) => {
      const b = e.target.closest('.kind'); if (!b) return;
      if (b.dataset.kind) d.kind = b.dataset.kind; else d.size = b.dataset.size;
      sync();
    });
    $('#f').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('#f-name').value.trim(); if (!name) return;
      const o = { name, kind: d.kind, size: SIZED.includes(d.kind) ? d.size : null, place: $('#f-place').value.trim() };
      close();
      if (m) { Object.assign(m, o); save(); route(); }
      else { const n = { id: uid(), ref: null, checks: [], ...o }; list().push(n); save(); location.hash = '#/check/' + n.id; }
    });
  }
  function pick() {
    const ms = list();
    if (!ms.length) return form();
    open(`<h2>أي آلة تفحص؟</h2>${ms.map((m) => `<a class="row" href="#/check/${m.id}"><span class="ic">${KINDS[m.kind][1]}</span><span class="grow"><b>${esc(m.name)}</b></span></a>`).join('')}
      <button class="btn soft" style="margin-top:16px" data-do="add">آلة جديدة</button>`);
  }
  function device() {
    if (Link.demo) return open('<div class="stack"><h2>أنت في وضع التجربة</h2><p>الآلات والأرقام للتجربة فقط، وما تنحفظ.</p><button class="btn go" data-do="connect">اتصل بجهازي الحقيقي</button><button class="btn soft" data-do="demo-off">خروج من التجربة</button></div>');
    if (Link.state === 'off') return connect();
    open(`<div class="stack"><h2>${connText()}</h2><p>جهاز MANTIS</p>${Link.state === 'live' ? '<button class="btn soft" data-do="blink">خلّ الجهاز يومض</button>' : ''}<button class="btn soft" data-do="disconnect">افصل الجهاز</button></div>`);
  }
  function noBle() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    open(`<div class="stack"><h2>المتصفح هذا ما يدعم البلوتوث</h2><p>${ios ? 'على الآيفون: حمّل تطبيق Bluefy من App Store، وافتح رابط الموقع من داخله.' : 'افتح الموقع من متصفح Chrome على جوال أندرويد أو على الكمبيوتر.'}</p>
      <button class="btn go" data-do="copy">انسخ رابط الموقع</button>${demo ? '' : '<button class="btn soft" data-do="demo">جرّبه بدون جهاز</button>'}</div>`);
  }
  async function connect(all) {
    if (!Link.supported()) return noBle();
    try {
      close();
      const p = Link.connect(all);
      await p;
      if (demo) { demo = null; location.hash = '#/'; }
      toast('الجهاز متصل'); route();
    } catch (e) {
      open(`<div class="stack"><h2>ما اتصلنا بالجهاز</h2><ul class="todo"><li>تأكد إن الجهاز شغال ومشحون</li><li>شغّل البلوتوث في جوالك، وقرّب من الجهاز</li><li>إذا كان متصل بجوال ثاني، افصله منه</li><li>على بعض أجهزة أندرويد لازم تشغّل الموقع (GPS)</li></ul>
        <button class="btn go" data-do="connect">حاول مرة ثانية</button><button class="btn soft" data-do="connect-all">اعرض كل الأجهزة القريبة</button></div>`);
    }
  }

  let toastT;
  function toast(s) { $('#toast').textContent = s; $('#toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('#toast').classList.remove('on'), 2600); }
  async function copy(s, ok) { try { await navigator.clipboard.writeText(s); toast(ok); } catch (e) { toast('ما قدرنا ننسخ'); } }

  async function share(m, c) {
    const text = [demo ? '(تجربة، أرقام غير حقيقية)' : '', `فحص ${m.name}: ${num(c.level) ? WORD[c.level] : 'بدون حكم'}`, date(c.t),
      ...(c.why || []).map((w) => '- ' + WHY[w.k](w)), `الاهتزاز: ${c.vel.toFixed(1)} ملم/ث`, num(c.ir) ? `حرارة السطح: ${Math.round(c.ir)}°` : '',
      num(c.snd) ? `الصوت: ${Math.round(c.snd)} ديسبل تقريباً` : '', 'جهاز MANTIS'].filter(Boolean).join('\n');
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copy(text, 'انتسخت النتيجة');
  }

  // -------------------------------------------------------------- actions ---
  const DO = {
    check: pick, add: () => form(), edit: (m) => form(m), device, connect: () => connect(), 'connect-all': () => connect(true),
    start: (m) => start(m), cancel: (m) => { stop(); prep(m); }, copy: () => copy(location.origin + location.pathname, 'انتسخ الرابط'),
    share: (m, c) => share(m, c),
    ref: (m, c) => { m.ref = { id: c.id, t: c.t, vel: c.vel, ir: c.ir, snd: c.snd }; c.level = 0; c.why = []; c.parts = [0, 0, 0]; save(); toast('تمام، حفظنا وضعها السليم'); route(); },
    del: (m, c, b) => {
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'متأكد؟ اضغط مرة ثانية للحذف النهائي'; return; }
      list().splice(list().indexOf(m), 1); save(); close(); location.hash = '#/';
    },
    blink: () => Link.blink().then(() => toast('شوف ضوء الجهاز'), () => toast('ما وصل الأمر للجهاز')),
    disconnect: () => { close(); Link.disconnect(); },
    demo: () => {
      close(); demo = demoData(); hist = [];
      Link.startDemo(() => { const m = (run && run.m) || find((location.hash.split('/')[2])) || demo[0]; return m.checks.length ? last(m) : { vel: 1.1, ir: 40, snd: 65 }; });
      location.hash = '#/'; route();
    },
    'demo-off': () => { close(); stop(); demo = null; Link.stopDemo(); location.hash = '#/'; route(); },
  };
  document.addEventListener('click', (e) => {
    if (e.target.closest('dialog a')) close();
    const b = e.target.closest('[data-do]'); if (!b) return;
    const m = b.dataset.id && find(b.dataset.id);
    DO[b.dataset.do](m, m && m.checks.find((c) => c.id === b.dataset.c), b);
  });

  function route() {
    const [, p, id, cid] = location.hash.split('/'), m = id && find(id), c = m && m.checks.find((x) => x.id === cid);
    if (run && !(p === 'check' && m === run.m)) stop();
    if (run) return;                                       // a check owns the screen
    if ((id && !m) || (p === 'r' && !c)) { location.replace('#/'); return; }
    const full = p === 'check' || p === 'r';
    view.classList.toggle('full', full); $('#nav').hidden = full; $('#demo').hidden = !demo;
    $('#nav-home').classList.toggle('on', !p || p === 'm'); $('#nav-live').classList.toggle('on', p === 'live');
    if (p === 'live') live(); else if (p === 'm') machine(m); else if (p === 'check') prep(m); else if (p === 'r') result(m, c); else home();
  }
  window.addEventListener('hashchange', () => { close(); route(); window.scrollTo(0, 0); });

  Link.onstate = (s) => { if (s === 'off') { cur = { vib: null, env: null }; hist = []; if (run) { const m = run.m; stop(); prep(m); toast('انفصل الجهاز'); return; } } route(); };
  Link.onvib = (v) => { cur.vib = v; if (num(v.vel)) { hist.push(v.vel); if (hist.length > 50) hist.shift(); } if (run) step(v); else paint(); };
  Link.onenv = (e) => { cur.env = e; if (run) run.check.env(e); };
  setInterval(() => { if (!run) paint(); }, 1000);

  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
