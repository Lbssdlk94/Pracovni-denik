// End-to-end exercise of the real worker and manager routes. Synthetic database only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const workerPath='dist/server/index.js',baked=JSON.parse(readFileSync(workerPath,'utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-isolated-cash';
const owner={id:'qa-owner',email:'owner@qa.test'},tech={id:'qa-tech',email:'tech@qa.test'},headers={'x-workspace-client-version':'shared-directory-v1','x-work-time-client':'v1','x-zavlahy-request':'1'},auth=person=>({'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email});
let mf,browser,workerPage,managerPage;const servers=[],errors=[],out='.qa/web-0.9.14';
try{
 mkdirSync(out,{recursive:true});
 mf=new Miniflare({outboundService:()=>new Response("Synthetic fixture outbound disabled",{status:503}),modules:true,scriptPath:workerPath,compatibilityDate:'2026-08-06',d1Databases:{DB:'qa-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:owner.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,21).toString('base64url')}});
 const db=await mf.getD1Database('DB');
 for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 const call=async(path,method='GET',value,person=owner)=>{const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,...auth(person),'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();};
 await call('/api/me');await call('/api/invitations','POST',{email:tech.email,role:'worker'});await call('/api/me','GET',undefined,tech);
 await db.prepare("INSERT INTO settings(key,value,version) VALUES('features',?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({googleDrive:false,drivePhotos:false,protocolPhotos:false,location:false,offline:false})).run();
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
 await call('/api/jobs/qa-cash','PUT',{version:0,title:'QA – pokladna',description:'Syntetická testovací zakázka',jobType:'service',assignedTo:tech.id,status:'planned',dueDate:today,plannedStart:'08:00',estimatedMinutes:60});
 await call('/api/office-finance','POST',{id:'qa-contract',operationId:'qa-contract-op',jobId:'qa-cash',discipline:'irrigation',kind:'contract',title:'Testovací cena',priceMinor:100000});
 async function serve(person){
  const server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers,...auth(person)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(req.method==='POST'&&req.url.includes('/job-payments'))console.log('UI:',person.id,req.url,r.status);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));servers.push(server);return server;
 }
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 async function pageFor(person,width){
  const s=await serve(person),base='http://127.0.0.1:'+s.address().port,ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),p=await ctx.newPage();
  p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());await p.goto(base);await p.locator('.shell').waitFor();if(await p.locator('[data-device-later]').isVisible())await p.locator('[data-device-later]').click();await p.waitForTimeout(1200);if(await p.locator('#release-notes[open]').isVisible())await p.locator('#release-notes footer button').click();return p;
 }
 workerPage=await pageFor(tech,390);managerPage=await pageFor(owner,1440);
 const nav=async(p,name)=>{const visible=p.locator('[data-page="'+name+'"]:visible').first();if(!await visible.isVisible())await p.locator('[data-mobile-more]:visible').first().click();await p.locator('[data-page="'+name+'"]:visible').first().click();};
 await nav(workerPage,'jobs');await workerPage.locator('[data-jobs-view="list"]').click();
 await workerPage.locator('[data-job-open="qa-cash"]:visible').first().click();
 await workerPage.locator('#modal [data-detail-job="qa-cash"]').waitFor();
 const pay=workerPage.locator('#modal .job-payments-section');
 await pay.locator('summary').click();await pay.locator('[data-job-payments-new]').waitFor();
 assert.match(await pay.locator('[data-job-payment-due]').innerText(),/1\s*000,00/);
 await pay.locator('[data-job-payments-new]').click();assert.equal(await pay.locator('[data-payment-amount]').inputValue(),'1000,00');
 await pay.locator('[data-payment-amount]').fill('800');await pay.locator('[name=confirmed]').check();await pay.locator('button[type=submit]').click();
 await pay.locator('[data-job-payment-due]').filter({hasText:'200,00'}).waitFor();
 assert.match(await pay.locator('[data-job-payment-due]').innerText(),/200,00/);
 await workerPage.screenshot({path:out+'/01-worker-payment.png'});
 await workerPage.locator('#modal [data-close]').first().click();await nav(workerPage,'office');await workerPage.locator('[data-office-tab="advances"]').click();
 await workerPage.locator('[data-cash-handover]').waitFor();await workerPage.locator('[data-cash-handover]').click();
 await workerPage.locator('[data-cash-editor] [name=amount]').fill('300');await workerPage.locator('[data-cash-editor] button[type=submit]').click();
 await workerPage.getByText('Čeká na převzetí vedením',{exact:true}).waitFor();assert.equal(await workerPage.locator('[data-cash-confirm]').count(),0);
 let cash=await call('/api/job-payments/cash','GET',undefined,tech);assert.equal(cash.balances[0].balanceMinor,80000);assert.equal(cash.balances[0].pendingMinor,30000);
 await nav(managerPage,'office');await managerPage.locator('[data-finance-view="payments"]').click();await managerPage.locator('[data-cash-confirm]').waitFor();await managerPage.locator('[data-cash-confirm]').click();
 await managerPage.locator('[data-cash-editor] input[type=checkbox]').check();await managerPage.locator('[data-cash-editor] button[type=submit]').click();
 await managerPage.locator('[data-cash-body] td').filter({hasText:'Předáno firmě'}).waitFor();
 cash=await call('/api/job-payments/cash','GET',undefined,tech);assert.equal(cash.balances[0].balanceMinor,50000);assert.equal(cash.balances[0].pendingMinor,0);
 await managerPage.locator('[data-cash-handover]').waitFor();await managerPage.locator('[data-cash-handover]').click();await managerPage.locator('[data-cash-editor] [name=amount]').fill('200');await managerPage.locator('[data-cash-editor] button[type=submit]').click();
 await managerPage.getByText('Čeká na potvrzení technika',{exact:true}).waitFor();assert.equal(await managerPage.locator('[data-cash-confirm]').count(),0);
 await managerPage.screenshot({path:out+'/02-manager-pending.png'});
 await workerPage.locator('[data-payments-reload]').click();await workerPage.locator('[data-cash-confirm]').waitFor();
 assert.equal(await workerPage.locator('[data-cash-confirm]').innerText(),'Potvrdit předání');
 await workerPage.screenshot({path:out+'/03-worker-confirm.png'});
 await workerPage.locator('[data-cash-confirm]').click();await workerPage.locator('[data-cash-editor] input[type=checkbox]').check();await workerPage.locator('[data-cash-editor] button[type=submit]').click();
 cash=await call('/api/job-payments/cash','GET',undefined,tech);
 // Wait for the async UI commit and validate persisted records.
 await workerPage.locator('[data-cash-confirm]').waitFor({state:'hidden'});
 for(let i=0;i<8&&cash.balances[0].pendingMinor;i++){await workerPage.waitForTimeout(150);cash=await call('/api/job-payments/cash','GET',undefined,tech);}
 assert.equal(cash.balances[0].balanceMinor,30000);assert.equal(cash.balances[0].pendingMinor,0);assert.equal(cash.handover.length,2);assert.equal(cash.handover.find(h=>h.createdBy===owner.id).confirmedBy,tech.id);
 assert.equal((await call('/api/job-payments?jobId=qa-cash')).summary.paidMinor,80000);
 assert.equal(Number((await db.prepare("SELECT COUNT(*) n FROM office_records WHERE kind='money'").first()).n),1);
 for(const width of [320,390,430]){await workerPage.setViewportSize({width,height:844});assert.equal(await workerPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);}
 assert.deepEqual(errors,[]);console.log('PASS: actual job detail and office pages, both directions, no self-confirmation control, no duplicate revenue, scoped data and mobile width.');
}catch(e){console.error(e);for(const [p,label] of [[workerPage,'worker'],[managerPage,'manager']])if(p){try{console.log(label,(await p.locator('body').innerText()).slice(-3000));await p.screenshot({path:out+'/failure-'+label+'.png'});}catch{}}process.exitCode=1;}finally{await browser?.close();for(const s of servers)await new Promise(r=>s.close(r));await mf?.dispose();}
