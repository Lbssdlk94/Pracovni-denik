// Actual compiled Worker, isolated D1/R2; all messages and attachments synthetic.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null');
const owner={id:'qa-dispatch-owner',email:'owner@dispatch.test'},worker={id:'qa-dispatch-worker',email:'worker@dispatch.test'};
const identity=p=>({'oai-authenticated-user-id':p.id,'oai-authenticated-user-email':p.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'});
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
let mf,server,browser;const errors=[],attachmentRequests=[];
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'dispatch-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:owner.email,...(baked?{INSTALLATION_ID:baked}:{})}});
 const db=await mf.getD1Database('DB');
 for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 if(baked)await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(baked).run();
 async function call(p,path,method='GET',body){
  const response=await mf.dispatchFetch('http://dispatch.test'+path,{method,headers:{...identity(p),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.equal(response.status,200,await response.clone().text());return response.json();
 }
 await call(owner,'/api/me');
 await call(owner,'/api/invitations','POST',{email:worker.email,role:'worker'});
 await call(worker,'/api/me');
 const basePath='/api/dispatch/conversations';
 await call(owner,basePath,'POST',{id:'qa090',title:'QA tým',memberIds:[worker.id]});
 const thread=basePath+'/qa090/messages';
 await call(owner,thread,'POST',{id:'qa-old-photo',text:'ŽÁDOST: PŘIJETÍ',attachment:{name:'ukazka.png',mimeType:'image/png',data:png}});
 const time=Date.now()-100000;await db.prepare("UPDATE dispatch_messages SET created_at=? WHERE id=?").bind(time,'qa-old-photo').run();
 for(let i=0;i<52;i++)await db.prepare('INSERT INTO dispatch_messages(id,conversation_id,author_id,body,created_at) VALUES(?,?,?,?,?)').bind('qa-recent-'+i,'qa090',owner.id,'Novější zpráva '+i,time+i+1).run();
 await call(owner,thread,'POST',{id:'qa-doc',text:'Dokument',attachment:{name:'ukazka.pdf',mimeType:'application/pdf',data:btoa('%PDF-1.7\nTest')}});
 server=createServer(async(req,res)=>{try{
  const parts=[];for await(const c of req)parts.push(c);
  if(req.url.includes('/attachment'))attachmentRequests.push(req.url);
  const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...identity(worker)},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(parts)})});
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){res.writeHead(500);res.end(e.message);}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
 await page.goto(base);await page.locator('.shell').waitFor();
 if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 await page.waitForTimeout(900);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 assert.equal(attachmentRequests.length,0,'No attachment fetched merely by starting the application.');
 await page.locator('[data-notifications-open]:visible').first().click();await page.locator('[data-notification-list]').waitFor();
 const inbox=await call(worker,'/api/notifications'),note=inbox.notifications.find(n=>n.resourceId==='qa-old-photo');assert.ok(note);
 await page.locator('[data-notification-target="'+note.id+'"]').click();
 const target=page.locator('[data-dispatch-message="qa-old-photo"]');await target.waitFor();
 await target.locator('[data-dispatch-photo] img:not([hidden])').waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-dispatch-photo] img')?.naturalWidth>0);
 assert.ok(attachmentRequests.some(p=>p.includes('qa-old-photo')));
 assert.ok(!attachmentRequests.some(p=>p.includes('qa-doc')),'Non-image files must not be fetched automatically.');
 mkdirSync('.qa/web-0.9.0',{recursive:true});
 await page.screenshot({path:'.qa/web-0.9.0/dispatch-390.png'});
 await target.locator('[data-dispatch-photo]').click();await page.locator('.dispatch-photo-viewer[open]').waitFor();await page.locator('[data-photo-close]').click();
 await page.locator('[data-dispatch-latest]').click();await page.locator('[data-dispatch-message="qa-doc"]').waitFor();
 assert.ok(!attachmentRequests.some(p=>p.includes('qa-doc')));
 // Compose a synthetic reply under a simulated keyboard-height viewport: preserve input and reliable submission.
 await page.setViewportSize({width:390,height:420});
 await page.locator('#dispatch-text').fill('QA odpověď');
 await page.locator('button[aria-label="Odeslat zprávu"]').click();
 await page.getByText('QA odpověď',{exact:true}).waitFor();
 assert.equal(await page.locator('#dispatch-text').inputValue(),'');
 // Search finds an older result; direct navigation keeps the same conversation and image scope.
 await page.setViewportSize({width:1440,height:900});
 await page.locator('button[data-dispatch-search]').click();await page.locator('.dispatch-search-form input').fill('žádost');
 await page.locator('.dispatch-search-form button').click();await page.locator('.dispatch-browse-results [data-dispatch-browse-open="qa-old-photo"]').click();
 await page.locator('[data-dispatch-message="qa-old-photo"]').waitFor();await page.screenshot({path:'.qa/web-0.9.0/dispatch-1440.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS isolated actual Worker/browser: exact old notification link, Czech search, lazy photograph inline/viewer, non-image not preloaded, mobile composer sends, responsive 390/420/1440.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
