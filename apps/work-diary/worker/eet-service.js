import * as eetWire from './eet/wire.js';
import {officeScope,officeManager,officeAll,officeOne} from './team-office.js';
import {workspaceJobScope} from './workspace-policy.js';

export function eetProfile(env,discipline){
 if(!['garden','irrigation'].includes(discipline))return null;
 try{
  const c=JSON.parse(env['EET_'+discipline.toUpperCase()]||'null');
  if(!c||!env.INSTALLATION_ID||c.installation!==env.INSTALLATION_ID||c.discipline!==discipline)return null;
  const from=Date.parse(c.from);
  if(!Number.isFinite(from)||from<Date.parse('2026-12-31T23:00:00Z'))return null;
  return {...c,from,enabled:env.EET_LIVE==='1'&&c.enabled===true&&Date.now()>=from,
   id:JSON.stringify([c.installation,discipline,c.eic,c.unit,c.register])};
 }catch{return null;}
}
export async function eetProfileInfo(env,discipline,wire=eetWire){
 const c=eetProfile(env,discipline);
 if(!c)return {discipline,enabled:false,configured:false};
 try{
  const {expires}=await wire.credentials(c);
  return {discipline,configured:true,enabled:c.enabled,expires,unit:c.unit,register:c.register};
 }catch{return {discipline,configured:false,enabled:false,invalid:true};}
}
const eetInsert='INSERT INTO eet_submissions(op,kind,profile,amount,occurred,actor,reason,created,due) ';
export function eetAuto(env,op,discipline,draft,actor,now){
 const c=eetProfile(env,discipline);
 if(!c?.enabled||c.auto!==true||!draft.candidate||Date.parse(draft.candidate.dat_trzby)<c.from)return null;
 return env.DB.prepare(eetInsert+' VALUES(?,?,?,?,?,?,?,?,?)').bind(op,'sale',c.id,Number(draft.candidate.celk_trzba.replace('.','')),draft.candidate.dat_trzby,actor,'auto',now,now);
}
export async function runEet(env,wire=eetWire){
 if(env.EET_LIVE!=='1')return;
 for(const discipline of ['garden','irrigation']){
  const c=eetProfile(env,discipline);
  if(!c?.enabled)continue;
  const status=await eetProfileInfo(env,discipline,wire);
  if(!status.enabled)continue;
  const rows=await officeAll(env,`SELECT d.*,(SELECT register FROM eet_register_snapshots WHERE operation_id=d.op) AS assignedRegister FROM eet_submissions d JOIN eet_outbox o ON o.operation_id=d.op
   WHERE o.discipline=? AND d.profile=? AND d.state IN ('pending','retry','sending') AND d.due<=?
   AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')
   AND (d.kind<>'replace' OR EXISTS(SELECT 1 FROM eet_submissions v WHERE v.op=d.op AND v.revision=d.revision AND v.kind='void' AND v.state='confirmed'))
   ORDER BY d.due,d.seq LIMIT 12`,discipline,c.id,Date.now());
  for(const row of rows){
   const now=Date.now(),uuid=crypto.randomUUID();
   const lease=await env.DB.prepare("UPDATE eet_submissions SET state='sending',attempts=attempts+1,due=?,uuid=? WHERE seq=? AND attempts=? AND due<=? AND state IN ('pending','retry','sending')").bind(now+90000,uuid,row.seq,row.attempts,now).run();
   if(!lease.meta.changes)continue;
   let result;
   try{result=await wire.transmit(row.assignedRegister?{...c,register:row.assignedRegister}:c,{...row,uuid,attempts:row.attempts+1});}
   catch{
    const next=Date.now()+Math.min(300000,5000*2**Math.min(6,row.attempts));
    await env.DB.prepare("UPDATE eet_submissions SET state='retry',notice='unverified',due=? WHERE seq=? AND uuid=? AND state='sending'").bind(next,row.seq,uuid).run();
    continue;
   }
   if(result.error){
    await env.DB.prepare("UPDATE eet_submissions SET state='blocked',notice=? WHERE seq=? AND uuid=? AND state='sending'").bind(result.error,row.seq,uuid).run();
   }else{
    await env.DB.prepare("UPDATE eet_submissions SET state='confirmed',pok=?,notice=?,confirmed=? WHERE seq=? AND uuid=? AND state='sending'").bind(result.pok,result.notice,Date.now(),row.seq,uuid).run();
   }
  }
 }
}
export async function eetPanel(request,env,m,h,wire=eetWire){
 const {fail,json}=h;
 if(!officeManager(m))fail(403,'Platby nejsou v této roli dostupné.');
 const s=officeScope(m,'o'),where=s.sql+' AND '+workspaceJobScope('j'),args=[...s.args,m.user_id];
 const source=' FROM eet_outbox o JOIN jobs j ON j.id=o.job_id LEFT JOIN eet_submissions d ON d.op=o.operation_id WHERE '+where;
 if(request.method==='GET'){
  const url=new URL(request.url),month=url.searchParams.get('month');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Neplatné datum.');
  if(url.searchParams.has('history')){
   const seq=Number(url.searchParams.get('history'));
   if(!Number.isSafeInteger(seq)||seq<1)fail(400,'Neplatné údaje platby.');
   const history=await officeAll(env,`SELECT a.id,a.seq,a.at,a.state,COALESCE(p.name,a.actor) actorName,a.uuid,a.notice,a.pok,a.reason
    FROM eet_history a JOIN eet_submissions d ON d.seq=a.seq JOIN eet_outbox o ON o.operation_id=d.op
    JOIN jobs j ON j.id=o.job_id LEFT JOIN members p ON p.user_id=a.actor
    WHERE ${where} AND a.seq=? ORDER BY a.id DESC LIMIT 500`,...args,seq);
   return json({history});
  }
  const offset=Math.min(1000000,Math.max(0,parseInt(url.searchParams.get('offset'))||0));
  if(url.searchParams.get('summary')==='1'){
   const summary=await officeOne(env,"SELECT count(*) n"+source+" AND (d.state IN ('blocked','retry') OR d.notice IS NOT NULL OR (d.seq IS NULL AND o.state='review') OR (d.state IN ('sending','pending') AND d.created<?))",...args,Date.now()-300000);
   return json({attention:summary.n});
  }
  const monthFilter=" AND EXISTS(SELECT 1 FROM office_records p WHERE p.operation_id='jobpay-'||o.operation_id AND substr(json_extract(p.data,'$.date'),1,7)=?)";
  const rows=await officeAll(env,`SELECT o.operation_id op,o.job_id jobId,j.title,o.discipline,o.state initial,o.created_at createdAt,o.draft,
   (SELECT sum(json_extract(p.data,'$.amountMinor')) FROM office_records p WHERE p.operation_id='jobpay-'||o.operation_id) total,
   d.seq,d.kind,d.amount,d.revision,
   (SELECT p.name FROM members p WHERE p.user_id=d.actor) actorName,
   (SELECT sum(v.amount) FROM eet_submissions v WHERE v.op=o.operation_id AND v.state='confirmed') remainingMinor,
   (SELECT max(v.seq) FROM eet_submissions v WHERE v.op=o.operation_id) latestSeq,
   d.occurred,d.pok,d.notice,d.state,d.reason,d.attempts,d.confirmed,d.profile,
   EXISTS(SELECT 1 FROM eet_submissions v WHERE v.op=o.operation_id AND v.kind='void') corrected`
   +source+monthFilter+' ORDER BY o.created_at DESC,o.operation_id,d.seq LIMIT 51 OFFSET ?',...args,month,offset);
  const stats=await officeOne(env,"SELECT count(*) n,sum(CASE WHEN d.state='confirmed' THEN 1 ELSE 0 END) ok,sum(CASE WHEN d.state IN ('blocked','retry') OR d.notice IS NOT NULL OR (d.seq IS NULL AND o.state='review') THEN 1 ELSE 0 END) attention"+source+monthFilter,...args,month);
  const pending=await officeOne(env,"SELECT count(*) n"+source+" AND (d.state IN ('blocked','retry','sending','pending') OR (d.seq IS NULL AND o.state IN ('review','held')))",...args);
  const allowed=m._workspace?m._workspace.disciplines.filter(x=>!m._workspace.selectedDiscipline||m._workspace.selectedDiscipline==='all'||x===m._workspace.selectedDiscipline):['irrigation','garden'];
  const profiles=await Promise.all(allowed.map(d=>eetProfileInfo(env,d,wire)));
  const items=rows.slice(0,50).map(({draft,profile,...r})=>{
   const c=eetProfile(env,r.discipline),d=JSON.parse(draft);
   return {...r,depositMinor:d.depositMinor||0,redeemMinor:d.redeemMinor||0,canAdjust:r.state==='confirmed'&&r.remainingMinor>0&&r.latestSeq===r.seq,issues:d.issues,time:d.candidate?.dat_trzby,active:profiles.some(p=>p.discipline===r.discipline&&p.enabled)&&(!profile||profile===c.id)};
  });
  return json({items,stats,unresolved:pending.n,profiles,more:rows.length>50});
 }
 if(request.method!=='POST')fail(405,'Nepodporovaná operace platby.');
 const b=await h.body(request,5000),op=h.validId(b.op),now=Date.now();
 const row=await officeOne(env,'SELECT o.*,d.seq,d.revision,(SELECT sum(v.amount) FROM eet_submissions v WHERE v.op=o.operation_id AND v.state=\'confirmed\') amount,d.state saleState,d.profile'+source+" AND o.operation_id=? ORDER BY d.seq DESC LIMIT 1",...args,op);
 if(!row)fail(404,'Zakázka není dostupná.');
 const c=eetProfile(env,row.discipline);
 if(!(await eetProfileInfo(env,row.discipline,wire)).enabled||row.profile&&row.profile!==c.id)fail(409,'Zkontrolujte nastavení EET.');
 const reason=h.cleanText(b.reason,200,true);
 if(!reason||b.confirm!==true)fail(400,'Potvrďte změnu a vyplňte důvod.');
 const guard="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=?) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active') AND EXISTS(SELECT 1 FROM eet_outbox o JOIN jobs j ON j.id=o.job_id WHERE o.operation_id=? AND "+where+")";
 const guardArgs=[m.user_id,m.role,op,...args];
 if(b.action==='retry'){
  const [result]=await env.DB.batch([
   env.DB.prepare("INSERT INTO eet_history(seq,at,state,actor,reason) SELECT seq,?,'manual_retry',?,? FROM eet_submissions WHERE op=? AND seq=? AND state='blocked' AND profile=? AND "+guard).bind(now,m.user_id,reason,op,b.seq,c.id,...guardArgs),
   env.DB.prepare("UPDATE eet_submissions SET state='retry',due=? WHERE op=? AND seq=? AND state='blocked' AND profile=? AND "+guard).bind(now,op,b.seq,c.id,...guardArgs)
  ]);
  if(!result.meta.changes)fail(409,'Záznam se změnil. Obnovte přehled.');
  h.waitUntil?.(runEet(env));return json({ok:true});
 }
 const insert=(kind,amount,occurred)=>env.DB.prepare('INSERT INTO eet_submissions(op,kind,profile,amount,occurred,actor,reason,created,due,revision) SELECT ?,?,?,?,?,?,?,?,?,? WHERE '+guard).bind(op,kind,c.id,amount,occurred,m.user_id,reason,now,now,row.seq?row.revision+1:0,...guardArgs);
 const entries=[],time=new Date(now).toISOString().slice(0,19)+'Z';
 if(b.action==='release'&&!row.seq){
  const draft=JSON.parse(row.draft);
  const at=draft.candidate?.dat_trzby||b.occurred;
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(at)||!Number.isFinite(Date.parse(at))||Date.parse(at)<c.from||Date.parse(at)>now||new Date(at).toISOString().slice(0,19)+'Z'!==at||draft.issues.some(v=>!['time','contact','remote_review'].includes(v)))fail(400,'Zkontrolujte čas a rozsah tržby.');
  const sum=await officeOne(env,"SELECT sum(json_extract(data,'$.amountMinor')) total FROM office_records WHERE operation_id=? AND job_id=? AND kind='money' AND status='paid' AND json_extract(data,'$.jobPayment')=1",'jobpay-'+op,row.job_id);
  if(!Number.isSafeInteger(sum.total)||sum.total<=0||sum.total>9999999999)fail(400,'Neplatné údaje platby.');
  entries.push(insert('sale',sum.total,at));
 }else if(['void','correct','partial'].includes(b.action)&&row.saleState==='confirmed'&&row.seq===b.seq&&row.amount>0){
  if(b.action==='partial'&&(!Number.isSafeInteger(b.amount)||b.amount<=0||b.amount>=row.amount))fail(400,'Částečné storno musí být nižší než zbývající částka.');
  entries.push(insert('void',b.action==='partial'?-b.amount:-row.amount,time));
  if(b.action==='correct'){
   if(!Number.isSafeInteger(b.amount)||b.amount<=0||b.amount>9999999999||b.amount===row.amount)fail(400,'Neplatné údaje platby.');
   entries.push(insert('replace',b.amount,time));
  }
 }else fail(409,'Záznam se změnil. Obnovte přehled.');
 try{
  const results=await env.DB.batch(entries);
  if(!results[0].meta.changes)fail(403,'Platby nejsou v této roli dostupné.');
 }catch(e){if(/unique constraint/i.test(e.message))fail(409,'Záznam se změnil. Obnovte přehled.');throw e;}
 h.waitUntil?.(runEet(env));return json({ok:true});
}
