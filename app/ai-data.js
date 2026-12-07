(function(root){
 'use strict';
 const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
 function snapshot(m) {
  if(!m) return null;
  const o={};
  for(const k of ['time','vel','arms','apk','crest','f','ir','snd','cv','rpm','n','dur','fs']) o[k]=finite(m[k]);
  for(const k of ['point','load','note']) o[k]=typeof m[k]==='string'?m[k]:'';
  o.spec=Array.isArray(m.spec)?m.spec.slice(0,64):null;
  for(const k of ['qualityKnown','clipped','overrun','demo','baselineVerified']) o[k]=m[k]===true;
  return o;
 }
 function request(m,mc,base,history,language) {
  return {language:language==='en'?'en':'ar',equipment:{mode:mc.mode||'heavy',makeModel:mc.makeModel||'',engineType:mc.engineType||'unknown'},
   measurement:snapshot(m),baseline:base&&base.id!==m.id?snapshot(base):null,
   history:history.filter(x=>x.id!==m.id&&x.time<=m.time).slice(-8).map(snapshot)};
 }
 function eligible(m) {return !!m&&!m.demo&&m.qualityKnown===true&&!m.clipped&&!m.overrun&&finite(m.vel)>=.3&&finite(m.cv)!=null&&m.cv<=.25&&Number.isInteger(m.n)&&m.n>=3;}
 const api={snapshot,request,eligible};
 if(typeof module!=='undefined'&&module.exports) module.exports=api;else root.MantisAiData=api;
})(typeof globalThis!=='undefined'?globalThis:this);
