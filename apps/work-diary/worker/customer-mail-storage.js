import {customerMailSyncEnabled,syncCustomerMailbox,customerMailSendPilotEnabled,sendCustomerMailPilotReply} from './customer-mail-sync.js';
// Staged data contract only. Nothing schedules, fetches, authenticates to a
// mailbox or transmits email. A future authenticated connector must call the
// normalized ingestion function internally, never through a public route.
import {workspaceDisciplineSql} from './workspace-policy.js';
const mbManagers=['owner','administrator','admin'];
const mbCompanies=['irrigation','garden'];
const mbHash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('');
const mbOne=(db,sql,...params)=>db.prepare(sql).bind(...params).first();
const mbAll=async(db,sql,...params)=>(await db.prepare(sql).bind(...params).all()).results;
function mbText(v,max,required=false){if(typeof v!=='string'||v.length>max||required&&!v.trim()||v.includes('\0'))throw new TypeError('Invalid staged mail data');return v;}
function mbAddress(v){const s=mbText(v,254,true).trim().toLowerCase();if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s))throw new TypeError('Invalid staged mail data');return s;}
function mbAddresses(v){if(!Array.isArray(v)||v.length>40)throw new TypeError('Invalid staged mail data');return [...new Set(v.map(mbAddress))].sort();}
function mbUid(v){if(!Number.isSafeInteger(v)||v<1||v>4294967295)throw new TypeError('Invalid staged mail data');return v;}
function mbKeys(v,allowed){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))throw new TypeError('Invalid staged mail data');}
export const mbGrant=(alias,flag)=>"EXISTS(SELECT 1 FROM customer_mailbox_grants gg JOIN members actor ON actor.user_id=gg.user_id WHERE gg.mailbox_id="+alias+".id AND gg.user_id=? AND gg."+flag+"=1 AND actor.role IN ('owner','administrator','admin') AND "+workspaceDisciplineSql(alias+'.discipline','actor','customers')+")";
const mbBoxDto=r=>({id:r.id,address:r.address,label:r.label,discipline:r.discipline,version:r.version,status:'staged',lastSyncAt:null,sendEnabled:false});
const mbMessageDto=(r,detail=false)=>({id:r.id,mailboxId:r.mailbox_id,subject:r.subject,occurredAt:r.occurred_at,direction:r.direction,customerId:r.customer_id,discipline:r.business_discipline??r.discipline,jobId:r.job_id??null,linkReason:r.reason,linkVersion:r.link_version,...(detail?{from:r.from_address,to:JSON.parse(r.recipients),cc:JSON.parse(r.cc),messageId:r.message_id,references:JSON.parse(r.references_json),text:r.text_body}: {})});
// Source grants and business access are independent. Obojí requires both
// disciplines on the customer and both licenses; it never grants mailbox access.
export const mbBusinessScope="COALESCE(r.business_discipline,r.discipline)";
const mbCompanyMembership=(kind,feature)=>"EXISTS(SELECT 1 FROM customer_disciplines cd WHERE cd.customer_id=r.customer_id AND cd.discipline='"+kind+"' AND "+workspaceDisciplineSql('cd.discipline','actor',feature)+")";
export const mbRecordScope=()=>"(r.customer_id IS NULL OR EXISTS(SELECT 1 FROM customers c JOIN members actor ON actor.user_id=? WHERE c.id=r.customer_id AND c.deleted=0 AND (("+mbBusinessScope+"='irrigation' AND "+mbCompanyMembership('irrigation','customers')+") OR ("+mbBusinessScope+"='garden' AND "+mbCompanyMembership('garden','customers')+") OR ("+mbBusinessScope+"='both' AND "+mbCompanyMembership('irrigation','customers')+" AND "+mbCompanyMembership('garden','customers')+")) AND (r.job_id IS NULL OR EXISTS(SELECT 1 FROM jobs j WHERE j.id=r.job_id AND j.customer_id=c.id AND j.deleted=0 AND ("+mbBusinessScope+"=j.discipline OR "+mbBusinessScope+"='both') AND "+workspaceDisciplineSql('j.discipline','actor','jobs')+"))))";
export const mbAccessSnapshot=async(db,id)=>JSON.stringify(await mbAll(db,'SELECT mailbox_id,version,can_read,can_draft,can_manage FROM customer_mailbox_grants WHERE user_id=? ORDER BY mailbox_id',id));
const mbRead=async(db,actor,box,id)=>mbOne(db,"SELECT r.* FROM customer_mail_messages r JOIN customer_mailboxes b ON b.id=r.mailbox_id WHERE b.id=? AND r.id=? AND "+mbGrant('b','can_read')+" AND "+mbRecordScope(),box,id,actor,actor);
async function mbMatch(db,mailbox,item){
 // Thread references are hints, never a reason to choose among ambiguous
 // customers. An unknown or conflicting known thread stays unassigned.
 const refs=item.references;
 if(refs.length){
  const rows=await mbAll(db,'SELECT DISTINCT r.customer_id,COALESCE(r.business_discipline,r.discipline) AS business_discipline,r.job_id FROM customer_mail_messages r WHERE r.mailbox_id=? AND r.message_id IN ('+refs.map(()=>'?').join(',')+')',mailbox.id,...refs);
  if(rows.length){
   // An exact local thread inherits its business classification and work
   // link, not the mailbox's default company. The read gate rechecks them.
   if(rows.length===1&&rows[0].customer_id)return {customerId:rows[0].customer_id,business:rows[0].business_discipline,jobId:rows[0].job_id,reason:'thread'};
   return {customerId:null,reason:'ambiguous'};
  }
 }
 const addresses=(item.direction==='incoming'?[item.from]:[...item.to,...item.cc]).filter(a=>a!==mailbox.address);
 if(!addresses.length)return {customerId:null,reason:'unmatched'};
 if(addresses.length>40)return {customerId:null,reason:'ambiguous'}; // D1 parameter budget and conservative multi-recipient matching
 const rows=await mbAll(db,"SELECT DISTINCT c.id,EXISTS(SELECT 1 FROM customer_disciplines cd WHERE cd.customer_id=c.id AND cd.discipline=?) AS company_match FROM customers c WHERE c.deleted=0 AND c.directory_archived=0 AND (lower(trim(c.email)) IN ("+addresses.map(()=>'?').join(',')+") OR EXISTS(SELECT 1 FROM json_each(c.contacts) x WHERE lower(trim(json_extract(x.value,'$.email'))) IN ("+addresses.map(()=>'?').join(',')+"))) LIMIT 2",mailbox.discipline,...addresses,...addresses);
 if(rows.length===1&&rows[0].company_match)return {customerId:rows[0].id,reason:'unique_address'};
 return {customerId:null,reason:rows.length?'ambiguous':'unmatched'};
}
// Accept already parsed, normalized synthetic/connector data; no raw MIME
// processor, HTML, provider credentials, or attachment content is accepted.
// fingerprint represents the normalized immutable message envelope/body plus
// attachment hashes. The same message moving folders has one canonical record.
export async function ingestStagedCustomerMail(env,mailboxId,raw){
 mbKeys(raw,['folder','uidValidity','uid','messageId','references','direction','from','to','cc','subject','text','occurredAt','attachments']);
 const db=env.DB,mailbox=await mbOne(db,'SELECT * FROM customer_mailboxes WHERE id=?',mailboxId);
 if(!mailbox||!mbCompanies.includes(mailbox.discipline))throw new TypeError('Unknown staged mailbox');
 const folder=mbText(raw.folder,256,true),uidValidity=mbUid(raw.uidValidity),uid=mbUid(raw.uid);
 if(!['incoming','outgoing'].includes(raw.direction)||!Number.isSafeInteger(raw.occurredAt)||raw.occurredAt<1||raw.occurredAt>4102444800000||!Array.isArray(raw.references)||raw.references.length>30||!Array.isArray(raw.attachments)||raw.attachments.length>20)throw new TypeError('Invalid staged mail data');
 const messageId=raw.messageId==null?null:mbText(raw.messageId,300,true).trim();
 const attachments=raw.attachments.map(a=>{mbKeys(a,['name','mime','size','sha256']);if(!Number.isSafeInteger(a.size)||a.size<0||a.size>25000000||typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256))throw new TypeError('Invalid staged mail data');return {name:mbText(a.name,200,true),mime:mbText(a.mime,120,true),size:a.size,sha256:a.sha256};});
 const item={messageId,references:[...new Set(raw.references.map(v=>mbText(v,300,true).trim()))],direction:raw.direction,from:mbAddress(raw.from),to:mbAddresses(raw.to),cc:mbAddresses(raw.cc),subject:mbText(raw.subject,500),text:mbText(raw.text,250000),occurredAt:raw.occurredAt,attachments};
 const fingerprint=await mbHash(JSON.stringify(item)),id='mail-'+await mbHash(mailboxId+'\n'+fingerprint);
 const observation=await mbOne(db,'SELECT * FROM customer_mail_observations WHERE mailbox_id=? AND folder=? AND uid_validity=? AND uid=?',mailboxId,folder,uidValidity,uid);
 if(observation){if(observation.fingerprint!==fingerprint)throw new Error('Staged mail observation conflict');return {id:observation.message_record_id,replayed:true};}
 const existing=await mbOne(db,'SELECT id FROM customer_mail_messages WHERE mailbox_id=? AND fingerprint=?',mailboxId,fingerprint);
 const link=existing?{customerId:null,reason:'unmatched'}:await mbMatch(db,mailbox,item);
 const stmts=[db.prepare('INSERT OR IGNORE INTO customer_mail_messages(id,mailbox_id,fingerprint,message_id,references_json,direction,from_address,recipients,cc,subject,text_body,occurred_at,created_at,customer_id,discipline,business_discipline,job_id,reason) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,mailboxId,fingerprint,messageId,JSON.stringify(item.references),item.direction,item.from,JSON.stringify(item.to),JSON.stringify(item.cc),item.subject,item.text,item.occurredAt,Date.now(),link.customerId,link.customerId?mailbox.discipline:null,link.business??null,link.jobId??null,link.reason)];
 // The UID tuple insert is deliberately strict: a competing different
 // observation must roll back the canonical record and all metadata.
 stmts.push(db.prepare('INSERT INTO customer_mail_observations(mailbox_id,folder,uid_validity,uid,message_record_id,fingerprint) VALUES(?,?,?,?,?,?)').bind(mailboxId,folder,uidValidity,uid,id,fingerprint));
 for(let i=0;i<attachments.length;i++){const a=attachments[i];stmts.push(db.prepare('INSERT OR IGNORE INTO customer_mail_attachments(id,message_record_id,name,mime,size,sha256) VALUES(?,?,?,?,?,?)').bind(id+'-'+i,id,a.name,a.mime,a.size,a.sha256));}
 try{await db.batch(stmts);}catch(error){const observed=await mbOne(db,'SELECT * FROM customer_mail_observations WHERE mailbox_id=? AND folder=? AND uid_validity=? AND uid=?',mailboxId,folder,uidValidity,uid);if(!observed||observed.fingerprint!==fingerprint)throw error;return {id:observed.message_record_id,replayed:true};}
 return {id,replayed:!!existing};
}
async function mbHandle(request,env,m,h){
 const {fail,json,body,validId,expectedVersion}=h,db=env.DB,path=new URL(request.url),parts=path.pathname.split('/').slice(3),method=request.method;
 if(!mbManagers.includes(m.role)||request.headers.get('x-work-diary-preview-role'))fail(403,'Schránka není dostupná.');
 const list=async(flag)=>mbAll(db,"SELECT b.*,g.can_read,g.can_draft,g.can_manage,g.version AS grant_version FROM customer_mailboxes b JOIN customer_mailbox_grants g ON g.mailbox_id=b.id AND g.user_id=? WHERE "+mbGrant('b',flag)+" ORDER BY b.label,b.id",m.user_id,m.user_id);
 const deny=()=>fail(404,'Schránka nebo zpráva není dostupná.');
 const owner=()=>{if(m.role!=='owner')fail(403,'Nastavení schránek je dostupné pouze vlastníkovi.');};
 const safe=async(allowed,max=10000)=>{const b=await body(request,max);try{mbKeys(b,allowed);}catch{fail(400,'Neplatná data schránky.');}return b;};
 const boxId=parts[0]&&parts[0]!=='manage'&&parts[0]!=='draft-senders'?validId(parts[0]):null;
 if(method==='GET'&&!parts.length){const boxes=await list('can_read');return json({mailboxes:boxes.map(b=>({...mbBoxDto(b),canDraft:!!b.can_draft,canManage:!!b.can_manage}))});}
 if(method==='GET'&&parts.length===1&&parts[0]==='draft-senders')return json({mailboxes:(await list('can_draft')).map(mbBoxDto)});
 if(method==='GET'&&parts.length===1&&parts[0]==='manage'){owner();const boxes=await mbAll(db,'SELECT * FROM customer_mailboxes ORDER BY label,id');const grants=await mbAll(db,'SELECT mailbox_id AS mailboxId,user_id AS userId,can_read AS canRead,can_draft AS canDraft,can_manage AS canManage,version FROM customer_mailbox_grants ORDER BY mailbox_id,user_id');const members=await mbAll(db,"SELECT user_id AS id,name FROM members WHERE role IN ('owner','administrator','admin') ORDER BY name,id");return json({mailboxes:boxes.map(mbBoxDto),grants,members,bridgeMailboxId:typeof env.CUSTOMER_MAIL_BRIDGE_BOX==='string'?env.CUSTOMER_MAIL_BRIDGE_BOX:null});}
 if(method==='POST'&&parts.length===2&&parts[1]==='sync'&&boxId){
  owner();const box=await mbOne(db,'SELECT * FROM customer_mailboxes WHERE id=?',boxId);
  return await syncCustomerMailbox(request,env,m,h,box);
 }
 if(method==='GET'&&parts.length===2&&parts[1]==='sync'&&boxId){
  owner();const box=await mbOne(db,'SELECT * FROM customer_mailboxes WHERE id=? AND '+mbGrant('customer_mailboxes','can_read')+' AND '+mbGrant('customer_mailboxes','can_manage'),boxId,m.user_id,m.user_id);
  if(!box)deny();
  const checkpoints=await mbAll(db,'SELECT direction,updated_at AS lastSyncAt FROM customer_mail_sync_state WHERE mailbox_id=?',boxId);
  return json({enabled:customerMailSyncEnabled(env,box),checkpoints,sendEnabled:false});
 }
 if(method==='PUT'&&parts.length===1&&boxId){
  owner();const b=await safe(['version','address','label','discipline']);let address,label;try{address=mbAddress(b.address);label=mbText(b.label,100,true).trim();}catch{fail(400,'Neplatná data schránky.');}
  if(!mbCompanies.includes(b.discipline))fail(400,'Neplatná data schránky.');
  const version=expectedVersion(b.version),old=await mbOne(db,'SELECT * FROM customer_mailboxes WHERE id=?',boxId);
  // Identity and company are immutable: changing them must never relabel
  // private messages or broaden their company access.
  if(old&&(old.address!==address||old.discipline!==b.discipline))fail(409,'Adresu a firmu existující schránky nelze změnit.');
  const statement=old?db.prepare("UPDATE customer_mailboxes SET label=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner')").bind(label,m.user_id,Date.now(),boxId,version,m.user_id):db.prepare("INSERT OR IGNORE INTO customer_mailboxes(id,address,label,discipline,updated_by,updated_at) SELECT ?,?,?,?,?,? WHERE ?=0 AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner')").bind(boxId,address,label,b.discipline,m.user_id,Date.now(),version,m.user_id);
  if(!(await statement.run()).meta.changes)fail(409,'Obnovte nastavení schránek.');
  return json({mailbox:mbBoxDto(await mbOne(db,'SELECT * FROM customer_mailboxes WHERE id=?',boxId))});
 }
 if(method==='PUT'&&parts.length===3&&parts[1]==='grants'&&boxId){
  owner();const userId=validId(parts[2]),b=await safe(['version','canRead','canDraft','canManage']),version=expectedVersion(b.version);
  if(!['canRead','canDraft','canManage'].every(k=>typeof b[k]==='boolean')||b.canManage&&!b.canRead)fail(400,'Neplatná oprávnění schránky.');
  const row=await mbOne(db,'SELECT role FROM members WHERE user_id=?',userId);if(!row||!mbManagers.includes(row.role)||!await mbOne(db,'SELECT id FROM customer_mailboxes WHERE id=?',boxId))deny();
  const flags=[+b.canRead,+b.canDraft,+b.canManage],old=await mbOne(db,'SELECT version FROM customer_mailbox_grants WHERE mailbox_id=? AND user_id=?',boxId,userId);
  const statement=old?db.prepare("UPDATE customer_mailbox_grants SET can_read=?,can_draft=?,can_manage=?,version=version+1,updated_by=?,updated_at=? WHERE mailbox_id=? AND user_id=? AND version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner')").bind(...flags,m.user_id,Date.now(),boxId,userId,version,m.user_id):db.prepare("INSERT OR IGNORE INTO customer_mailbox_grants(mailbox_id,user_id,can_read,can_draft,can_manage,updated_by,updated_at) SELECT ?,?,?,?,?,?,? WHERE ?=0 AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner')").bind(boxId,userId,...flags,m.user_id,Date.now(),version,m.user_id);
  if(!(await statement.run()).meta.changes)fail(409,'Obnovte nastavení schránek.');return json({version:version+1});
 }
 if(!boxId||parts[1]!=='messages')deny();
 if(!await mbOne(db,'SELECT b.id FROM customer_mailboxes b WHERE b.id=? AND '+mbGrant('b','can_read'),boxId,m.user_id))deny();
 if(method==='GET'&&parts.length===2){
  const after=path.searchParams.get('after'),unassigned=path.searchParams.get('unassigned')==='1';let cursor=null;
  if(after){try{cursor=JSON.parse(after);if(!Number.isSafeInteger(cursor.at)||typeof cursor.id!=='string'||cursor.id.length>100)throw Error();}catch{fail(400,'Neplatná stránka komunikace.');}}
  const rows=await mbAll(db,"SELECT r.* FROM customer_mail_messages r JOIN customer_mailboxes b ON b.id=r.mailbox_id WHERE b.id=? AND "+mbGrant('b','can_read')+" AND "+mbRecordScope()+(unassigned?' AND r.customer_id IS NULL':'')+(cursor?' AND (r.occurred_at<? OR (r.occurred_at=? AND r.id<?))':'')+' ORDER BY r.occurred_at DESC,r.id DESC LIMIT 41',boxId,m.user_id,m.user_id,...(cursor?[cursor.at,cursor.at,cursor.id]:[]));
  const visible=rows.slice(0,40),last=visible.at(-1);return json({messages:visible.map(r=>mbMessageDto(r)),nextCursor:rows.length>40?JSON.stringify({at:last.occurred_at,id:last.id}):null});
 }
 if(parts.length<3)fail(405,'Nepodporovaná operace.');
 const id=validId(parts[2]||''),old=await mbRead(db,m.user_id,boxId,id);if(!old)deny();
 if(method==='POST'&&parts.length===4&&parts[3]==='pilot-reply'){
  const box=await mbOne(db,'SELECT b.* FROM customer_mailboxes b WHERE b.id=? AND '+mbGrant('b','can_manage'),boxId,m.user_id);
  if(!box)deny();
  return await sendCustomerMailPilotReply(request,env,m,h,box,old,mbRecordScope);
 }
 if(method==='GET'&&parts.length===3){
  // Attachment metadata only; links/blobs cannot be obtained from this stage.
  const attachments=await mbAll(db,'SELECT a.id,a.name,a.mime,a.size,a.sha256 FROM customer_mail_attachments a JOIN customer_mail_messages r ON r.id=a.message_record_id JOIN customer_mailboxes b ON b.id=r.mailbox_id WHERE r.id=? AND b.id=? AND '+mbGrant('b','can_read')+' AND '+mbRecordScope()+' ORDER BY a.id',id,boxId,m.user_id,m.user_id);
  if(!await mbRead(db,m.user_id,boxId,id))deny();
  const box=await mbOne(db,'SELECT b.* FROM customer_mailboxes b WHERE b.id=? AND '+mbGrant('b','can_manage'),boxId,m.user_id);
  return json({message:mbMessageDto(old,true),canSendPilot:!!customerMailSendPilotEnabled(env,m,box,old),attachments:attachments.map(a=>({...a,contentAvailable:false}))});
 }
 if(method==='PUT'&&parts.length===4&&parts[3]==='link'){
  if(!await mbOne(db,'SELECT b.* FROM customer_mailboxes b WHERE b.id=? AND '+mbGrant('b','can_manage'),boxId,m.user_id))deny();
  const b=await safe(['operationId','version','customerId','discipline','jobId']),version=expectedVersion(b.version),operation=validId(b.operationId),customerId=b.customerId==null?null:validId(b.customerId),jobId=b.jobId==null?null:validId(b.jobId);
  const box=await mbOne(db,'SELECT * FROM customer_mailboxes WHERE id=?',boxId),discipline=customerId?box.discipline:null,business=customerId?(b.discipline??(jobId?null:discipline)):null;
  if((!customerId&&(b.discipline!=null||jobId))||(customerId&&!['irrigation','garden','both'].includes(business)))fail(400,'Neplatná data schránky.');
  const target=[customerId,business,discipline,jobId];
  const targetSql='WITH target(customer_id,business_discipline,discipline,job_id) AS (VALUES(?,?,?,?)) ';
  const available=`EXISTS(SELECT 1 FROM target r WHERE ${mbRecordScope()}`+" AND (r.customer_id IS NULL OR EXISTS(SELECT 1 FROM customers tc WHERE tc.id=r.customer_id AND tc.directory_archived=0)))";
  if(!await mbOne(db,targetSql+'SELECT 1 WHERE '+available,...target,m.user_id))fail(400,'Propojený záznam není dostupný u tohoto zákazníka.');
  // Legacy retries retain their original payload hash, without widening rights.
  const hash=await mbHash(JSON.stringify(b.discipline==null&&!jobId?{id,customerId,discipline,version}:{id,customerId,business,jobId,version})),existing=await mbOne(db,'SELECT * FROM customer_mail_links_audit WHERE operation_id=?',operation);
  if(existing){if(existing.message_record_id!==id||existing.actor_id!==m.user_id||existing.payload_hash!==hash)fail(409,'Operace již existuje s jinými údaji.');return json({message:mbMessageDto(old),replayed:true});}
  const save=db.prepare(targetSql+"UPDATE customer_mail_messages AS r SET customer_id=?,discipline=?,business_discipline=?,job_id=?,reason='manual',link_version=link_version+1,last_operation=? WHERE id=? AND mailbox_id=? AND link_version=? AND "+mbRecordScope()+" AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state='read_only') AND EXISTS(SELECT 1 FROM customer_mailboxes b WHERE b.id=? AND "+mbGrant('b','can_read')+" AND "+mbGrant('b','can_manage')+") AND "+available).bind(...target,customerId,discipline,business,jobId,operation,id,boxId,version,m.user_id,boxId,m.user_id,m.user_id,m.user_id);
  const audit=db.prepare('INSERT INTO customer_mail_links_audit(operation_id,message_record_id,actor_id,at,version,from_link,to_link,payload_hash) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_mail_messages WHERE id=? AND link_version=? AND last_operation=?)').bind(operation,id,m.user_id,Date.now(),version+1,JSON.stringify({customerId:old.customer_id,discipline:old.business_discipline??old.discipline,jobId:old.job_id}),JSON.stringify({customerId,discipline:business,jobId}),hash,id,version+1,operation);
  const [result]=await db.batch([save,audit]);if(!result.meta.changes)fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');const row=await mbRead(db,m.user_id,boxId,id);if(!row)deny();return json({message:mbMessageDto(row)});
 }
 fail(405,'Nepodporovaná operace.');
}

export async function handleCustomerMailStorage(request,env,m,h){
 const isRead=request.method==='GET';
 if(!isRead)return mbHandle(request,env,m,h);
 const snapshot=async()=>JSON.stringify({role:(await mbOne(env.DB,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role||null,grants:await mbAccessSnapshot(env.DB,m.user_id)});
 const initial=await snapshot(),response=await mbHandle(request,env,m,h);
 if(initial!==await snapshot()){try{await response.body?.cancel();}catch{}h.fail(409,'Oprávnění se změnila. Obnovte přístup.');}
 return response;
}
