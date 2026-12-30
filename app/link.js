/* Bluetooth link to the MANTIS device, plus the demo feed. */
(function () {
  'use strict';
  const id = (n) => '4d414e54-4953-4e53-5045-43540000000' + n;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const Link = {
    state: 'off',            // off | connecting | retry | live
    demo: null,              // function returning a demo profile, or null
    lastRx: 0, onstate() {}, onvib() {}, onenv() {},
    supported: () => !!navigator.bluetooth,
    connect, disconnect, startDemo, stopDemo, blink: () => write([2]),
  };
  let cur = null, demoTimer = null, sig = '', sigAt = 0;

  function set(s) { if (Link.state !== s) { Link.state = s; Link.onstate(s); } }

  function gotVib(dv) {
    const v = Core.decodeVib(dv); if (!v) return;
    Link.lastRx = Date.now();
    // A missed notification can hide the "fresh" flag: a changed window counts too
    const now = Date.now(), fresh = v.fresh !== false || (v.sig !== sig && now - sigAt > 900);
    if (!fresh) return;
    sig = v.sig; sigAt = now;
    Link.onvib(v);
  }
  function gotEnv(dv) { const e = Core.decodeEnv(dv); if (e) { Link.lastRx = Date.now(); Link.onenv(e); } }

  async function connect(all) {
    const device = await navigator.bluetooth.requestDevice(all
      ? { acceptAllDevices: true, optionalServices: [id(0)] }
      : { filters: [{ services: [id(0)] }, { name: 'MANTIS' }], optionalServices: [id(0)] });
    disconnect(); stopDemo();
    const c = cur = { device };
    c.gone = () => { if (cur === c && Link.state === 'live') retry(c); };
    device.addEventListener('gattserverdisconnected', c.gone);
    set('connecting');
    try { await attach(c); } catch (e) { if (cur === c) disconnect(); throw e; }
  }
  // GATT calls run one at a time: Chrome rejects overlapping operations
  async function attach(c) {
    const svc = await (await c.device.gatt.connect()).getPrimaryService(id(0));
    const vib = await svc.getCharacteristic(id(1)), env = await svc.getCharacteristic(id(2));
    c.ctrl = await svc.getCharacteristic(id(4));
    if (cur !== c) { c.device.gatt.disconnect(); return; }
    vib.oncharacteristicvaluechanged = (e) => { if (cur === c) gotVib(e.target.value); };
    env.oncharacteristicvaluechanged = (e) => { if (cur === c) gotEnv(e.target.value); };
    // Some phones (Bluefy) refuse notifications at first; polling covers them
    for (const ch of [vib, env]) { try { await ch.startNotifications(); } catch (e) { /* polled below */ } }
    if (cur !== c) return;
    if (!c.device.gatt.connected) throw new Error('disconnected');
    clearInterval(c.poll);
    let busy = false;
    c.poll = setInterval(async () => {
      if (busy || cur !== c || Link.state !== 'live' || Date.now() - Link.lastRx < 2500) return;
      busy = true;
      try { gotVib(await vib.readValue()); gotEnv(await env.readValue()); } catch (e) { /* next poll */ }
      busy = false;
    }, 1200);
    set('live');
  }
  async function retry(c) {
    clearInterval(c.poll); set('retry');
    for (let i = 0; i < 20 && cur === c; i++) {
      await wait(Math.min(8000, 1000 * 2 ** i));
      if (cur !== c) return;
      try { await attach(c); return; } catch (e) { /* try again */ }
    }
    if (cur === c) disconnect();
  }
  function disconnect() {
    const c = cur; cur = null;
    if (c) {
      clearInterval(c.poll);
      c.device.removeEventListener('gattserverdisconnected', c.gone);
      try { c.device.gatt.disconnect(); } catch (e) { /* already gone */ }
    }
    set('off');
  }
  async function write(bytes) {
    if (!cur || !cur.ctrl) throw new Error('off');
    await cur.ctrl.writeValue(new Uint8Array(bytes));
  }

  function startDemo(profile) {
    disconnect(); stopDemo(); Link.demo = profile;
    const j = (v, k) => v * (1 + (Math.random() - 0.5) * k);
    demoTimer = setInterval(() => {
      const p = Link.demo(); Link.lastRx = Date.now();
      Link.onenv({ ir: j(p.ir, 0.01), snd: j(p.snd, 0.02), inside: 31 });
      Link.onvib({ vel: j(p.vel, 0.08), overrun: false, clipped: false, fresh: true, sig: '' });
    }, 450);
    set('live');
  }
  function stopDemo() { if (demoTimer) { clearInterval(demoTimer); demoTimer = null; Link.demo = null; set('off'); } }
  window.Link = Link;
})();
