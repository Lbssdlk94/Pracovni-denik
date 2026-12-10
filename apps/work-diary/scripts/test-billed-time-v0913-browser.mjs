import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const workerPath='dist/server/index.js',baked=JSON.parse(readFileSync(workerPath,'utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-isolated-workflow',owner={id:'qa-owner',email:'owner@qa.test'},tech={id:'qa-lubos',email:'lubos@qa.test'},headers={'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1'},auth=person=>({'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email});
const out=process.env.GUIDED_QA_OUTPUT||'.qa/billed-time-v0913';let mf,server,managerServer,browser,workerPage,managerPage;const errors=[],tap=[];
const log=(...v)=>console.log(...v);
try {
mkdirSync(out,{recursive:true});
mf=new Miniflare({modules:true,scriptPath:workerPath,compatibilityDate:'2026-08-06',d1Databases:{DB:'qa-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:owner.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,21).toString('base64url')}});
const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
const call=async(path,method='GET',value,person=owner)=>{const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,...auth(person),'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();};
await call('/api/me');await call('/api/invitations','POST',{email:tech.email,role:'worker'});await call('/api/me','GET',undefined,tech);await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('Luboš Test',tech.id).run();await db.prepare("INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({googleDrive:false,drivePhotos:false,protocolPhotos:false,location:false,offline:false})).run();
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
await call('/api/jobs/qa-service','PUT',{version:0,title:'TEST – servis závlahy',description:'Vyčistit filtr, zkontrolovat sekce, otestovat funkci. Pouze test.',jobType:'service',assignedTo:tech.id,assignedTos:[tech.id,owner.id],status:'planned',dueDate:today,plannedStart:'08:00',estimatedMinutes:90,address:'Testovací 1'});
await call('/api/jobs/qa-realization','PUT',{version:0,title:'TEST – realizace závlahy',description:'Připravit trasu a další postup.',jobType:'installation',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'10:00',estimatedMinutes:90});
await call('/api/checklists/completion-rules?discipline=irrigation&jobType=service','PUT',{version:0,required:['time','report']});
async function serve(person){let s=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+s.address().port+req.url,{method:req.method,headers:{...req.headers,...headers,...auth(person)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(req.method!=='GET'&&req.url.startsWith('/api/jobs'))log('UI write',person.id,req.method,req.url,r.status);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(r=>s.listen(0,'127.0.0.1',r));return s;}
server=await serve(tech);managerServer=await serve(owner);
browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
async function pageFor(s,width){const base='http://127.0.0.1:'+s.address().port,ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(30000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());await p.goto(base);await p.locator('.shell').waitFor();if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();await p.waitForTimeout(1200);if(await p.locator('#release-notes[open]').isVisible())await p.locator('#release-notes footer button').click();return p;}
const start=Date.now()-4*3600000;
for(const [person,minutes] of [[tech,130],[owner,105]]){
 await db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,created_at,updated_at) VALUES(?,?,?,?,?,'manual',?,?)").bind('shift-'+person.id,person.id,'QA '+person.id,start,start+200*60000,start,start).run();
 await db.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES(?,'qa-service',?,?,'work',?,?,?,?,?,?,?)").bind('time-'+person.id,person.id,'QA '+person.id,start,start+minutes*60000,'shift-'+person.id,owner.id,start,owner.id,start).run();
}
const initial=(await call('/api/jobs/qa-service/forms','POST',{id:'qa-billed',templateId:'working',documentSystem:2,operationId:crypto.randomUUID()},tech)).documents.find(d=>d.id==='qa-billed');
const attendanceBefore=(await db.prepare("SELECT * FROM attendance_shifts ORDER BY id").all()).results;
workerPage=await pageFor(server,390);managerPage=await pageFor(managerServer,1440);
const snap=async(p,label)=>{await p.screenshot({path:out+'/'+label+'.png'});log(label,(await p.locator('#modal[open]').innerText().catch(()=>'' )).slice(0,1800).replace(/\n/g,' | '));};
const click=async(p,selector,label)=>{const l=p.locator(selector).first();await l.waitFor({state:'visible'});tap.push(label);await l.click();};
const job=async(id,person=tech)=>(await call('/api/jobs/'+id,'GET',undefined,person)).job;
const detail=async(p,id)=>{const tile=p.locator('[data-overview-job="'+id+'"]:visible').first();if(await tile.isVisible())await tile.click();else{await click(p,'[data-page="jobs"]:visible','Zakázky');await click(p,'[data-jobs-view="list"]:visible','Seznam');await click(p,'[data-job-open="'+id+'"]:visible','Detail');if(await p.locator('[data-side-full]').isVisible())await p.locator('[data-side-full]').click();}await p.locator('#modal [data-detail-job="'+id+'"]').waitFor();};

await detail(workerPage,'qa-service');
const docsBtn=workerPage.locator('#modal').getByRole('button',{name:'Dokumenty a protokoly',exact:true});
if(!await docsBtn.isVisible()&&await workerPage.locator('.job-guide-more summary').isVisible())await workerPage.locator('.job-guide-more summary').click();
if(await docsBtn.isVisible())await docsBtn.click();
else {const forms=workerPage.locator('#modal').getByText('Formuláře a protokoly',{exact:true});await forms.waitFor();}
await click(workerPage,'[data-form-open="qa-billed"]','Otevřít výkaz');await click(workerPage,'[data-wizard-next]','Pracovní čas');
const own=workerPage.locator('[data-billed-user="'+tech.id+'"]'),other=workerPage.locator('[data-billed-user="'+owner.id+'"]');
assert(await own.isEnabled());assert(await other.isDisabled());assert.equal(await own.inputValue(),'150');
await own.fill('90');await click(workerPage,'[data-form-save]','Povinný důvod');assert.match(await workerPage.locator('[data-form-document] > .form-message[role=alert]').innerText(),/důvod úpravy/);
await workerPage.locator('[data-billed-reason="'+tech.id+'"]').fill('QA skutečný rozsah účtování');await snap(workerPage,'01-worker-time');
await click(workerPage,'[data-form-save]','Uložit čas');await workerPage.locator('[data-form-open="qa-billed"]').waitFor();
let saved=(await call('/api/jobs/qa-service/forms','GET',undefined,tech)).documents.find(d=>d.id==='qa-billed');assert.equal(saved.time.find(t=>t.userId===tech.id).billedMinutes,90);assert.equal(saved.billedTimeReviewPending,true);
await managerPage.reload();await managerPage.locator('.shell').waitFor();
await click(managerPage,'[data-notifications-open]:visible','Upozornění');const notice=managerPage.locator('[data-notification-target]').filter({hasText:'Úprava účtovaného času'});await notice.waitFor();await notice.click();
await managerPage.locator('[data-form-document]').waitFor();assert.match(await managerPage.locator('[data-document-time]').innerText(),/QA skutečný rozsah účtování/);assert.equal(await managerPage.locator('[data-billed-user="'+tech.id+'"]').inputValue(),'90');await snap(managerPage,'02-manager-notification');
await managerPage.locator('[data-billed-user="'+tech.id+'"]').fill('120');await managerPage.locator('[data-billed-reason="'+tech.id+'"]').fill('QA kontrola vedením');await click(managerPage,'[data-form-save]','Opravit čas');await managerPage.locator('[data-form-open="qa-billed"]').waitFor();
saved=(await call('/api/jobs/qa-service/forms')).documents.find(d=>d.id==='qa-billed');assert.equal(saved.time.find(t=>t.userId===tech.id).billedMinutes,120);assert.equal(saved.time.find(t=>t.userId===tech.id).actualMinutes,130);assert.deepEqual((await db.prepare('SELECT * FROM attendance_shifts ORDER BY id').all()).results,attendanceBefore);
const history=(await call('/api/jobs/qa-service/forms/qa-billed/history')).revisions.flatMap(r=>r.billedTimeChanges||[]);assert.deepEqual(history.map(t=>[t.oldBilledMinutes,t.newBilledMinutes]),[[150,90],[90,120]]);
await click(managerPage,'#modal [data-close]','Zavřít seznam formulářů');
await click(managerPage,'[data-page="forms"]:visible','Výkazy a protokoly');
await click(managerPage,'[data-doc-billed-review]','Úpravy účtovaného času');assert.equal(await managerPage.locator('[data-doc-open]').count(),1);await snap(managerPage,'03-manager-filter');
await click(managerPage,'[data-doc-history="qa-service:qa-billed"]','Historie');await managerPage.getByText('QA kontrola vedením',{exact:true}).waitFor();await managerPage.getByText('QA skutečný rozsah účtování',{exact:true}).waitFor();await snap(managerPage,'04-history');

// Complete the actual worker-to-manager handoff using only synthetic fixture records.
await workerPage.reload();await workerPage.locator('.shell').waitFor();
await detail(workerPage,'qa-service');
const formsAgain=workerPage.locator('#modal').getByRole('button',{name:'Dokumenty a protokoly',exact:true});
if(!await formsAgain.isVisible()&&await workerPage.locator('.job-guide-more summary').isVisible())await workerPage.locator('.job-guide-more summary').click();
if(await formsAgain.isVisible())await formsAgain.click();
await click(workerPage,'[data-form-open="qa-billed"]','Otevřít aktualizovaný výkaz');
await workerPage.locator('[data-answer="work"]').fill('QA dokončený servis.');
for(let i=0;i<7&&!await workerPage.locator('[data-form-submit]').isVisible();i++)await click(workerPage,'[data-wizard-next]','Další dostupný krok');
await snap(workerPage,'05-worker-handoff');await click(workerPage,'[data-form-submit]','Předat formulář');
await workerPage.locator('[data-form-open="qa-billed"]').waitFor();
saved=(await call('/api/jobs/qa-service/forms')).documents.find(d=>d.id==='qa-billed');assert.equal(saved.reviewState,'submitted');
await managerPage.reload();await managerPage.locator('.shell').waitFor();
await click(managerPage,'[data-page="forms"]:visible','Výkazy a protokoly');
await click(managerPage,'[data-doc-pending]','Čeká na schválení');
await click(managerPage,'[data-doc-open="qa-service:qa-billed"]','Zkontrolovat výkaz');
await managerPage.locator('[data-document-action="approve"]').waitFor();
const reviewRect=await managerPage.locator('[data-document-action="approve"]').boundingBox();assert(reviewRect.y>=0&&reviewRect.y+reviewRect.height<=844);
await snap(managerPage,'06-manager-approval');await click(managerPage,'[data-document-action="approve"]','Schválit výkaz');
await managerPage.locator('[data-document-archive]').waitFor();
saved=(await call('/api/jobs/qa-service/forms')).documents.find(d=>d.id==='qa-billed');
assert.equal(saved.reviewState,'approved');assert.equal(saved.billedTimeReviewPending,false);assert.equal(saved.answers.work,'QA dokončený servis.');
assert.deepEqual((await db.prepare('SELECT * FROM attendance_shifts ORDER BY id').all()).results,attendanceBefore);
assert.deepEqual(errors,[]);console.log('PASS worker handoff and manager approval, plus billed time: own editable, other disabled, mandatory reason, manager notification direct document link, correction and immutable history; isolated browser.');
} catch(e){console.error('UI ERROR',e);for(const [p,label] of [[workerPage,'worker'],[managerPage,'manager']])if(p){try{console.log(label,(await p.locator('body').innerText()).slice(-4500));await p.screenshot({path:out+'/failure-'+label+'.png'});}catch{}}process.exitCode=1;} finally {await browser?.close();for(const s of [server,managerServer])if(s)await new Promise(r=>s.close(r));await mf?.dispose();}
