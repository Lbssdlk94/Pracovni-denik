import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const workerPath='dist/server/index.js',baked=JSON.parse(readFileSync(workerPath,'utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-isolated-workflow',owner={id:'qa-owner',email:'owner@qa.test'},tech={id:'qa-lubos',email:'lubos@qa.test'},headers={'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1'},auth=person=>({'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email});
const out=process.env.GUIDED_QA_OUTPUT||'.qa/mobile-material-report-layout';let mf,server,managerServer,browser,workerPage,managerPage;const errors=[],tap=[];
const log=(...v)=>console.log(...v);
try {
mkdirSync(out,{recursive:true});
mf=new Miniflare({modules:true,scriptPath:workerPath,compatibilityDate:'2026-08-06',d1Databases:{DB:'qa-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:owner.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,21).toString('base64url')}});
const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
const call=async(path,method='GET',value,person=owner)=>{const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,...auth(person),'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();};
await call('/api/me');await call('/api/invitations','POST',{email:tech.email,role:'worker'});await call('/api/me','GET',undefined,tech);await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('Luboš Test',tech.id).run();await db.prepare("INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({googleDrive:false,drivePhotos:false,protocolPhotos:false,location:false,offline:false})).run();
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
await call('/api/jobs/qa-service','PUT',{version:0,title:'TEST – servis závlahy',description:'Vyčistit filtr, zkontrolovat sekce, otestovat funkci. Pouze test.',jobType:'service',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'08:00',estimatedMinutes:90,address:'Testovací 1'});
await call('/api/jobs/qa-realization','PUT',{version:0,title:'TEST – realizace závlahy',description:'Připravit trasu a další postup.',jobType:'installation',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'10:00',estimatedMinutes:90});
await call('/api/checklists/completion-rules?discipline=irrigation&jobType=service','PUT',{version:0,required:['time','report']});
async function serve(person){let s=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+s.address().port+req.url,{method:req.method,headers:{...req.headers,...headers,...auth(person)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(req.method!=='GET'&&req.url.startsWith('/api/jobs'))log('UI write',person.id,req.method,req.url,r.status);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(r=>s.listen(0,'127.0.0.1',r));return s;}
server=await serve(tech);managerServer=await serve(owner);
browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
async function pageFor(s,width){const base='http://127.0.0.1:'+s.address().port,ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());await p.goto(base);await p.locator('.shell').waitFor();if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();await p.waitForTimeout(1200);if(await p.locator('#release-notes[open]').isVisible())await p.locator('#release-notes footer button').click();return p;}
workerPage=await pageFor(server,390);managerPage=await pageFor(managerServer,390);
const snap=async(p,label)=>{await p.screenshot({path:out+'/'+label+'.png'});log(label,(await p.locator('#modal[open]').innerText().catch(()=>'' )).slice(0,1800).replace(/\n/g,' | '));};
const click=async(p,selector,label)=>{const l=p.locator(selector).first();await l.waitFor({state:'visible'});tap.push(label);await l.click();};
const job=async(id,person=tech)=>(await call('/api/jobs/'+id,'GET',undefined,person)).job;
const detail=async(p,id)=>{const tile=p.locator('[data-overview-job="'+id+'"]:visible').first();if(await tile.isVisible())await tile.click();else{await click(p,'[data-page="jobs"]:visible','Zakázky');await click(p,'[data-jobs-view="list"]:visible','Seznam');await click(p,'[data-job-open="'+id+'"]:visible','Detail');if(await p.locator('[data-side-full]').isVisible())await p.locator('[data-side-full]').click();}await p.locator('#modal [data-detail-job="'+id+'"]').waitFor();};
await call('/api/materials/catalog/categories/mc_i_qa-category','PUT',{name:'Testovací sklad',sortOrder:0,version:0,active:true});
await call('/api/materials/catalog/items/mc_i_qa-pipe','PUT',{name:'Potrubí QA 32 mm',sku:'TEST-QA-32',categoryId:'mc_i_qa-category',manufacturer:'QA',variant:'32 mm',unit:'m',priceMinor:3400,currency:'CZK',company:'irrigation',active:true,version:0});
const extra=await call('/api/jobs/qa-service/forms','POST',{id:'qa-shared-working',templateId:'working',documentSystem:2,operationId:crypto.randomUUID()},tech);
assert.ok(extra.documents.some(d=>d.id==='qa-shared-working'));
// A live-sized phone layout, then a simulated visual viewport shrink with a focused search.
async function geometry(p,keyboard=false){
 const m=await p.locator('#modal').evaluate(el=>{
  const box=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,bottom:r.bottom,right:r.right,h:r.height,w:r.width}};
  const form=el.querySelector('form'),body=form.querySelector('.report-scroll-body'),footer=form.querySelector('.modal-actions'),head=el.querySelector('.modal-head');
  const visible=n=>n&&getComputedStyle(n).display!=='none'&&n.getBoundingClientRect().height>0;
  const search=form.querySelector('[data-material-query]'),suggest=form.querySelector('[data-material-suggest]');
  return {dialog:box(el),body:box(body),head:box(head),footer:visible(footer)?box(footer):null,search:visible(search)?box(search):null,suggest:visible(suggest)?box(suggest):null,viewport:window.visualViewport.height,bodyOverflow:body.scrollWidth-body.clientWidth,legend:box(form.querySelector('fieldset[data-question-type="materials"]>legend'))};
 });
 assert.ok(m.dialog.bottom<=m.viewport+1,'Modal exceeds visual viewport: '+JSON.stringify(m));
 assert.ok(m.head.bottom<=m.body.y+2,'Header overlaps report body: '+JSON.stringify(m));
 assert.ok(m.body.h>(keyboard?270:450),'Content viewport too small: '+JSON.stringify(m));
 assert.ok(m.bodyOverflow<=2,'Horizontal overflow');
 if(m.footer)assert.ok(m.body.bottom<=m.footer.y+2,'Footer overlaps body');
 if(keyboard){assert.equal(m.footer,null);assert.ok(m.search.y>=m.body.y&&m.search.bottom<=m.body.bottom,'Search behind keyboard: '+JSON.stringify(m));assert.ok(m.suggest.y>=m.body.y&&m.suggest.bottom<=m.body.bottom,'Result behind keyboard: '+JSON.stringify(m));}
 else assert.ok(m.legend.y>=m.body.y&&m.legend.bottom<=m.body.bottom,'Material header clipped: '+JSON.stringify(m));
 return m;
}
async function openMaterial(p,manager=false){
 await detail(p,'qa-service');
 const guide=p.locator('.job-guide').getByRole('button',{name:'Materiál',exact:true});
 if(await guide.isVisible()){await guide.click();}else{
  const more=p.locator('[data-job-forms]');await more.waitFor();const doc=more.getByRole('button',{name:/Interní výkaz/}).first();await doc.click();
  await p.locator('[data-wizard-next]').click();await p.locator('[data-wizard-next]').click();
 }
 await p.locator('[data-report-step="material"]').waitFor();await p.locator('[data-material-scan]').waitFor();
}
await openMaterial(workerPage);
console.log('PHONE',JSON.stringify(await geometry(workerPage)));
await snap(workerPage,'01-worker-material');
await workerPage.locator('.job-material-manual-toggle').first().click();
const search=workerPage.locator('[data-material-query]').first();await search.fill('QA 32');await search.focus();
// Keep layout viewport at phone height (like iOS Safari) but reduce only visual viewport.
await workerPage.evaluate(()=>{Object.defineProperty(window.visualViewport,'height',{configurable:true,get:()=>440});window.visualViewport.dispatchEvent(new Event('resize'));});
await workerPage.waitForFunction(()=>document.documentElement.classList.contains('keyboard-open'));
await workerPage.locator('[data-material-suggest="mc_i_qa-pipe"]').waitFor();
console.log('KEYBOARD',JSON.stringify(await geometry(workerPage,true)));await snap(workerPage,'02-keyboard-search');
await workerPage.locator('[data-material-suggest="mc_i_qa-pipe"]').click();
await workerPage.evaluate(()=>{delete window.visualViewport.height;window.visualViewport.dispatchEvent(new Event('resize'));});
await workerPage.locator('[data-material-quick="5"]').click();
await snap(workerPage,'03-selected');
await workerPage.locator('[data-material-add]').click();assert.equal(await workerPage.locator('[data-material-manual-panel]').isVisible(),false);
assert.equal(await workerPage.locator('[data-material-quantity="mc_i_qa-pipe"]').inputValue(),'5');
await snap(workerPage,'04-added');
// Real isolated webcam stream using Chromium fake camera: controls remain directly reachable.
await workerPage.locator('[data-material-scan]').click();await workerPage.locator('[data-camera-start]').click();await workerPage.locator('[data-camera-stop]').waitFor();
const scan=await workerPage.locator('[data-material-scanner-panel]').evaluate(el=>{const v=el.querySelector('video').getBoundingClientRect(),c=el.querySelector('[data-camera-close]').getBoundingClientRect(),body=el.closest('.report-scroll-body').getBoundingClientRect();return {height:v.height,top:c.top,bottom:c.bottom,bodyTop:body.top,bodyBottom:body.bottom};});
assert.ok(scan.height<=166&&scan.top>=scan.bodyTop&&scan.bottom<=scan.bodyBottom,JSON.stringify(scan));await snap(workerPage,'05-camera');
await workerPage.locator('[data-camera-close]').click();assert.equal(await workerPage.locator('[data-material-scanner-panel]').isVisible(),false);
// Check short layout viewport too; search remains accessible and footer restored when expanded.
await workerPage.locator('.job-material-manual-toggle').click();await search.fill('QA 32');await search.focus();await workerPage.setViewportSize({width:390,height:440});await workerPage.waitForTimeout(200);console.log('SHORT',JSON.stringify(await geometry(workerPage,true)));await snap(workerPage,'06-short-layout');
await workerPage.setViewportSize({width:390,height:844});await search.blur();await workerPage.locator('.job-material-manual-toggle').click();
const save=workerPage.getByRole('button',{name:'Uložit materiál a vrátit se'});assert.ok(await save.isVisible());await save.click();
await workerPage.locator('#modal [data-detail-job="qa-service"]').waitFor();
const saved=await call('/api/jobs/qa-service/forms','GET',undefined,tech);assert.equal(saved.source.materials[0].quantity,5);assert.equal(saved.source.confirmed,false);
for(const doc of saved.documents.filter(d=>d.documentSystem===2&&d.reviewState==='draft'))for(const q of doc.template.questions.filter(q=>q.type==='materials'))assert.equal(doc.answers[q.id][0].quantity,5);
assert.equal((await db.prepare("SELECT count(*) n FROM stock_consumptions WHERE job_id='qa-service'").first()).n,0);
// Management phone: same compact shell, no permission changes; duplicate grand total and back hidden.
await openMaterial(managerPage,true);console.log('MANAGER PHONE',JSON.stringify(await geometry(managerPage)));await snap(managerPage,'07-manager');
assert.equal(await managerPage.locator('[data-document-reviewer]').count(),1);assert.equal(await managerPage.locator('[data-document-reviewer]').isVisible(),false);
await managerPage.locator('.job-material-manual-toggle').click();await managerPage.locator('[data-material-query]').fill('QA 32');await managerPage.locator('[data-material-suggest="mc_i_qa-pipe"]').click();assert.equal(await managerPage.locator('[data-material-add]').isEnabled(),true);
await snap(managerPage,'08-manager-selected');
assert.deepEqual(errors,[]);console.log('PASS: worker and owner mobile report geometry, short/visual viewport keyboard search, camera controls, quantities and shared prefill; no stock consumption.');
} finally {await browser?.close();for(const s of [server,managerServer])if(s)await new Promise(r=>s.close(r));await mf?.dispose();}
