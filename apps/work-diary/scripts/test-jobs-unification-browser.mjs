import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const workerPath='dist/server/index.js',baked=JSON.parse(readFileSync(workerPath,'utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-isolated-workflow',owner={id:'qa-owner',email:'owner@qa.test'},tech={id:'qa-lubos',email:'lubos@qa.test'},headers={'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1'},auth=person=>({'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email});
const out=process.env.GUIDED_QA_OUTPUT||'.qa/jobs-unification';let mf,server,managerServer,browser,workerPage,managerPage;const errors=[],tap=[];
const log=(...v)=>console.log(...v);
try {
mkdirSync(out,{recursive:true});
mf=new Miniflare({modules:true,scriptPath:workerPath,compatibilityDate:'2026-08-06',d1Databases:{DB:'qa-isolated'},r2Buckets:['BUCKET'],outboundService:()=>new Response('Isolated synthetic fixture: outbound disabled',{status:503}),bindings:{TEAM_OWNER_EMAIL:owner.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,21).toString('base64url')}});
const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
const call=async(path,method='GET',value,person=owner)=>{const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,...auth(person),'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();};
await call('/api/me');await call('/api/invitations','POST',{email:tech.email,role:'worker'});await call('/api/me','GET',undefined,tech);await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('Luboš Test',tech.id).run();await db.prepare("INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({googleDrive:false,drivePhotos:false,protocolPhotos:false,location:true,offline:false})).run();
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
await call('/api/jobs/qa-service','PUT',{version:0,title:'TEST – servis závlahy',description:'Vyčistit filtr, zkontrolovat sekce, otestovat funkci. Pouze test.',jobType:'service',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'08:00',estimatedMinutes:90,address:'Testovací 1'});
await call('/api/jobs/qa-realization','PUT',{version:0,title:'TEST – realizace závlahy',description:'Připravit trasu a další postup.',jobType:'installation',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'10:00',estimatedMinutes:90});
await call('/api/jobs/qa-pending','PUT',{version:0,title:'QA čekající',description:'Test čekajícího výkazu',jobType:'service',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'12:00',estimatedMinutes:60});
await call('/api/jobs/qa-done','PUT',{version:0,title:'QA hotová',description:'Test hotové',jobType:'service',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'14:00',estimatedMinutes:60});
await db.prepare("UPDATE jobs SET status='in_progress' WHERE id='qa-pending'").run();await db.prepare("UPDATE jobs SET status='done' WHERE id='qa-done'").run();
await db.prepare("INSERT INTO settings(key,value,version) VALUES(?,?,1)").bind('job-closeout:qa-pending:'+today+':'+tech.id,JSON.stringify({date:today,state:'pending',authorId:tech.id,at:Date.now(),closedWorkers:[]})).run();
await call('/api/checklists/completion-rules?discipline=irrigation&jobType=service','PUT',{version:0,required:['time','report']});
async function serve(person){let s=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+s.address().port+req.url,{method:req.method,headers:{...req.headers,...headers,...auth(person)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(req.method!=='GET'&&req.url.startsWith('/api/jobs'))log('UI write',person.id,req.method,req.url,r.status);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(r=>s.listen(0,'127.0.0.1',r));return s;}
server=await serve(tech);managerServer=await serve(owner);
browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
async function pageFor(s,width){const base='http://127.0.0.1:'+s.address().port,ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());await p.goto(base);await p.locator('.shell').waitFor();if(!await p.locator('link[href*=mobile-jobs-unification]').count())await p.addStyleTag({content:readFileSync('web/mobile-jobs-unification.css','utf8')});if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();await p.waitForTimeout(1200);if(await p.locator('#release-notes[open]').isVisible())await p.locator('#release-notes footer button').click();return p;}
workerPage=await pageFor(server,390);managerPage=await pageFor(managerServer,1440);
const snap=async(p,label)=>{await p.screenshot({path:out+'/'+label+'.png'});log(label,(await p.locator('#modal[open]').innerText().catch(()=>'' )).slice(0,1800).replace(/\n/g,' | '));};
const click=async(p,selector,label)=>{const l=p.locator(selector).first();await l.waitFor({state:'visible'});tap.push(label);await l.click();};
const job=async(id,person=tech)=>(await call('/api/jobs/'+id,'GET',undefined,person)).job;
const selectJobView=async(p,view)=>{const picker=p.locator('#jobs select.map-desktop-view:visible').first();if(await picker.isVisible())await picker.selectOption(view);else await p.locator('[data-jobs-view="'+view+'"]:visible').first().click();};
const detail=async(p,id)=>{const tile=p.locator('[data-overview-job="'+id+'"]:visible').first();if(await tile.isVisible())await tile.click();else{await click(p,'[data-page="jobs"]:visible','Zakázky');await selectJobView(p,'list');await click(p,'[data-job-open="'+id+'"]:visible','Detail');if(await p.locator('[data-side-full]').isVisible())await p.locator('[data-side-full]').click();}await p.locator('#modal [data-detail-job="'+id+'"]').waitFor();};
const navJobs=async p=>{const b=p.locator('.nav [data-page="jobs"]');if(!await b.isVisible())await p.locator('[data-mobile-more]').click();await b.click();await p.locator('#jobs').waitFor();};
await navJobs(workerPage);await workerPage.locator('[data-jobs-view="day"]').click();
const active=workerPage.locator('#jobs .jobs-active'),review=workerPage.locator('.worker-job-section-review'),done=workerPage.locator('.worker-job-section-done');
await active.locator('[data-job="qa-service"]').waitFor();await review.waitFor();await done.waitFor();
assert.equal(await review.getAttribute('open'),null);assert.equal(await done.getAttribute('open'),null);assert.equal(await active.locator('[data-job="qa-pending"],[data-job="qa-done"]').count(),0);
assert.equal(await review.locator('[data-job="qa-pending"]').isVisible(),false);assert.equal(await done.locator('[data-job="qa-done"]').isVisible(),false);
await workerPage.screenshot({path:out+'/01-day.png'});await review.locator('summary').click();await review.locator('[data-job="qa-pending"]').waitFor();await done.locator('summary').click();await done.locator('[data-job="qa-done"]').waitFor();await workerPage.screenshot({path:out+'/02-open.png'});
await workerPage.locator('[data-jobs-view="list"]').click();await review.waitFor();assert.equal(await review.getAttribute('open'),null);assert.equal(await done.getAttribute('open'),null);
await workerPage.locator('[data-jobs-view="calendar"]').click();await review.waitFor();assert.equal(await review.getAttribute('open'),null);assert.equal(await done.getAttribute('open'),null);await review.locator('summary').click();await review.locator('[data-job="qa-pending"]').first().waitFor();
await navJobs(managerPage);await selectJobView(managerPage,'list');await managerPage.locator('[data-job="qa-done"]').waitFor();assert.equal(await managerPage.locator('.worker-job-section').count(),0);
await managerPage.setViewportSize({width:390,height:844});await managerPage.locator('.worker-job-section-review').waitFor();assert.equal(await managerPage.locator('.worker-job-section-review').getAttribute('open'),null);await managerPage.locator('.worker-job-section-review summary').click();await managerPage.locator('.worker-job-section-review [data-job="qa-pending"]').waitFor();await managerPage.locator('.worker-job-section-done').waitFor();await managerPage.setViewportSize({width:1440,height:844});await managerPage.locator('[data-job="qa-done"]').waitFor();assert.equal(await managerPage.locator('.worker-job-section').count(),0);
await workerPage.locator('[data-jobs-view="list"]').click();await workerPage.setViewportSize({width:1440,height:844});await workerPage.locator('[data-job="qa-done"]').waitFor();assert.equal(await workerPage.locator('.worker-job-section').count(),0);
const fit=async(p,label)=>{await p.waitForTimeout(180);const values=await p.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth,job:document.querySelector('#jobs').getBoundingClientRect().width,tools:document.querySelector('.desktop-job-tools').getBoundingClientRect().right,root:document.querySelector('.main').getBoundingClientRect().width}));log(label,values);assert.ok(values.doc<=values.w+1,label+' page overflows: '+JSON.stringify(values));assert.ok(values.tools<=values.w+1,label+' tool panel overflow');if(values.w>=1024)assert.ok(values.job>=values.root-60,label+' desktop board underuses available space');};
for(const [page,role] of [[managerPage,'manager'],[workerPage,'worker']]){
 for(const width of [320,390,430]){
  await page.setViewportSize({width,height:844});
  for(const view of ['day','list','calendar','map']){
   const button=page.locator('[data-jobs-view="'+view+'"]');
   if(role==='worker'&&view==='map'){assert.equal(await button.isVisible(),false);continue;}
   assert.ok(await button.isVisible(),'missing '+role+' mobile view '+view+' at '+width);
   await button.click();await page.locator('#jobs[data-active-view="'+view+'"]').waitFor();
   await fit(page,role+'-'+width+'-'+view);
   if(width===390)await page.screenshot({path:out+'/'+role+'-'+width+'-'+view+'.png'});
  }
 }
}
await selectJobView(managerPage,'list');await managerPage.setViewportSize({width:1920,height:1080});
for(const view of ['day','list','calendar','timeline','week','table','workload','map']){
 const picker=managerPage.locator('#jobs select.map-desktop-view:visible').first();
 assert.ok(await picker.locator('option[value="'+view+'"]').count(),'missing desktop view '+view);
 await picker.selectOption(view);await managerPage.locator('#jobs[data-active-view="'+view+'"]').waitFor();
 await fit(managerPage,'manager-1920-'+view);
 if(view==='timeline'){
  const board=managerPage.locator('.jobs-timeline-board');
  await managerPage.locator('[data-timeline-scale=working]').click();
  await board.waitFor();
  assert.equal(await board.getAttribute('data-timeline-from'),'420');assert.equal(await board.getAttribute('data-timeline-to'),'1080');assert.notEqual(await managerPage.locator('[data-timeline-scale=working]').evaluate(e=>getComputedStyle(e).backgroundColor),await managerPage.locator('[data-timeline-scale=fit]').evaluate(e=>getComputedStyle(e).backgroundColor));
  assert.ok(await managerPage.locator('.jobs-timeline-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await managerPage.locator('[data-timeline-scale=fit]').click();
  assert.equal(await board.getAttribute('data-timeline-from'),'0');assert.equal(await board.getAttribute('data-timeline-to'),'1440');
  await managerPage.locator('[data-timeline-scale=working]').click();
 }

 await managerPage.screenshot({path:out+'/manager-1920-'+view+'.png'});
}
await managerPage.setViewportSize({width:390,height:844});
await selectJobView(managerPage,'list');
await managerPage.locator('#jobs-new:visible').first().click();
await managerPage.locator('#modal[open] #job-edit-form').waitFor();
assert.ok(await managerPage.locator('#modal[open]').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'new job dialog overflows');
await managerPage.screenshot({path:out+'/manager-390-new-job.png'});
await workerPage.setViewportSize({width:390,height:844});await workerPage.locator('[data-jobs-view="list"]').click();
await workerPage.locator('[data-job-open="qa-service"]:visible').first().click();
await workerPage.locator('#modal[open]').waitFor();
await workerPage.locator('.job-handoff-primary:visible').waitFor();
assert.ok(await workerPage.locator('#modal[open]').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'worker job detail overflows');
await workerPage.screenshot({path:out+'/worker-390-detail.png'});
assert.deepEqual(errors,[]);console.log('PASS: isolated responsive jobs screens, worker and manager mobile sections, desktop unchanged.');
} catch(e){console.error('UI ERROR',e);for(const [p,label] of [[workerPage,'worker'],[managerPage,'manager']])if(p){try{console.log(label,(await p.locator('body').innerText()).slice(-4500));await p.screenshot({path:out+'/failure-'+label+'.png'});}catch{}}process.exitCode=1;} finally {await browser?.close();for(const s of [server,managerServer])if(s)await new Promise(r=>s.close(r));await mf?.dispose();}
