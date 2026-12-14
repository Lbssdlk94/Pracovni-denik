import {eetHoldStatement} from './eet-draft.js';
import {officeManager} from './team-office.js';

function cgConfig(env,discipline){
 if(!['garden','irrigation'].includes(discipline))return null;
 const prefix='COMGATE_'+discipline.toUpperCase()+'_';
 const mode=env[prefix+'MODE'],merchant=env[prefix+'MERCHANT'],secret=env[prefix+'SECRET'];
 return ['test','live'].includes(mode)&&merchant&&secret?{mode,merchant,secret}:null;
}
export function comgateMode(env,discipline){return cgConfig(env,discipline)?.mode||null;}
async function cgApi(cfg,transId,input){
 const url='https://payments.comgate.cz/v2.0/payment'+(transId?'/transId/'+encodeURIComponent(transId):'')+'.json';
 const response=await fetch(url,{method:input?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Basic '+btoa(cfg.merchant+':'+cfg.secret),'Content-Type':'application/json'},
  body:input?JSON.stringify(input):undefined});
 if(!response.ok)throw Error('Comgate HTTP');
 const result=await response.json();
 if(![0,'0'].includes(result.code))throw Error('Comgate API');
 return result;
}
function cgValidId(id){return typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);}
function cgValidUrl(value){
 const url=new URL(value);
 return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&/^(payments|pay1|pay2)\.comgate\.(cz|eu)$/.test(url.hostname);
}
function cgPublic(row){
 return {state:row.state,amountMinor:row.amount_minor,mode:row.mode,id:row.id,
  redirect:row.state==='pending'?row.redirect:null,contactMode:row.contact_mode};
}
// Comgate status supplies no guaranteed time of receipt. Keep the date of
// recognition in the ledger and hold for EET review until time is reconciled.
function cgLedger(db,row,now){
 const op=row.id,id='jobpay-'+op+'-0',operation='jobpay-'+op;
 const entry={title:'Comgate',direction:'income',amountMinor:row.amount_minor,
  date:new Date(now).toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}),category:'services',
  jobPayment:true,method:'gateway',receivedAt:now,contactMode:row.contact_mode,paidAt:null,transactionId:row.trans_id};
 const data=JSON.stringify(entry);
 return [
  db.prepare("INSERT INTO office_records(id,kind,owner_id,discipline,job_id,status,data,version,created_at,updated_at,updated_by,operation_id) VALUES(?,'money',?,?,?,'paid',?,1,?,?,?,?)").bind(id,row.owner_id,row.discipline,row.job_id,data,now,now,row.owner_id,operation),
  db.prepare("INSERT INTO office_events(id,record_id,actor_id,action,at,after_data) VALUES(?,?,?,'job_payment',?,?)").bind(id,id,row.owner_id,now,JSON.stringify({status:'paid',data:entry})),
  eetHoldStatement(db,op,{id:row.job_id,discipline:row.discipline},now,[{operation_id:operation,id,job_id:row.job_id,discipline:row.discipline,data,kind:'money',status:'paid'}])
 ];
}
async function cgCheck(db,row,cfg){
 if(!row||row.mode!==cfg.mode||row.merchant!==cfg.merchant)throw Error('Comgate scope');
 if(row.state!=='pending')return row;
 const s=await cgApi(cfg,row.trans_id);
 if(s.transId!==row.trans_id||s.curr!=='CZK'||s.refId!==row.id||String(s.price)!==String(row.amount_minor)||
    String(s.test)!==String(row.mode==='test')||!['PAID','CANCELLED','PENDING','AUTHORIZED'].includes(s.status))throw Error('Comgate mismatch');
 const state=s.status==='PAID'?'paid':s.status==='CANCELLED'?'cancelled':'pending',now=Date.now();
 const update=db.prepare("UPDATE comgate_payments SET state=?,checked_at=?,redirect=CASE WHEN ?='pending' THEN redirect ELSE NULL END WHERE id=? AND state='pending'").bind(state,now,state,row.id);
 const read=()=>db.prepare('SELECT * FROM comgate_payments WHERE id=?').bind(row.id).first();
 if(state==='paid'&&row.mode==='live'){
  // Unique operation + conditional state transition serialize duplicate notifications.
  try{
   await db.batch([update,db.prepare("INSERT INTO job_payment_actions(id,kind,actor_id,hash,created_at,valid) SELECT ?, 'gateway',?,?,?, CASE WHEN EXISTS(SELECT 1 FROM comgate_payments WHERE id=? AND state='paid') THEN 1 ELSE 0 END").bind(row.id,row.owner_id,row.trans_id,now,row.id),...cgLedger(db,row,now)]);
  }catch(err){if((await read())?.state!=='paid')throw err;}
 }else await update.run();
 return read();
}
export async function handleComgate(request,env,m,h,job){
 const {fail,json}=h,cfg=cgConfig(env,job.discipline),db=env.DB;
 if(!cfg||!['owner','administrator','admin','worker'].includes(m.role))fail(403,'Platby nejsou v této roli dostupné.');
 const b=await h.body(request,4096);
 if(b?.mode!==cfg.mode)fail(409,'Obnovte platby zakázky.');
 const get=()=>db.prepare('SELECT * FROM comgate_payments WHERE id=? AND job_id=? AND discipline=? AND mode=? AND merchant=?').bind(b.id,job.id,job.discipline,cfg.mode,cfg.merchant).first();
 if(!['create','check','current'].includes(b.action)||b.action!=='current'&&!/^cg-[0-9a-f-]{36}$/.test(b.id))fail(400,'Neplatné údaje platby.');
 // The create call times out after 10s. No redirect is returned until the pending state is durable.
 if(b.action!=='check')await db.prepare("UPDATE comgate_payments SET state='failed' WHERE job_id=? AND discipline=? AND mode=? AND merchant=? AND state='creating' AND created_at<?").bind(job.id,job.discipline,cfg.mode,cfg.merchant,Date.now()-120000).run();
 const existing=b.action==='current'?await db.prepare("SELECT * FROM comgate_payments WHERE job_id=? AND discipline=? AND mode=? AND merchant=? AND state IN ('creating','pending')").bind(job.id,job.discipline,cfg.mode,cfg.merchant).first():await get();
 if(existing){
  if(existing.owner_id!==m.user_id&&!officeManager(m))fail(409,'Odkaz už vystavil jiný technik.');
  if(b.action==='create'&&(existing.amount_minor!==b.amountMinor||existing.contact_mode!==b.contactMode))fail(409,'Neplatné údaje platby.');
  try{return json(cgPublic(b.action==='check'?await cgCheck(db,existing,cfg):existing));}
  catch{fail(502,'Ověření platby selhalo. Zkuste to znovu.');}
 }
 if(b.action==='current')return json({state:'empty'});
 if(b.action!=='create'||!Number.isSafeInteger(b.amountMinor)||b.amountMinor<=0||b.amountMinor>2147483647||
   !['onsite','remote'].includes(b.contactMode)||typeof b.email!=='string'||b.email.length>254||!/^\S+@\S+\.\S+$/.test(b.email))fail(400,'Neplatné údaje platby.');
 // Reserve a single pending link per job before contacting the provider.
 try{await db.prepare("INSERT INTO comgate_payments(id,job_id,owner_id,discipline,merchant,mode,amount_minor,contact_mode,state,created_at) VALUES(?,?,?,?,?,?,?,?,'creating',?)").bind(b.id,job.id,m.user_id,job.discipline,cfg.merchant,cfg.mode,b.amountMinor,b.contactMode,Date.now()).run();}
 catch{fail(409,'Obnovte platby zakázky.');}
 try{
  const c=await cgApi(cfg,null,{test:cfg.mode==='test',price:b.amountMinor,curr:'CZK',label:'Servis',refId:b.id,method:'CARD_ALL',email:b.email,expirationTime:b.contactMode==='onsite'?'30m':'2d'});
  if(!cgValidId(c.transId)||!cgValidUrl(c.redirect))throw Error('Comgate redirect');
  await db.prepare("UPDATE comgate_payments SET state='pending',trans_id=?,redirect=? WHERE id=? AND state='creating'").bind(c.transId,c.redirect,b.id).run();
  return json(cgPublic(await get()));
 }catch{
  // No redirect was released. Never retry a create with the same operation ID.
  await db.prepare("UPDATE comgate_payments SET state='failed' WHERE id=? AND state='creating'").bind(b.id).run();
  fail(502,'Odkaz se nepodařilo vytvořit. Obnovte platby zakázky.');
 }
}
export async function comgateWebhook(request,env){
 const reject=status=>new Response(null,{status});
 if(request.method!=='POST'||!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reject(400);
 if(Number(request.headers.get('content-length'))>16384||!request.body)return reject(413);
 let b;
 try{
  const reader=request.body.getReader(),decoder=new TextDecoder();let size=0,raw='';
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();return reject(413);}raw+=decoder.decode(value,{stream:true});}
  b=JSON.parse(raw+decoder.decode());
 }catch{return reject(400);}
 if(!cgValidId(b?.transId)||typeof b.secret!=='string')return reject(400);
 const row=await env.DB.prepare('SELECT * FROM comgate_payments WHERE trans_id=?').bind(b.transId).first();
 const cfg=row&&cgConfig(env,row.discipline);
 if(!cfg||b.refId!==row.id||String(b.merchant)!==cfg.merchant||b.secret!==cfg.secret)return reject(403);
 try{
  const checked=await cgCheck(env.DB,row,cfg);
  if(checked.state==='pending'&&b.status!=='AUTHORIZED')return reject(503);
  return new Response('OK');
 }catch{return reject(503);}
}
