import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const workerPath='dist/server/index.js',baked=JSON.parse(readFileSync(workerPath,'utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-isolated-workflow',owner={id:'qa-owner',email:'owner@qa.test'},tech={id:'qa-lubos',email:'lubos@qa.test'},headers={'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1'},auth=person=>({'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email});
const out=process.env.GUIDED_QA_OUTPUT||'.qa/mobile-material-entry';let mf,server,managerServer,browser,workerPage,managerPage;const errors=[],tap=[];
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
browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
async function pageFor(s,width){const base='http://127.0.0.1:'+s.address().port,ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());await p.goto(base);await p.locator('.shell').waitFor();if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();await p.waitForTimeout(1200);if(await p.locator('#release-notes[open]').isVisible())await p.locator('#release-notes footer button').click();return p;}
workerPage=await pageFor(server,390);managerPage=await pageFor(managerServer,1440);
const snap=async(p,label)=>{await p.screenshot({path:out+'/'+label+'.png'});log(label,(await p.locator('#modal[open]').innerText().catch(()=>'' )).slice(0,1800).replace(/\n/g,' | '));};
const click=async(p,selector,label)=>{const l=p.locator(selector).first();await l.waitFor({state:'visible'});tap.push(label);await l.click();};
const job=async(id,person=tech)=>(await call('/api/jobs/'+id,'GET',undefined,person)).job;
const detail=async(p,id)=>{const tile=p.locator('[data-overview-job="'+id+'"]:visible').first();if(await tile.isVisible())await tile.click();else{await click(p,'[data-page="jobs"]:visible','Zakázky');await click(p,'[data-jobs-view="list"]:visible','Seznam');await click(p,'[data-job-open="'+id+'"]:visible','Detail');if(await p.locator('[data-side-full]').isVisible())await p.locator('[data-side-full]').click();}await p.locator('#modal [data-detail-job="'+id+'"]').waitFor();};
await call('/api/materials/catalog/categories/mc_i_qa-category','PUT',{name:'Testovací sklad',sortOrder:0,version:0,active:true});
await call('/api/materials/catalog/items/mc_i_qa-pipe','PUT',{name:'Potrubí QA 32 mm',sku:'TEST-QA-32',categoryId:'mc_i_qa-category',manufacturer:'QA',variant:'32 mm',unit:'m',priceMinor:3400,currency:'CZK',company:'irrigation',active:true,version:0});
const extra=await call('/api/jobs/qa-service/forms','POST',{id:'qa-shared-working',templateId:'working',documentSystem:2,operationId:crypto.randomUUID()},tech);
assert.ok(extra.documents.some(d=>d.id==='qa-shared-working'));
await detail(workerPage,'qa-service');
await workerPage.locator('.job-guide').getByRole('button',{name:'Materiál',exact:true}).click();
await workerPage.locator('[data-form-materials]').first().waitFor();
assert.ok(await workerPage.locator('[data-material-quick-mode]').isVisible());
await workerPage.locator('.job-material-manual-toggle').first().click();await workerPage.locator('[data-material-query]').first().fill('QA 32');
await workerPage.locator('[data-material-suggest="mc_i_qa-pipe"]').first().click();
await workerPage.locator('[data-material-quick="5"]').first().click();await snap(workerPage,'material-selection');
await workerPage.locator('[data-material-add]').first().click();
await workerPage.locator('[data-material-quantity="mc_i_qa-pipe"]').first().waitFor();
assert.equal(await workerPage.locator('[data-material-quantity="mc_i_qa-pipe"]').first().inputValue(),'5');
for(const width of [320,390,430]){await workerPage.setViewportSize({width,height:844});const root=workerPage.locator('[data-form-materials]').first();assert.equal(await root.evaluate(el=>el.scrollWidth>el.clientWidth+2),false,'horizontal overflow '+width);await snap(workerPage,'material-'+width);}
const save=workerPage.getByRole('button',{name:'Uložit materiál a vrátit se'});assert.ok(await save.isVisible());await save.click();
await workerPage.locator('#modal [data-detail-job="qa-service"]').waitFor();
const saved=await call('/api/jobs/qa-service/forms','GET',undefined,tech);
assert.equal(saved.source.materials[0].quantity,5);
assert.equal(saved.source.confirmed,false);
const shared=saved.documents.filter(d=>d.documentSystem===2&&d.reviewState==='draft'&&d.template.questions.some(q=>q.type==='materials'));
assert.ok(shared.length>=2);
for(const doc of shared)for(const q of doc.template.questions.filter(q=>q.type==='materials'))assert.equal(doc.answers[q.id][0].quantity,5);
const later=await call('/api/jobs/qa-service/forms','POST',{id:'qa-later-service',templateId:'service',documentSystem:2,operationId:crypto.randomUUID()},tech);
assert.equal(later.documents.find(d=>d.id==='qa-later-service').answers.materials[0].quantity,5);
const row=await db.prepare("SELECT count(*) n FROM stock_consumptions WHERE job_id='qa-service'").first();assert.equal(row.n,0);
assert.deepEqual(errors,[]);console.log('PASS actual worker job guide > material form > quantity > save/return > shared material in other drafts and later forms; no stock consumption or horizontal overflow');
} finally {await browser?.close();for(const s of [server,managerServer])if(s)await new Promise(r=>s.close(r));await mf?.dispose();}
