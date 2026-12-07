'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { assess, quality } = require('../app/condition.js');
const healthy = () => ({ machineId:'engine1', vel:20, rpm:1200, point:'block-right-Z', load:'idle-warm', cv:.05, qualityKnown:true, baselineVerified:true });
test('large healthy reference is not condemned by absolute stationary ISO thresholds', () => {
  const b=healthy();
  assert.equal(assess({...b,vel:22},b).level,'stable');
  assert.equal(assess({...b,vel:22},b).score,90);
  assert.equal(assess({...b,vel:22},null).score,null);
  assert.equal(assess(b,{...b,baselineVerified:false}).score,null);
});
test('does not compare different engines, mounting points, loads or speeds', () => {
  const b=healthy();
  for (const patch of [{machineId:'other'},{point:'other'},{load:'full'},{rpm:1400},{rpm:null},{point:null},{load:''}]) {
    assert.equal(assess({...b,...patch},b).score,null);
  }
  assert.notEqual(assess({...b,rpm:1250},b).score,null);
});
test('rejects clipping, missing quality support, unstable capture, lost samples and demo references', () => {
  const b=healthy();
  for (const patch of [{clipped:true},{overrun:true},{qualityKnown:false},{qualityKnown:undefined},{cv:.3},{demo:true},{vel:NaN},{vel:Infinity},{vel:null}]) {
    assert.equal(quality({...b,...patch}),false);
    assert.equal(assess({...b,...patch},b).score,null);
    assert.equal(assess(b,{...b,...patch}).score,null);
  }
});
test('screening priorities follow relative change and never invent remaining life', () => {
  const b=healthy();
  for(const [vel,level,score] of [[20,'stable',100],[25,'watch',75],[30,'inspect',50],[40,'urgent',0],[50,'urgent',0]]) {
    const a=assess({...b,vel},b);
    assert.equal(a.level,level);assert.equal(a.score,score);assert.equal(a.repairDate,null);
  }
  assert.equal(assess({...b,vel:.01},b).score,null);
});
