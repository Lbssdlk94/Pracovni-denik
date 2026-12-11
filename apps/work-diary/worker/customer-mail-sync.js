// Manual receive-only connector. Nothing is scheduled and the deployed
// app cannot use this route until a server-side connector is configured.
import {ingestStagedCustomerMail,mbGrant,mbAccessSnapshot} from './customer-mail-storage.js';

const cmsOne=(db,sql,...params)=>db.prepare(sql).bind(...params).first();
const cmsInt=(value,lo,hi=4294967295)=>Number.isSafeInteger(value)&&value>=lo&&value<=hi;
export function customerMailSyncEnabled(env,box){
 if(!box||env.CUSTOMER_MAIL_BRIDGE_BOX!==box.id)return false;
 if(typeof env.CUSTOMER_MAIL_BRIDGE?.fetch==='function')return true;
 if(typeof env.CUSTOMER_MAIL_BRIDGE_TOKEN!=='string'||env.CUSTOMER_MAIL_BRIDGE_TOKEN.length<32)return false;
 try{const u=new URL(env.CUSTOMER_MAIL_BRIDGE_URL);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/v1/sync';}catch{return false;}
}
export async function syncCustomerMailbox(request,env,m,h,box){
 const {fail,json,body,boundedBytes}=h,db=env.DB;
 const allowed=()=>cmsOne(db,"SELECT b.id FROM customer_mailboxes b WHERE b.id=? AND b.version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner') AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state='read_only') AND "+mbGrant('b','can_read')+" AND "+mbGrant('b','can_manage'),box.id,box.version,m.user_id,m.user_id,m.user_id);
 if(m.role!=='owner'||!customerMailSyncEnabled(env,box)||!await allowed())fail(404,'Schránka nebo zpráva není dostupná.');
 const b=await body(request,1024),direction=b?.direction,mode=b?.mode;
 if(!['incoming','outgoing'].includes(direction)||!['baseline','next'].includes(mode)||Object.keys(b).some(k=>!['direction','mode'].includes(k)))fail(400,'Neplatná data schránky.');
 const prior=await cmsOne(db,'SELECT * FROM customer_mail_sync_state WHERE mailbox_id=? AND direction=?',box.id,direction);
 if((mode==='baseline')===!!prior)fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');
 const initial=await mbAccessSnapshot(db,m.user_id);
 let page;
 try{
  const args={mailbox:box.address,direction,baselineOnly:mode==='baseline',after:prior?.last_uid??0,uidValidity:prior?.uid_validity??null};
  const internal=typeof env.CUSTOMER_MAIL_BRIDGE?.fetch==='function';
  const options={method:'POST',redirect:'error',headers:{'content-type':'application/json',...(!internal?{authorization:'Bearer '+env.CUSTOMER_MAIL_BRIDGE_TOKEN}:{})},body:JSON.stringify(args),signal:AbortSignal.timeout(20000)};
  const res=await (internal?env.CUSTOMER_MAIL_BRIDGE.fetch('https://customer-mail.internal/v1/sync',options):fetch(env.CUSTOMER_MAIL_BRIDGE_URL,options));
  if(!res.ok)throw new Error();
  page=JSON.parse(new TextDecoder().decode(await boundedBytes(res,6*1024*1024)));
  if(!page||!Array.isArray(page.items)||page.items.length>20||typeof page.folder!=='string'||!page.folder.trim()||page.folder.length>120||!cmsInt(page.uidValidity,1)||!cmsInt(page.lastUid,0)||
    direction==='incoming'&&page.folder!=='INBOX'||!prior&&page.items.length||
    prior&&(page.folder!==prior.folder||page.uidValidity!==prior.uid_validity||page.lastUid<prior.last_uid||page.lastUid>prior.last_uid+500))throw new Error();
  let cursor=prior?.last_uid??0;
  for(const item of page.items){
   if(!item||item.folder!==page.folder||item.direction!==direction||item.uidValidity!==page.uidValidity||!cmsInt(item.uid,cursor+1,page.lastUid))throw new Error();
   cursor=item.uid;
  }
 }catch{fail(503,'Poštu se nepodařilo načíst. Poslední potvrzená pozice zůstala zachována.');}
 if(initial!==await mbAccessSnapshot(db,m.user_id)||!await allowed())fail(403,'Oprávnění se změnila. Obnovte přístup.');
 let imported=0;
 try{
  for(const item of page.items){
   if(!await allowed())fail(403,'Oprávnění se změnila. Obnovte přístup.');
   const result=await ingestStagedCustomerMail(env,box.id,item);if(!result.replayed)imported++;
  }
 }catch(error){if(error.status)throw error;fail(503,'Poštu se nepodařilo načíst. Poslední potvrzená pozice zůstala zachována.');}
 const fence="EXISTS(SELECT 1 FROM customer_mailboxes b WHERE b.id=? AND b.version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner') AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state='read_only') AND "+mbGrant('b','can_read')+" AND "+mbGrant('b','can_manage')+")";
 const fenceArgs=[box.id,box.version,m.user_id,m.user_id,m.user_id],now=Date.now();
 const save=prior?db.prepare('UPDATE customer_mail_sync_state SET last_uid=?,updated_at=?,updated_by=? WHERE mailbox_id=? AND direction=? AND uid_validity=? AND last_uid=? AND updated_at=? AND '+fence).bind(page.lastUid,now,m.user_id,box.id,direction,prior.uid_validity,prior.last_uid,prior.updated_at,...fenceArgs):
 db.prepare('INSERT OR IGNORE INTO customer_mail_sync_state(mailbox_id,direction,folder,uid_validity,last_uid,updated_at,updated_by) SELECT ?,?,?,?,?,?,? WHERE '+fence).bind(box.id,direction,page.folder,page.uidValidity,page.lastUid,now,m.user_id,...fenceArgs);
 if(!(await save.run()).meta.changes)fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');
 return json({direction,baseline:!prior,imported,lastSyncAt:now,sendEnabled:false});
}

// Only an explicitly fixed, separate test recipient can be used until end-to-end
// acceptance and real send rights exist. Never infer this address from a draft.
export function customerMailSendPilotEnabled(env,m,box,message){
 return m.role==='owner'&&customerMailSyncEnabled(env,box)&&env.CUSTOMER_MAIL_BRIDGE_PILOT_SEND==='1'&&
   typeof env.CUSTOMER_MAIL_BRIDGE_TEST_TO==='string'&&env.CUSTOMER_MAIL_BRIDGE_TEST_TO!==box.address&&
   message?.direction==='incoming'&&message.from_address===env.CUSTOMER_MAIL_BRIDGE_TEST_TO&&message.customer_id&&
   typeof message.message_id==='string'&&/^<[^\s<>@]+@[^\s<>@]+>$/.test(message.message_id);
}
export async function sendCustomerMailPilotReply(request,env,m,h,box,message,scope){
 const {fail,json,body,validId,boundedBytes}=h,db=env.DB;
 if(!customerMailSendPilotEnabled(env,m,box,message))fail(404,'Schránka nebo zpráva není dostupná.');
 const b=await body(request,12000),operation=validId(b?.operationId),text=typeof b?.text==='string'?b.text.trim():'';
 if(operation.length<16||!text||text.length>4000||b.confirm!==true||Object.keys(b).some(k=>!['text','operationId','confirm'].includes(k)))fail(400,'Neplatná data schránky.');
 const at=Date.now();
 // A replay, process restart, dropped response or revocation cannot send this
 // operation again. This local ticket contains no body or recipient address.
 const acquired=await db.prepare("INSERT OR IGNORE INTO customer_mail_pilot_sends(id,mailbox_id,message_id,actor_id,created_at,state) SELECT ?,?,?,?,?,'uncertain' WHERE EXISTS(SELECT 1 FROM customer_mail_messages r JOIN customer_mailboxes b ON b.id=r.mailbox_id WHERE r.id=? AND b.id=? AND r.link_version=? AND b.version=? AND EXISTS(SELECT 1 FROM members WHERE user_id=? AND role='owner') AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state='read_only') AND "+mbGrant('b','can_read')+" AND "+mbGrant('b','can_manage')+" AND "+scope()+")").bind(operation,box.id,message.id,m.user_id,at,message.id,box.id,message.link_version,box.version,m.user_id,m.user_id,m.user_id,m.user_id).run();
 if(!acquired.meta.changes)fail(409,'Záznam mezitím změnil kolega. Obnovte přehled.');
 let state;
 try{
  const args={operation,mailbox:box.address,recipient:env.CUSTOMER_MAIL_BRIDGE_TEST_TO,parentId:message.message_id,subject:'Re: '+message.subject.slice(0,490),text,at};
  const internal=typeof env.CUSTOMER_MAIL_BRIDGE?.fetch==='function';
  const options={method:'POST',redirect:'error',headers:{'content-type':'application/json',...(!internal?{authorization:'Bearer '+env.CUSTOMER_MAIL_BRIDGE_TOKEN}:{})},body:JSON.stringify(args),signal:AbortSignal.timeout(25000)};
  const res=await (internal?env.CUSTOMER_MAIL_BRIDGE.fetch('https://customer-mail.internal/v1/pilot-reply',options):fetch(new URL('/v1/pilot-reply',env.CUSTOMER_MAIL_BRIDGE_URL),options));
  if(!res.ok)throw new Error();
  state=JSON.parse(new TextDecoder().decode(await boundedBytes(res,2048))).state;
  if(!['accepted','archive_pending'].includes(state))throw new Error();
 }catch{fail(503,'Výsledek zkušebního odeslání není jistý. Neopakujte bez kontroly schránky.');}
 await db.prepare('UPDATE customer_mail_pilot_sends SET state=? WHERE id=? AND actor_id=?').bind(state,operation,m.user_id).run();
 return json({state});
}
