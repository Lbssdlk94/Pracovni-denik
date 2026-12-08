import {workspaceDisciplineSql} from './workspace-policy.js';
import {workspaceWriteDiscipline} from './workspace-resources.js';
const managers=['owner','administrator','admin'];
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d;
const inquiry=r=>({id:r.id,name:r.name,phone:r.phone,email:r.email,address:r.address,description:r.description,discipline:r.discipline,status:r.status,jobId:r.job_id,version:r.version,createdAt:r.created_at});
const finance=r=>({id:r.id,kind:r.kind,amountMinor:r.amount_minor,date:r.date,title:r.title,note:r.note,userId:r.user_id,discipline:r.discipline,status:r.status,version:r.version,createdAt:r.created_at});
export async function handleOffice(request,env,m,h){
 const {fail,json,body,cleanText,validId}=h,url=new URL(request.url),path=url.pathname,method=request.method,manager=managers.includes(m.role),isInquiry=path.startsWith('/api/inquiries');
 if(request.headers.get('x-work-diary-preview-role'))fail(403,'Firemní agenda není dostupná v náhledu role.');
 if(isInquiry?!manager:!manager&&m.role!=='worker')fail(403,'Nemáte oprávnění k této agendě.');
 if(method!=='GET'&&m._workspace?.state==='read_only')fail(403,'Firma je pouze pro čtení.');
 const table=isInquiry?'work_inquiries':'work_finances',map=isInquiry?inquiry:finance;
 const access="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND "+workspaceDisciplineSql('r.discipline')+" AND "+(isInquiry?"actor.role IN ('owner','administrator','admin')":"(actor.role IN ('owner','administrator','admin') OR (actor.role='worker' AND r.user_id=actor.user_id AND r.kind IN ('purchase','advance')))")+")";
 const selected=m._workspace?.selectedDiscipline;
 const read=id=>env.DB.prepare('SELECT r.* FROM '+table+' r WHERE r.id=? AND '+access).bind(id,m.user_id).first();
 // Settlement ledger is independent of month filtering: carried balances never reset.
 if(path==='/api/finances/balances'||path==='/api/finances/settlements'){
  const scope=alias=>"EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND "+workspaceDisciplineSql(alias+'.discipline')+" AND (actor.role IN ('owner','administrator','admin') OR (actor.role='worker' AND "+alias+".user_id=actor.user_id)))";
  const where=alias=>scope(alias)+(selected&&selected!=='all'?' AND '+alias+'.discipline=?':'');
  const args=selected&&selected!=='all'?[m.user_id,selected]:[m.user_id];
  if(method==='GET'&&path.endsWith('/balances')){
   const entries=(await env.DB.prepare("SELECT r.user_id,r.discipline,SUM(CASE WHEN r.kind='advance' AND r.status='approved' THEN r.amount_minor ELSE 0 END) AS advances,SUM(CASE WHEN r.kind='purchase' AND r.status='approved' THEN r.amount_minor ELSE 0 END) AS purchases,SUM(CASE WHEN r.kind='purchase' AND r.status='pending' THEN r.amount_minor ELSE 0 END) AS pending,0 AS returned,0 AS reimbursed FROM work_finances r WHERE r.kind IN ('advance','purchase') AND "+where('r')+" GROUP BY r.user_id,r.discipline UNION ALL SELECT s.user_id,s.discipline,0,0,0,SUM(CASE WHEN s.direction='returned' THEN s.amount_minor ELSE 0 END),SUM(CASE WHEN s.direction='reimbursed' THEN s.amount_minor ELSE 0 END) FROM finance_settlements s WHERE "+where('s')+" GROUP BY s.user_id,s.discipline").bind(...args,...args).all()).results;
   const totals=new Map();
   for(const row of entries){const key=row.user_id+'|'+row.discipline;const value=totals.get(key)||{id:key,userId:row.user_id,discipline:row.discipline,advances:0,purchases:0,pending:0,returned:0,reimbursed:0};for(const field of ['advances','purchases','pending','returned','reimbursed'])value[field]+=Number(row[field]||0);totals.set(key,value);}
   const balances=[];for(const value of totals.values()){const member=await env.DB.prepare('SELECT name FROM members WHERE user_id=?').bind(value.userId).first();balances.push({...value,name:member?.name||'Bývalý pracovník',balance:value.advances-value.purchases-value.returned+value.reimbursed});}
   return json({balances});
  }
  if(method==='GET'&&path.endsWith('/settlements')){
   const rows=(await env.DB.prepare("SELECT s.id,s.user_id AS userId,s.discipline,s.direction,s.amount_minor AS amountMinor,s.date,s.note FROM finance_settlements s WHERE "+where('s')+" ORDER BY s.date DESC,s.created_at DESC LIMIT 501").bind(...args).all()).results;
   return json({items:rows.slice(0,500),partial:rows.length>500});
  }
  if(method!=='POST'||!path.endsWith('/settlements'))fail(405,'Nepodporovaná operace.');
  if(!manager)fail(403,'Vyúčtování potvrzuje správce.');
  const b=await body(request,12000),id=validId(b.id),userId=validId(b.userId);
  if(!['returned','reimbursed'].includes(b.direction)||!Number.isSafeInteger(b.amountMinor)||b.amountMinor<1||b.amountMinor>100000000000||!validDate(b.date))fail(400,'Neplatné vyúčtování.');
  const discipline=workspaceWriteDiscipline(m,b,null,fail)||'local',note=cleanText(b.note??'',2000);
  const old=await env.DB.prepare('SELECT * FROM finance_settlements s WHERE s.id=? AND '+scope('s')).bind(id,m.user_id).first();
  if(old){if(old.user_id!==userId||old.discipline!==discipline||old.direction!==b.direction||old.amount_minor!==b.amountMinor||old.date!==b.date||old.note!==note)fail(409,'ID vyúčtování již existuje.');return json({id,replayed:true});}
  // The balance check and insertion share one SQL statement, so concurrent
  // settlements cannot return or reimburse the same money twice.
  const balance="COALESCE((SELECT SUM(CASE kind WHEN 'advance' THEN amount_minor WHEN 'purchase' THEN -amount_minor ELSE 0 END) FROM work_finances WHERE user_id=? AND discipline=? AND status='approved'),0)+COALESCE((SELECT SUM(CASE direction WHEN 'returned' THEN -amount_minor ELSE amount_minor END) FROM finance_settlements WHERE user_id=? AND discipline=?),0)";
  const gate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))";
  const target="EXISTS(SELECT 1 FROM members WHERE user_id=?)";
  const result=await env.DB.prepare("INSERT OR IGNORE INTO finance_settlements(id,user_id,discipline,direction,amount_minor,date,note,created_at,created_by) SELECT ?,?,?,?,?,?,?,?,? WHERE "+gate+" AND "+target+" AND "+(b.direction==='returned'?'('+balance+')>=?':'-('+balance+')>=?')).bind(id,userId,discipline,b.direction,b.amountMinor,b.date,note,Date.now(),m.user_id,m.user_id,userId,userId,discipline,userId,discipline,b.amountMinor).run();
  if(!result.meta.changes)fail(409,'Částka překračuje aktuální zůstatek nebo se změnilo oprávnění. Obnovte přehled.');
  return json({id});
 }
 const receiptMatch=path.match(/^\/api\/finances\/([-\w]{1,100})\/receipts(?:\/([-\w]{1,100}))?$/);
 if(receiptMatch){
  const [,financeId,receiptId]=receiptMatch,entry=await read(financeId);
  if(!entry)fail(404,'Záznam nenalezen.');
  if(method==='GET'){
   if(!receiptId){const rows=(await env.DB.prepare('SELECT id,type,size FROM finance_receipts WHERE finance_id=? ORDER BY created_at').bind(financeId).all()).results;return json({receipts:rows});}
   const r=await env.DB.prepare('SELECT * FROM finance_receipts WHERE id=? AND finance_id=?').bind(receiptId,financeId).first();
   if(!r)fail(404,'Účtenka nenalezena.');
   const obj=await env.BUCKET.get(r.object_key);if(!obj||!await read(financeId))fail(404,'Účtenka není dostupná.');
   return new Response(obj.body,{headers:{'content-type':r.type,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  }
  if(method!=='PUT'||!receiptId)fail(405,'Nepodporovaná operace.');
  if(h.features?.photoUploads===false)fail(403,'Fotografie jsou vypnuté.');
  if(!['purchase','expense'].includes(entry.kind)||!manager&&(entry.user_id!==m.user_id||entry.status!=='pending'))fail(403,'Účtenku lze přidat k vlastnímu čekajícímu nákupu nebo výdaji správce.');
  const bytes=await h.boundedBytes(request,8*1024*1024),type=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':'';
  if(!type)fail(400,'Vyberte fotografii JPG do 8 MB.');
  const old=await env.DB.prepare('SELECT * FROM finance_receipts WHERE id=?').bind(receiptId).first();
  if(old){if(old.finance_id!==financeId)fail(409,'ID účtenky už existuje.');const obj=await env.BUCKET.get(old.object_key);if(!obj)fail(409,'Soubor chybí.');const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).join(',');if(await hash(await obj.arrayBuffer())!==await hash(bytes))fail(409,'Pod tímto ID je jiná fotografie.');return json({id:receiptId,replayed:true});}
  const key='finance-receipts/'+financeId+'/'+crypto.randomUUID();
  await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:type}});
  try{
   const gate="EXISTS(SELECT 1 FROM work_finances r WHERE r.id=? AND "+access+" AND r.kind IN ('purchase','expense') AND (EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) OR r.user_id=? AND r.status='pending'))";
   const result=await env.DB.prepare('INSERT OR IGNORE INTO finance_receipts(id,finance_id,object_key,type,size,created_at,created_by) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM finance_receipts WHERE finance_id=?)<5 AND '+gate).bind(receiptId,financeId,key,type,bytes.length,Date.now(),m.user_id,financeId,financeId,m.user_id,m.user_id,m.user_id).run();
   if(!result.meta.changes)fail(409,'Nejvýše pět účtenek nebo se změnilo oprávnění.');
  }catch(e){await env.BUCKET.delete(key);throw e;}
  return json({id:receiptId});
 }
 const match=path.match(/^\/api\/(inquiries|finances)(?:\/([-\w]{1,100}))?$/);
 if(!match)fail(404,'Záznam nenalezen.');
 if(method==='GET'&&!match[2]){
  const clauses=[access],args=[m.user_id],month=url.searchParams.get('month');
  if(selected&&selected!=='all'){clauses.push('r.discipline=?');args.push(selected);}
  if(!isInquiry&&month){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))fail(400,'Neplatný měsíc.');clauses.push('r.date LIKE ?');args.push(month+'-%');}
  const rows=(await env.DB.prepare('SELECT r.* FROM '+table+' r WHERE '+clauses.join(' AND ')+' ORDER BY '+(isInquiry?'r.created_at':'r.date')+' DESC,r.id LIMIT 501').bind(...args).all()).results;
  return json({items:rows.slice(0,500).map(map),partial:rows.length>500});
 }
 const id=validId(match[2]||'');if(method==='GET'){const row=await read(id);if(!row)fail(404,'Záznam nenalezen.');return json({item:map(row)});}
 const b=await body(request,12000);if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Neplatný záznam.');
 const old=await read(id),now=Date.now();
 // Atomic conversion: deterministic job ID plus version fence. No separate
 // client-side create/link sequence that could leave an orphan or duplicate.
 if(isInquiry&&method==='POST'){
  if(!old)fail(404,'Poptávka nenalezena.');
  if(old.job_id)return json({item:map(old),replayed:true});
  if(h.features?.jobs===false)fail(403,'Zakázky jsou vypnuté.');
  if(old.status==='rejected')fail(409,'Zamítnutou poptávku nejprve znovu otevřete.');
  if(b.version!==old.version)fail(409,'Poptávka se mezitím změnila.');
  const jobType=b.jobType||'survey';if(!['survey','installation','service'].includes(jobType))fail(400,'Vyberte druh zakázky.');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('inquiry:'+id));
  const jobId='inq_'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const title=cleanText(b.title??('Poptávka – '+old.name).slice(0,120),120,true);
  const description=[old.description,old.phone?'Telefon: '+old.phone:'',old.email?'E-mail: '+old.email:''].filter(Boolean).join('\n').slice(0,4000);
  const discipline=m._workspace?old.discipline:null;
  const gate='EXISTS(SELECT 1 FROM work_inquiries r WHERE r.id=? AND r.version=? AND r.job_id IS NULL AND r.status<>\'rejected\' AND '+access+')';
  const insert=env.DB.prepare("INSERT OR IGNORE INTO jobs(id,discipline,title,job_type,description,address,customer_name,assigned_to,assigned_name,due_date,status,created_at,updated_at,created_by,updated_by,service_operation) SELECT ?,?,?,?,?,?,?,'','','','planned',?,?,?,?,? WHERE "+gate).bind(jobId,discipline,title,jobType,description,old.address,old.name,now,now,m.user_id,m.user_id,'inquiry:'+id,id,b.version,m.user_id);
  const link=env.DB.prepare("UPDATE work_inquiries AS r SET status='converted',job_id=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND job_id IS NULL AND status<>'rejected' AND "+access+" AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND service_operation=? AND deleted=0)").bind(jobId,now,id,b.version,m.user_id,jobId,'inquiry:'+id);
  await env.DB.batch([insert,link]);
  const saved=await read(id);if(!saved||saved.job_id!==jobId)fail(409,'Poptávku se nepodařilo převést. Obnovte seznam.');
  return json({item:map(saved)});
 }

 if(method==='PUT'){
  if(old){if(b.version!==0)fail(409,'Záznam již existuje.');return json({item:map(old),replayed:true});}
  if(b.version!==0)fail(409,'Záznam již neexistuje.');
  const discipline=workspaceWriteDiscipline(m,b,null,fail)||'local';
  const gate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ("+(manager?"'owner','administrator','admin'":"'worker'")+"))";
  let result;
  if(isInquiry){
   const name=cleanText(b.name,160,true),description=cleanText(b.description,4000,true),phone=cleanText(b.phone??'',80),email=cleanText(b.email??'',254),address=cleanText(b.address??'',500);
   result=await env.DB.prepare("INSERT OR IGNORE INTO work_inquiries(id,name,phone,email,address,description,discipline,created_at,updated_at,created_by) SELECT ?,?,?,?,?,?,?,?,?,? WHERE "+gate).bind(id,name,phone,email,address,description,discipline,now,now,m.user_id,m.user_id).run();
  }else{
   const kind=b.kind;if(!(manager?['income','expense','purchase','advance']:['purchase']).includes(kind))fail(403,'Tento typ záznamu nemůžete založit.');
   if(!Number.isSafeInteger(b.amountMinor)||b.amountMinor<1||b.amountMinor>100000000000||!validDate(b.date))fail(400,'Zadejte platnou částku a datum.');
   const userId=manager&&['purchase','advance'].includes(kind)?validId(b.userId||m.user_id):m.user_id;
   if(!await env.DB.prepare("SELECT user_id FROM members WHERE user_id=?").bind(userId).first())fail(400,'Vyberte člena týmu.');
   const title=cleanText(b.title,160,true),note=cleanText(b.note??'',2000),status=manager?'approved':'pending';
   result=await env.DB.prepare("INSERT OR IGNORE INTO work_finances(id,kind,amount_minor,date,title,note,user_id,discipline,status,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE "+gate).bind(id,kind,b.amountMinor,b.date,title,note,userId,discipline,status,now,m.user_id).run();
  }
  if(!result.meta.changes)fail(409,'Záznam nelze založit.');
  if(isInquiry&&h.features?.notifications!==false){
   await env.DB.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?||':'||actor.user_id,actor.user_id,'inquiry_new',r.id,'Nová poptávka','V evidenci je nová poptávka k vyřízení.',? FROM members actor JOIN work_inquiries r ON r.id=? WHERE actor.role IN ('owner','administrator','admin') AND "+workspaceDisciplineSql('r.discipline','actor','notifications')).bind('inquiry-new:'+id,now,id).run();
  }
 }else if(method==='PATCH'){
  if(!manager||!old)fail(403,'Změnu potvrzuje správce.');
  if(b.version!==old.version)fail(409,'Záznam mezitím změnil kolega.');
  if(isInquiry){
   if(!['new','contacted','rejected','converted'].includes(b.status))fail(400,'Neplatný stav.');
   if(old.job_id)fail(409,'Poptávka již byla převedena.');
   let jobId=null;
   if(b.status==='converted'){
    jobId=validId(b.jobId);const job=await env.DB.prepare("SELECT id,discipline FROM jobs WHERE id=? AND deleted=0").bind(jobId).first();
    if(!job||m._workspace&&job.discipline!==old.discipline)fail(400,'Zakázka není dostupná ve stejném oboru.');
   }
   const result=await env.DB.prepare("UPDATE work_inquiries AS r SET status=?,job_id=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND "+access).bind(b.status,jobId,now,id,b.version,m.user_id).run();
   if(!result.meta.changes)fail(409,'Záznam se změnil.');
  }else{
   if(!['approved','rejected'].includes(b.status)||old.status!=='pending')fail(400,'Lze rozhodnout pouze o čekajícím záznamu.');
   const result=await env.DB.prepare("UPDATE work_finances AS r SET status=?,version=version+1 WHERE id=? AND version=? AND "+access+" AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin'))").bind(b.status,id,b.version,m.user_id,m.user_id).run();
   if(!result.meta.changes)fail(409,'Záznam se změnil.');
  }
 }else fail(405,'Nepodporovaná operace.');
 const saved=await read(id);if(!saved)fail(404,'Záznam již není dostupný.');return json({item:map(saved)});
}
