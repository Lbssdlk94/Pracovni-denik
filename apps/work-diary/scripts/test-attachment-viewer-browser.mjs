import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {jsPDF} from 'jspdf';
import worker from '../dist/server/index.js';
import {environment,people,request} from '../tests/fixtures.mjs';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const {nav}=require('../tests/browser-nav.cjs');
const env=environment(),ctx={waitUntil:p=>p.catch(()=>{})};
const good=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const call=(path,person=people.owner,method='GET',body)=>worker.fetch(request(path,person,method,body),env,ctx).then(good);
const binary=(path,bytes,headers)=>worker.fetch(new Request('https://zavlahy.test'+path,{method:'PUT',headers:{'oai-authenticated-user-id':people.owner.id,'oai-authenticated-user-email':people.owner.email,'x-zavlahy-request':'1',...headers},body:bytes}),env,ctx).then(good);
const pdf=new jsPDF();pdf.setFontSize(20);pdf.text('QA PDF page one',20,30);pdf.addPage();pdf.text('QA PDF page two',20,30);const bytes=pdf.output('arraybuffer');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/JPMsAAAAASUVORK5CYII=','base64');
let server,browser;const errors=[];
try{
 await call('/api/me');await call('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});await call('/api/me',people.worker);
 const path='/api/materials/catalog/items/mc_i_viewer';
 await call(path,people.owner,'PUT',{name:'QA Preview material',sku:'QA-PREVIEW',catalogYear:2027,categoryId:'mc_i_material-category-pipes',unit:'ks',priceMinor:100,purchasePriceMinor:100,currency:'CZK',active:true,company:'both',identifiers:[],version:0});
 await binary(path+'/photo',png,{'content-type':'image/png','x-material-version':'1','x-file-name':'qa.png'});
 for(const [id,name,data,version] of [['manual','QA manual.pdf',bytes,2],['unavailable','QA unavailable.pdf',bytes,3],['invalid','QA invalid.pdf','%PDF-1.4\n%%EOF\n',4]])await binary(path+'/documents/'+id,data,{'content-type':'application/pdf','x-material-version':String(version),'x-material-document-name':encodeURIComponent(name)});
 await call('/api/gardens',people.owner,'POST',{id:'garden-preview',name:'QA Garden Preview',address:'QA address',notes:''});
 const plan=new FormData();plan.set('version','1');plan.set('plan',new Blob([bytes],{type:'application/pdf'}),'QA plan.pdf');await call('/api/gardens/garden-preview/plan',people.owner,'PUT',plan);
 await call('/api/jobs/preview-job',people.owner,'PUT',{version:0,title:'QA Job preview',gardenId:'garden-preview',assignedTo:people.worker.id,status:'planned'});
 await binary('/api/jobs/preview-job/service/photos/qa-picture',png,{'content-type':'image/png','x-file-name':'qa.png'});
 let service=await call('/api/jobs/preview-job/service',people.worker);await call('/api/jobs/preview-job/service',people.worker,'PUT',{version:service.job.version,operationId:'qa-protocol-photo',report:{date:'2026-12-11',work:'QA preview',photoIds:['qa-picture']}});
 await call('/api/jobs/preview-job/forms',people.worker,'POST',{id:'qa-doc',templateId:'service',documentSystem:2,operationId:'qa-form'});
 let queue=Promise.resolve();server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://127.0.0.1:'+server.address().port);if(url.pathname==='/__qa/login'){res.writeHead(302,{'set-cookie':'qa-person='+url.searchParams.get('user')+'; Path=/; SameSite=Lax',location:'/'});res.end();return;}const chunks=[];for await(const chunk of req)chunks.push(chunk);const headers=new Headers(req.headers),person=people[(req.headers.cookie||'').match(/qa-person=(\w+)/)?.[1]];headers.delete('oai-authenticated-user-id');headers.delete('oai-authenticated-user-email');if(person){headers.set('oai-authenticated-user-id',person.id);headers.set('oai-authenticated-user-email',person.email);}
 if(url.pathname===path+'/documents/unavailable'&&req.method==='GET'){res.writeHead(404,{'content-type':'application/json'});res.end('{"error":"Unavailable fixture"}');return;}
 const q=new Request(url,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});const r=await (url.pathname.startsWith('/api/')?(queue=queue.catch(()=>{}).then(()=>worker.fetch(q,env,ctx))):worker.fetch(q,env,ctx));res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){errors.push(e.message);res.writeHead(500);res.end(String(e));}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});mkdirSync('.qa/attachment-viewer',{recursive:true});
 const open=async(role,width)=>{const context=await browser.newContext({viewport:{width,height:900},acceptDownloads:true,serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/__qa/login?user='+role);await page.locator('.nav').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1300);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();return page;};
 const showMaterial=async p=>{await nav(p,'materials');await p.locator('[data-material-detail="mc_i_viewer"]:visible').click();await p.locator('#modal[open] .material-detail').waitFor();};
 const viewer=p=>p.locator('dialog.attachment-viewer[open]'),close=async p=>{await viewer(p).locator('[data-attachment-close]').click();await viewer(p).waitFor({state:'hidden'});};
 const p=await open('worker',390);let downloads=0;p.on('download',()=>downloads++);await showMaterial(p);
 await p.locator('a[href$="/documents/manual"]').click();await viewer(p).locator('canvas.attachment-pdf-page').waitFor({timeout:30000});assert.equal(downloads,0);assert.equal(await viewer(p).locator('[data-attachment-page]').textContent(),'1 / 2');assert.ok(await viewer(p).locator('canvas').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4!==3&&v<128)),'canvas has visible rendered ink');
 for(const width of [320,390,430,768,1440,1920]){await p.setViewportSize({width,height:900});const box=await viewer(p).locator('[data-attachment-close]').boundingBox();assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=900,'close button outside viewport '+width);}
 await p.setViewportSize({width:390,height:900});await viewer(p).locator('[data-attachment-next]').click();await p.waitForFunction(()=>document.querySelector('dialog.attachment-viewer canvas')&&document.querySelector('[data-attachment-page]').textContent==='2 / 2');await p.screenshot({path:'.qa/attachment-viewer/pdf-mobile.png'});
 await p.keyboard.press('Escape');await viewer(p).waitFor({state:'hidden'});assert.ok(await p.locator('#modal[open] .material-detail').isVisible());
 await p.locator('[data-attachment-photo]').click();await viewer(p).locator('.attachment-viewer-body img').waitFor();assert.ok(await viewer(p).locator('img').evaluate(img=>img.naturalWidth>0));await close(p);assert.ok(await p.locator('#modal[open] .material-detail').isVisible());
 await p.locator('a[href$="/documents/unavailable"]').click();await viewer(p).locator('.attachment-viewer-body [role=alert]').waitFor();assert.equal(await viewer(p).locator('[data-attachment-download]').isVisible(),false);await close(p);
 await p.locator('a[href$="/documents/invalid"]').click();await viewer(p).locator('.attachment-viewer-body [role=alert]').waitFor();assert.equal(await viewer(p).locator('[data-attachment-download]').isVisible(),true);await close(p);
 await p.locator('a[href$="/documents/manual"]').click();await viewer(p).locator('canvas').waitFor();await p.evaluate(()=>history.back());await viewer(p).waitFor({state:'hidden'});assert.ok(await p.locator('#modal[open] .material-detail').isVisible());
 await p.locator('#modal [data-close]').click();await nav(p,'home');await p.locator('[data-garden=garden-preview]').click();await p.locator('[data-garden-tab=history]').click();await p.locator('[data-history-visit="job:preview-job"] .defect-photos summary').click();await p.locator('a[href$="/service/photos/qa-picture"]').click();await viewer(p).locator('.attachment-viewer-body img').waitFor();await close(p);assert.ok(await p.locator('#garden-history [data-history-visit]').isVisible());
 await p.locator('#garden-history [data-history-protocol]').click();await p.locator('#service-work-form').waitFor();await p.locator('#service-preview-pdf').click();await viewer(p).locator('canvas').waitFor({timeout:30000});await close(p);await p.locator('#service-pdf-viewer [data-pdf-close]').click();await p.locator('#service-pdf-viewer').waitFor({state:'detached'});assert.ok(await p.locator('#service-work-form').isVisible());await p.locator('#modal [data-close]').click();await p.locator('[data-garden-tab=plan]').click();await p.locator('[data-attachment-local]').click();await viewer(p).locator('canvas').waitFor();await close(p);assert.ok(await p.locator('#plan-preview').isVisible());
 const owner=await open('owner',1440);await showMaterial(owner);await owner.locator('a[href$="/documents/manual"]').click();await viewer(owner).locator('canvas').waitFor();await owner.screenshot({path:'.qa/attachment-viewer/pdf-desktop.png'});await close(owner);assert.ok(await owner.locator('#modal[open] .material-detail').isVisible());
 await owner.locator('#modal [data-close]').click();await nav(owner,'forms');await owner.locator('[data-doc-pdf="preview-job:qa-doc"]').click();await viewer(owner).locator('canvas').waitFor({timeout:30000});await close(owner);assert.ok(await owner.locator('[data-doc-pdf="preview-job:qa-doc"]').isVisible());
 assert.deepEqual(errors,[]);console.log('PASS: actual material PDF/photo paths (valid two-page PDF, missing/corrupt PDF, download fallback, no automatic download), nested close/Escape/browser Back, top-level garden photo, generated forms PDF, six widths and owner/worker.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));env.sqlite.close();}
