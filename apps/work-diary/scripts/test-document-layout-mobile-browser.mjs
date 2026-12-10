import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const workerPath='dist/server/index.js',baked=JSON.parse(readFileSync(workerPath,'utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-isolated-workflow',owner={id:'qa-owner',email:'owner@qa.test'},tech={id:'qa-lubos',email:'lubos@qa.test'},headers={'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1'},auth=person=>({'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email});
const out=process.env.GUIDED_QA_OUTPUT||'.qa/documents-responsive';let mf,server,managerServer,browser,workerPage,managerPage;const errors=[],tap=[];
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
async function pageFor(s,width){const base='http://127.0.0.1:'+s.address().port,ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());await p.goto(base);await p.locator('.shell').waitFor();if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();await p.waitForTimeout(1200);if(await p.locator('#release-notes[open]').isVisible())await p.locator('#release-notes footer button').click();return p;}
const start=Date.now()-4*3600000;
for(const [person,minutes] of [[tech,130],[owner,105]]){
 await db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,created_at,updated_at) VALUES(?,?,?,?,?,'manual',?,?)").bind('shift-'+person.id,person.id,'QA '+person.id,start,start+200*60000,start,start).run();
 await db.prepare("INSERT INTO job_time_intervals(id,job_id,user_id,user_name,kind,start_at,end_at,shift_id,created_by,created_at,updated_by,updated_at) VALUES(?,'qa-service',?,?,'work',?,?,?,?,?,?,?)").bind('time-'+person.id,person.id,'QA '+person.id,start,start+minutes*60000,'shift-'+person.id,owner.id,start,owner.id,start).run();
}
const initial=(await call('/api/jobs/qa-service/forms','POST',{id:'qa-billed',templateId:'working',documentSystem:2,operationId:crypto.randomUUID()},tech)).documents.find(d=>d.id==='qa-billed');
const attendanceBefore=(await db.prepare("SELECT * FROM attendance_shifts ORDER BY id").all()).results;

for(const width of [320,390,430,1440]){
  managerPage=await pageFor(managerServer,width);
  if(width<760) await managerPage.locator("[aria-controls=mobile-more-menu]").click();
  await managerPage.locator('[data-page="forms"]:visible').first().click();
  await managerPage.locator('[data-doc-open]').first().waitFor();
  const archive=managerPage.locator('[data-document-archive]').first();
  const layout=await archive.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,rowStyle:getComputedStyle(el.querySelector('tbody tr')).display,viewport:innerWidth,body:document.documentElement.scrollWidth}));
  assert(layout.scroll<=layout.width+2, JSON.stringify(layout));
  assert(layout.body<=layout.viewport+2, JSON.stringify(layout));
  assert.equal(layout.rowStyle,width<760?'grid':'table-row');
  if(width<760){
    const filter=archive.locator('[data-doc-toggle]');
    assert.equal(await filter.getAttribute('aria-expanded'),'false');
    await filter.click();assert(await archive.locator('[data-doc-state]').isVisible());
    await filter.click();assert(!await archive.locator('[data-doc-state]').isVisible());
    const action=await archive.locator('[data-doc-open]').first().boundingBox();assert(action.height>=44);
  }
  const search=archive.locator('[data-doc-search]');
  await search.fill('zavlahy');assert.equal(await archive.locator('[data-doc-open]').count(),1);
  await search.fill('neexistujici');assert.equal(await archive.locator('[data-doc-open]').count(),0);
  assert(await archive.locator('.document-empty').isVisible());assert(await search.evaluate(el=>el===document.activeElement));
  await search.fill('');assert.equal(await archive.locator('[data-doc-open]').count(),1);
  assert(await search.evaluate(el=>el===document.activeElement));
  await search.blur();
  await managerPage.screenshot({path:out+'/archive-'+width+'.png'});
  const templateDisclosure=managerPage.locator('#forms-admin').locator('..').locator('summary').first();
  if(await templateDisclosure.isVisible()){
    await templateDisclosure.click();
    await managerPage.locator('#forms-admin [data-template-list] article').first().waitFor();
    const templateWidth=await managerPage.locator('#forms-admin').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));
    assert(templateWidth.scroll<=templateWidth.width+2,JSON.stringify(templateWidth));
    await managerPage.locator('#forms-admin [data-template-list] article').first().scrollIntoViewIfNeeded();
    await managerPage.screenshot({path:out+'/templates-'+width+'.png'});
    await templateDisclosure.click();
  }
  await archive.locator('[data-doc-open]').first().click();
  await managerPage.locator('[data-form-document]').waitFor();
  const modal=await managerPage.locator('#modal').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));
  assert(modal.scroll<=modal.width+2,JSON.stringify(modal));
  await managerPage.screenshot({path:out+'/report-'+width+'.png'});
  if(width<760){
    // Working report has no photos or defects; only six useful steps.
    // Stable material group ID preserves keyboard/scanning layout.
    for(const [index,group] of ['0','1','material','5','6'].entries()){
      assert.equal(await managerPage.locator('[data-form-document]').getAttribute('data-report-step'),group);
      assert.match(await managerPage.locator('[data-wizard-label]').innerText(),new RegExp('^'+(index+1)+'/6'));
      assert(!await managerPage.locator('[data-form-submit]').isVisible());
      if(group!=='6')await managerPage.locator('[data-wizard-next]').click();
    }
    const canvas=managerPage.locator('[data-signature]:visible').first();
    await canvas.waitFor();
    const bounds=await canvas.boundingBox();
    assert(bounds.width<=width-20&&bounds.height>40,JSON.stringify(bounds));
    await canvas.scrollIntoViewIfNeeded();
    await managerPage.screenshot({path:out+'/signature-'+width+'.png'});
    await managerPage.locator('[data-wizard-next]').click();
    assert.match(await managerPage.locator('[data-wizard-label]').innerText(),/^6\/6/);
    assert(await managerPage.locator('[data-form-submit]').isVisible());
    assert(await managerPage.locator('[data-wizard-next]').isDisabled());
    await managerPage.screenshot({path:out+'/handoff-'+width+'.png'});
  }
  await managerPage.context().close();
}
assert.deepEqual(errors,[]);console.log('PASS responsive archive, filters, report at 320 / 390 / 430 / 1440 px in isolated browser.');
} catch(e){console.error('UI ERROR',e);for(const [p,label] of [[workerPage,'worker'],[managerPage,'manager']])if(p){try{console.log(label,(await p.locator('body').innerText()).slice(-4500));await p.screenshot({path:out+'/failure-'+label+'.png'});}catch{}}process.exitCode=1;} finally {await browser?.close();for(const s of [server,managerServer])if(s)await new Promise(r=>s.close(r));await mf?.dispose();}
