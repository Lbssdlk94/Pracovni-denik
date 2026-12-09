import {workspaceDisciplineSql,workspaceJobScope} from './workspace-policy.js';
import {tenantFeaturePolicy} from './tenant-platform.js';
import {normalizeFeatures} from '../web/features.js';
export const dispatchParseAttachment=value=>{const match=value.match(/^\[dispatch-file:v1:([A-Za-z0-9_-]+)\]\n([\s\S]*)$/);if(!match)return null;try{const meta=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(match[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));if(!meta||!/^([a-f0-9]{64})$/.test(meta.hash)||typeof meta.name!=='string'||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>5*1024*1024)return null;return {meta,text:match[2]};}catch{return null;}};
export function dispatchAttachmentKey(id,body){if(typeof id!=='string'||!/^[-\w]{1,100}$/.test(id)||typeof body!=='string')return null;const prefix='[dispatch-urgent:v1]\n',file=dispatchParseAttachment(body.startsWith(prefix)?body.slice(prefix.length):body);return file?'dispatch-files/'+id+'/'+file.meta.hash:null;}
const dispatchRoles="('owner','administrator','admin','worker','reader')";
const dispatchManagers="('owner','administrator','admin')";
export const dispatchScope=(actor='actor')=>`(${actor}.role IN ${dispatchRoles} AND ((c.discipline='local' AND NOT EXISTS(SELECT 1 FROM workspaces)) OR (c.discipline IN ('irrigation','garden') AND EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) AND ${workspaceDisciplineSql('c.discipline',actor,'dispatch')})))`;
const dispatchAccess=`EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND ${dispatchScope()} AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=actor.user_id)))`;
export async function handleDispatch(request,env,m,h){
 const {json,fail,body}=h,db=env.DB,url=new URL(request.url),method=request.method,path=url.pathname,actor=m.user_id;
 const idOk=v=>typeof v==='string'&&/^[-\w]{1,100}$/.test(v);
 const read=(sql,...args)=>db.prepare(sql).bind(...args).first();
 const rows=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
 const dto=r=>({id:r.id,kind:r.kind,title:r.peer_name||r.title,discipline:r.discipline,createdAt:r.created_at,unreadCount:Number(r.unread_count||0)});
 const projection="c.*, CASE WHEN c.kind='direct' THEN (SELECT p.name FROM dispatch_members dm JOIN members p ON p.user_id=dm.user_id WHERE dm.conversation_id=c.id AND dm.user_id<>? LIMIT 1) END AS peer_name";
 const unread="(SELECT count(*) FROM dispatch_messages msg WHERE msg.conversation_id=c.id AND msg.author_id<>? AND NOT EXISTS(SELECT 1 FROM dispatch_reads dr WHERE dr.message_id=msg.id AND dr.user_id=?))";
 const receiptProjection="CASE WHEN msg.author_id=? THEN (SELECT count(*) FROM dispatch_reads dr JOIN members reader ON reader.user_id=dr.user_id WHERE dr.message_id=msg.id AND reader.user_id<>msg.author_id AND "+dispatchScope('reader')+" AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=reader.user_id))) ELSE 0 END AS read_count";
 const foldSQL=column=>[...('ÁČĎÉĚÍŇÓŘŠŤÚŮÝŽĂÂÎȘȚŞŢ')].reduce((value,ch)=>"replace("+value+",'"+ch+"','"+ch.toLocaleLowerCase('cs')+"')",'lower('+column+')');
 const directScope=()=>m._workspace?url.searchParams.get('discipline')||m._workspace.selectedDiscipline:'local';
 const eligible=(discipline,id)=>read("SELECT actor.user_id FROM members actor CROSS JOIN (SELECT ? AS discipline) c WHERE actor.user_id=? AND "+dispatchScope(),discipline,id);
 const directDiscipline=()=>{const d=directScope();if(!['local','irrigation','garden'].includes(d)||m._workspace&&d==='local')fail(400,'Vyberte pracovní obor.');return d;};
 const jobPrefix='[dispatch-job:v1:';
 const decisionPrefix='[dispatch-job:v2:';
 const decisionValues=['pending','confirmed','cancelled','rescheduled'];
 const decodeJob=value=>{const decision=value.match(/^\[dispatch-job:v2:([-\w]{1,100}):(pending|confirmed|cancelled|rescheduled)\]\n([\s\S]*)$/);if(decision)return {id:decision[1],decision:decision[2],text:decision[3]};const match=value.match(/^\[dispatch-job:v1:([-\w]{1,100})\]\n([\s\S]*)$/);return match?{id:match[1],text:match[2]}:null;};
 const ackAudience=" FROM members recipient CROSS JOIN dispatch_conversations c JOIN jobs j ON j.id=? LEFT JOIN dispatch_acknowledgements a ON a.message_id=? AND a.user_id=recipient.user_id WHERE c.id=? AND recipient.user_id<>? AND "+dispatchScope('recipient')+" AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=recipient.user_id)) AND j.deleted=0 AND (c.discipline='local' OR c.discipline=j.discipline) AND (recipient.role IN "+dispatchManagers+" OR ((j.assigned_to=recipient.user_id OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) chosen WHERE chosen.value=recipient.user_id)) AND j.service_approval='confirmed')) AND "+workspaceDisciplineSql('j.discipline','recipient','jobs');
 const urgentPrefix='[dispatch-urgent:v1]';
 const urgentAudience=" FROM members recipient CROSS JOIN dispatch_conversations c LEFT JOIN dispatch_acknowledgements a ON a.message_id=? AND a.user_id=recipient.user_id WHERE c.id=? AND recipient.user_id<>? AND "+dispatchScope('recipient')+" AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=recipient.user_id))";
 const attachmentPrefix='[dispatch-file:v1:';
 const parseAttachment=dispatchParseAttachment;
 const unpackAttachment=value=>{const raw=value.startsWith(urgentPrefix+'\n')?value.slice(urgentPrefix.length+1):value;const link=decodeJob(raw);return parseAttachment(link?link.text:raw);};
 const visibleMessage=(cid,mid)=>read("SELECT msg.*,author.name AS author_name FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN members author ON author.user_id=msg.author_id WHERE c.id=? AND msg.id=? AND "+dispatchAccess,cid,mid,actor);
 const emojis=['👍','❤️','✅','😂','😮','🙏'];
 const preview=r=>{const raw=r.body.startsWith(urgentPrefix+'\n')?r.body.slice(urgentPrefix.length+1):r.body;const link=decodeJob(raw);const file=parseAttachment(link?link.text:raw);return (file?file.text||'Příloha':link?link.text||'Zakázka':raw).slice(0,160);};
 const message=async r=>{
  const urgent=r.body.startsWith(urgentPrefix+'\n'),raw=urgent?r.body.slice(urgentPrefix.length+1):r.body,link=decodeJob(raw),dto={id:r.id,conversationId:r.conversation_id,authorId:r.author_id,authorName:r.author_name||'',text:link?link.text:raw,createdAt:r.created_at,readCount:Number(r.read_count||0)};
  if(link){dto.jobUnavailable=true;if(h.features?.jobs!==false){const job=await read("SELECT j.id,j.title,j.due_date,j.planned_start,j.status FROM jobs j CROSS JOIN dispatch_conversations c WHERE j.id=? AND c.id=? AND "+dispatchAccess+" AND "+workspaceJobScope()+" AND j.deleted=0 AND (c.discipline='local' OR c.discipline=j.discipline)",link.id,r.conversation_id,actor,actor);if(job){dto.job={id:job.id,title:job.title,dueDate:job.due_date,plannedStart:job.planned_start,status:job.status};dto.jobUnavailable=false;if(link.decision)dto.jobDecision=link.decision;}}}
  const file=parseAttachment(dto.text);if(file){dto.text=file.text;dto.attachment={name:file.meta.name,mimeType:file.meta.mimeType,size:file.meta.size};}
  dto.urgent=urgent;
  if(dto.jobDecision||urgent&&(!link||dto.job)){
   const own=await read("SELECT acknowledged_at FROM dispatch_acknowledgements WHERE message_id=? AND user_id=?",r.id,actor);
   dto.acknowledgedAt=own?.acknowledged_at||null;
   dto.canAcknowledge=r.author_id!==actor&&m._workspace?.state!=='read_only';
   if(['owner','administrator','admin'].includes(m.role)){
    dto.acknowledgements=await rows("SELECT recipient.user_id AS userId,recipient.name AS name,a.acknowledged_at AS acknowledgedAt"+(dto.job?ackAudience:urgentAudience)+" ORDER BY recipient.name,recipient.user_id",...(dto.job?[dto.job.id]:[]),r.id,r.conversation_id,r.author_id);
   }
  }
  dto.reactions=await rows("SELECT dr.emoji,count(*) AS count,max(CASE WHEN dr.user_id=? THEN 1 ELSE 0 END) AS mine FROM dispatch_reactions dr JOIN members recipient ON recipient.user_id=dr.user_id JOIN dispatch_conversations c ON c.id=? WHERE dr.message_id=? AND "+dispatchScope('recipient')+" AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=recipient.user_id)) GROUP BY dr.emoji",actor,r.conversation_id,r.id);
  dto.pinned=!!await read("SELECT 1 FROM dispatch_pins WHERE message_id=?",r.id);
  if(r.reply_to){const original=await visibleMessage(r.conversation_id,r.reply_to);if(original)dto.replyTo={id:original.id,authorName:original.author_name,text:preview(original)};}
  return dto;
 };
 const respond=v=>{const r=json(v);r.headers.set('cache-control','no-store');return r;};
 if(!['owner','administrator','admin','worker','reader'].includes(m.role))fail(403,'Dispečink není dostupný.');
 // Resolve notification/search deep links with the same current membership gate as reads.
 if(path==='/api/dispatch/conversations/target'&&method==='GET'){
  const mid=url.searchParams.get('messageId');if(!idOk(mid))fail(400,'Vyberte zprávu.');
  const anchor=await read("SELECT msg.id,msg.conversation_id,msg.created_at FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE msg.id=? AND "+dispatchAccess,mid,actor);
  if(!anchor)fail(404,'Zpráva není dostupná.');
  const c=await read("SELECT "+projection+","+unread+" AS unread_count FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess,actor,actor,actor,anchor.conversation_id,actor);
  if(!c)fail(404,'Zpráva není dostupná.');
  const result=await rows("SELECT msg.*,author.name AS author_name,"+receiptProjection+" FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN members author ON author.user_id=msg.author_id WHERE c.id=? AND "+dispatchAccess+" AND (msg.created_at<? OR (msg.created_at=? AND msg.id<=?)) ORDER BY msg.created_at DESC,msg.id DESC LIMIT 51",actor,c.id,actor,anchor.created_at,anchor.created_at,mid);
  if(!result.some(r=>r.id===mid))fail(404,'Zpráva není dostupná.');
  const page=result.slice(0,50),last=page.at(-1);
  return respond({conversation:dto(c),messages:await Promise.all(page.map(message)),nextCursor:result.length>50?btoa(JSON.stringify([last.created_at,last.id])):null});
 }
 if(path==='/api/dispatch/conversations/people'&&method==='GET'){
  const discipline=directDiscipline();
  if(!await eligible(discipline,actor))fail(403,'K oboru nemáte přístup.');
  const q=(url.searchParams.get('q')||'').trim().slice(0,100);
  const people=await rows("SELECT actor.user_id AS id,actor.name FROM members actor CROSS JOIN (SELECT ? AS discipline) c WHERE actor.user_id<>? AND "+dispatchScope()+" AND instr("+foldSQL("actor.name")+",?)>0 ORDER BY actor.name COLLATE NOCASE,actor.user_id LIMIT 100",discipline,actor,q.toLocaleLowerCase('cs'));
  return respond({people});
 }
 if(path==='/api/dispatch/conversations/direct'&&method==='POST'){
  const b=await body(request,12000),discipline=directDiscipline();
  if(!b||!idOk(b.peerId)||b.peerId===actor)fail(400,'Vyberte jiného uživatele.');
  if(!await eligible(discipline,actor)||!await eligible(discipline,b.peerId))fail(404,'Uživatel není dostupný.');
  const pair=[actor,b.peerId].sort(),bytes=new TextEncoder().encode(JSON.stringify([discipline,...pair]));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join(''),id='dm-'+hash,now=Date.now();
  const gate="(SELECT count(*) FROM members actor CROSS JOIN (SELECT ? AS discipline) c WHERE actor.user_id IN (?,?) AND "+dispatchScope()+")=2";
  const create=db.prepare("INSERT OR IGNORE INTO dispatch_conversations(id,discipline,kind,title,created_by,created_at) SELECT ?,?,'direct','',?,? WHERE "+gate).bind(id,discipline,actor,now,discipline,...pair);
  const join=db.prepare("INSERT OR IGNORE INTO dispatch_members(conversation_id,user_id,joined_at) SELECT ?,value,? FROM json_each(?) WHERE EXISTS(SELECT 1 FROM dispatch_conversations WHERE id=? AND kind='direct' AND discipline=?) AND "+gate).bind(id,now,JSON.stringify(pair),id,discipline,discipline,...pair);
  await db.batch([create,join]);
  const result=await read("SELECT "+projection+" FROM dispatch_conversations c WHERE c.id=? AND c.kind='direct' AND "+dispatchAccess+" AND (SELECT count(*) FROM dispatch_members WHERE conversation_id=c.id)=2",actor,id,actor);
  if(!result)fail(409,'Konverzaci nelze otevřít.');
  return respond({conversation:dto(result)});
 }
 if(path==='/api/dispatch/conversations/team'&&method==='POST'){
  const discipline=directDiscipline();
  if(!['owner','administrator','admin'].includes(m.role))fail(403,'Týmové skupiny aktivuje správce.');
  const id='team-'+discipline,title=discipline==='garden'?'Dr. Garden':discipline==='irrigation'?'Dr. Závlaha':'Firemní tým';
  await db.prepare("INSERT OR IGNORE INTO dispatch_conversations(id,discipline,kind,title,created_by,created_at) SELECT ?,?,'group',?,?,? WHERE EXISTS(SELECT 1 FROM members actor CROSS JOIN (SELECT ? AS discipline) c WHERE actor.user_id=? AND actor.role IN "+dispatchManagers+" AND "+dispatchScope()+")").bind(id,discipline,title,actor,Date.now(),discipline,actor).run();
  const result=await read("SELECT c.* FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess,id,actor);
  if(!result)fail(403,'Týmová skupina není dostupná.');
  return respond({conversation:dto(result)});
 }
 if(path==='/api/dispatch/conversations/unread'&&method==='GET'){
  const result=await read("SELECT COALESCE(SUM("+unread+"),0) AS total FROM dispatch_conversations c WHERE "+dispatchAccess,actor,actor,actor);
  return respond({unreadCount:Number(result.total||0)});
 }
 const interaction=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/messages\/([-\w]{1,100})\/(reaction|pin)$/);
 if(interaction&&method==='POST'){
  const [cid,mid,action]=interaction.slice(1);
  if(m._workspace?.state==='read_only')fail(403,'Režim pouze pro čtení.');
  const row=await visibleMessage(cid,mid);if(!row)fail(404,'Zpráva není dostupná.');
  const b=await body(request,1000);
  if(action==='reaction'){
   if(b?.emoji!==null&&!emojis.includes(b?.emoji))fail(400,'Neplatná reakce.');
   if(b.emoji===null)await db.prepare("DELETE FROM dispatch_reactions WHERE message_id=? AND user_id=? AND EXISTS(SELECT 1 FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess+")").bind(mid,actor,cid,actor).run();
   else await db.prepare("INSERT INTO dispatch_reactions(message_id,user_id,emoji) SELECT msg.id,?,? FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE msg.id=? AND c.id=? AND "+dispatchAccess+" ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji").bind(actor,b.emoji,mid,cid,actor).run();
  }else{
   if(!['owner','administrator','admin'].includes(m.role))fail(403,'Zprávy připíná správce.');
   if(typeof b?.pinned!=='boolean')fail(400,'Neplatný stav připnutí.');
   const gate=dispatchAccess+" AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN "+dispatchManagers+")";
   if(b.pinned)await db.prepare("INSERT OR IGNORE INTO dispatch_pins(message_id,pinned_by,pinned_at) SELECT msg.id,?,? FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE msg.id=? AND c.id=? AND "+gate).bind(actor,Date.now(),mid,cid,actor,actor).run();
   else await db.prepare("DELETE FROM dispatch_pins WHERE message_id=? AND EXISTS(SELECT 1 FROM dispatch_conversations c WHERE c.id=? AND "+gate+")").bind(mid,cid,actor,actor).run();
  }
  const updated=await visibleMessage(cid,mid);if(!updated)fail(404,'Zpráva není dostupná.');return respond({message:await message(updated)});
 }
 const browse=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/(search|pinned)$/);
 if(browse&&method==='GET'){
  const [cid,kind]=browse.slice(1);
  if(!await read("SELECT c.id FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess,cid,actor))fail(404,'Konverzace není dostupná.');
  const q=(url.searchParams.get('q')||'').trim().slice(0,100);
  if(kind==='search'&&!q)return respond({messages:[]});
  const found=await rows("SELECT msg.*,author.name AS author_name FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN members author ON author.user_id=msg.author_id WHERE c.id=? AND "+dispatchAccess+(kind==='pinned'?" AND EXISTS(SELECT 1 FROM dispatch_pins p WHERE p.message_id=msg.id)":" AND instr("+foldSQL("CASE WHEN substr(msg.body,1,20)='[dispatch-urgent:v1]' THEN CASE WHEN (substr(msg.body,22,17) IN ('[dispatch-job:v1:','[dispatch-job:v2:') OR substr(msg.body,22,18)='[dispatch-file:v1:') THEN substr(msg.body,22+instr(substr(msg.body,22),char(10))) ELSE substr(msg.body,22) END WHEN (substr(msg.body,1,17) IN ('[dispatch-job:v1:','[dispatch-job:v2:') OR substr(msg.body,1,18)='[dispatch-file:v1:') THEN substr(msg.body,instr(msg.body,char(10))+1) ELSE msg.body END")+",?)>0")+" ORDER BY msg.created_at DESC,msg.id DESC LIMIT 50",cid,actor,...(kind==='search'?[q.toLocaleLowerCase('cs')]:[]));
  const results=await Promise.all(found.map(message));return respond({messages:kind==='search'?results.filter(r=>r.text.toLocaleLowerCase('cs').includes(q.toLocaleLowerCase('cs'))):results});
 }
 const acknowledge=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/messages\/([-\w]{1,100})\/acknowledge$/);
 if(acknowledge&&method==='POST'){
  const [cid,mid]=acknowledge.slice(1);
  if(m._workspace?.state==='read_only')fail(403,'Režim pouze pro čtení.');
  const row=await read("SELECT msg.*,author.name AS author_name FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN members author ON author.user_id=msg.author_id WHERE c.id=? AND msg.id=? AND "+dispatchAccess,cid,mid,actor);
  if(!row)fail(404,'Zpráva není dostupná.');
  const dto=await message(row);
  if(!dto.canAcknowledge)fail(403,'Oznámení nelze potvrdit.');
  if(dto.job)await db.prepare("INSERT OR IGNORE INTO dispatch_acknowledgements(message_id,user_id,acknowledged_at) SELECT msg.id,?,? FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN jobs j ON j.id=? WHERE msg.id=? AND c.id=? AND msg.author_id<>? AND "+dispatchAccess+" AND "+workspaceJobScope()+" AND j.deleted=0 AND (c.discipline='local' OR c.discipline=j.discipline)").bind(actor,Date.now(),dto.job.id,mid,cid,actor,actor,actor).run();
  else await db.prepare("INSERT OR IGNORE INTO dispatch_acknowledgements(message_id,user_id,acknowledged_at) SELECT msg.id,?,? FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE msg.id=? AND c.id=? AND msg.author_id<>? AND "+dispatchAccess).bind(actor,Date.now(),mid,cid,actor,actor).run();
  const updated=await message(row);
  if(!updated.acknowledgedAt||!updated.canAcknowledge)fail(409,'Přístup se změnil.');
  return respond({message:updated});
 }
 const attachmentRoute=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/messages\/([-\w]{1,100})\/attachment$/);
 if(attachmentRoute&&method==='GET'){
  const [cid,mid]=attachmentRoute.slice(1);
  const row=await read("SELECT msg.body FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE c.id=? AND msg.id=? AND "+dispatchAccess,cid,mid,actor);
  const file=row&&unpackAttachment(row.body);if(!file)fail(404,'Příloha není dostupná.');
  if(!env.BUCKET)fail(503,'Úložiště není dostupné.');
  const object=await env.BUCKET.get('dispatch-files/'+mid+'/'+file.meta.hash);
  if(!object||object.size!==file.meta.size)fail(404,'Příloha není dostupná.');
  if(!await read("SELECT c.id FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess,cid,actor))fail(404,'Příloha není dostupná.');
  const bytes=new Uint8Array(await object.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return respond({attachment:{name:file.meta.name,mimeType:file.meta.mimeType,size:file.meta.size,data:btoa(binary)}});
 }
 const receipt=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/read$/);
 if(receipt&&method==='POST'){
  const cid=receipt[1],b=await body(request,12000);
  if(!b||!Array.isArray(b.messageIds)||b.messageIds.length<1||b.messageIds.length>50||!b.messageIds.every(idOk))fail(400,'Neplatný seznam zpráv.');
  if(!await read("SELECT c.id FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess,cid,actor))fail(404,'Konverzace není dostupná.');
  await db.prepare("INSERT OR IGNORE INTO dispatch_reads(message_id,user_id,read_at) SELECT msg.id,?,? FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE c.id=? AND msg.author_id<>? AND msg.id IN (SELECT value FROM json_each(?)) AND "+dispatchAccess).bind(actor,Date.now(),cid,actor,JSON.stringify([...new Set(b.messageIds)]),actor).run();
  await db.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE user_id=? AND kind='dispatch_message' AND resource_id IN (SELECT dr.message_id FROM dispatch_reads dr JOIN dispatch_messages msg ON msg.id=dr.message_id WHERE dr.user_id=? AND msg.conversation_id=?)").bind(Date.now(),actor,actor,cid).run();
  const result=await read("SELECT "+unread+" AS remaining FROM dispatch_conversations c WHERE c.id=? AND "+dispatchAccess,actor,actor,cid,actor);
  if(!result)fail(404,'Konverzace není dostupná.');
  return respond({unreadCount:Number(result.remaining||0)});
 }
 if(path==='/api/dispatch/conversations'){
  if(method==='GET')return respond({conversations:(await rows('SELECT '+projection+','+unread+' AS unread_count FROM dispatch_conversations c WHERE '+dispatchAccess+' ORDER BY COALESCE((SELECT MAX(created_at) FROM dispatch_messages WHERE conversation_id=c.id),c.created_at) DESC,c.id DESC LIMIT 100',actor,actor,actor,actor)).map(dto)});
  if(method!=='POST')fail(405,'Nepodporovaná metoda.');
  if(!['owner','administrator','admin'].includes(m.role))fail(403,'Skupiny zakládá správce.');
  const b=await body(request,12000);
  if(!b||!idOk(b.id)||(b.id.startsWith('dm-')||b.id.startsWith('team-'))||typeof b.title!=='string'||!b.title.trim()||b.title.trim().length>120||!Array.isArray(b.memberIds)||b.memberIds.length<1||b.memberIds.length>50||!b.memberIds.every(idOk))fail(400,'Neplatná konverzace.');
  const discipline=m._workspace?b.discipline:'local';
  if(m._workspace&&!['irrigation','garden'].includes(discipline))fail(400,'Vyberte pracovní obor.');
  const ids=[...new Set([actor,...b.memberIds])], encoded=JSON.stringify(ids),now=Date.now();
  const candidate="(SELECT ? AS discipline) c";
  const eligible=`SELECT count(*) FROM members actor CROSS JOIN ${candidate} WHERE actor.user_id IN (SELECT value FROM json_each(?)) AND ${dispatchScope()}`;
  const create=db.prepare(`INSERT INTO dispatch_conversations(id,discipline,kind,title,created_by,created_at) SELECT ?,?,'group',?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ${dispatchManagers}) AND (${eligible})=?`).bind(b.id,discipline,b.title.trim(),actor,now,actor,discipline,encoded,ids.length);
  const join=db.prepare("INSERT INTO dispatch_members(conversation_id,user_id,joined_at) SELECT ?,value,? FROM json_each(?) WHERE EXISTS(SELECT 1 FROM dispatch_conversations WHERE id=? AND created_by=? AND created_at=? AND kind='group')").bind(b.id,now,encoded,b.id,actor,now);
  if(await read('SELECT id FROM dispatch_conversations WHERE id=?',b.id))fail(409,'Konverzace již existuje.');
  const result=await db.batch([create,join]);if(!result[0].meta.changes)fail(403,'Některý účastník nemá přístup do oboru.');
  const created=await read('SELECT c.* FROM dispatch_conversations c WHERE c.id=? AND '+dispatchAccess,b.id,actor);if(!created)fail(409,'Přístup se změnil.');return respond({conversation:dto(created)});
 }
 const schedule=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/scheduled(?:\/([-\w]{1,100}))?$/);
 if(schedule){
  if(!['owner','administrator','admin'].includes(m.role))fail(403,'Zprávy plánuje správce.');
  const [cid,sid]=schedule.slice(1);
  if(!await read("SELECT c.id FROM dispatch_conversations c WHERE c.id=? AND c.discipline='local' AND "+dispatchAccess,cid,actor))fail(404,'Plánování je dostupné v samostatné instalaci.');
  if(method==='GET'&&!sid){
   const list=await rows("SELECT id,body,send_at,state FROM dispatch_scheduled WHERE conversation_id=? AND author_id=? ORDER BY send_at DESC LIMIT 100",cid,actor);
   return respond({scheduled:list.map(r=>({id:r.id,text:r.body.startsWith(urgentPrefix+'\n')?r.body.slice(urgentPrefix.length+1):r.body,urgent:r.body.startsWith(urgentPrefix+'\n'),sendAt:r.send_at,state:r.state}))});
  }
  if(method==='DELETE'&&sid){
   const result=await db.prepare("UPDATE dispatch_scheduled SET state='cancelled' WHERE id=? AND conversation_id=? AND author_id=? AND state='pending'").bind(sid,cid,actor).run();
   if(!result.meta.changes)fail(409,'Zprávu již nelze zrušit.');return respond({ok:true});
  }
  fail(405,'Nepodporovaná metoda.');
 }
 const jobPicker=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/jobs$/);
 if(jobPicker&&method==='GET'){
  if(h.features?.jobs===false)fail(403,'Zakázky jsou vypnuté.');
  const q=(url.searchParams.get('q')||'').trim().slice(0,100);
  const jobs=await rows("SELECT j.id,j.title,j.due_date,j.planned_start,j.status FROM jobs j CROSS JOIN dispatch_conversations c WHERE c.id=? AND "+dispatchAccess+" AND "+workspaceJobScope()+" AND j.deleted=0 AND (c.discipline='local' OR c.discipline=j.discipline) AND instr("+foldSQL("j.title")+",?)>0 ORDER BY j.due_date DESC,j.id LIMIT 50",jobPicker[1],actor,actor,q.toLocaleLowerCase('cs'));
  return respond({jobs:jobs.map(j=>({id:j.id,title:j.title,dueDate:j.due_date,plannedStart:j.planned_start,status:j.status}))});
 }
 const match=path.match(/^\/api\/dispatch\/conversations\/([-\w]{1,100})\/messages$/);
 if(!match)fail(404,'Dispečink není dostupný.');
 const cid=match[1],conversation=await read('SELECT c.* FROM dispatch_conversations c WHERE c.id=? AND '+dispatchAccess,cid,actor);
 if(!conversation)fail(404,'Konverzace není dostupná.');
 if(method==='GET'){
  const cursor=url.searchParams.get('cursor');let before=null;
  if(cursor){try{before=JSON.parse(atob(cursor));}catch{fail(400,'Neplatná stránka zpráv.');}if(!Array.isArray(before)||before.length!==2||!Number.isSafeInteger(before[0])||!idOk(before[1]))fail(400,'Neplatná stránka zpráv.');}
  const result=await rows('SELECT msg.*,author.name AS author_name,'+receiptProjection+' FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN members author ON author.user_id=msg.author_id WHERE c.id=? AND '+dispatchAccess+(before?' AND (msg.created_at<? OR (msg.created_at=? AND msg.id<?))':'')+' ORDER BY msg.created_at DESC,msg.id DESC LIMIT 51',actor,cid,actor,...(before?[before[0],before[0],before[1]]:[]));
  const page=result.slice(0,50),last=page.at(-1);return respond({messages:await Promise.all(page.map(message)),nextCursor:result.length>50?btoa(JSON.stringify([last.created_at,last.id])):null});
 }
 if(method!=='POST')fail(405,'Nepodporovaná metoda.');
 const b=await body(request,7100000);if(!b||!idOk(b.id)||typeof b.text!=='string'||(!b.text.trim()&&!b.attachment&&b.jobId==null)||b.text.trim().length>4000)fail(400,'Neplatná zpráva.');
 const text=b.text.trim(),now=Date.now();
 if(b.replyTo!=null&&(!idOk(b.replyTo)||b.replyTo===b.id||b.sendAt!=null))fail(400,'Neplatná odpověď.');
 if(b.replyTo!=null&&!await visibleMessage(cid,b.replyTo))fail(404,'Původní zpráva není dostupná.');
 if(text.startsWith(jobPrefix)||text.startsWith(decisionPrefix)||text.startsWith(urgentPrefix)||text.startsWith(attachmentPrefix))fail(400,'Neplatný formát zprávy.');
 let value=text,upload=null;
 if(b.attachment!=null){
  if(b.sendAt!=null||b.jobId!=null)fail(400,'Přílohu zatím nelze kombinovat s plánováním ani kartou zakázky.');
  if(m._workspace?.state==='read_only')fail(403,'Režim pouze pro čtení.');
  const a=b.attachment,types={'image/jpeg':/\.jpe?g$/i,'image/png':/\.png$/i,'image/webp':/\.webp$/i,'application/pdf':/\.pdf$/i,'text/plain':/\.txt$/i,'application/vnd.openxmlformats-officedocument.wordprocessingml.document':/\.docx$/i,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':/\.xlsx$/i};
  if(!a||typeof a.name!=='string'||a.name.length>150||/[\\/\u0000-\u001f\u007f]/.test(a.name)||!Object.hasOwn(types,a.mimeType)||!types[a.mimeType].test(a.name)||typeof a.data!=='string'||a.data.length>6990508)fail(400,'Vyberte podporovaný soubor do 5 MB.');
  let bytes;try{bytes=Uint8Array.from(atob(a.data),c=>c.charCodeAt(0));}catch{fail(400,'Neplatný obsah přílohy.');}
  if(!bytes.length||bytes.length>5*1024*1024)fail(400,'Příloha smí mít nejvýše 5 MB.');
  const head=new TextDecoder().decode(bytes.slice(0,16)),type=a.mimeType;
  if(type==='image/jpeg'&&!(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||type==='image/png'&&![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||type==='image/webp'&&!(head.startsWith('RIFF')&&head.slice(8,12)==='WEBP')||type==='application/pdf'&&!head.startsWith('%PDF-')||type.includes('openxmlformats')&&!(bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4))fail(400,'Obsah přílohy neodpovídá formátu.');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  const meta={name:a.name,mimeType:type,size:bytes.length,hash};const encoded=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(meta)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  value=attachmentPrefix+encoded+']\n'+text;upload={key:'dispatch-files/'+b.id+'/'+hash,bytes};
 }
 if(b.urgent!=null&&typeof b.urgent!=='boolean')fail(400,'Neplatná priorita.');
 if(b.urgent&&!['owner','administrator','admin'].includes(m.role))fail(403,'Urgentní oznámení odesílá správce.');
 if(b.jobDecision!=null&&(!decisionValues.includes(b.jobDecision)||!idOk(b.jobId)))fail(400,'Neplatný stav zakázky.');
 if(b.jobDecision!=null&&!['owner','administrator','admin'].includes(m.role))fail(403,'Stav výjezdu oznamuje správce.');
 if(b.jobId!==undefined&&b.jobId!==null){
  if(!idOk(b.jobId)||h.features?.jobs===false)fail(400,'Zakázka není dostupná.');
  if(!await read("SELECT j.id FROM jobs j CROSS JOIN dispatch_conversations c WHERE j.id=? AND c.id=? AND "+dispatchAccess+" AND "+workspaceJobScope()+" AND j.deleted=0 AND (c.discipline='local' OR c.discipline=j.discipline)",b.jobId,cid,actor,actor))fail(404,'Zakázka není dostupná.');
  value=(b.jobDecision?decisionPrefix+b.jobId+':'+b.jobDecision:jobPrefix+b.jobId)+']\n'+text;if(value.length>4000)fail(400,'Zpráva je příliš dlouhá.');
 }
 if(b.urgent)value=urgentPrefix+'\n'+value;
 if(value.length>4000)fail(400,'Zpráva je příliš dlouhá.');
 if(b.sendAt!=null){
  if(!['owner','administrator','admin'].includes(m.role))fail(403,'Zprávy plánuje správce.');
  if(conversation.discipline!=='local'||b.jobId!=null)fail(400,'Plánování zatím podporuje textové zprávy v samostatné instalaci.');
  if(!Number.isSafeInteger(b.sendAt)||b.sendAt<=now||b.sendAt>now+90*86400000)fail(400,'Vyberte budoucí čas nejvýše za 90 dní.');
  await db.prepare("INSERT OR IGNORE INTO dispatch_scheduled(id,conversation_id,author_id,body,send_at,created_at) SELECT ?,c.id,?,?,?,? FROM dispatch_conversations c WHERE c.id=? AND c.discipline='local' AND "+dispatchAccess+" AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN "+dispatchManagers+") AND NOT EXISTS(SELECT 1 FROM dispatch_messages WHERE id=?)").bind(b.id,actor,value,b.sendAt,now,cid,actor,actor,b.id).run();
  const saved=await read("SELECT * FROM dispatch_scheduled WHERE id=? AND conversation_id=? AND author_id=?",b.id,cid,actor);
  if(!saved||saved.body!==value||saved.send_at!==b.sendAt||saved.state!=='pending')fail(409,'Zprávu nelze naplánovat.');
  return respond({scheduled:{id:saved.id,sendAt:saved.send_at,state:saved.state}});
 }
 if(upload){
  const existing=await read("SELECT author_id,conversation_id,body FROM dispatch_messages WHERE id=?",b.id);
  if(existing&&(existing.author_id!==actor||existing.conversation_id!==cid||existing.body!==value))fail(409,'Identifikátor zprávy již byl použit.');
  if(!env.BUCKET)fail(503,'Úložiště není dostupné.');
  await env.BUCKET.put(upload.key,upload.bytes,{httpMetadata:{contentType:'application/octet-stream'},onlyIf:{etagDoesNotMatch:'*'}});
 }
 await db.prepare(`INSERT OR IGNORE INTO dispatch_messages(id,conversation_id,author_id,body,created_at,reply_to) SELECT ?,c.id,?,?,?,? FROM dispatch_conversations c WHERE c.id=? AND ${dispatchAccess} AND NOT EXISTS(SELECT 1 FROM dispatch_scheduled WHERE id=?) AND ( ?=0 OR EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ${dispatchManagers})) AND (c.kind<>'announcement' OR EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ${dispatchManagers}))`).bind(b.id,actor,value,now,b.replyTo??null,cid,actor,b.id,b.jobDecision||b.urgent?1:0,actor,actor).run();
 const row=await read('SELECT msg.*,author.name AS author_name FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN members author ON author.user_id=msg.author_id WHERE msg.id=? AND c.id=? AND '+dispatchAccess,b.id,cid,actor);
 if(!row||row.author_id!==actor||row.body!==value||(row.reply_to??null)!==(b.replyTo??null))fail(409,'Zprávu nelze uložit nebo se změnil přístup.');
 // Enqueue only generic notices for current authorized recipients, never message text.
 await db.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at)
 SELECT lower(hex(randomblob(16))),'dispatch:'||msg.id,recipient.user_id,'dispatch_message',msg.id,CASE WHEN substr(msg.body,1,20)='[dispatch-urgent:v1]' THEN 'Urgentní Dispečink' ELSE 'Dispečink' END,CASE WHEN substr(msg.body,1,20)='[dispatch-urgent:v1]' THEN 'Máte urgentní oznámení. Otevřete Dispečink.' ELSE 'Máte novou zprávu v Dispečinku.' END,msg.created_at
 FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id CROSS JOIN members recipient
 WHERE msg.id=? AND msg.author_id=? AND recipient.user_id<>msg.author_id AND ${dispatchScope('recipient')}
 AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=recipient.user_id))
 AND NOT EXISTS(SELECT 1 FROM dispatch_reads dr WHERE dr.message_id=msg.id AND dr.user_id=recipient.user_id)
 AND msg.created_at>? `).bind(row.id,actor,now-86400000).run();
 return respond({message:await message(row)});
}

/** Cron entry point. Standalone installations only; no cross-workspace writes. */
export async function dispatchScheduledMessages(env,now=Date.now()){
 const db=env.DB;
 if(await db.prepare("SELECT 1 FROM workspaces LIMIT 1").first())return {sent:0,skipped:'workspace'};
 const policy=await tenantFeaturePolicy(env,normalizeFeatures({}));
 if(!policy.features.dispatch)return {sent:0,skipped:'license'};
 const due=(await db.prepare("SELECT id,author_id FROM dispatch_scheduled WHERE state='pending' AND send_at<=? ORDER BY send_at,id LIMIT 50").bind(now).all()).results;
 let sent=0;
 for(const row of due){
  const gate="s.state='pending' AND s.send_at<=? AND c.discipline='local' AND "+dispatchAccess+" AND EXISTS(SELECT 1 FROM members WHERE user_id=s.author_id AND role IN "+dispatchManagers+")";
  const insert=db.prepare("INSERT OR IGNORE INTO dispatch_messages(id,conversation_id,author_id,body,created_at) SELECT s.id,s.conversation_id,s.author_id,s.body,? FROM dispatch_scheduled s JOIN dispatch_conversations c ON c.id=s.conversation_id WHERE s.id=? AND "+gate).bind(now,row.id,now,row.author_id);
  const mark=db.prepare("UPDATE dispatch_scheduled SET state=CASE WHEN EXISTS(SELECT 1 FROM dispatch_messages msg WHERE msg.id=dispatch_scheduled.id AND msg.author_id=dispatch_scheduled.author_id AND msg.conversation_id=dispatch_scheduled.conversation_id AND msg.body=dispatch_scheduled.body) THEN 'sent' ELSE 'blocked' END WHERE id=? AND state='pending' AND send_at<=?").bind(row.id,now);
  const notices=db.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at)
   SELECT lower(hex(randomblob(16))),'dispatch:'||msg.id,recipient.user_id,'dispatch_message',msg.id,CASE WHEN substr(msg.body,1,20)='[dispatch-urgent:v1]' THEN 'Urgentní Dispečink' ELSE 'Dispečink' END,'Máte novou zprávu v Dispečinku.',msg.created_at
   FROM dispatch_scheduled s JOIN dispatch_messages msg ON msg.id=s.id JOIN dispatch_conversations c ON c.id=msg.conversation_id CROSS JOIN members recipient
   WHERE s.id=? AND s.state='sent' AND recipient.user_id<>msg.author_id AND ${dispatchScope('recipient')} AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=recipient.user_id)) AND NOT EXISTS(SELECT 1 FROM dispatch_reads dr WHERE dr.message_id=msg.id AND dr.user_id=recipient.user_id)`).bind(row.id);
  const result=await db.batch([insert,mark,notices]);sent+=Number(result[0].meta.changes||0);
 }
 return {sent};
}
