// Fully isolated Worker / D1 / R2 and synthetic data. Browser traffic is limited to
// the local server; no external contact, mailbox, or geocoding is used.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,rejectSave=false;const errors=[];
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');await db.prepare('UPDATE members SET name=? WHERE user_id=?').bind('QA správce',user.id).run();
 await call('/api/customers/customer','PUT',{version:0,name:'QA Zákazník',email:'customer@example.invalid',contacts:[{id:'contact',name:'QA osoba',email:'contact@example.invalid',phone:'',note:''}],phones:[],addresses:[]});
 const at=Date.now()-3600000;
 await db.prepare("INSERT INTO jobs(id,title,description,address,assigned_to,assigned_name,assigned_users,customer_id,due_date,status,service_approval,discipline,created_at,updated_at,created_by,updated_by,planned_start) VALUES('qa-job','QA návštěva','','',?,?,?,'customer','2026-12-11','planned','confirmed','irrigation',?,?,?,?,'08:00')").bind(user.id,'QA',JSON.stringify([user.id]),at,at,user.id,user.id).run();
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(rejectSave&&req.method==='PUT'&&req.url.includes('/communication/')){res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'QA dočasná chyba'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(err){res.statusCode=500;res.end(err.message);}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await context.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 const closeRelease=page.locator('[data-release-close]');if(await closeRelease.count()&&await closeRelease.isVisible())await closeRelease.click();
 await page.evaluate(()=>document.dispatchEvent(new CustomEvent('open-linked-customer',{detail:{id:'customer'}})));await page.locator('.customer-profile').waitFor();
 const section=page.locator('.customer-profile-section').filter({has:page.locator('[data-customer-communication]')});await section.locator('summary').click();
 await page.locator('[data-cc-event^="job:"]').waitFor();
 for(const width of [320,390,430,768,1440,1920]){
  await page.setViewportSize({width,height:900});assert.equal(await page.locator('[data-customer-communication]').evaluate(el=>el.scrollWidth>el.clientWidth),false,'timeline width '+width);
  assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false,'modal width '+width);
  if(width<=760)for(const b of await page.locator('[data-cc-new]').all())assert((await b.boundingBox()).height>=43,'tap target '+width);
 }
 mkdirSync('.qa',{recursive:true});await page.setViewportSize({width:1440,height:900});await page.screenshot({path:'.qa/customer-communication-desktop.png'});
 await page.setViewportSize({width:390,height:844});
 await page.locator('[data-cc-new="call"]').click();await page.locator('[data-cc-form]').waitFor();
 await page.locator('[data-cc-form] [name="subject"]').fill('QA zpětný telefonát');
 await page.locator('[data-cc-form] [name="content"]').fill('QA zákazník požádal o termín.');
 await page.locator('[data-cc-form] button[type="submit"]').click();
 await page.locator('[data-cc-event^="activity:"]').filter({hasText:'QA zpětný telefonát'}).waitFor();
 const filters=page.locator('.cc-filter');await filters.locator('summary').click();await filters.locator('[name="type"]').selectOption('call');await filters.locator('button[type="submit"]').click();await page.locator('[data-cc-event^="job:"]').waitFor({state:'detached'});
 await filters.locator('[name="type"]').selectOption('all');await filters.locator('button[type="submit"]').click();await page.locator('[data-cc-event^="job:"]').waitFor();
 await page.locator('[data-cc-new="email_draft"]').click();await page.locator('[data-cc-form] [name="subject"]').fill('QA návrh e-mailu');
 await page.locator('[data-cc-form] [name="content"]').fill('Pouze syntetický text, žádný e-mail se neposílá.');
 for(const width of [320,390,430,768,1440,1920]){
  await page.setViewportSize({width,height:900});assert.equal(await page.locator('[data-cc-compose]').evaluate(el=>el.scrollWidth>el.clientWidth),false,'composer width '+width);assert.equal(await page.locator('#modal').evaluate(el=>el.scrollWidth>el.clientWidth),false,'modal composer '+width);
 }
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.qa/customer-communication-mobile-compose.png'});
 rejectSave=true;await page.locator('[data-cc-form] button[type="submit"]').click();await page.locator('[data-cc-message]').filter({hasText:'QA dočasná chyba'}).waitFor();
 assert.equal(await page.locator('[data-cc-form] [name="subject"]').inputValue(),'QA návrh e-mailu');assert.equal(await page.locator('[data-cc-form] [name="content"]').inputValue(),'Pouze syntetický text, žádný e-mail se neposílá.');
 rejectSave=false;await page.locator('[data-cc-form] button[type="submit"]').click();
 await page.locator('[data-cc-event^="activity:"]').filter({hasText:'QA návrh e-mailu'}).waitFor();
 assert.equal((await call('/api/customers/customer/communication?type=email_draft')).events.length,1);
 assert.equal(await page.locator('[data-cc-form]').count(),0);await page.screenshot({path:'.qa/customer-communication-mobile.png'});
 assert.deepEqual(errors,[]);await context.close();console.log('PASS customer communication 6 widths, live synthetic calls & filtering, draft error retention and idempotent save.');
}catch(error){if(browser)for(const c of browser.contexts())for(const p of c.pages())console.log('Isolated failure:',(await p.locator('body').innerText().catch(()=>'' )).slice(-1800));throw error;}
finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await mf?.dispose();}
