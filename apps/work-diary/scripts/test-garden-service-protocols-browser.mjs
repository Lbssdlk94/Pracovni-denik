import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import worker from '../dist/server/index.js';
import {environment,people,request} from '../tests/fixtures.mjs';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const {nav}=require('../tests/browser-nav.cjs');
const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
const call=async(path,person=people.owner,method='GET',body)=>{const r=await worker.fetch(request(path,person,method,body),env,ctx);assert.equal(r.status,200,await r.clone().text());return r.json();};
const writes=[],errors=[];let browser,server;
try{
 await call('/api/me');
 for(const role of ['worker','reader']){await call('/api/invitations',people.owner,'POST',{email:people[role].email,role});await call('/api/me',people[role]);}
 for(const id of ['garden-a','garden-b'])await call('/api/gardens',people.owner,'POST',{id,name:id==='garden-a'?'QA Service Garden':'QA Other Garden',address:'QA address',notes:''});
 for(const [id,gardenId,title,jobType,assignedTo] of [['legacy','garden-a','QA Legacy service','service','worker-id'],['modern','garden-a','QA Unified service','maintenance','worker-id'],['private','garden-a','QA Owner only','service','owner-id'],['other','garden-b','QA Other garden','service','worker-id']])await call('/api/jobs/'+id,people.owner,'PUT',{version:0,title,gardenId,jobType,assignedTo,status:'planned'});
 const legacy=await call('/api/jobs/legacy/service',people.worker);
 await call('/api/jobs/legacy/service',people.worker,'PUT',{version:legacy.job.version,operationId:'qa-legacy-save',report:{date:'2026-12-11',work:'QA source service protocol',material:'QA original material',photoIds:[]}});
 for(const [job,id,type,person] of [['modern','qa-service','service',people.worker],['modern','qa-working','working',people.worker],['modern','qa-handover','handover',people.worker],['private','qa-private','service',people.owner],['other','qa-other','service',people.worker]]){await call('/api/jobs/'+job+'/forms',person,'POST',{id,templateId:type,documentSystem:2,operationId:crypto.randomUUID()});}
 const current=(await call('/api/jobs/modern/forms',people.worker)).documents.find(d=>d.id==='qa-service');
 const saved=await call('/api/jobs/modern/forms/qa-service',people.worker,'PUT',{version:current.version,sourceVersion:current.sourceVersion,operationId:crypto.randomUUID(),answers:{...current.answers,work:'QA worker-filled unified service'}});
 const exact=await call('/api/forms/documents?gardenId=garden-a&jobId=modern&documentId=qa-service',people.worker);assert.deepEqual(exact.documents.map(d=>d.id),['qa-service']);assert.equal(exact.documents[0].answers.work,saved.document.answers.work);
 assert.equal((await call('/api/forms/documents?gardenId=garden-a&jobId=private&documentId=qa-private',people.worker)).documents.length,0);
 assert.equal((await call('/api/forms/documents?gardenId=garden-b&jobId=modern&documentId=qa-service',people.worker)).documents.length,0);
 assert.equal((await call('/api/forms/documents?gardenId=garden-a',people.reader)).documents.length,0);
 let queue=Promise.resolve();
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const chunk of req)chunks.push(chunk);const headers=new Headers(req.headers),person=people[(req.headers.cookie||'').match(/qa-person=(\w+)/)?.[1]],url=new URL(req.url,'http://127.0.0.1:'+server.address().port);
  if(url.pathname==='/__qa/login'){res.writeHead(302,{'set-cookie':'qa-person='+url.searchParams.get('user')+'; Path=/; SameSite=Lax',location:'/'});res.end();return;}
  headers.delete('oai-authenticated-user-id');headers.delete('oai-authenticated-user-email');if(person){headers.set('oai-authenticated-user-id',person.id);headers.set('oai-authenticated-user-email',person.email);}
  if(!['GET','HEAD'].includes(req.method)&&/\/api\/(jobs\/[^/]+\/(forms|service)|gardens\/[^/]+\/service)/.test(url.pathname))writes.push([req.method,url.pathname]);
  const q=new Request(url,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});const r=await (url.pathname.startsWith('/api/')?(queue=queue.catch(()=>{}).then(()=>worker.fetch(q,env,ctx))):worker.fetch(q,env,ctx));res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(error){errors.push(error.message);res.writeHead(500);res.end(String(error));}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/garden-service',{recursive:true});
 async function open(role,width){const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/__qa/login?user='+role);await page.locator('.nav').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1300);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();await nav(page,'home');await page.locator('[data-garden=garden-a]').click();await page.locator('[data-garden-tab=service]').click();await page.locator('#garden-service-protocols').waitFor();await page.waitForFunction(()=>!document.querySelector('#garden-service-protocols [role=status]'));return {context,page};}
 const {page}=await open('worker',390);assert.equal(await page.locator('[data-garden-service-protocol=legacy]').count(),1);assert.equal(await page.locator('[data-garden-service-document=qa-service]').count(),1);for(const id of ['qa-working','qa-handover','qa-private','qa-other'])assert.equal(await page.locator('[data-garden-service-document="'+id+'"]').count(),0);
 assert.match(await page.locator('[data-garden-service-protocol=legacy]').innerText(),/QA source service protocol/);
 for(const width of [320,390,430,768,1440,1920]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);}
 await page.setViewportSize({width:390,height:900});await page.screenshot({path:'.qa/garden-service/mobile.png',fullPage:false});
 await page.locator('[data-garden-document-id=qa-service]').click();await page.locator('[data-doc-open="modern:qa-service"]').waitFor();assert.equal(await page.locator('[data-doc-open]').count(),1);await page.locator('[data-doc-open="modern:qa-service"]').click();await page.locator('[data-form-document]').waitFor();await page.locator('#modal [data-close]').click();await page.locator('#modal[open] [data-doc-open="modern:qa-service"]').waitFor();await page.locator('#modal [data-close]').click();await page.locator('#modal[open]').waitFor({state:'hidden'});
 await page.locator('[data-garden-service-protocol=legacy] [data-history-protocol]').click();await page.locator('#service-work-form').waitFor();assert.equal(await page.locator('#service-work-form [name=work]').inputValue(),'QA source service protocol');await page.locator('#modal [data-close]').click();
 const owner=await open('owner',1440);assert.equal(await owner.page.locator('[data-garden-service-document=qa-private]').count(),1);await owner.page.screenshot({path:'.qa/garden-service/desktop.png',fullPage:false});
 const reader=await open('reader',390);assert.equal(await reader.page.locator('[data-garden-service-document],[data-garden-service-protocol]').count(),0);assert.equal(await reader.page.locator('[data-action=add-service]').count(),0);
 assert.deepEqual(writes,[],'Opening original service documents must not write any service or form records');assert.deepEqual(errors,[]);
 console.log('PASS: actual Zahrady > Servis desktop/mobile, legacy + unified originals, exact scoped archive, reader/worker/owner visibility, no duplicate writes, six widths.');
}finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));env.sqlite.close();}
