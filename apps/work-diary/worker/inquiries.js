import {inquiryAllowsService,inquiryCategoryLabel,inquiryClosed,inquiryService,inquiryServiceLabel,inquiryStatusLabel,INQUIRY_CONSENT,INQUIRY_STATUSES,INQUIRY_REFERRERS} from '../web/inquiry-catalog.js';
import {handleCustomers} from './customers.js';
import {handleJobs} from './jobs.js';
import {readEmailConfiguration} from './email-config.js';
import {installationInfo} from './installation.js';
import {readJobKinds} from './job-kinds.js';
const INQUIRY_MANAGERS=['owner','administrator','admin'];
const QUOTE_STATUSES=['quote_prep','quote_sent','awaiting'];
const licenseSql=discipline=>`EXISTS(SELECT 1 FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE o.discipline='${discipline}' AND p.active=1 AND p.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000)`;
const categoryVisible=`(NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR ((category='irrigation' AND ${licenseSql('irrigation')}) OR (category='garden' AND ${licenseSql('garden')}) OR (category='both' AND ${licenseSql('irrigation')} AND ${licenseSql('garden')})))`;
const managerSql=`EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND actor.role IN ('owner','administrator','admin') AND ${categoryVisible.replaceAll('category','inquiries.category')})`;
const digits=value=>String(value||'').replace(/\D/g,'').slice(-9);
const mailKey=value=>String(value||'').trim().toLowerCase();
// Website marketing origin is separate from the transport source. Exact legacy lines
// from the PHP form are recognized read-only, without rewriting stored inquiries.
const originChoices=INQUIRY_REFERRERS.map(v=>"'"+v.replaceAll("'","''")+"'").join(',');
const marker="char(10)||'Jak nás našel: '";
const legacyTail="substr(description,instr(description,"+marker+")+length("+marker+"))";
const legacyValue="trim(substr("+legacyTail+",1,instr("+legacyTail+"||char(10),char(10))-1),char(13)||' ')";
const referrerSql="CASE WHEN source='drzavlaha.cz' THEN CASE WHEN json_extract(extras,'$.referrer') IN ("+originChoices+") THEN json_extract(extras,'$.referrer') WHEN substr(description,1,7)='Služba:' AND instr(description,"+marker+")>0 AND "+legacyValue+" IN ("+originChoices+") THEN "+legacyValue+" ELSE NULL END ELSE NULL END";
function filterReferrer(url,h,where,args){
 const value=url.searchParams.get('referrer');if(!value)return;
 if(value!=='unknown'&&!INQUIRY_REFERRERS.includes(value))h.fail(400,'Vyberte platný zdroj zákazníka.');
 where.push("source='drzavlaha.cz'");where.push(value==='unknown'?'('+referrerSql+') IS NULL':'('+referrerSql+')=?');if(value!=='unknown')args.push(value);
}
const yearOf=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric'}).format(new Date());
async function inquirySha256(value){const bytes=typeof value==='string'?new TextEncoder().encode(value):value;return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');}
function imageKind(bytes){
 if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff) return {mime:'image/jpeg',ext:'jpg'};
 if(bytes.length>=8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47) return {mime:'image/png',ext:'png'};
 if(bytes.length>=12&&bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&bytes[8]===0x57&&bytes[9]===0x45&&bytes[10]===0x42&&bytes[11]===0x50) return {mime:'image/webp',ext:'webp'};
 return null;
}
async function clientBucket(request){
 const ip=request.headers.get('cf-connecting-ip')||(request.headers.get('x-forwarded-for')||'').split(',')[0].trim()||'local';
 return (await inquirySha256('inquiry|'+ip)).slice(0,32);
}
async function takeRate(env,bucket,limit,windowMs){
 const now=Date.now();
 const result=await env.DB.prepare(`INSERT INTO inquiry_rates(bucket,window_start,count) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN inquiry_rates.window_start<=? THEN 1 ELSE inquiry_rates.count+1 END, window_start=CASE WHEN inquiry_rates.window_start<=? THEN ? ELSE inquiry_rates.window_start END WHERE CASE WHEN inquiry_rates.window_start<=? THEN 0 ELSE inquiry_rates.count END<?`).bind(bucket,now,now-windowMs,now-windowMs,now,now-windowMs,limit).run();
 return !!result.meta.changes;
}
function inquiryManager(m,fail){if(!INQUIRY_MANAGERS.includes(m.role)) fail(403,'Poptávky spravuje správce.');}
function dto(row,extra={}){
 const projectedStatus=row.status==='new'&&row.assignee_id?'claimed':row.status;
 return {id:row.id,origin:row.origin||'public',number:row.public_number,source:row.source||'public_form',referrer:row.referrer??null,claimedAt:row.claimed_at||null,rejectionReason:row.rejection_reason||'',category:row.category,categoryLabel:(inquiryCategoryLabel(row.category)||'Bez oboru'),serviceType:row.service_type,serviceLabel:(inquiryServiceLabel(row.service_type)||'Neuvedeno'),status:projectedStatus,statusLabel:inquiryStatusLabel(projectedStatus),closed:inquiryClosed(row.status),firstName:row.first_name,lastName:row.last_name,company:row.company,phone:row.phone,email:row.email,street:row.street,city:row.city,zip:row.zip,address:row.address,position:row.latitude==null?null:{latitude:row.latitude,longitude:row.longitude},description:row.description,preferredDate:row.preferred_date,extras:JSON.parse(row.extras||'{}'),assigneeId:row.assignee_id,internalNote:row.internal_note,customerId:row.customer_id,gardenId:row.garden_id,jobId:row.job_id,photoCount:row.photo_count,createdAt:row.created_at,updatedAt:row.updated_at,version:row.version,...extra};
}
async function notify(env,inquiry,title,body,key){
 await env.DB.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,m.user_id,?, ?,?,?,? FROM members m WHERE m.role IN ('owner','administrator','admin')`).bind(key,key.endsWith(':new')?'inquiry_new':'inquiry_status',inquiry.id,title,body,Date.now()).run();
}
async function sendMails(env,inquiry){
 const config=(await readEmailConfiguration(env)).config;
 if(!config) return false;
 const name=`${inquiry.first_name} ${inquiry.last_name}`.trim();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 let sent=false;
 try{
  if(inquiry.email){const customer=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:controller.signal,headers:{authorization:'Bearer '+config.apiKey,'content-type':'application/json','idempotency-key':'inquiry-customer-'+inquiry.id},body:JSON.stringify({from:config.from,to:[inquiry.email],subject:'Poptávku jsme přijali '+inquiry.public_number,text:`Dobrý den,\n\npoptávku ${inquiry.public_number} jsme přijali. Ozveme se vám na tento e-mail nebo na telefon ${inquiry.phone}.\n\n${name}\n${inquiry.address}`})});
  sent=customer.status>=200&&customer.status<300;}
  const flags=JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key='features'").first())?.value||'{}');
  if(flags.emailNotifications===false||flags.notifications===false) return sent;
  const managers=await env.DB.prepare("SELECT email FROM members WHERE role IN ('owner','administrator','admin') AND email<>''").all();
  for(const person of managers.results||[]){
   if(person.email.toLowerCase()===inquiry.email_key) continue;
   await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:controller.signal,headers:{authorization:'Bearer '+config.apiKey,'content-type':'application/json','idempotency-key':'inquiry-manager-'+inquiry.id+'-'+person.email},body:JSON.stringify({from:config.from,to:[person.email],subject:'Nová poptávka '+inquiry.public_number,text:`Nová poptávka ${inquiry.public_number}\n${name}\n${inquiry.phone}\n${inquiryCategoryLabel(inquiry.category)} · ${inquiryServiceLabel(inquiry.service_type)}\n${inquiry.address}\n\nOtevřete ji po přihlášení v sekci Poptávky.`})});
  }
 }catch{return sent;}finally{clearTimeout(timer);}
 return sent;
}
function publicPayload(b,fail,clean,{ingress=false}={}){
 if(!b||typeof b!=='object'||Array.isArray(b)) fail(400,'Zkontrolujte vyplněné údaje.');
 if(typeof b.website==='string'&&b.website.trim()) fail(400,'Poptávku se nepodařilo odeslat.');
 const firstName=clean(b.firstName,80,true),lastName=clean(b.lastName,80,true),company=clean(b.company||'',160);
 const phone=clean(b.phone,50,true);
 if(!/^\+?[0-9 ()\-./]{6,50}$/.test(phone)||digits(phone).length<9) fail(400,'Zkontrolujte telefon. Použijte číslice a případně předvolbu +420.');
 const email=clean(ingress?(b.email??''):b.email,254,!ingress).toLowerCase();
 if(email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) fail(400,'Zadejte platný e-mail.');
 const street=clean(ingress?(b.street??''):b.street,160,!ingress),city=clean(b.city,80,true),zip=clean(b.zip||'',12);
 if(zip&&!/^[0-9 ]{4,8}$/.test(zip)) fail(400,'PSČ zadejte čísly.');
 const category=b.category,serviceType=b.serviceType;
 if(!inquiryAllowsService(category,serviceType)) fail(400,'Vyberte kategorii a k ní odpovídající typ práce.');
 const description=clean(b.description,4000,true);
 if(description.length<8) fail(400,'Doplňte, co potřebujete. Stačí pár vět.');
 const preferredDate=clean(b.preferredDate||'',10);
 if(preferredDate&&!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) fail(400,'Preferovaný termín zadejte jako datum, nebo ho nechte prázdný.');
 const extras=b.extras&&typeof b.extras==='object'&&!Array.isArray(b.extras)?b.extras:{};
 if(Object.keys(extras).some(key=>!['area','water','gardenNote',...(ingress?['referrer']:[])].includes(key))) fail(400,'Zkontrolujte doplňující otázky.');
 const cleanExtras={};
 if(category!=='garden'){cleanExtras.area=clean(extras.area||'',80);cleanExtras.water=clean(extras.water||'',160);}
 if(category!=='irrigation') cleanExtras.gardenNote=clean(extras.gardenNote||'',500);
 if(ingress&&extras.referrer!=null&&extras.referrer!==''){const referrer=clean(extras.referrer,80);if(!INQUIRY_REFERRERS.includes(referrer))fail(400,'Vyberte platný zdroj zákazníka.');cleanExtras.referrer=referrer;}
 let latitude=null,longitude=null;
 if(b.latitude!=null||b.longitude!=null){
  if(!Number.isFinite(b.latitude)||b.latitude<-90||b.latitude>90||!Number.isFinite(b.longitude)||b.longitude<-180||b.longitude>180) fail(400,'Polohu se nepodařilo přečíst. Adresu můžete nechat bez GPS.');
  latitude=b.latitude;longitude=b.longitude;
 }
 if(b.consent!==true) fail(400,'Bez souhlasu se zpracováním údajů poptávku nelze odeslat.');
 if(typeof b.clientToken!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.clientToken)) fail(400,'Formulář se nepodařilo ověřit. Načtěte stránku znovu.');
 return {firstName,lastName,company,phone,phoneKey:digits(phone),email,emailKey:mailKey(email),street,city,zip,address:[street,zip,city].filter(Boolean).join(', '),latitude,longitude,category,serviceType,description,preferredDate,extras:cleanExtras,clientToken:b.clientToken.toLowerCase()};
}
export async function handlePublicInquiry(request,env,ctx,h){
 const {fail,json,body,cleanText,boundedBytes}=h,url=new URL(request.url),path=url.pathname,method=request.method;
 if(path==='/api/inquiries/public/challenge'&&method==='GET'){
  if(!await takeRate(env,'challenge:'+await clientBucket(request),30,3600000)) fail(429,'Zkuste formulář otevřít později.');
  const id=crypto.randomUUID().replaceAll('-',''),now=Date.now();
  await env.DB.prepare('INSERT INTO inquiry_challenges(id,issued_at,expires_at) VALUES(?,?,?)').bind(id,now,now+2*3600000).run();
  const info=await installationInfo(env);
  return json({challenge:id,companyName:info.name||'Pracovní deník',consent:INQUIRY_CONSENT});
 }
 if(path==='/api/inquiries/public/suggest'&&method==='POST') return suggestAddress(request,env,h);
 const photo=path.match(/^\/api\/inquiries\/public\/([0-9a-f-]{36})\/photos$/i);
 if(photo&&method==='PUT') return storePublicPhoto(request,env,h,photo[1]);
 if(path!=='/api/inquiries/public'||method!=='POST') fail(404,'Veřejně lze poptávku jen odeslat.');
 const raw=await body(request,80000);
 const replay=typeof raw?.clientToken==='string'?await env.DB.prepare('SELECT id,public_number FROM inquiries WHERE client_token=?').bind(raw.clientToken.toLowerCase()).first():null;
 if(replay) return json({ok:true,id:replay.id,number:replay.public_number,uploadToken:null,emailed:false,replayed:true});
 if(!await takeRate(env,'submit:'+await clientBucket(request),8,3600000)) fail(429,'Z této sítě už přišlo hodně poptávek. Zkuste to později.');
 const challenge=typeof raw?.challenge==='string'?raw.challenge:'';
 if(!/^[a-f0-9]{32}$/.test(challenge)) fail(400,'Formulář vypršel. Načtěte stránku znovu.');
 const issued=await env.DB.prepare('SELECT * FROM inquiry_challenges WHERE id=?').bind(challenge).first();
 if(!issued||issued.used_at||issued.expires_at<Date.now()) fail(400,'Formulář vypršel. Načtěte stránku znovu.');
 if(Date.now()-issued.issued_at<3000) fail(400,'Formulář byl odeslán příliš rychle. Chvíli počkejte a odešlete ho znovu.');
 const value=publicPayload(raw,fail,cleanText);
 const used=await env.DB.prepare('UPDATE inquiry_challenges SET used_at=? WHERE id=? AND used_at IS NULL').bind(Date.now(),challenge).run();
 if(!used.meta.changes) fail(400,'Formulář už byl odeslaný. Obnovte stránku, pokud poptávka nedorazila.');
 return createReceivedInquiry(env,ctx,h,value);
}
async function createReceivedInquiry(env,ctx,h,value,source='public_form',payloadHash='',consentText=INQUIRY_CONSENT){
 const {fail,json}=h;
 const id=crypto.randomUUID(),upload=crypto.randomUUID(),now=Date.now(),year=yearOf();
 const insert=env.DB.prepare(`INSERT INTO inquiries(id,public_number,category,service_type,status,first_name,last_name,company,phone,phone_key,email,email_key,street,city,zip,address,latitude,longitude,description,preferred_date,extras,consent_text,assignee_id,internal_note,customer_id,garden_id,job_id,client_token,upload_token_hash,upload_expires_at,photo_count,created_at,updated_at,version,source,payload_hash) SELECT ?, (SELECT 'P-'||?||'-'||printf('%04d', COALESCE(MAX(CAST(substr(public_number,8) AS INTEGER)),0)+1) FROM inquiries WHERE public_number LIKE 'P-'||?||'-%'), ?,?, 'new', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, ?, NULL,'',NULL,NULL,NULL, ?,?, ?,0,?,?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM inquiries WHERE client_token=?)`).bind(id,year,year,value.category,value.serviceType,value.firstName,value.lastName,value.company,value.phone,value.phoneKey,value.email,value.emailKey,value.street,value.city,value.zip,value.address,value.latitude,value.longitude,value.description,value.preferredDate,JSON.stringify(value.extras),consentText,value.clientToken,await inquirySha256(upload),now+2*3600000,now,now,source,payloadHash,value.clientToken);
 const result=await env.DB.batch([insert,
 env.DB.prepare("INSERT OR IGNORE INTO inquiry_events(id,inquiry_id,kind,actor_id,summary,created_at) SELECT ?,id,'created',NULL,?,? FROM inquiries WHERE id=?").bind(id+':created','Zákazník odeslal poptávku.',now,id),
 env.DB.prepare("INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,m.user_id,'inquiry_new',q.id,?,q.public_number,? FROM members m JOIN inquiries q ON q.id=? WHERE m.role IN ('owner','administrator','admin')").bind('inquiry:'+id+':new','Nová poptávka',now,id)
 ]);const inserted=result[0];
 const saved=await env.DB.prepare('SELECT * FROM inquiries WHERE client_token=?').bind(value.clientToken).first();
 if(!saved) fail(503,'Poptávku se nepodařilo uložit. Zkuste to znovu, stejné odeslání ji nezdvojí.');
 if(saved.payload_hash!==payloadHash||saved.source!==source)fail(409,'Stejné odeslání má jiné údaje.');
 if(!inserted.meta.changes) return json({ok:true,id:saved.id,number:saved.public_number,uploadToken:null,emailed:false,replayed:true});
 let emailed=false;
 try{emailed=await sendMails(env,saved);}catch{emailed=false;}
 if(ctx) ctx.waitUntil(Promise.resolve());
 return json({ok:true,id:saved.id,number:saved.public_number,uploadToken:upload,emailed,replayed:false});
}
async function storePublicPhoto(request,env,h,id){
 const {fail,json,boundedBytes}=h;
 if(!/^[0-9a-f-]{36}$/i.test(id)) fail(404,'Poptávka nebyla nalezena.');
 const row=await env.DB.prepare('SELECT id,upload_token_hash,upload_expires_at,photo_count FROM inquiries WHERE id=?').bind(id).first();
 const token=request.headers.get('x-inquiry-upload')||'';
 if(!row||!token||await inquirySha256(token)!==row.upload_token_hash) fail(403,'Fotografie k této poptávce nelze přidat.');
 if(row.upload_expires_at<Date.now()) fail(403,'Čas pro přidání fotografií vypršel. Pošlete je prosím k číslu poptávky.');
 if(row.photo_count>=6) fail(400,'K poptávce lze přidat nejvýše 6 fotografií.');
 const claimed=request.headers.get('content-type')||'';
 if(!['image/jpeg','image/png','image/webp'].includes(claimed)) fail(400,'Fotografie musí být JPEG, PNG nebo WEBP.');
 const bytes=await boundedBytes(request,6_500_000);
 if(bytes.length<16||bytes.length>6_000_000) fail(400,'Fotografie je prázdná nebo větší než 6 MB.');
 const kind=imageKind(bytes);
 if(!kind||kind.mime!==claimed) fail(400,'Soubor není platná fotografie vybraného typu.');
 const hash=await inquirySha256(bytes),existing=await env.DB.prepare('SELECT id FROM inquiry_photos WHERE inquiry_id=? AND sha256=?').bind(id,hash).first();
 if(existing) return json({ok:true,id:existing.id,replayed:true});
 const photoId=crypto.randomUUID(),key=`inquiries/${id}/${photoId}.${kind.ext}`,name=(request.headers.get('x-file-name')||'foto.'+kind.ext).replace(/[^\p{L}\p{N} ._()-]+/gu,'').slice(0,80)||'foto.'+kind.ext;
 await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:kind.mime}});
 const saved=await env.DB.prepare('INSERT INTO inquiry_photos(id,inquiry_id,object_key,mime_type,size,name,sha256,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT photo_count FROM inquiries WHERE id=? AND upload_token_hash=?)<6').bind(photoId,id,key,kind.mime,bytes.length,name,hash,Date.now(),id,await inquirySha256(token)).run();
 if(!saved.meta.changes){await env.BUCKET.delete(key);fail(400,'Další fotografii už nelze přidat.');}
 await env.DB.prepare('UPDATE inquiries SET photo_count=photo_count+1,updated_at=? WHERE id=?').bind(Date.now(),id).run();
 await env.DB.prepare('INSERT INTO inquiry_events(id,inquiry_id,kind,actor_id,summary,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),id,'photo',null,'Zákazník přidal fotografii.',Date.now()).run();
 return json({ok:true,id:photoId,replayed:false});
}
async function suggestAddress(request,env,h){
 const {fail,json,body}=h,b=await body(request,2000);
 if(typeof b?.challenge!=='string'||!/^[a-f0-9]{32}$/.test(b.challenge)) fail(400,'Našeptávání adresy vypršelo. Obnovte formulář.');
 const issued=await env.DB.prepare('SELECT id FROM inquiry_challenges WHERE id=? AND used_at IS NULL AND expires_at>?').bind(b.challenge,Date.now()).first();
 if(!issued) fail(400,'Našeptávání adresy vypršelo. Obnovte formulář.');
 if(!await takeRate(env,'suggest:'+await clientBucket(request),40,3600000)) fail(429,'Vyhledávání adresy probíhá příliš často.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  const url=new URL(b.query?'https://photon.komoot.io/api/':'https://photon.komoot.io/reverse');
  if(b.query){if(typeof b.query!=='string'||b.query.trim().length<3||b.query.length>160) fail(400,'Napište aspoň začátek adresy.');url.searchParams.set('q',b.query.trim());url.searchParams.set('limit','5');}
  else{if(!Number.isFinite(b.latitude)||!Number.isFinite(b.longitude)) fail(400,'Polohu se nepodařilo přečíst.');url.searchParams.set('lat',String(b.latitude));url.searchParams.set('lon',String(b.longitude));}
  const response=await fetch(url,{headers:{accept:'application/json','User-Agent':'PracovniDenik/1.0'},signal:controller.signal});
  if(!response.ok) fail(503,'Našeptávání adresy teď není dostupné. Adresu můžete vyplnit ručně.');
  const data=await response.json();
  const suggestions=[];
  for(const feature of (data.features||[]).slice(0,5)){
   const p=feature.properties||{},text=value=>typeof value==='string'?value.trim().slice(0,160):'';
   const street=[text(p.street),text(p.housenumber)].filter(Boolean).join(' '),city=text(p.city)||text(p.town)||text(p.village),zip=text(p.postcode);
   if(street||city) suggestions.push({street,city,zip});
  }
  return json({suggestions});
 }catch(error){if(error?.status) throw error;fail(503,'Našeptávání adresy teď není dostupné. Adresu můžete vyplnit ručně.');}
 finally{clearTimeout(timer);}
}
async function visible(env,m,id){
 return env.DB.prepare('SELECT inquiries.*,('+referrerSql+') AS referrer FROM inquiry_directory inquiries WHERE id=? AND '+managerSql).bind(id,m.user_id).first();
}
async function duplicates(env,row,m){
 const customers=(await env.DB.prepare("SELECT id,name,email,phones,addresses FROM customers WHERE deleted=0 AND ((?<>'' AND lower(email)=?) OR EXISTS(SELECT 1 FROM json_each(customers.phones) p WHERE replace(replace(replace(replace(replace(json_extract(p.value,'$.number'),' ',''),'+',''),'-',''),'(',''),')','') IN (?,?))) ORDER BY name LIMIT 20").bind(row.email_key,row.email_key,row.phone_key,'420'+row.phone_key).all()).results||[];
 const matched=customers.filter(customer=>(row.email_key&&mailKey(customer.email)===row.email_key)||JSON.parse(customer.phones||'[]').some(phone=>digits(phone.number)===row.phone_key)).map(customer=>({id:customer.id,name:customer.name,email:customer.email,kind:'customer'}));
 const others=(await env.DB.prepare("SELECT id,public_number,first_name,last_name,status FROM inquiry_directory inquiries WHERE id<>? AND ((?<>'' AND phone_key=?) OR (?<>'' AND email_key=?)) AND "+managerSql+" ORDER BY created_at DESC LIMIT 8").bind(row.id,row.phone_key,row.phone_key,row.email_key,row.email_key,m.user_id).all()).results||[];
 return {customers:matched,inquiries:others.map(item=>({id:item.id,number:item.public_number,name:`${item.first_name} ${item.last_name}`,status:item.status,statusLabel:inquiryStatusLabel(item.status)}))};
}
export async function handleInquiries(request,env,m,h){
 const {fail,json,body,cleanText,expectedVersion,validId}=h,url=new URL(request.url),path=url.pathname,method=request.method;
 inquiryManager(m,fail);
 if(path==='/api/inquiries/summary'&&method==='GET'){
  const count=await env.DB.prepare(`SELECT COUNT(*) AS count FROM inquiry_directory inquiries WHERE status NOT IN ('converted','rejected','archived') AND assignee_id IS NULL AND ${managerSql}`).bind(m.user_id).first();
  const people=await env.DB.prepare("SELECT user_id,name FROM members ORDER BY name").all();
  const latest=await env.DB.prepare(`SELECT id,first_name,last_name,city,category,service_type,created_at,version FROM inquiry_directory inquiries WHERE status NOT IN ('converted','rejected','archived') AND assignee_id IS NULL AND ${managerSql} ORDER BY created_at DESC,id DESC LIMIT 1`).bind(m.user_id).first();
  const latestNew=latest?{id:latest.id,version:latest.version,firstName:latest.first_name,lastName:latest.last_name,city:latest.city,categoryLabel:inquiryCategoryLabel(latest.category),serviceLabel:inquiryServiceLabel(latest.service_type),createdAt:latest.created_at}:null;
  return json({newCount:count?.count||0,latestNew,statuses:INQUIRY_STATUSES,members:(people.results||[]).map(person=>({id:person.user_id,name:person.name}))});
 }
 if(path==='/api/inquiries/stats'&&method==='GET')return json(await inquiryStats(env,m,h,url));
 if(path==='/api/inquiries/reminders')return inquiryReminderSettings(request,env,m,h);
 if(path==='/api/inquiries/ingress-errors'&&method==='GET')return json({errors:(await env.DB.prepare('SELECT * FROM inquiry_ingress_errors ORDER BY created_at DESC LIMIT 100').all()).results});
 const claim=path.match(/^\/api\/inquiries\/([-a-zA-Z0-9_]{1,100})\/claim$/);if(claim&&method==='POST')return claimInquiry(request,env,m,h,claim[1]);
 if(path==='/api/inquiries'&&method==='GET') return json(await listInquiries(env,m,h,url));
 const photo=path.match(/^\/api\/inquiries\/([0-9a-f-]{36})\/photos\/([0-9a-f-]{36})$/i);
 if(photo&&method==='GET') return readPhoto(env,m,fail,photo[1],photo[2]);
 const onePath=path.match(/^\/api\/inquiries\/([-a-zA-Z0-9_]{1,100})(?:\/workflow)?$/);
 if(onePath&&method==='GET'){
  const row=await visible(env,m,onePath[1]);if(!row) fail(404,'Poptávka nebyla nalezena.');
  const eventTable=row.origin==='manual'?'work_inquiry_events':'inquiry_events';
  const events=await env.DB.prepare('SELECT e.kind,e.summary,e.created_at,e.actor_id,COALESCE(members.name,\'Zákazník\') AS actor_name FROM '+eventTable+' e LEFT JOIN members ON members.user_id=e.actor_id WHERE e.inquiry_id=? ORDER BY e.created_at,e.id').bind(row.id).all();
  const photos=await env.DB.prepare('SELECT id,name,mime_type,size,created_at FROM inquiry_photos WHERE inquiry_id=? ORDER BY created_at').bind(row.id).all();
  return json({inquiry:{...dto(row),events:(events.results||[]).map(event=>({kind:event.kind,summary:event.summary,at:event.created_at,actorName:event.actor_name})),photos:photos.results||[]},duplicates:await duplicates(env,row,m)});
 }
 if(onePath&&method==='PATCH') return patchInquiry(request,env,m,h,onePath[1]);
 const link=path.match(/^\/api\/inquiries\/([-a-zA-Z0-9_]{1,100})\/link$/);
 if(link&&method==='POST') return linkCustomer(request,env,m,h,link[1]);
 const convert=path.match(/^\/api\/inquiries\/([-a-zA-Z0-9_]{1,100})\/convert$/);
 if(convert&&method==='POST') return convertInquiry(request,env,m,h,convert[1]);
 fail(404,'Poptávka nebyla nalezena.');
}
async function listInquiries(env,m,h,url){
 const {fail,cleanText,validId}=h,closed=url.searchParams.get('closed')==='1',args=[m.user_id];
 const where=[managerSql,closed?`status IN ('converted','rejected','archived')`:`status NOT IN ('converted','rejected','archived')`];
 const status=url.searchParams.get('status')||'';
 if(status){const ids=status.split(',').filter(Boolean);if(!ids.length||ids.some(id=>!INQUIRY_STATUSES.some(item=>item.id===id))) fail(400,'Vyberte platný stav.');where.push('('+ids.map(id=>id==='claimed'?"(status='new' AND assignee_id IS NOT NULL)":id==='new'?"(status='new' AND assignee_id IS NULL)":'status=?').join(' OR ')+')');args.push(...ids.filter(id=>!['new','claimed'].includes(id)));}
 const category=url.searchParams.get('category')||'';
 if(category){if(!['irrigation','garden','both'].includes(category)) fail(400,'Vyberte kategorii.');where.push(category==='both'?"category='both'":"category IN (?,'both')");if(category!=='both')args.push(category);}
 const assignee=url.searchParams.get('assignee')||'';
 if(assignee==='none') where.push('assignee_id IS NULL');
 else if(assignee){validId(assignee);where.push('assignee_id=?');args.push(assignee);}
 const from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
 if(from||to){if((from&&!/^\d{4}-\d{2}-\d{2}$/.test(from))||(to&&!/^\d{4}-\d{2}-\d{2}$/.test(to))) fail(400,'Zkontrolujte rozsah data.');}
 if(from){where.push('created_at>=?');args.push(Date.parse(from+'T00:00:00Z')||0);}
 if(to){where.push('created_at<?');args.push((Date.parse(to+'T00:00:00Z')||0)+86400000);}
 const q=cleanText(url.searchParams.get('q')||'',120);
 if(q){const pattern='%'+q.replace(/[\\%_]/g,'\\$&')+'%';where.push("(public_number LIKE ? ESCAPE '\\' OR first_name LIKE ? ESCAPE '\\' OR last_name LIKE ? ESCAPE '\\' OR trim(first_name||' '||last_name) LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR address LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')");args.push(pattern,pattern,pattern,pattern,pattern,pattern,pattern,pattern,pattern);}
 filterReferrer(url,h,where,args);
 // A stable cursor preserves chronological order within the existing new-first grouping.
 const rank="CASE WHEN status='new' THEN 0 ELSE 1 END",limitValue=url.searchParams.get('limit'),limit=limitValue===null?200:Number(limitValue),rawCursor=url.searchParams.get('cursor');
 if(!Number.isSafeInteger(limit)||limit<1||limit>200)fail(400,'Neplatná velikost stránky poptávek.');
 if(rawCursor){let cursor;try{cursor=JSON.parse(rawCursor);}catch{fail(400,'Neplatná stránka poptávek.');}
  if(![0,1].includes(cursor?.rank)||!Number.isSafeInteger(cursor?.createdAt)||cursor.createdAt<0)fail(400,'Neplatná stránka poptávek.');validId(cursor.id);
  where.push('('+rank+'>? OR ('+rank+'=? AND (created_at<? OR (created_at=? AND id>?))))');args.push(cursor.rank,cursor.rank,cursor.createdAt,cursor.createdAt,cursor.id);
 }
 const result=await env.DB.prepare('SELECT inquiries.*,('+referrerSql+') AS referrer FROM inquiry_directory inquiries WHERE '+where.join(' AND ')+' ORDER BY '+rank+',created_at DESC,id LIMIT ?').bind(...args,limit+1).all();
 const rows=result.results||[],page=rows.slice(0,limit),last=page.at(-1);
 return {inquiries:page.map(row=>dto(row)),nextCursor:rows.length>limit?JSON.stringify({rank:last.status==='new'?0:1,createdAt:last.created_at,id:last.id}):null};
}
async function readPhoto(env,m,fail,inquiryId,photoId){
 const row=await visible(env,m,inquiryId);if(!row) fail(404,'Fotografie nebyla nalezena.');
 const photo=await env.DB.prepare('SELECT * FROM inquiry_photos WHERE id=? AND inquiry_id=?').bind(photoId,inquiryId).first();
 if(!photo) fail(404,'Fotografie nebyla nalezena.');
 const object=await env.BUCKET.get(photo.object_key);if(!object) fail(404,'Fotografie nebyla nalezena.');
 return new Response(object.body,{headers:{'content-type':photo.mime_type,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
}
async function event(env,inquiryId,actorId,kind,summary){
 const table=await env.DB.prepare('SELECT id FROM work_inquiries WHERE id=?').bind(inquiryId).first()?'work_inquiry_events':'inquiry_events';
 await env.DB.prepare('INSERT INTO '+table+'(id,inquiry_id,kind,actor_id,summary,created_at) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),inquiryId,kind,actorId,summary.slice(0,300),Date.now()).run();
}
async function patchInquiry(request,env,m,h,id){
 const {fail,json,body,cleanText,expectedVersion,validId}=h,b=await body(request,12000);
 if(!b||typeof b!=='object'||Object.keys(b).some(key=>!['version','status','assigneeId','internalNote','rejectionReason','serviceType'].includes(key))) fail(400,'Zkontrolujte úpravu poptávky.');
 const version=expectedVersion(b.version),row=await visible(env,m,id);if(!row) fail(404,'Poptávka nebyla nalezena.');
 if(row.version!==version) fail(409,'Poptávku mezitím změnil kolega. Načtěte ji znovu.');
 const table=row.origin==='manual'?'work_inquiries':'inquiries',gate=row.origin==='manual'?`EXISTS(SELECT 1 FROM inquiry_directory inquiries WHERE inquiries.id=work_inquiries.id AND ${managerSql})`:managerSql;
 const service=Object.hasOwn(b,'serviceType')?b.serviceType:row.service_type;if(service!==row.service_type&&(!inquiryService(service)||!(row.origin==='manual'&&row.category==='unknown')&&!inquiryAllowsService(row.category,service)))fail(400,'Vyberte požadovanou službu.');
 let status=row.status,assignee=row.assignee_id,note=row.internal_note,changed=[];
 if(Object.hasOwn(b,'status')){
  if(!INQUIRY_STATUSES.some(item=>item.id===b.status)||b.status==='converted') fail(400,'Tento stav se nastavuje jen převodem na zakázku, nebo vyberte jiný.');
  if(row.status==='converted'&&b.status!=='converted') fail(409,'Převedená poptávka už zůstává propojená se zakázkou.');
  const target=b.status==='claimed'?'new':b.status;if(target!==row.status){status=target;changed.push('status');}
 }
 if(Object.hasOwn(b,'assigneeId')){
  if(b.assigneeId===null||b.assigneeId==='') assignee=null;
  else{validId(b.assigneeId);if(!await env.DB.prepare('SELECT user_id FROM members WHERE user_id=?').bind(b.assigneeId).first()) fail(400,'Vyberte člověka z týmu.');assignee=b.assigneeId;}
  if(assignee!==row.assignee_id) changed.push('assignee');
 }
 if(Object.hasOwn(b,'internalNote')){note=cleanText(b.internalNote,4000);if(note!==row.internal_note) changed.push('note');}
 if(b.status==='claimed'&&!assignee){assignee=m.user_id;changed.push('assignee');}
 const reason=Object.hasOwn(b,'rejectionReason')?cleanText(b.rejectionReason,1000):row.rejection_reason||'';if(status==='rejected'&&!reason.trim())fail(400,'Doplňte důvod nevhodné poptávky.');if(reason!==row.rejection_reason)changed.push('reason');
 if(service!==row.service_type)changed.push('service');
 if(!changed.length) return json({inquiry:dto(row)});
 const now=Date.now();
 const saved=await env.DB.prepare('UPDATE '+table+' SET status=?,assignee_id=?,internal_note=?,rejection_reason=?,service_type=?,claimed_at=CASE WHEN claimed_at IS NULL AND assignee_id IS NULL AND ? IS NOT NULL THEN ? ELSE claimed_at END,version=version+1,updated_at=? WHERE id=? AND version=? AND '+gate).bind(status,assignee,note,reason,service,assignee,now,now,id,version,m.user_id).run();
 if(!saved.meta.changes) fail(409,'Poptávku mezitím změnil kolega. Načtěte ji znovu.');
 if(changed.includes('status')) await event(env,id,m.user_id,'status',`Stav: ${inquiryStatusLabel(status)}.`);
 if(changed.includes('assignee')) await event(env,id,m.user_id,'assignee',assignee?'Přiřazena odpovědná osoba.':'Odpovědná osoba byla odebrána.');
 if(changed.includes('note')) await event(env,id,m.user_id,'note','Poznámka: '+note);
 if(changed.includes('service'))await event(env,id,m.user_id,'service',inquiryServiceLabel(service));
 if(changed.includes('reason'))await event(env,id,m.user_id,'reason','Důvod: '+reason);
 const next=await visible(env,m,id);
 if(changed.includes('status')) await notify(env,next,'Poptávka '+next.public_number,inquiryStatusLabel(status),'inquiry:'+id+':status:'+next.version);
 return json({inquiry:dto(next)});
}
async function linkCustomer(request,env,m,h,id){
 const {fail,json,body,expectedVersion,validId}=h,b=await body(request,2000);
 const version=expectedVersion(b?.version),customerId=validId(b?.customerId),row=await visible(env,m,id);
 if(!row) fail(404,'Poptávka nebyla nalezena.');
 if(row.job_id) fail(409,'Poptávka už je převedená na zakázku.');
 const table=row.origin==='manual'?'work_inquiries':'inquiries',gate=row.origin==='manual'?`EXISTS(SELECT 1 FROM inquiry_directory inquiries WHERE inquiries.id=work_inquiries.id AND ${managerSql})`:managerSql;
 if(row.version!==version) fail(409,'Poptávku mezitím změnil kolega. Načtěte ji znovu.');
 const customer=await env.DB.prepare('SELECT id,name FROM customers WHERE id=? AND deleted=0').bind(customerId).first();
 if(!customer) fail(404,'Zákazník nebyl nalezen.');
 const saved=await env.DB.prepare('UPDATE '+table+' SET customer_id=?,version=version+1,updated_at=? WHERE id=? AND version=? AND job_id IS NULL AND '+gate).bind(customerId,Date.now(),id,version,m.user_id).run();
 if(!saved.meta.changes) fail(409,'Poptávku mezitím změnil kolega. Načtěte ji znovu.');
 await event(env,id,m.user_id,'link','Propojena se zákazníkem '+customer.name+'.');
 return json({inquiry:dto(await visible(env,m,id))});
}
function jobTypeFor(serviceType){return inquiryService(serviceType)?.jobType||'service';}
function inquiryConversionScope(row,m,input,fail,preview=false){
 if(!m._workspace)return {discipline:null,disciplines:[]};
 const disciplines=m._workspace.disciplines.filter(d=>['irrigation','garden'].includes(d)&&(row.category==='both'||d===row.category));
 if(!disciplines.length)fail(403,'K pracovnímu oboru této poptávky nemáte přístup.');
 if(input.discipline&&!disciplines.includes(input.discipline))fail(403,'Vybraný obor neodpovídá poptávce nebo vašemu oprávnění.');
 const discipline=input.discipline||(disciplines.length===1?disciplines[0]:disciplines.includes(m._workspace.selectedDiscipline)?m._workspace.selectedDiscipline:null);
 if(!discipline&&!preview)fail(400,'U poptávky Obojí vyberte obor zakázky: Závlaha nebo Garden.');
 return {discipline,disciplines};
}
export function inquiryWriteDiscipline(member, row, requested, fail){
  const asked = requested && requested !== 'all' ? requested : '';
  const fromInquiry = row?.category === 'irrigation' || row?.category === 'garden' ? row.category : '';
  if(!member?._workspace) return asked || fromInquiry || null;
  const allowed = (member._workspace.disciplines||[]).filter(item=>item==='irrigation'||item==='garden');
  const choice = asked || fromInquiry;
  if(choice && allowed.includes(choice)) return choice;
  if(fromInquiry && !allowed.includes(fromInquiry)) fail(403,'K oboru této poptávky nemáte přístup.');
  fail(409,'Poptávka patří oběma oborům. Vyberte závlahu, nebo Garden.',{code:'discipline_required',choices:allowed});
}
async function convertInquiry(request,env,m,h,id){
 const {fail,json,body,cleanText,expectedVersion,validId}=h,b=await body(request,20000);
 if(!b||typeof b!=='object') fail(400,'Zkontrolujte převod.');
 const row=await visible(env,m,id);if(!row) fail(404,'Poptávka nebyla nalezena.');
 const table=row.origin==='manual'?'work_inquiries':'inquiries',gate=row.origin==='manual'?`EXISTS(SELECT 1 FROM inquiry_directory inquiries WHERE inquiries.id=work_inquiries.id AND ${managerSql})`:managerSql;
 const found=await duplicates(env,row,m);
 const scope=inquiryConversionScope(row,m,{...(b.job||{}),discipline:b.discipline||b.job?.discipline},fail,b.preview===true),discipline=scope.discipline;
 if(b.preview===true){
  return json({preview:true,inquiry:dto(row),duplicates:found,discipline,disciplineChoices:scope.disciplines,disciplines:scope.disciplines,suggestion:{discipline,title:`${(inquiryServiceLabel(row.service_type)||'Neuvedeno')} · ${row.last_name}`.slice(0,120),jobType:jobTypeFor(row.service_type),description:row.description,address:row.address,city:row.city,dueDate:row.preferred_date,customerName:`${row.first_name} ${row.last_name}`.trim(),company:row.company}});
 }
 const version=expectedVersion(b.version);
 if(row.version!==version) fail(409,'Poptávku mezitím změnil kolega. Načtěte ji znovu.');
 if(row.job_id) fail(409,'Z této poptávky už zakázka vznikla.',{jobId:row.job_id});
 if(!['existing','new'].includes(b.mode)) fail(400,'Vyberte existujícího zákazníka, nebo založení nového.');
 if(b.mode==='new'&&found.customers.length&&b.acknowledgeDuplicates!==true) fail(409,'Stejný telefon nebo e-mail už v adresáři je. Propojte ho, nebo potvrďte, že chcete přesto založit nového.',{code:'duplicate_customer',matches:found.customers});
 let customerId=b.mode==='existing'?validId(b.customerId):null;
 if(b.mode==='existing'){if(!await env.DB.prepare('SELECT id FROM customers WHERE id=? AND deleted=0').bind(customerId).first()) fail(404,'Zákazník nebyl nalezen.');}
 else customerId='inq_'+(row.origin==='manual'?await inquirySha256(id):id.replaceAll('-','')).slice(0,24);
 const jobInput=b.job&&typeof b.job==='object'?b.job:{};
 const title=cleanText(jobInput.title||`${(inquiryServiceLabel(row.service_type)||'Neuvedeno')} · ${row.last_name}`,120,true);
 const description=cleanText(jobInput.description??row.description,4000);
 const address=cleanText(jobInput.address??row.address,500);
 const city=cleanText(jobInput.city??row.city,120);
 const dueDate=cleanText(jobInput.dueDate??row.preferred_date,10);
 const kinds=await readJobKinds(env);
 const requestedType=jobInput.jobType;
 const jobType=kinds.some(kind=>kind.id===requestedType)?requestedType:jobTypeFor(row.service_type);
 if(!kinds.some(kind=>kind.id===jobType)) fail(400,'Vyberte druh práce z číselníku zakázek.');
 const assignedTo=jobInput.assignedTo?validId(jobInput.assignedTo):m.user_id;
 if(!await env.DB.prepare('SELECT user_id FROM members WHERE user_id=?').bind(assignedTo).first()) fail(400,'Vyberte člověka z týmu.');
 if(m._workspace&&b.mode==='existing'&&!await env.DB.prepare('SELECT 1 FROM customer_disciplines WHERE customer_id=? AND discipline=?').bind(customerId,discipline).first())fail(403,'Zákazník nepatří do vybraného oboru. Nejprve mu příslušnost doplňte v adresáři.');
 const claimed=await env.DB.prepare(`UPDATE ${table} SET version=version+1,updated_at=? WHERE id=? AND version=? AND job_id IS NULL AND ${gate}`).bind(Date.now(),id,version,m.user_id).run();
 if(!claimed.meta.changes) fail(409,'Poptávku právě převádí někdo jiný, nebo se změnila.');
 let gardenId=row.garden_id;
 if(b.mode==='new'&&!await env.DB.prepare('SELECT id FROM customers WHERE id=?').bind(customerId).first()){
  const name=cleanText(jobInput.customerName||`${row.first_name} ${row.last_name}`,160,true);
  const created=await handleCustomers(jsonRequest(request,`/api/customers/${customerId}`,{version:0,...(discipline?{discipline}:{}),name,email:row.email,phones:row.phone?[{id:'phone',label:'Mobil',number:row.phone}]:[],addresses:address?[{id:'site',label:'Realizace',address:row.street||address,city}]:[],contactNotes:row.company?`Firma: ${row.company}`:'',irrigationOrigin:'unknown'}),env,m,h);
  const data=await created.json();
  if(!created.ok) fail(created.status,data.error||'Zákazníka se nepodařilo založit.');
  const garden=await env.DB.prepare('SELECT id FROM gardens WHERE customer_id=? AND deleted=0 ORDER BY created_at LIMIT 1').bind(customerId).first();
  gardenId=garden?.id||null;
 }
 if(b.mode==='existing'&&!gardenId){
  const gardens=await env.DB.prepare('SELECT id FROM gardens WHERE customer_id=? AND deleted=0 ORDER BY created_at LIMIT 1').bind(customerId).first();
  gardenId=gardens?.id||null;
 }
 const jobId='job_'+(row.origin==='manual'?await inquirySha256(id):id.replaceAll('-','')).slice(0,20);
 const job=await handleJobs(jsonRequest(request,`/api/jobs/${jobId}`,{version:0,...(discipline?{discipline}:{}),title,jobType,customerId,customerAddressId:b.mode==='new'&&address?'site':null,customerName:`${row.first_name} ${row.last_name}`.trim(),city,description,address,gardenId,assignedTo,dueDate,status:'planned',incompleteReason:''}),env,m,h);
 const jobData=await job.json();
 if(!job.ok) fail(job.status,jobData.error||'Zakázku se nepodařilo založit.');
 const finalGarden=jobData.job?.gardenId||gardenId||null;
 await env.DB.prepare(`UPDATE ${table} SET status='converted',customer_id=?,garden_id=?,job_id=?,updated_at=? WHERE id=? AND job_id IS NULL`).bind(customerId,finalGarden,jobId,Date.now(),id).run();
 await event(env,id,m.user_id,'convert','Převedena na zakázku '+title+'.');
 await copyPhotos(env,m,row,jobId);
 const next=await visible(env,m,id);
 await notify(env,next,'Poptávka převedena na zakázku',next.public_number+' · '+title,'inquiry:'+id+':converted');
 return json({inquiry:dto(next),jobId,customerId});
}
function jsonRequest(original,path,value){
 const headers=new Headers(original.headers);headers.set('content-type','application/json');
 return new Request(new URL(original.url).origin+path,{method:'PUT',headers,body:JSON.stringify(value)});
}
async function copyPhotos(env,m,row,jobId){
 const photos=(await env.DB.prepare('SELECT * FROM inquiry_photos WHERE inquiry_id=?').bind(row.id).all()).results||[];
 for(const photo of photos){
  try{
   const object=await env.BUCKET.get(photo.object_key);if(!object) continue;
   const bytes=new Uint8Array(await object.arrayBuffer()),key=`jobs/${jobId}/inquiry-${photo.id}`;
   await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:photo.mime_type}});
   await env.DB.prepare(`INSERT OR IGNORE INTO service_photos(id,job_id,object_key,mime_type,size,name,sha256,status,created_at,created_by,gallery_upload) VALUES(?,?,?,?,?,?,?,'ready',?,?,1)`).bind('inq'+photo.id.replaceAll('-','').slice(0,16),jobId,key,photo.mime_type,photo.size,photo.name,photo.sha256,Date.now(),m.user_id).run();
  }catch{/* The inquiry keeps the original photo if the job gallery rejects the copy. */}
 }
}
function lineOf(row){return `• ${row.public_number} · ${row.first_name} ${row.last_name} · ${(inquiryCategoryLabel(row.category)||'Bez oboru')} · ${inquiryStatusLabel(row.status)} · ${row.city}`;}
async function accessibleRows(env,m,where,args,limit=8){
 const rows=await env.DB.prepare(`SELECT * FROM inquiries WHERE ${managerSql} AND ${where} ORDER BY CASE WHEN status='new' THEN 0 ELSE 1 END, created_at DESC LIMIT ${limit}`).bind(m.user_id,...args).all();
 return rows.results||[];
}
export async function inquiryCommand(env,m,h,intent,params,options){
 if(!INQUIRY_MANAGERS.includes(m.role)) return {reply:'Poptávky vidí správce. Nic jsem nezměnil.'};
 if(intent==='inquiries.count'){
  const rows=await accessibleRows(env,m,params.category?`status='new' AND category=?`:`status='new'`,params.category?[params.category]:[],200);
  const label=params.category?inquiryCategoryLabel(params.category):'';
  return {reply:rows.length?`Nové poptávky${label?' · '+label:''}: ${rows.length}.\n`+rows.slice(0,8).map(lineOf).join('\n'):`Nová poptávka${label?' v kategorii '+label:''} tu není. Dokončené a archivované do toho nepočítám.`};
 }
 if(intent==='inquiries.open'){
  const clauses=["status NOT IN ('converted','rejected','archived')"],args=[];
  if(params.statuses?.length){clauses.push(`status IN (${params.statuses.map(()=>'?').join(',')})`);args.push(...params.statuses);}
  else if(params.status){clauses.push('status=?');args.push(params.status);}
  if(params.category){clauses.push('category=?');args.push(params.category);}
  if(params.query){const pattern='%'+String(params.query).replace(/[\\%_]/g,'\\$&')+'%';clauses.push("(public_number LIKE ? ESCAPE '\\' OR first_name LIKE ? ESCAPE '\\' OR last_name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR address LIKE ? ESCAPE '\\')");args.push(pattern,pattern,pattern,pattern,pattern,pattern);}
  const rows=await accessibleRows(env,m,clauses.join(' AND '),args,12);
  const title=params.statuses? 'Poptávky, které čekají na nabídku nebo rozhodnutí':'Poptávky';
  return {reply:rows.length?`${title}:\n`+rows.map(lineOf).join('\n'):'Tomuto filtru neodpovídá žádná otevřená poptávka. Uzavřené jsem do výběru nedal.'};
 }
 const row=await pickInquiry(env,m,params);
 if(row?.choices) return {reply:'Vidím víc poptávek:\n'+row.choices.map(lineOf).join('\n')+'\nUpřesněte číslo nebo jméno. Nic jsem nezměnil.'};
 if(!row) return {reply:'Žádnou odpovídající otevřenou poptávku jsem nenašel. Uzavřenou jsem si za ni nedosadil.'};
 if(intent==='inquiries.detail') return {reply:detailReply(row,params.mode||'summary')};
 if(intent==='inquiries.status'){
  if(!INQUIRY_STATUSES.some(item=>item.id===params.status)||params.status==='converted') return {reply:'Jaký stav mám nastavit? Převod na zakázku je samostatné potvrzení. Nic jsem nezměnil.'};
  if(row.status==='converted') return {reply:`${row.public_number} už je převedená na zakázku. Stav jsem neměnil.`};
  if(!options.propose){
   const saved=await env.DB.prepare(`UPDATE inquiries SET status=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status<>'converted' AND ${managerSql}`).bind(params.status,Date.now(),row.id,row.version,m.user_id).run();
   if(!saved.meta.changes) return {reply:'Poptávku mezitím někdo změnil. Stav jsem nenastavil.'};
   await event(env,row.id,m.user_id,'status','Stav: '+inquiryStatusLabel(params.status)+'.');
   return {reply:`${row.public_number} má stav ${inquiryStatusLabel(params.status)}.`,mutated:'inquiries'};
  }
  return {reply:`Mám u ${row.public_number} (${row.first_name} ${row.last_name}) nastavit stav ${inquiryStatusLabel(params.status)}? Zatím jsem nic neuložil.`,proposal:{params:{...params,inquiryId:row.id,status:params.status},summary:`Nastavit ${row.public_number} na ${inquiryStatusLabel(params.status)}.`}};
 }
 if(intent==='inquiries.convert'){
  const scope=inquiryConversionScope(row,m,params.job||{},h.fail,true);
  if(m._workspace&&!scope.discipline)return {reply:'Poptávka patří do obou oborů. Vyberte Závlahu nebo Garden při převodu v detailu poptávky. Nic jsem nezaložil.'};
  if(row.job_id) return {reply:`${row.public_number} už má zakázku. Druhou jsem nezaložil.`};
  const table=row.origin==='manual'?'work_inquiries':'inquiries',gate=row.origin==='manual'?`EXISTS(SELECT 1 FROM inquiry_directory inquiries WHERE inquiries.id=work_inquiries.id AND ${managerSql})`:managerSql;
 const found=await duplicates(env,row,m);
  const mode=found.customers.length===1?'existing':'new';
  const customerId=found.customers.length===1?found.customers[0].id:null;
  const proposalParams={inquiryId:row.id,mode,customerId,acknowledgeDuplicates:false,job:{discipline:scope.discipline,title:`${(inquiryServiceLabel(row.service_type)||'Neuvedeno')} · ${row.last_name}`.slice(0,120),jobType:jobTypeFor(row.service_type),description:row.description,address:row.address,city:row.city,dueDate:row.preferred_date,assignedTo:m.user_id}};
  if(found.customers.length>1) return {reply:`U ${row.public_number} vidím víc zákazníků se stejným kontaktem:\n`+found.customers.map(item=>'• '+item.name).join('\n')+'\nVyberte propojení v detailu poptávky. Nového jsem nezaložil.'};
  if(!options.propose){
   const current=await visible(env,m,row.id);
   const result=await convertInquiry(jsonRequest({url:'https://diary.internal/api/inquiries/'+row.id+'/convert',headers:h._headers||new Headers()},`/api/inquiries/${row.id}/convert`,{...proposalParams,version:current.version}),env,m,h,row.id);
   const data=await result.json();
   if(!result.ok) return {reply:data.error||'Převod se nepodařil. Nic dalšího jsem nezaložil.'};
   return {reply:`Z poptávky ${row.public_number} je zakázka. Původní poptávka zůstala v historii.`,mutated:'inquiries'};
  }
  const who=customerId?`propojím ji se zákazníkem ${found.customers[0].name}`:'založím nového zákazníka';
  return {reply:`Mám z ${row.public_number} (${row.first_name} ${row.last_name}, ${(inquiryServiceLabel(row.service_type)||'Neuvedeno')}) udělat zakázku? ${who[0].toUpperCase()}${who.slice(1)}. Zatím jsem nic neuložil.`,proposal:{params:proposalParams,summary:`Převést ${row.public_number} na zakázku.`}};
 }
 return {reply:'Tomuhle u poptávek nerozumím. Nic jsem nezměnil.'};
}
async function pickInquiry(env,m,params){
 if(params.inquiryId){const row=await visible(env,m,params.inquiryId);return row||null;}
 if(params.query){
  const needle=String(params.query).replace(/\D/g,'');
  const rows=await accessibleRows(env,m,needle.length>=6?"(phone_key=? OR public_number LIKE ? OR last_name LIKE ? OR first_name LIKE ?)":"(public_number LIKE ? OR last_name LIKE ? OR first_name LIKE ?)",needle.length>=6?[needle.slice(-9),'%'+params.query+'%','%'+params.query+'%','%'+params.query+'%']:['%'+params.query+'%','%'+params.query+'%','%'+params.query+'%'],8);
  if(rows.length===1) return rows[0];
  if(rows.length>1) return {choices:rows};
  return null;
 }
 const rows=await accessibleRows(env,m,`status NOT IN ('converted','rejected','archived')`,[],1);
 return rows[0]||null;
}
function detailReply(row,mode){
 const base=`${row.public_number} · ${row.first_name} ${row.last_name}${row.company?' · '+row.company:''}\n${(inquiryCategoryLabel(row.category)||'Bez oboru')} · ${(inquiryServiceLabel(row.service_type)||'Neuvedeno')} · ${inquiryStatusLabel(row.status)}\n${row.address}\n${row.phone} · ${row.email}\n${row.description}`;
 const extras=JSON.parse(row.extras||'{}');
 const missing=[];
 if(!row.preferred_date) missing.push('preferovaný termín');
 if(!row.photo_count) missing.push('fotografie místa');
 if(row.category!=='garden'&&!extras.area) missing.push('přibližná velikost zavlažované plochy');
 if(row.category!=='garden'&&!extras.water) missing.push('zdroj vody');
 if(row.description.length<40) missing.push('podrobnější popis toho, co je špatně nebo co se má udělat');
 if(mode==='missing') return missing.length?`U ${row.public_number} ještě nemáme:\n`+missing.map(item=>'• '+item).join('\n')+'\nNic jsem zákazníkovi neposlal.':`U ${row.public_number} nevidím prázdnou povinnou položku. Cenu ani termín realizace jsem si nevymyslel.`;
 if(mode==='reply') return `Návrh odpovědi, nic jsem neodeslal:\n\nDobrý den, ${row.first_name},\n\nděkujeme za poptávku ${row.public_number} (${(inquiryServiceLabel(row.service_type)||'Neuvedeno').toLowerCase()}, ${row.city}).${missing.length?' Abychom připravili konkrétní postup, potřebujeme ještě: '+missing.join(', ')+'.':''}\nOzveme se vám na ${row.phone}.\n\nS pozdravem`;
 const extraText=extras.area||extras.water||extras.gardenNote?`\nDoplnění: ${[extras.area,extras.water,extras.gardenNote].filter(Boolean).join(' · ')}`:'';
 return `Shrnutí podle uložených údajů, bez odhadu ceny:\n${base}${extraText}${row.preferred_date?'\nPreferovaný termín: '+row.preferred_date:''}${missing.length?'\nChybí: '+missing.join(', '):''}`;
}


// 0.8.1: claims reuse the existing assignee/version, not a parallel status ledger.
async function claimInquiry(request,env,m,h,id){
 const {body,expectedVersion,fail,json}=h,b=await body(request,1000),version=expectedVersion(b?.version),row=await visible(env,m,id);
 if(!row)fail(404,'Poptávka nebyla nalezena.');
 const table=row.origin==='manual'?'work_inquiries':'inquiries',events=row.origin==='manual'?'work_inquiry_events':'inquiry_events',gate=row.origin==='manual'?`EXISTS(SELECT 1 FROM inquiry_directory inquiries WHERE inquiries.id=work_inquiries.id AND ${managerSql})`:managerSql;
 const now=Date.now();
 const result=await env.DB.batch([
  env.DB.prepare(`UPDATE ${table} SET assignee_id=?,claimed_at=COALESCE(claimed_at,?),updated_at=?,version=version+1 WHERE id=? AND version=? AND assignee_id IS NULL AND status NOT IN ('converted','rejected','archived') AND ${gate}`).bind(m.user_id,now,now,id,version,m.user_id),
  env.DB.prepare("INSERT OR IGNORE INTO "+events+"(id,inquiry_id,kind,actor_id,summary,created_at) SELECT ?,id,'claim',?,?,? FROM "+table+" WHERE id=? AND version=? AND assignee_id=? AND updated_at=?").bind(id+':claim:'+version,m.user_id,'Poptávka převzata.',now,id,version+1,m.user_id,now)
 ]);
 if(!result[0].meta.changes)fail(409,'Poptávku již převzal nebo upravil kolega. Obnovte detail.');
 return json({inquiry:dto(await visible(env,m,id))});
}
const inquiryReminderDefaults={enabled:true,repeatMinutes:15,escalateMinutes:60,escalateRepeatMinutes:30};
export async function readInquiryReminders(env){const row=await env.DB.prepare("SELECT value,version FROM settings WHERE key='inquiries:reminders'").first();return {settings:{...inquiryReminderDefaults,...JSON.parse(row?.value||'{}')},version:row?.version||0};}
async function inquiryReminderSettings(request,env,m,h){
 if(request.method==='GET')return h.json(await readInquiryReminders(env));
 if(request.method!=='PUT')h.fail(405,'Nepodporovaná metoda.');
 const b=await h.body(request,2000),version=h.expectedVersion(b?.version),s=b?.settings;
 if(!s||typeof s.enabled!=='boolean'||Object.keys(s).some(k=>!Object.hasOwn(inquiryReminderDefaults,k))||!['repeatMinutes','escalateMinutes','escalateRepeatMinutes'].every(k=>Number.isInteger(s[k])&&s[k]>=5&&s[k]<=10080))h.fail(400,'Intervaly musí být celé minuty od 5 do 10080.');
 const sql=version?"UPDATE settings SET value=?,version=version+1 WHERE key='inquiries:reminders' AND version=?":"INSERT OR IGNORE INTO settings(key,value,version) VALUES('inquiries:reminders',?,1)";
 const r=await env.DB.prepare(sql).bind(JSON.stringify(s),...(version?[version]:[])).run();if(!r.meta.changes)h.fail(409,'Nastavení změnil jiný správce. Obnovte stránku.');return h.json(await readInquiryReminders(env));
}
export async function runInquiryReminders(env,{now=Date.now()}={}){
 const {settings:s,version}=await readInquiryReminders(env);if(!s.enabled)return {created:0};
 // D1 (12/2026): MAX se počítá pro každou volnou poptávku při každé minutové kontrole.
 // Bez notifications_kind_resource_created_idx se opakovaně čte celá historie oznámení.
 // Při změně obou dotazů ověřte plán v tests/notification-lookup.test.js.
 const rows=(await env.DB.prepare("SELECT inquiries.* FROM inquiry_directory inquiries WHERE assignee_id IS NULL AND status NOT IN ('converted','rejected','archived') AND created_at<=? ORDER BY COALESCE((SELECT MAX(n.created_at) FROM notifications n WHERE n.resource_id=inquiries.id AND n.kind='inquiry_reminder'),0),created_at LIMIT 500").bind(now-s.repeatMinutes*60000).all()).results;let created=0;
 for(const row of rows){const escalated=now-row.created_at>=s.escalateMinutes*60000,interval=(escalated?s.escalateRepeatMinutes:s.repeatMinutes)*60000,slot=Math.floor((now-row.created_at)/interval),key='inquiry:'+row.id+':reminder:'+version+':'+(escalated?'escalate:':'repeat:')+slot;
  const r=await env.DB.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at) SELECT lower(hex(randomblob(16))),?,actor.user_id,'inquiry_reminder',iq.id,?, ?,? FROM inquiry_directory iq JOIN members actor ON actor.role IN ('owner','administrator','admin') WHERE iq.id=? AND iq.assignee_id IS NULL AND iq.status NOT IN ('converted','rejected','archived') AND ${categoryVisible.replaceAll('category','iq.category')} ${escalated?"AND actor.role IN ('owner','administrator')":''}`).bind(key,escalated?'Dlouho nepřevzatá poptávka':'Nepřevzatá poptávka',row.public_number,now,row.id).run();created+=r.meta.changes;
 }return {created};
}
async function inquiryStats(env,m,h,url){
 // Counts are computed from all matching rows, independently of the 200-row list cap.
 const where=[managerSql],args=[m.user_id],category=url.searchParams.get('category'),assignee=url.searchParams.get('assignee');
 if(category){if(!['irrigation','garden','both'].includes(category))h.fail(400,'Vyberte kategorii.');where.push(category==='both'?"category='both'":"category IN (?,'both')");if(category!=='both')args.push(category);}
 if(assignee==='none')where.push('assignee_id IS NULL');else if(assignee){h.validId(assignee);where.push('assignee_id=?');args.push(assignee);}
 for(const name of ['from','to']){const day=url.searchParams.get(name);if(!day)continue;if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day)))h.fail(400,'Zkontrolujte rozsah data.');where.push(name==='from'?'created_at>=?':'created_at<?');args.push(Date.parse(day+'T00:00:00Z')+(name==='to'?86400000:0));}
 filterReferrer(url,h,where,args);
 const sql=where.join(' AND '),counts=await env.DB.prepare(`SELECT COUNT(*) total,COALESCE(SUM(status NOT IN ('converted','rejected','archived') AND assignee_id IS NULL),0) unclaimed,COALESCE(SUM(status NOT IN ('converted','rejected','archived') AND assignee_id IS NOT NULL),0) active,COALESCE(SUM(status='converted'),0) won,COALESCE(SUM(status='rejected'),0) rejected,AVG(CASE WHEN claimed_at>=created_at THEN claimed_at-created_at END) averageClaimMs FROM inquiry_directory inquiries WHERE ${sql}`).bind(...args).first();
 const sources=(await env.DB.prepare(`SELECT source,COUNT(*) total,SUM(status='converted') won FROM inquiry_directory inquiries WHERE ${sql} group by source order by total desc,source`).bind(...args).all()).results;
 const referrers=(await env.DB.prepare(`SELECT (${referrerSql}) AS referrer,COUNT(*) total,SUM(status='converted') won FROM inquiry_directory inquiries WHERE ${sql} AND source='drzavlaha.cz' GROUP BY referrer ORDER BY total DESC,referrer`).bind(...args).all()).results;
 return {stats:counts,sources:sources.map(r=>({...r,successRate:r.total?r.won/r.total:null})),referrers:referrers.map(r=>({...r,successRate:r.total?r.won/r.total:null})),periodBasis:'receivedAt',timeZone:'UTC'};
}
export async function handleInquiryIngress(request,env,ctx,h){
 const {fail,json,body,cleanText}=h;let status=500;
 try{
  if(request.method!=='POST')fail(405,'Nepodporovaná metoda.');
  if(typeof env.INQUIRY_INGRESS_TOKEN!=='string'||env.INQUIRY_INGRESS_TOKEN.length<43)fail(503,'Příjem z firemního webu není nastaven.');
  const supplied=request.headers.get('authorization')||'',wanted='Bearer '+env.INQUIRY_INGRESS_TOKEN;
  const a=await inquirySha256(supplied),b=await inquirySha256(wanted);let different=0;for(let i=0;i<a.length;i++)different|=a.charCodeAt(i)^b.charCodeAt(i);if(different)fail(401,'Neplatný přístup k příjmu poptávek.');
  if(!await takeRate(env,'ingress:drzavlaha.cz',60,60000))fail(429,'Příjem poptávek je dočasně omezen.');
  const raw=await body(request,16000);if(raw.source!=='drzavlaha.cz')fail(400,'Neplatný zdroj poptávky.');
  const value=publicPayload({...raw,clientToken:request.headers.get('idempotency-key')},fail,cleanText,{ingress:true});
  // The authenticated website provides the exact displayed notice, not a copy of the diary's notice.
  // Hash and store the original text without trimming or substituting it. A previously received
  // legacy submission with no notice may only replay its original hash, never create a new record.
  const consentText=raw.consentText;
  if(consentText!=null&&(typeof consentText!=='string'||!consentText.trim()))fail(400,'Přiložte přesné znění zobrazeného souhlasu.');
  const hash=await inquirySha256(JSON.stringify(consentText!=null?{...value,consentText}:value));
  const prior=await env.DB.prepare('SELECT id,public_number,payload_hash,source FROM inquiries WHERE client_token=?').bind(value.clientToken).first();
  if(prior){if(prior.payload_hash!==hash||prior.source!==raw.source)fail(409,'Stejné odeslání má jiné údaje.');return json({ok:true,id:prior.id,number:prior.public_number,replayed:true});}
  if(consentText==null)fail(400,'Přiložte přesné znění zobrazeného souhlasu.');
  const response=await createReceivedInquiry(env,ctx,h,value,raw.source,hash,consentText),saved=await response.json();return json({ok:saved.ok,id:saved.id,number:saved.number,replayed:saved.replayed});
 }catch(error){status=Number.isInteger(error.status)?error.status:500;const code=({400:'invalid_payload',401:'unauthorized',409:'idempotency_conflict',429:'rate_limit',503:'unavailable'})[status]||'internal_error';
  // No request payload, personal data or credentials in the error log.
  await env.DB.batch([env.DB.prepare('INSERT INTO inquiry_ingress_errors(id,code,status,created_at) VALUES(?,?,?,?)').bind(crypto.randomUUID(),code,status,Date.now()),env.DB.prepare('DELETE FROM inquiry_ingress_errors WHERE id NOT IN (SELECT id FROM inquiry_ingress_errors ORDER BY created_at DESC LIMIT 1000)')]);throw error;
 }
}
