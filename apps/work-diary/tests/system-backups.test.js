import test from 'node:test';import assert from 'node:assert/strict';import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';import {readBackupTar} from '../web/backup-archive.js';
const ctx={waitUntil:p=>p.catch(()=>{})},call=(e,p,who=people.owner,method='GET',value)=>api(request(p,who,method,value),e,ctx),ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
function bucket(e){const objects=new Map(),make=(key,range)=>{const o=objects.get(key);if(!o)return null;const full=o.bytes,bytes=range?full.slice(range.offset,range.offset+range.length):full;return {body:new Blob([bytes]).stream(),size:full.length,etag:o.etag,httpMetadata:o.meta,arrayBuffer:async()=>bytes.slice().buffer};};e.BUCKET={async put(key,data,options={}){const bytes=typeof data==='string'?new TextEncoder().encode(data):data instanceof ArrayBuffer?new Uint8Array(data):data instanceof Uint8Array?data:new Uint8Array(await new Response(data).arrayBuffer());if(options.onlyIf?.etagDoesNotMatch==='*'&&objects.has(key))return null;objects.set(key,{bytes:bytes.slice(),etag:'etag-'+key+'-'+bytes.length,meta:options.httpMetadata||{}});return make(key);},async head(key){return make(key);},async get(key,opt={}){const o=make(key,opt.range);return opt.onlyIf?.etagMatches&&o?.etag!==opt.onlyIf.etagMatches?null:o;},async delete(key){objects.delete(key);}};e.testObjects=objects;}
async function env(){const e=environment();bucket(e);e.DRIVE_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64url');await ok(await call(e,'/api/me'));return e;}
async function finish(e,id){let r;for(let i=0;i<300;i++){r=await ok(await call(e,'/api/system-backups/'+id+'/step',people.owner,'POST',{}));if(['ready','restored','failed'].includes(r.state))break;}assert.ok(['ready','restored'].includes(r.state),JSON.stringify(r));return r;}
test('Complete encrypted snapshot includes all business tables, streamed files, and restores exact IDs into empty isolated installation',async()=>{const e=await env(),target=await env();try{
 await ok(await call(e,'/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'}));await ok(await call(e,'/api/me',people.worker));
 await ok(await call(e,'/api/customers/c',people.owner,'PUT',{version:0,name:'Soukromý zákazník',phones:[{id:'p',number:'+420123456789',label:''}],addresses:[]}));
 for(let i=0;i<601;i++)await ok(await call(e,'/api/gardens',people.owner,'POST',{id:'g'+i,name:'Zahrada '+i,address:'Soukromá adresa',notes:'',customerId:'c'}));
 await ok(await call(e,'/api/jobs/j',people.owner,'PUT',{version:0,title:'Soukromá práce',gardenId:'g0',customerId:'c',assignedTo:people.worker.id,status:'planned'}));
 await ok(await call(e,'/api/jobs/j/service',people.worker,'PUT',{version:1,operationId:'report-op',report:{date:'2026-10-19',work:'Uložený protokol'}}));
 const bytes=new Uint8Array(17100000).fill(37);await e.BUCKET.put('private/photo',bytes,{httpMetadata:{contentType:'image/jpeg'}});e.sqlite.prepare("INSERT INTO service_photos(id,job_id,object_key,mime_type,size,name,sha256,status,created_at,created_by) VALUES('photo','j','private/photo','image/jpeg',?,'Foto','hash','ready',1,'owner-id')").run(bytes.length);
 await ok(await call(e,'/api/vehicles/backup-car',people.owner,'PUT',{operationId:'backup-car-create',version:0,name:'Auto v záloze',odometer:0}));
 const carPhoto=new Uint8Array([255,216,255,219,7,8]);const photoRequest=request('/api/vehicles/backup-car/photo',people.owner,'PUT');await ok(await api(new Request(photoRequest,{headers:{...Object.fromEntries(photoRequest.headers),'if-match':'1','content-type':'image/jpeg'},body:carPhoto}),e,ctx));
 const photoKey=e.sqlite.prepare("SELECT photo_key FROM vehicles WHERE id='backup-car'").get().photo_key;
 const invoice=(await ok(await call(e,'/api/office-finance',people.owner,'POST',{id:'backup-invoice',operationId:'backup-invoice-create',kind:'bill',jobId:'j',discipline:'irrigation',title:'Faktura ze zálohy',direction:'income',counterparty:'Novák',reference:'BACKUP-FV-1',amountMinor:10000,dueDate:'2026-12-01',invoice:{issuedOn:'2026-11-26'}}))).item;const invoiceBytes=new TextEncoder().encode('%PDF-1.4 backup invoice');const invoiceRequest=request('/api/office-finance/'+invoice.id+'/invoice-file/backup-pdf',people.owner,'PUT');await ok(await api(new Request(invoiceRequest,{headers:{...Object.fromEntries(invoiceRequest.headers),'content-type':'application/pdf','if-match':String(invoice.version)},body:invoiceBytes}),e,ctx));
 const sourceInfo=await ok(await call(e,'/api/installation')),targetInfo=await ok(await call(target,'/api/installation'));assert.notEqual(sourceInfo.id,targetInfo.id);
 await ok(await call(e,'/api/system-backups',people.owner,'POST',{id:'backup-test'}));const replacement=request('/api/vehicles/backup-car/photo',people.owner,'PUT');await ok(await api(new Request(replacement,{headers:{...Object.fromEntries(replacement.headers),'if-match':'2'},body:new Uint8Array([255,216,255,219,8,9])}),e,ctx));assert.ok(e.testObjects.has(photoKey),'snapshot photo survives replacement during backup');await ok(await call(e,'/api/jobs/after',people.owner,'PUT',{version:0,title:'Po snímku',assignedTo:people.owner.id,status:'planned'}));await finish(e,'backup-test');
 const archive=await(await call(e,'/api/system-backups/backup-test/download')).blob();assert.equal((await archive.text()).includes('Soukromý zákazník'),false);
 let imported;for await(const entry of readBackupTar(archive)){if(entry.name==='manifest.json')imported=await ok(await call(target,'/api/system-backups/import',people.owner,'POST',JSON.parse(await entry.blob.text())));else{const path='/api/system-backups/'+imported.id+'/parts/'+entry.name.match(/\d+/)[0],r=request(path,people.owner,'PUT');const result=await api(new Request(r,{body:entry.blob}),target,ctx);await ok(result);}}
 await ok(await call(target,'/api/system-backups/backup-test/verify',people.owner,'POST',{}));await finish(target,'backup-test');
 assert.equal((await call(e,'/api/system-backups/backup-test/restore',people.owner,'POST',{confirm:'OBNOVIT',sourceInstanceId:sourceInfo.id,targetInstanceId:sourceInfo.id})).status,409);
 // Resume also validates an already restored file by bounded ranges.
 await target.BUCKET.put('private/photo',bytes,{httpMetadata:{contentType:'image/jpeg'}});
 await ok(await call(target,'/api/system-backups/backup-test/restore',people.owner,'POST',{confirm:'OBNOVIT',sourceInstanceId:sourceInfo.id,targetInstanceId:targetInfo.id}));await finish(target,'backup-test');
 assert.equal(target.sqlite.prepare('SELECT count(*) n FROM gardens').get().n,602);assert.equal(target.sqlite.prepare("SELECT count(*) n FROM jobs WHERE id='after'").get().n,0);assert.equal(target.sqlite.prepare("SELECT work FROM service_reports WHERE job_id='j'").get().work,'Uložený protokol');assert.deepEqual(target.testObjects.get('private/photo').bytes,bytes);assert.deepEqual(target.testObjects.get(photoKey).bytes,carPhoto);assert.equal((await call(target,'/api/vehicles/backup-car/photo')).status,200);assert.equal((await ok(await call(target,'/api/installation'))).id,targetInfo.id);assert.equal(target.sqlite.prepare('SELECT count(*) n FROM access_sessions').get().n,0);assert.equal(target.sqlite.prepare('PRAGMA foreign_key_check').all().length,0);const restoredInvoice=await call(target,'/api/office-finance/backup-invoice/invoice-file');assert.equal(restoredInvoice.status,200);assert.deepEqual(new Uint8Array(await restoredInvoice.arrayBuffer()),invoiceBytes);
 }finally{e.sqlite.close();target.sqlite.close();}});
test('Backup API denies workers/admin/readers, rejects tampering and wrong encryption key; independent companies cannot access each other',async()=>{const e=await env(),t=await env();try{for(const role of ['admin','worker','reader']){await ok(await call(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call(e,'/api/me',people[role]));assert.equal((await call(e,'/api/system-backups',people[role])).status,403);}await ok(await call(e,'/api/system-backups',people.owner,'POST',{id:'b'}));await finish(e,'b');assert.equal((await call(t,'/api/system-backups/b/download')).status,404);const seal=JSON.parse(new TextDecoder().decode(e.testObjects.get('system-backups/b/manifest.json').bytes));t.DRIVE_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,8).toString('base64url');assert.equal((await call(t,'/api/system-backups/import',people.owner,'POST',seal)).status,400);}finally{e.sqlite.close();t.sqlite.close();}});
test('Corrupted and missing archive parts fail verification without changing business data',async()=>{const source=await env(),target=await env();try{await ok(await call(source,'/api/system-backups',people.owner,'POST',{id:'corrupt'}));await finish(source,'corrupt');const envelope=JSON.parse(new TextDecoder().decode(source.testObjects.get('system-backups/corrupt/manifest.json').bytes));await ok(await call(target,'/api/system-backups/import',people.owner,'POST',envelope));const part=source.testObjects.get('system-backups/corrupt/parts/0.bin').bytes.slice();part[20]^=1;const req=request('/api/system-backups/corrupt/parts/0',people.owner,'PUT');assert.equal((await api(new Request(req,{body:part}),target,ctx)).status,400);assert.equal((await call(target,'/api/system-backups/corrupt/verify',people.owner,'POST',{})).status,503);assert.equal(target.sqlite.prepare('SELECT count(*) n FROM jobs').get().n,0);assert.equal(target.sqlite.prepare("SELECT state FROM system_backups WHERE id='corrupt'").get().state,'failed');}finally{source.sqlite.close();target.sqlite.close();}});

import {createHash} from 'node:crypto';
import {driveSeal,driveOpen} from '../worker/drive-core.js';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test('Both catalog PDFs and photos recover from encrypted TAR into an empty installation',async()=>{
 const source=await env(),target=await env(),legacy=await env(),expected=[];
 try{
 for(const [code,discipline] of [['i','irrigation'],['g','garden']]){
  const headers={'x-work-discipline':'all'};
  const categoryId='mc_'+code+'_backup-manual-category', itemId='mc_'+code+'_backup-manual-item';
  await ok(await api(request('/api/materials/catalog/categories/'+categoryId,people.owner,'PUT',{name:'Test category',active:true,sortOrder:0,version:0},headers),source,ctx));
  let item=(await ok(await api(request('/api/materials/catalog/items/'+itemId,people.owner,'PUT',{name:'Test item',unit:'ks',sku:'test-'+code,priceMinor:100,currency:'CZK',active:true,version:0,categoryId,company:discipline},headers),source,ctx))).item;
  const root='/api/materials/catalog/items/'+itemId;
  const pdf=backupFixturePdf(code==='i'?8*1024*1024+64:32);
  const png=new Uint8Array([137,80,78,71,13,10,26,10,code.charCodeAt(0)]);
  const upload=(path,body,more)=>api(new Request(request(path,people.owner,'PUT',undefined,{...headers,...more,'x-material-version':String(item.version)}),{body}),source,ctx);
  item.version=(await ok(await upload(root+'/photo',png,{'content-type':'image/png'}))).version;
  await ok(await upload(root+'/documents/manual',pdf,{'content-type':'application/pdf','x-material-document-name':'manual.pdf'}));
  const table=code==='g'?'garden_material_items':'material_items';
  const details=JSON.parse(source.sqlite.prepare('SELECT catalog_details FROM '+table+' WHERE id=?').get('backup-manual-item').catalog_details);
  expected.push([details.photoKey,root+'/photo','image/png',png],[details.documentFiles[0].key,root+'/documents/manual','application/pdf',pdf]);
 }
 const sourceInfo=await ok(await call(source,'/api/installation')),targetInfo=await ok(await call(target,'/api/installation'));
 await ok(await call(source,'/api/system-backups',people.owner,'POST',{id:'two-catalog-pdfs'}));
 const backup=await finish(source,'two-catalog-pdfs'); assert.equal(backup.files,4);assert.deepEqual(backup.materialPdfCoverage,{expected:2,included:2,missing:0});
 const archive=await (await call(source,'/api/system-backups/two-catalog-pdfs/download')).blob();
 for await(const entry of readBackupTar(archive)){
  if(entry.name==='manifest.json')await ok(await call(target,'/api/system-backups/import',people.owner,'POST',JSON.parse(await entry.blob.text())));
  else {const path='/api/system-backups/two-catalog-pdfs/parts/'+entry.name.match(/\d+/)[0];await ok(await api(new Request(request(path,people.owner,'PUT'),{body:entry.blob}),target,ctx));}
 }
 await ok(await call(target,'/api/system-backups/two-catalog-pdfs/verify',people.owner,'POST',{}));assert.deepEqual((await finish(target,'two-catalog-pdfs')).materialPdfCoverage,{expected:2,included:2,missing:0});
 for(const [key] of expected)assert.equal(await target.BUCKET.head(key),null);
 await ok(await call(target,'/api/system-backups/two-catalog-pdfs/restore',people.owner,'POST',{confirm:'OBNOVIT',sourceInstanceId:sourceInfo.id,targetInstanceId:targetInfo.id}));
 assert.equal((await finish(target,'two-catalog-pdfs')).state,'restored');
 for(const [key,path,type,bytes] of expected){
  assert.equal(hash(target.testObjects.get(key).bytes),hash(bytes));
  const response=await api(request(path,people.owner,'GET',undefined,{'x-work-discipline':'all'}),target,ctx);
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),type);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);
 }
 const id='two-catalog-pdfs',aad='system-backup-manifest:'+id;
 const envelope=JSON.parse(new TextDecoder().decode(source.testObjects.get('system-backups/'+id+'/manifest.json').bytes));
 const old=await driveOpen(source,envelope.sealed,aad);old.objects=[];old.parts=old.parts.filter(p=>p.kind==='table');delete old.materialPdfCoverage;
 await ok(await call(legacy,'/api/system-backups/import',people.owner,'POST',{...envelope,sealed:await driveSeal(source,old,aad)}));
 for(const part of old.parts){const req=request('/api/system-backups/'+id+'/'+part.path.replace('.bin',''),people.owner,'PUT');await ok(await api(new Request(req,{body:source.testObjects.get('system-backups/'+id+'/'+part.path).bytes}),legacy,ctx));}
 await ok(await call(legacy,'/api/system-backups/'+id+'/verify',people.owner,'POST',{}));
 assert.deepEqual((await finish(legacy,id)).materialPdfCoverage,{expected:2,included:0,missing:2});
 const legacyInfo=await ok(await call(legacy,'/api/installation'));
 await ok(await call(legacy,'/api/system-backups/'+id+'/restore',people.owner,'POST',{confirm:'OBNOVIT',sourceInstanceId:sourceInfo.id,targetInstanceId:legacyInfo.id}));
 assert.equal((await finish(legacy,id)).state,'restored');
 for(const [key] of expected)assert.equal(await legacy.BUCKET.head(key),null);
 await source.BUCKET.delete(expected.find(e=>e[2]==='application/pdf')[0]);
 await ok(await call(source,'/api/system-backups',people.owner,'POST',{id:'missing-catalog-pdf'}));
 await assert.rejects(finish(source,'missing-catalog-pdf'));
 assert.equal(source.sqlite.prepare("SELECT state FROM system_backups WHERE id='missing-catalog-pdf'").get().state,'failed');
 }finally{source.sqlite.close();target.sqlite.close();legacy.sqlite.close();}
});

function backupFixturePdf(padding){const stream='q\n'+' '.repeat(padding)+'\nQ\n';const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];let pdf='%PDF-1.4\n';const offsets=[];for(const [i,obj] of objs.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}const xref=pdf.length;pdf+='xref\n0 5\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return new TextEncoder().encode(pdf);}
