'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createAnalyzer,normalize,validateOutput}=require('../server/ai.cjs');
const {createServer}=require('../app/serve.js');
const data=require('../app/ai-data.js');
const m=()=>({id:'m1',machineId:'asset',time:2000,vel:22,arms:100,apk:200,cv:.03,rpm:1200,point:'engine right Z',load:'idle warm',n:12,dur:15,qualityKnown:true,clipped:false,overrun:false,demo:false,spec:Array(64).fill(.2),fs:952});
const payload=()=>data.request(m(),{mode:'heavy',engineType:'diesel',makeModel:'known model',name:'SECRET ASSET',location:'SECRET LOCATION'},null,[],'ar');
const answer=()=>({summary:'قياس يحتاج متابعة وتحققًا.',data_sufficiency:'limited',suspected_faults:[{title:'احتمال ارتخاء تثبيت',confidence:'low',evidence:['الاهتزاز 22 mm/s؛ لا يوجد مرجع سليم مماثل.'],checks:['تحقق من تثبيت الحساس وقواعد المحرك.']}],maintenance:{priority:'collect_data',recommendation:'أضف مرجعًا سليمًا بنفس الظروف قبل تحديد أولوية الصيانة.'},missing_data:['مرجع سليم'],limitations:['قراءة مبدئية فقط']});
const settings={key:'test-key-do-not-log',model:'openai/gpt-oss-120b'};
test('outgoing input excludes asset identifiers and any old fault rules',()=>{
 const json=JSON.stringify(payload());
 assert.doesNotMatch(json,/SECRET|machineId|asset|unbalance|baselineId/);
 assert.equal(normalize(payload()).measurement.vel,22);
});
test('does not send demo, unstable, clipped, missing quality or insufficient samples',async()=>{
 let calls=0;const ai=createAnalyzer({configFn:()=>settings,fetchImpl:async()=>{calls++;}});
 for(const patch of [{demo:true},{clipped:true},{qualityKnown:false},{overrun:true},{cv:.26},{n:2},{n:3.5},{vel:null}]) {
  await assert.rejects(ai.analyze({...payload(),measurement:{...payload().measurement,...patch}}),e=>e.code==='measurement_quality');
 }
 assert.equal(calls,0);
});
test('only verified and matched references and earlier comparable history reach the model',()=>{
 const p=payload();p.baseline={...p.measurement,vel:20,baselineVerified:true};
 assert.ok(Math.abs(normalize(p).relative_vibration_change-.1)<1e-10);
 p.baseline.load='full';assert.equal(normalize(p).baseline,null);
 p.history=[{...p.measurement,time:1000},{...p.measurement,time:3000},{...p.measurement,time:1000,rpm:1800}];
 assert.equal(normalize(p).history.length,1);
});
test('missing configuration returns an explicit error without a substitute diagnosis',async()=>{
 const ai=createAnalyzer({configFn:()=>({key:'',model:settings.model}),fetchImpl:()=>assert.fail('network called')});
 assert.equal(ai.status().configured,false);
 await assert.rejects(ai.analyze(payload()),e=>e.code==='ai_not_configured');
});
test('real Groq request contract, structured output validation and cache',async()=>{
 let calls=0;
 const ai=createAnalyzer({configFn:()=>settings,fetchImpl:async(url,options)=>{
  calls++;assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
  const body=JSON.parse(options.body);assert.equal(body.response_format.json_schema.strict,true);
  assert.equal(body.messages[1].content.includes('SECRET'),false);
  return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer())}}]})};
 }});
 const result=await ai.analyze(payload());assert.equal(result.provider,'Groq');assert.equal(result.repairDate,null);
 assert.equal(result.diagnosis.suspected_faults[0].confidence,'low');
 assert.deepEqual(await ai.analyze(payload()),result);assert.equal(calls,1);
});
test('refused, malformed or truncated AI output is not displayed as a diagnosis',async()=>{
 for(const choice of [{finish_reason:'length',message:{content:JSON.stringify(answer())}},{finish_reason:'stop',message:{content:'{"broken"'}},{finish_reason:'stop',message:{refusal:'no'}}]) {
  const ai=createAnalyzer({configFn:()=>settings,fetchImpl:async()=>({ok:true,json:async()=>({choices:[choice]})})});
  await assert.rejects(ai.analyze(payload()),e=>e.status===502);
 }
 assert.throws(()=>validateOutput({...answer(),suspected_faults:[{...answer().suspected_faults[0],confidence:'certain'}]}));
});
test('local API blocks foreign origins, keeps status secret-free and does not serve secret files',async(t)=>{
 const ai=createAnalyzer({configFn:()=>({key:'',model:settings.model})});
 const server=createServer({analyzer:ai});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>new Promise(r=>server.close(r)));const url='http://127.0.0.1:'+server.address().port;
 const status=await fetch(url+'/api/ai/status');assert.equal(status.headers.get('cache-control'),'no-store');assert.equal((await status.json()).configured,false);
 const foreign=await fetch(url+'/api/ai/diagnose',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://example.com'},body:JSON.stringify(payload())});assert.equal(foreign.status,403);
 const result=await fetch(url+'/api/ai/diagnose',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload())});assert.equal(result.status,503);assert.equal((await result.json()).error,'ai_not_configured');
 assert.equal((await fetch(url+'/.env')).status,404);assert.equal((await fetch(url+'/server/ai.cjs')).status,404);
});
