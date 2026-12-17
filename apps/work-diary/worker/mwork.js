// Separate immutable snapshot. No jobs, billing, reminders or contacts are created.
const root='archive/mwork/v1/', index=root+'people.json', prefix=root+'files/';
const validId=id=>/^[-\w]{15,100}$/.test(id);
const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const phone=s=>String(s||'').replace(/\D/g,'').slice(-9);
export function linkPeople(people,rows){
 const customers=rows.map(c=>({...c,phones:JSON.parse(c.phones),addresses:JSON.parse(c.addresses)}));
 const links=people.map(p=>{
  const direct=customers.filter(c=>c.source_ref==='mwork:'+p.id);
  if(direct.length)return direct.length===1?direct[0].id:null;
  const matches=customers.filter(c=>!c.source_ref?.startsWith('mwork:')&&fold(c.name)===fold(p.name)&&(
    c.phones.some(a=>phone(a.number).length===9&&p.contacts.some(b=>phone(b.phone)===phone(a.number)))||
    (c.email&&p.contacts.some(b=>b.email?.toLowerCase()===c.email.toLowerCase()))||
    c.addresses.some(a=>p.addresses.some(b=>b.street&&b.city&&[b.street+b.city,b.street+b.postalCode+b.city].map(fold).includes(fold(a.address+(a.city||'')))))));
  return matches.length===1?matches[0].id:null;
 });
 return links.map(id=>id&&links.indexOf(id)===links.lastIndexOf(id)?id:null);
}
export function warrantyEnd(w){
 if(!['ok','different'].includes(w.kind)||!/^\d{4}-\d\d-\d\d$/.test(w.sig))return null;
 const d=new Date(w.sig+'T00:00:00Z');
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==w.sig)return null;
 d.setUTCFullYear(d.getUTCFullYear()+2);
 if(d.getUTCMonth()+1!==Number(w.sig.slice(5,7)))d.setUTCDate(0);
 return d.toISOString().slice(0,10);
}
function catalog(people){
 const files=new Map();
 for(const p of people)for(const f of p.assets)files.set(f.id,f);
 return files;
}
async function copy(bucket,f,bytes){
 if(!bytes){
  if(!f.anyoneWithLink)return false;
  const r=await fetch('https://drive.usercontent.google.com/download?export=download&confirm=t&id='+f.id,{redirect:'error',signal:AbortSignal.timeout(25000)});
  if(!r.ok||Number(r.headers.get('content-length'))>f.size)return false;
  bytes=await r.arrayBuffer();
 }
 if(bytes.byteLength!==f.size)return false;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==f.sha256Checksum)return false;
 await bucket.put(prefix+f.id,bytes,{sha256:hash});
 return true;
}
export async function handleMwork(request,env,m,{all,body,json,fail,features}){
 const deny=()=>fail(403,'Přístup odepřen.');
 if(m.role!=='owner'||request.headers.has('x-work-diary-preview-role')||!features.customers||!features.jobs)deny();
 const bucket=env.BUCKET,path=new URL(request.url).pathname;
 const bad=()=>fail(400,'Neplatná data.');
 if(path!=='/api/mwork'){
  const id=path.slice('/api/mwork/files/'.length);
  if(request.method!=='GET'||!path.startsWith('/api/mwork/files/')||!validId(id))bad();
  const obj=await bucket.get(prefix+id);
  if(!obj)fail(404,'Soubor nebyl nalezen.');
  const f=catalog(await (await bucket.get(index)).json()).get(id);
  if(!f)deny();
  const mime=['application/pdf','image/jpeg','image/png','video/mp4','audio/wav'].includes(f.mime)?f.mime:'application/octet-stream';
  return new Response(obj.body,{headers:{'content-type':mime,'content-disposition':(mime==='application/octet-stream'?'attachment':'inline')+'; filename="mwork-'+id+'.'+(mime.split('/')[1]==='octet-stream'?'bin':mime.split('/')[1])+'"','x-content-type-options':'nosniff','cache-control':'private, no-store','content-security-policy':"sandbox; default-src 'none'"}});
 }
 const current=await bucket.get(index);
 if(request.method==='POST'){
  if(!request.headers.get('content-type')?.startsWith('application/json'))bad();
  const b=await body(request,20000000);
  if(b.people){
   if(current)fail(409,'Archiv už existuje.');
   const people=b.people;
   if(!Array.isArray(people)||!people.length||new Set(people.map(p=>p.id)).size!==people.length)bad();
   for(const p of people){
    if(!validId(p.id)||!p.name||!p.orders||![p.events,p.w,p.contacts,p.addresses,p.assets].every(Array.isArray))bad();
    for(const f of p.assets)if(!validId(f.id)||!Number.isInteger(f.size)||f.size<=0||f.size>16000000||!/^([a-f0-9]{64})$/.test(f.sha256Checksum))bad();
    for(const w of p.w)w.signedEnd=warrantyEnd(w);
   }
   if(!await bucket.put(index,JSON.stringify(people),{onlyIf:{etagDoesNotMatch:'*'}}))fail(409,'Archiv už existuje.');
   return json({saved:people.length});
  }
  if(!current)bad();
  const files=catalog(await current.json());
  if(b.copy===true){
   if(!Number.isInteger(b.offset)||b.offset<0||b.offset>=files.size)bad();
   const batch=[...files.values()].slice(b.offset,b.offset+12);
   let saved=0;
   for(let i=0;i<batch.length;i+=3)await Promise.all(batch.slice(i,i+3).map(async f=>{
    try{if(await bucket.head(prefix+f.id)||await copy(bucket,f))saved++;}catch{/* Keep the original link and retry on the next pass. */}
   }));
   const next=b.offset+batch.length;
   return json({next:next<files.size?next:null,saved,failed:batch.length-saved,total:files.size});
  }
  if(!Array.isArray(b.files)||b.files.length>40)bad();
  if(b.files.some(f=>f.url)){
   // Temporary transfer URLs from the owner's file export stay in this request only.
   const failed=[];
   for(let i=0;i<b.files.length;i+=3)await Promise.all(b.files.slice(i,i+3).map(async item=>{
    const f=files.get(item.id);
    try{
     if(!f||!/^https:\/\/sdmntpr[a-z0-9-]+\.oaiusercontent\.com\//.test(item.url))throw Error();
     if(await bucket.head(prefix+f.id))return;
     const r=await fetch(item.url,{redirect:'error',signal:AbortSignal.timeout(20000)});
     if(!r.ok||Number(r.headers.get('content-length'))!==f.size||!await copy(bucket,f,await r.arrayBuffer()))throw Error();
    }catch{failed.push(item.id);}
   }));
   return json({saved:b.files.length-failed.length,failed});
  }
  for(const f of b.files)if(!files.has(f.id)||!await copy(bucket,files.get(f.id),Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))))bad();
  return json({saved:b.files.length});
 }
 if(request.method!=='GET')bad();
 if(!current)return json({people:[],linked:0,files:[]});
 const people=await current.json();
 const rows=await all(env.DB,'SELECT id,name,email,phones,addresses,source_ref FROM customers WHERE deleted=0');
 const ids=linkPeople(people,rows);
 const files=[];let cursor;
 do{const page=await bucket.list({prefix,cursor});files.push(...page.objects.map(o=>o.key.slice(prefix.length)));cursor=page.truncated?page.cursor:null;}while(cursor);
 return json({people:people.map(({name,w,events,orders,files},i)=>({name,w,events,orders,files,customerId:ids[i]})),linked:ids.filter(Boolean).length,files});
}
