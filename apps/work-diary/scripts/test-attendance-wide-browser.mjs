// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];const cloud='/cloud.js?v=fast-read-v1';
try{
 mf=new Miniflare({outboundService:()=>new Response("Synthetic fixture outbound disabled",{status:503}),modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);if(failWrites&&req.method==='PUT'&&req.url.includes('/diary/')){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({error:'Isolated injected 502'}));return;}const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>{errors.push(e.message);console.log('Page error',e.message);});await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());







 const now=Date.now(),from=Date.parse('2026-11-16T07:00:00Z'),to=from+8*3600000;
 await db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,review_state,created_at,updated_at) VALUES(?,?,?,?,?,'captured','captured','approved',?,?)").bind('qa-shift',user.id,'QA pracovník',from,to,now,now).run();
 for(let i=1;i<=2;i++)await db.prepare("INSERT INTO attendance_shifts(id,user_id,user_name,start_at,end_at,start_gps_status,end_gps_status,review_state,review_reasons,created_at,updated_at) VALUES(?,?,?,?,?,'captured','captured','pending',?,?,?)").bind('qa-pending-'+i,user.id,'QA pracovník s dlouhým názvem '+i,from+i*86400000,from+i*86400000+8*3600000,'["missing_departure"]',now,now).run();
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await page.setViewportSize({width:1440,height:900});await page.locator('[data-page="attendance"]:visible').first().click();
 await page.locator('.attendance-review-queue > .attendance-row').first().waitFor();
 await page.locator('[data-attendance-policy]').waitFor();
 await page.locator('.attendance-matrix').waitFor();
 assert.equal(await page.locator('.attendance-review-queue > .attendance-row').count(),2);
 await page.locator('[data-matrix-month]').fill('2026-11');
 await page.waitForFunction(()=>document.querySelector('.attendance-matrix')?.textContent.includes('8 h'));
 mkdirSync('.qa/attendance-wide',{recursive:true});
 for(const width of [390,768,1100,1280,1440,1920,2560]){
  await page.setViewportSize({width,height:900});await page.waitForTimeout(100);
  const result=await page.evaluate(()=>{
   const bounds=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
   const rows=[...document.querySelectorAll('.attendance-review-queue > .attendance-row')].map(n=>{const r=n.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};});
   return {overflow:document.documentElement.scrollWidth>innerWidth,attendance:bounds('#attendance'),queue:bounds('.attendance-review-queue'),rows,matrix:bounds('.attendance-month-board'),presence:bounds('.attendance-presence'),control:bounds('.attendance-presence+.attendance-v087-card'),manager:document.querySelector('#attendance').className,media:matchMedia('(min-width:1100px)').matches,match:document.querySelector('#attendance').matches(':has(>.attendance-presence+.attendance-v087-card [data-attendance-policy])'),grid:getComputedStyle(document.querySelector('#attendance')).gridTemplateColumns,col:getComputedStyle(document.querySelector('.attendance-presence')).gridColumn,ctrlcol:getComputedStyle(document.querySelector('.attendance-presence+.attendance-v087-card')).gridColumn,summaryTiles:getComputedStyle(document.querySelector('.attendance-summary-tiles')).gridTemplateColumns};
  });
  console.log(width,JSON.stringify(result));
  assert.equal(result.overflow,false,'page overflow '+width);
  if(width===390){assert.ok(result.rows[1].y>result.rows[0].y,'mobile stays stacked');}
  if(width>=1100){
   assert.ok(Math.abs(result.rows[0].y-result.rows[1].y)<2,'two review cards side-by-side '+width);
   assert.ok(result.rows.at(-1).x+result.rows.at(-1).width >= result.queue.x+result.queue.width-24,'review cards fill width '+width);
   assert.ok(Math.abs(result.matrix.width-result.attendance.width)<2,'matrix uses full width '+width);
   assert.ok(Math.abs(result.presence.y-result.control.y)<2,'presence and controls share row '+width);
   assert.ok(result.control.x>result.presence.x,'closure remains after presence visually '+width);
   assert.equal(result.summaryTiles.split(' ').length,2,'both summary tiles fill card width');
  }
  if([390,1280,1920].includes(width))await page.screenshot({path:'.qa/attendance-wide/attendance-'+width+'.png',fullPage:true});
 }
 await page.locator('[data-attendance-policy]').click();await page.locator('[data-attendance-v087-form]').waitFor();await page.locator('#modal [data-close]').first().click();
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS actual attendance dashboard layout (synthetic review rows) at all seven widths and policy dialog.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
