/* AI analysis is requested per captured inspection, never per live packet. */
const aiJobs = new Map();
let aiService = {loaded:false,configured:false,provider:'Groq'}, aiRevision=0, liveAiSignature='';
function aiRequestFor(m,mc) {
 const s=summaryOf(mc.id);
 return MantisAiData.request(m,mc,s.base,s.list,state.lang);
}
async function loadAiStatus() {
 try {
  const r=await fetch('/api/ai/status',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!r.ok) throw Error('unavailable');
  const s=await r.json();
  aiService={loaded:true,configured:s.configured===true,provider:'Groq',model:s.model};
 } catch {aiService={loaded:true,configured:false,provider:'Groq',unavailable:true};}
 aiRevision++;liveAiSignature='';scheduleRender();
}
function aiErrorText(code) {
 const labels={
  ai_not_configured:ct('خدمة Groq غير مفعّلة. أضف المفتاح إلى إعدادات الخادم ثم حدّث حالة الخدمة.','Groq is not configured. Add the server key and refresh service status.'),
  measurement_quality:ct('يلزم قياس حقيقي مستقر، بجودة معروفة وبدون تشبع أو فقد عينات.','A stable real inspection with known quality and no clipping or sample loss is required.'),
  verify_running:ct('تأكد من تشغيل المعدة وتثبيت الحساس، ثم أعد تسجيل الفحص.','Verify engine operation and sensor mounting, then capture another inspection.'),
  ai_auth:ct('رفض Groq المفتاح أو صلاحيات النموذج. راجع إعدادات الخادم.','Groq rejected the API key or model permissions. Check server settings.'),
  ai_busy:ct('يوجد تحليل جارٍ. انتظر اكتماله.','Another analysis is running. Please wait.'),
  local_rate_limit:ct('وصلت إلى حد التحليل المحلي لهذه الساعة. حاول لاحقًا.','The local hourly analysis limit has been reached. Try later.'),
  provider_rate_limit:ct('وصل حساب Groq إلى حد الاستخدام. حاول لاحقًا.','Groq usage limits reached. Try later.'),
  ai_timeout:ct('انتهت مهلة الاتصال بـGroq. يمكنك إعادة المحاولة.','Groq timed out. You can retry.'),
  invalid_ai_response:ct('تعذر التحقق من إجابة AI. لم يتم حفظ تشخيص؛ أعد المحاولة.','The AI response could not be validated. No diagnosis was saved; retry.'),
  incomplete_ai_response:ct('لم يكتمل تحليل AI. لم يتم حفظ نتيجة جزئية.','The AI analysis was incomplete. No partial result was saved.')
 };
 return labels[code]||ct('تعذر الوصول إلى خدمة AI. تحقق من اتصال الخادم والإنترنت وأعد المحاولة.','AI service unavailable. Check the server and internet, then retry.');
}
function aiReportBody(report) {
 const d=report.diagnosis, body=h('div',{class:'ai-report'});
 body.append(h('p',{class:'ai-summary'},d.summary));
 const confidence={low:ct('منخفضة','Low'),medium:ct('متوسطة','Medium')};
 const faults=Array.isArray(d.suspected_faults)?d.suspected_faults:[];
 if(!faults.length) body.append(h('p',{class:'note'},ct('لم يحدد AI عطلًا محتملًا تدعمه هذه البيانات. راجع البيانات الناقصة أدناه.','AI found no supported fault hypothesis. Review missing data below.')));
 for(const [i,f] of faults.entries()) {
  const card=h('article',{class:'ai-fault'});
  card.append(h('div',{class:'ai-fault-heading'},h('b',null,(i+1)+'. '+f.title),h('span',{class:'tag'},ct('الثقة: ','Confidence: ')+(confidence[f.confidence]||confidence.low))));
  for(const [label,items] of [[ct('دليل الاشتباه','Evidence'),f.evidence],[ct('ماذا يفحص الفني؟','What to inspect'),f.checks]]) {
   card.append(h('h4',null,label),h('ul',null,...(Array.isArray(items)?items:[]).map(x=>h('li',null,x))));
  }
  body.append(card);
 }
 const priority={collect_data:ct('استكمال البيانات','Collect data'),monitor:ct('متابعة الحالة','Monitor'),inspect_soon:ct('ترتيب فحص فني','Arrange inspection'),urgent_review:ct('تقييم فني عاجل','Urgent technical review')};
 body.append(h('div',{class:'ai-maintenance'},h('b',null,ct('أولوية الفحص: ','Inspection priority: ')+(priority[d.maintenance?.priority]||priority.collect_data)),h('p',null,d.maintenance?.recommendation||'')));
 for(const [label,items] of [[ct('بيانات يحتاجها التحليل','Missing data'),d.missing_data],[ct('حدود النتيجة','Limitations'),d.limitations]]) {
  if(Array.isArray(items)&&items.length) body.append(h('details',null,h('summary',null,label),h('ul',null,...items.map(x=>h('li',null,x)))));
 }
 body.append(h('p',{class:'ai-provenance'},'Groq · '+report.model+' · '+dateTime(report.generatedAt)),
  h('p',{class:'note'},ct('احتمالات تحتاج تأكيد الفني. لا تمثل نسبة فشل أو عمرًا متبقيًا. موعد الإصلاح غير متاح من هذه البيانات.','Hypotheses require technical confirmation; these are not failure probabilities or remaining life. Repair date is unavailable from these data.')));
 return body;
}
function buildAiPanel(m,mc,{readOnly=false}={}) {
 const panel=h('section',{class:'ai-panel'});
 panel.append(h('div',{class:'ai-heading'},h('div',null,h('span',{class:'ai-kicker'},'GROQ / AI ANALYSIS'),h('h3',null,ct('الأعطال المحتملة · تحليل AI','Potential faults · AI analysis'))),h('span',{class:'ai-emblem','aria-hidden':'true'},'✧')));
 if(!m||!mc) {
  panel.append(h('p',{class:'note'},ct('سجّل فحصًا للمعدة أولًا. يحلل AI ملخص القياسات وظروف التشغيل والمرجع والسجل المتاح.','Record an inspection first. AI analyzes the measured summary, operating conditions, reference and available history.')));
  return panel;
 }
 const req=aiRequestFor(m,mc), signature=JSON.stringify(req);
 const current=m.ai?.diagnosis&&m.ai.requestSignature===signature;
 panel.append(h('p',{class:'ai-measurement'},ct('فحص مسجل: ','Captured inspection: ')+dateTime(m.time)));
 if(current) panel.append(aiReportBody(m.ai));
 else if(m.ai) panel.append(h('p',{class:'note'},ct('تغيّرت بيانات الفحص أو المرجع أو لغة العرض. أعد التحليل للحصول على نتيجة مطابقة.','Inspection data, reference or display language changed. Analyze again for a matching result.')));
 else panel.append(h('p',{class:'note'},ct('لم يُحلّل هذا الفحص بالذكاء الاصطناعي بعد. لا تعرض هذه البطاقة أعطالًا من قواعد ثابتة.','This inspection has not been analyzed by AI. This panel does not generate faults from fixed rules.')));
 if(readOnly) return panel;
 const busy=aiJobs.has(m.id), valid=MantisAiData.eligible(m);
 if(m.aiError) panel.append(h('p',{class:'ai-error',role:'status'},aiErrorText(m.aiError)));
 if(!valid) panel.append(h('p',{class:'note'},m.demo?ct('البيانات التجريبية لا تُرسل للتشخيص. سجّل فحصًا حقيقيًا.','Demo data are not sent for diagnosis. Record a real inspection.'):aiErrorText('measurement_quality')));
 if(!aiService.configured) panel.append(h('p',{class:'note'},aiService.unavailable?ct('يحتاج التحليل إلى خادم MANTIS المتصل بـGroq. خدمة AI غير متاحة حاليًا.','Analysis needs the MANTIS server connected to Groq. AI is currently unavailable.'):aiService.loaded?aiErrorText('ai_not_configured'):ct('جارٍ التحقق من خدمة Groq…','Checking Groq service…')));
 const button=h('button',{class:'btn primary',disabled:busy||!valid||!aiService.configured?'':null,onclick:()=>runAiAnalysis(m,mc,panel)},busy?ct('جارٍ تحليل القياسات…','Analyzing measurements…'):current?ct('إعادة تحليل الفحص','Analyze again'):ct('حلّل الأعطال المحتملة بالـAI','Analyze potential faults with AI'));
 panel.append(h('div',{class:'actions'},button,h('button',{class:'btn',onclick:()=>loadAiStatus().then(()=>{if(panel.isConnected)panel.replaceWith(buildAiPanel(m,mc));})},ct('تحديث حالة الخدمة','Refresh service status'))),
  h('p',{class:'ai-disclosure'},ct('عند التحليل تُرسل القياسات وسياق المحرك والملاحظات إلى Groq. لا يُرسل اسم المعدة أو موقعها، ولا تسجيل صوتي.','Analysis sends measurements, engine context and notes to Groq. Asset name, location and audio recordings are not sent.')));
 return panel;
}
async function runAiAnalysis(m,mc,panel) {
 if(aiJobs.has(m.id)||!MantisAiData.eligible(m)) return;
 const payload=aiRequestFor(m,mc),signature=JSON.stringify(payload);
 aiJobs.set(m.id,true);delete m.aiError;
 const active=buildAiPanel(m,mc);panel.replaceWith(active);
 try {
  const r=await fetch('/api/ai/diagnose',{method:'POST',headers:{'Content-Type':'application/json'},body:signature,signal:AbortSignal.timeout(50000)});
  const result=await r.json();
  if(!r.ok||!result.diagnosis||result.provider!=='Groq') throw Error(result.error||'invalid_ai_response');
  if(JSON.stringify(aiRequestFor(m,mc))!==signature) throw Error('data_changed');
  m.ai={...result,requestSignature:signature};delete m.aiError;
  if(db.meas.includes(m)) saveDb();
 } catch(e) {m.aiError=e.name==='TimeoutError'?'ai_timeout':e.message;}
 finally {
  aiJobs.delete(m.id);aiRevision++;liveAiSignature='';
  if(active.isConnected) active.replaceWith(buildAiPanel(m,mc));scheduleRender();
 }
}
function renderLiveAi() {
 const target=$('#liveAi');if(!target)return;
 const mc=machineById(state.machineId),s=mc?summaryOf(mc.id):null;
 const signature=[mc?.id,s?.last?.id,db.rev,state.lang,aiRevision].join('|');
 if(signature===liveAiSignature)return;liveAiSignature=signature;
 target.replaceChildren(buildAiPanel(s?.last,mc));
}
function renderAiService() {
 const node=$('#aiServiceState');if(!node)return;
 node.textContent=aiService.configured?'Groq · '+aiService.model:aiService.loaded?aiErrorText('ai_not_configured'):ct('جارٍ التحقق من الخدمة…','Checking service…');
}

function matchingAiReport(m,mc) { return !!m?.ai?.diagnosis && m.ai.requestSignature===JSON.stringify(aiRequestFor(m,mc)); }
let analysisAiSignature='';
function renderAnalysisAi() {
 const target=$('#liveHints'),mc=machineById(state.machineId),m=mc?summaryOf(mc.id).last:null;
 const signature=[mc?.id,m?.id,db.rev,state.lang,aiRevision].join('|');
 if(signature===analysisAiSignature)return;analysisAiSignature=signature;
 target.replaceChildren(buildAiPanel(m,mc));
}
