import {attendanceDayBounds,attendanceInstant,attendanceMonthBounds,attendanceLocal} from '../web/attendance-model.js';
import {subHash} from './subscriptions.js';

const REWARD_CONTROL='attendance-rewards:control',REWARD_RATE='attendance-rewards:rate:',REWARD_BONUS='attendance-rewards:bonus:',REWARD_AUDIT='attendance-rewards:audit:';
const rewardManagers=['owner','administrator','admin'],rewardAllowed=[...rewardManagers,'worker'];
const rewardManager=m=>rewardManagers.includes(m.role);
const rewardOne=(env,sql,...args)=>env.DB.prepare(sql).bind(...args).first();
const rewardAll=async(env,sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results||[];
const rewardParse=r=>JSON.parse(r.value);
const rewardToday=()=>attendanceLocal(Date.now()).slice(0,10);
const rewardControl=async env=>{const r=await rewardOne(env,'SELECT value,version FROM settings WHERE key=?',REWARD_CONTROL);return {showOwnRewards:r?rewardParse(r).showOwnRewards===true:false,version:r?.version||0};};
const rewardDateCheck=(value,fail)=>{try{if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value))throw Error();attendanceInstant(value+'T00:00');return value;}catch{fail(400,'Vyberte platné datum (2000–2099).');}};
const rewardDateBounds=date=>attendanceDayBounds(attendanceInstant(date+'T00:00'));
const rewardOverlap=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
const rewardClipped=(a,b,start,end)=>[Math.max(a,start),Math.min(b,end)];
const rewardValidSpan=(a,b)=>Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&b>a;
function rewardUnionMs(spans,start,end){
 let total=0,stop=start;
 for(const [a,b] of spans.map(([a,b])=>rewardClipped(a,b,start,end)).filter(([a,b])=>b>a).sort((x,y)=>x[0]-y[0]||x[1]-y[1])){
  if(b<=stop)continue;
  total+=b-Math.max(a,stop);stop=b;
 }
 return total;
}
const rewardMonthCheck=(month,fail)=>{try{attendanceMonthBounds(month);return month;}catch(e){fail(400,e.message);}};
const rewardEarnedMinor=n=>Number((n+1800000n)/3600000n);

// Payable duration is the union of actual closed attendance periods less explicit
// breaks. Overlaps or unresolved review/correction/break make time provisional,
// never extra approved hours. Pay rates are employee-specific, not customer prices.
export function calculateAttendanceRewards({month,shifts=[],breaks=[],rates=[],bonuses=[],pendingCorrections=[],now=Date.now()}){
 const bounds=attendanceMonthBounds(month),start=bounds.start,end=Math.min(bounds.end,now),rows=shifts.filter(s=>!s.deleted_at&&s.start_at<bounds.end&&(s.end_at??s.suspended_at??Number.MAX_SAFE_INTEGER)>bounds.start),closed=[],breakSpans=[];
 let openCount=0,conflictCount=0;
 for(const s of rows){
  if(!rewardValidSpan(s.start_at,s.end_at)||s.end_at>now){openCount++;continue;}
  const [a,b]=rewardClipped(s.start_at,s.end_at,start,end);if(b<=a)continue;
  const related=breaks.filter(x=>x.shift_id===s.id&&x.user_id===s.user_id),spans=[];
  let incompleteBreak=false;
  for(const x of related){if(!rewardValidSpan(x.start_at,x.end_at)||x.end_at>now){incompleteBreak=true;continue;}const br=rewardClipped(x.start_at,x.end_at,a,b);if(br[1]>br[0]){spans.push(br);breakSpans.push(br);}}
  const pending=s.review_state!=='approved'||pendingCorrections.includes(s.id)||incompleteBreak;
  closed.push({a,b,spans,pending});
 }
 for(let i=0;i<closed.length;i++)for(let j=i+1;j<closed.length;j++)if(rewardOverlap(closed[i].a,closed[i].b,closed[j].a,closed[j].b)){closed[i].conflict=closed[j].conflict=true;}
 conflictCount=closed.filter(s=>s.conflict).length;
 const sortedRates=[...rates].sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate)),result={approvedMs:0,pendingMs:0,breakMs:rewardUnionMs(breakSpans,start,end),openCount,conflictCount,unpricedApprovedMs:0,unpricedPendingMs:0};
 let approved=0n,pending=0n;
 for(let dayStart=start;dayStart<end;){
  const day=attendanceDayBounds(dayStart),stop=Math.min(day.end,end),rate=sortedRates.filter(r=>r.effectiveDate<=day.date).at(-1),points=[dayStart,stop];
  const dayShifts=closed.filter(s=>s.a<stop&&s.b>dayStart);
  for(const s of dayShifts){points.push(...rewardClipped(s.a,s.b,dayStart,stop));for(const span of s.spans)if(span[0]<stop&&span[1]>dayStart)points.push(...rewardClipped(...span,dayStart,stop));}
  const cuts=[...new Set(points)].sort((a,b)=>a-b);
  for(let i=0;i<cuts.length-1;i++){
   const a=cuts[i],b=cuts[i+1],active=dayShifts.filter(s=>s.a<b&&s.b>a);if(!active.length)continue;
   const working=active.filter(s=>!s.spans.some(([p,q])=>p<b&&q>a));if(!working.length)continue;
   const provisional=active.length>1||working.some(s=>s.pending||s.conflict),ms=b-a,key=provisional?'pendingMs':'approvedMs';
   result[key]+=ms;
   if(!rate){result[provisional?'unpricedPendingMs':'unpricedApprovedMs']+=ms;continue;}
   if(provisional)pending+=BigInt(ms)*BigInt(rate.hourlyMinor);else approved+=BigInt(ms)*BigInt(rate.hourlyMinor);
  }
  dayStart=stop;
 }
 const bonusMinor=bonuses.filter(b=>b.date.slice(0,7)===month).reduce((sum,b)=>sum+b.amountMinor,0),pricedApprovedMinor=rewardEarnedMinor(approved),pricedPendingMinor=rewardEarnedMinor(pending),approvedMinor=result.unpricedApprovedMs?null:pricedApprovedMinor,pendingMinor=result.unpricedPendingMs?null:pricedPendingMinor;
 return {...result,pricedApprovedMinor,pricedPendingMinor,approvedMinor,pendingMinor,bonusMinor,totalApprovedMinor:approvedMinor===null?null:approvedMinor+bonusMinor};
}
async function rewardLiveActor(env,m,fail){if((await rewardOne(env,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role!==m.role)fail(403,'Oprávnění se změnila. Obnovte přístup.');}
const rewardMemberQuery="SELECT user_id AS userId,name,role FROM members WHERE role IN ('owner','administrator','admin','worker')";
async function rewardRows(env,prefix,userId=null){const start=userId?prefix+userId+':':prefix;return rewardAll(env,'SELECT key,value,version FROM settings WHERE key>=? AND key<? ORDER BY key',start,start+'~');}
async function rewardView(env,m,month,fail){
 const config=await rewardControl(env),canManage=rewardManager(m),settings={showOwnRewards:config.showOwnRewards};
 const empty={month,canManage,showOwnRewards:config.showOwnRewards,version:config.version,settings,people:[]};
 if(!canManage&&!config.showOwnRewards){await rewardLiveActor(env,m,fail);return empty;}
 const bounds=attendanceMonthBounds(month),scope=canManage?'':' AND user_id=?',args=canManage?[]:[m.user_id],now=Date.now();
 const people=await rewardAll(env,rewardMemberQuery+scope+' ORDER BY name',...args);
 const shifts=await rewardAll(env,'SELECT id,user_id,user_name,start_at,end_at,suspended_at,review_state,deleted_at FROM attendance_shifts WHERE deleted_at IS NULL AND start_at<? AND COALESCE(end_at,suspended_at,9223372036854775807)>?'+scope,bounds.end,bounds.start,...args);
 if(canManage)for(const r of shifts)if(!people.some(p=>p.userId===r.user_id))people.push({userId:r.user_id,name:r.user_name,role:'former'});
 const breaks=await rewardAll(env,"SELECT i.id,i.shift_id,i.user_id,i.start_at,i.end_at FROM job_time_intervals i WHERE i.kind='break' AND i.shift_id IN (SELECT value FROM json_each(?))",JSON.stringify(shifts.map(s=>s.id)));
 const pending=await rewardAll(env,"SELECT shift_id FROM attendance_corrections WHERE status='pending' AND shift_id IN (SELECT value FROM json_each(?))",JSON.stringify(shifts.map(s=>s.id)));
 const rates=(await rewardRows(env,REWARD_RATE,canManage?null:m.user_id)).map(r=>({...rewardParse(r),version:r.version}));
 const bonuses=(await rewardRows(env,REWARD_BONUS,canManage?null:m.user_id)).map(rewardParse);
 const audits=canManage?(await rewardRows(env,REWARD_AUDIT)).map(rewardParse).filter(r=>r.action==='rate'):[];
 const serializeRate=r=>canManage?r:{effectiveDate:r.effectiveDate,hourlyMinor:r.hourlyMinor};
 const serializeBonus=b=>canManage?b:{id:b.id,date:b.date,amountMinor:b.amountMinor};
 const result=people.map(person=>{
  const ownRates=rates.filter(r=>r.userId===person.userId).sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate));
  const ownBonuses=bonuses.filter(b=>b.userId===person.userId&&b.date.slice(0,7)===month).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt);
  const ownShifts=shifts.filter(s=>s.user_id===person.userId);
  const calculation=calculateAttendanceRewards({month,shifts:ownShifts,breaks:breaks.filter(b=>b.user_id===person.userId),rates:ownRates,bonuses:ownBonuses,pendingCorrections:pending.map(x=>x.shift_id),now});
  return {...person,...calculation,rates:ownRates.map(serializeRate),bonuses:ownBonuses.map(serializeBonus),...(canManage?{rateHistory:audits.filter(a=>a.userId===person.userId).sort((a,b)=>b.at-a.at).map(a=>({operationId:a.operationId,effectiveDate:a.after.effectiveDate,hourlyMinor:a.after.hourlyMinor,previousMinor:a.before?.hourlyMinor??null,reason:a.after.reason,at:a.at,by:a.actorId}))}:{})};
 });
 await rewardLiveActor(env,m,fail);
 // A concurrent visibility revocation must not expose employee amounts.
 if(!canManage&&!(await rewardControl(env)).showOwnRewards)return {...empty,showOwnRewards:false,settings:{showOwnRewards:false}};
 return {...empty,people:result};
}
const rewardManagerGate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=? AND role IN ('owner','administrator','admin')) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
async function rewardUpdate(env,m,{op,action,payload,version,month},h,builder){
 const {fail,json}=h,key=REWARD_AUDIT+op,hash=await subHash(JSON.stringify({action,...payload})),oldOp=await rewardOne(env,'SELECT value FROM settings WHERE key=?',key);
 const match=r=>{const a=rewardParse(r);if(a.actorId!==m.user_id||a.hash!==hash)fail(409,'Identifikátor patří jiné změně odměn.');};
 if(oldOp){match(oldOp);return json({...await rewardView(env,m,month,fail),replayed:true});}
 const cfg=await rewardControl(env);if(cfg.version!==version)fail(409,'Nastavení odměn změnil kolega. Obnovte přehled.');
 const {recordKey,before,after,guard='',args=[],userId,showOwnRewards=cfg.showOwnRewards}=await builder(),now=Date.now();
 const audit={action,userId:userId||null,operationId:op,actorId:m.user_id,at:now,hash,before,after};
 const fence=rewardManagerGate+' AND COALESCE((SELECT version FROM settings WHERE key=?),0)=?'+(guard?' AND ('+guard+')':'');
 const stmts=[env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,CASE WHEN '+fence+' THEN ? ELSE NULL END,1)').bind(key,m.user_id,m.role,REWARD_CONTROL,version,...args,JSON.stringify(audit)),env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1').bind(REWARD_CONTROL,JSON.stringify({showOwnRewards}))];
 if(recordKey)stmts.push(env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1').bind(recordKey,JSON.stringify(after)));
 try{await env.DB.batch(stmts);}catch(e){const replay=await rewardOne(env,'SELECT value FROM settings WHERE key=?',key);if(replay){match(replay);return json({...await rewardView(env,m,month,fail),replayed:true});}if(/constraint/i.test(e.message||''))fail(409,'Oprávnění, nastavení nebo uzavřený měsíc se změnily. Nic se neuložilo.');throw e;}
 return json(await rewardView(env,m,month,fail));
}
const rewardLockGate="NOT EXISTS(SELECT 1 FROM attendance_month_locks WHERE state='closed' AND start_at<? AND end_at>?)";
export async function handleAttendanceRewards(request,env,m,h){
 const {fail,json,body,validId,cleanText}=h,url=new URL(request.url),path=url.pathname,method=request.method;
 if(request.headers.get('x-work-diary-preview-role')||!rewardAllowed.includes(m.role))fail(403,'Odměny nejsou v této roli dostupné.');
 await rewardLiveActor(env,m,fail);
 if(path==='/api/attendance-rewards'&&method==='GET')return json(await rewardView(env,m,rewardMonthCheck(url.searchParams.get('month')||rewardToday().slice(0,7),fail),fail));
 if(!rewardManager(m))fail(403,'Odměny spravuje pouze vedení.');
 if(path==='/api/attendance-rewards/export'&&method==='GET')return json(await rewardView(env,m,rewardMonthCheck(url.searchParams.get('month')||rewardToday().slice(0,7),fail),fail));
 const isSettings=path==='/api/attendance-rewards/settings'&&method==='PUT',isRate=path==='/api/attendance-rewards/rates'&&method==='POST',isBonus=path==='/api/attendance-rewards/bonuses'&&method==='POST';
 if(!isSettings&&!isRate&&!isBonus)fail(405,'Nepodporovaná operace odměn.');
 const b=await body(request,10000);if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Zkontrolujte údaje odměny.');
 const op=validId(b.operationId),version=b.version,month=rewardMonthCheck(b.month||rewardToday().slice(0,7),fail);if(!Number.isSafeInteger(version)||version<0)fail(400,'Obnovte nastavení odměn.');
 if(isSettings){if(typeof b.showOwnRewards!=='boolean')fail(400,'Vyberte zobrazení vlastních odměn.');const payload={showOwnRewards:b.showOwnRewards};return rewardUpdate(env,m,{op,action:'settings',payload,version,month},h,async()=>({before:{showOwnRewards:(await rewardControl(env)).showOwnRewards},after:payload,showOwnRewards:b.showOwnRewards}));}
 const userId=validId(b.userId);if(!await rewardOne(env,rewardMemberQuery+' AND user_id=?',userId))fail(404,'Vyberte pracovníka týmu.');
 const reason=cleanText(b.reason||'',1000,true),memberGate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin','worker'))";
 if(isRate){
  const effectiveDate=rewardDateCheck(b.effectiveDate,fail),hourlyMinor=b.hourlyMinor;if(!Number.isSafeInteger(hourlyMinor)||hourlyMinor<0||hourlyMinor>100000000)fail(400,'Zadejte nezápornou hodinovou sazbu v Kč.');
  const payload={userId,effectiveDate,hourlyMinor,reason};
  return rewardUpdate(env,m,{op,action:'rate',payload,version,month},h,async()=>{
   const recordKey=REWARD_RATE+userId+':'+effectiveDate,previous=await rewardOne(env,'SELECT value FROM settings WHERE key=?',recordKey),next=await rewardOne(env,'SELECT key FROM settings WHERE key>? AND key<? ORDER BY key LIMIT 1',recordKey,REWARD_RATE+userId+':~'),start=rewardDateBounds(effectiveDate).start,end=next?rewardDateBounds(next.key.slice(-10)).start:Number.MAX_SAFE_INTEGER;
   return {recordKey,userId,before:previous?rewardParse(previous):null,after:{...payload,createdAt:Date.now(),createdBy:m.user_id},guard:memberGate+' AND '+rewardLockGate,args:[userId,end,start]};
  });
 }
 const date=rewardDateCheck(b.date,fail),amountMinor=b.amountMinor;if(date>rewardToday())fail(400,'Odměnu evidujte nejpozději k dnešnímu dni.');if(!Number.isSafeInteger(amountMinor)||amountMinor<=0||amountMinor>100000000000)fail(400,'Zadejte kladnou odměnu v Kč.');
 const payload={userId,date,amountMinor,reason};
 return rewardUpdate(env,m,{op,action:'bonus',payload,version,month},h,async()=>{const bounds=rewardDateBounds(date);return {recordKey:REWARD_BONUS+userId+':'+op,userId,before:null,after:{id:op,...payload,createdAt:Date.now(),createdBy:m.user_id},guard:memberGate+' AND '+rewardLockGate,args:[userId,bounds.end,bounds.start]};});
}
