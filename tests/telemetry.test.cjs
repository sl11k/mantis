'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const telemetry = require('../app/telemetry.js');
const html = fs.readFileSync(require.resolve('../app/index.html'), 'utf8');
const packet = () => ({seq: 1, sens: 31, cls: 2, ir: -15, ira: 23, vel: 1.2, fs: 937, spec: Array(64).fill(20)});
test('accepts real subzero temperatures; rejects impossible or explicitly failed readings', () => {
  assert.equal(telemetry.normalizeUsb(packet()).ir, -15);
  assert.equal(telemetry.normalizeUsb({...packet(), ir: -170}).ir, null);
  assert.equal(telemetry.normalizeUsb({...packet(), ir: 25, ir_ok: 0}).ir, null);
  assert.equal(telemetry.normalizeUsb({...packet(), ir: 25, ir_status: 3}).ir, null);
  assert.equal(telemetry.normalizeUsb({...packet(), vel: Infinity}).vel, null);
});
test('rejects malformed frames without accepting a partial spectrum', () => {
  for (const x of [null, [], 1, {}, {seq: -1,sens: 31}, {seq: 65536,sens:31}, {seq: 1,sens: 256}]) assert.equal(telemetry.normalizeUsb(x),null);
  assert.equal(telemetry.normalizeUsb({...packet(),spec:[20]}).spec,null);
  assert.equal(telemetry.normalizeUsb({...packet(),spec:Array(64).fill(256)}).spec,null);
  assert.equal(telemetry.normalizeUsb({...packet(),spec:Array(64).fill(null)}).spec,null);
});
test('counter precision and millis wrap are preserved', () => {
  const o=telemetry.normalizeUsb({...packet(),ms: 4294967295, ir_pec_errors: 16777217});
  assert.equal(o.ms,4294967295);assert.equal(o.ir_pec_errors,16777217);
  assert.equal(telemetry.freshAnalysis({analysis_seq:1,ms:20},{analysis_seq:1,ms:4294967200}),true);
});
test('repeated vibration frames are not new analysis windows', () => {
  assert.equal(telemetry.freshAnalysis({analysis_seq:8},{analysis_seq:8}),false);
  assert.equal(telemetry.freshAnalysis({analysis_seq:9},{analysis_seq:8}),true);
  assert.equal(telemetry.freshAnalysis({analysisFresh:false},{}),false);
  assert.equal(telemetry.freshAnalysis({},{}),true); // legacy firmware
});
test('thermal health distinguishes I/O, checksum, range and stale readings', () => {
  for(const [status,expected] of [[0,'absent'],[1,'valid'],[2,'io'],[3,'pec'],[4,'range']]) assert.equal(telemetry.thermalHealth({ir_status:status,ir:22,ir_age_ms:0}),expected);
  assert.equal(telemetry.thermalHealth({ir:22,ir_age_ms:1001}),'stale');
  assert.equal(telemetry.thermalHealth({ir:-170}),'absent');
});
function sourceFunction(name, next) {
  return html.slice(html.indexOf('function '+name+'('),html.indexOf('function '+next+'('));
}
test('actual BLE decoders preserve negative Celsius and missing-data sentinels', () => {
  const context=vm.createContext({decodeSens:v=>v});
  vm.runInContext(sourceFunction('decodeVib','decodeEnv')+sourceFunction('decodeEnv','onBleVib'),context);
  const env=new DataView(new ArrayBuffer(20));env.setInt16(8,-1500,true);env.setInt16(10,0x7fff,true);
  assert.equal(context.decodeEnv(env).ir,-15);assert.equal(context.decodeEnv(env).ira,null);
  const vib=new DataView(new ArrayBuffer(20));vib.setUint16(2,0xffff,true);vib.setUint8(19,0x80);
  assert.equal(context.decodeVib(vib).vel,null);assert.equal(context.decodeVib(vib).analysisFresh,false);
  vib.setUint8(19,0x88);assert.equal(context.decodeVib(vib).analysisFresh,true);
  vib.setUint8(19,0);assert.equal(context.decodeVib(vib).analysisFresh,true);
  assert.throws(()=>context.decodeEnv(new DataView(new ArrayBuffer(19))));
});
test('actual ingestion captures distinct vibration windows and every valid thermal update', () => {
  const state={readings:[],capture:{rs:[],thermal:[]},lastRx:0,packets:0,firstReadingPending:false,reportedZone:1,zoneCandN:0,irHigh:false};
  const context=vm.createContext({state,MantisTelemetry:telemetry,MAX_READINGS:4000,IR_LIMIT:80,zoneOf:()=>1,scheduleRender:()=>{},Date});
  vm.runInContext(sourceFunction('ingest','setSpectrum'),context);
  for(let i=0;i<30;i++) context.ingest({analysis_seq:Math.floor(i/10),ms:i*100,vel:1,ir:i===5?null:-15,arms:2,apk:4});
  assert.equal(state.capture.rs.length,3);
  assert.equal(state.capture.thermal.length,29);
  assert.equal(state.packets,30);
});
