// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser;const errors=[];const requestPaths=[];
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});if(r.status>=400&&req.url.includes('/photos'))console.log('Isolated photo response',req.method,req.url,r.status,await r.clone().text());res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.endsWith('/photo')&&p.includes('/materials/catalog/items/'))requestPaths.push(p);});let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());



 // Fixtures are purely synthetic. 2026 and 2027 share a SKU but have distinct IDs.
 await call('/api/materials/catalog/categories/mc_i_qa-category','PUT',{name:'QA Závlaha',sortOrder:0,version:0,active:true});
 await call('/api/materials/catalog/categories/mc_g_qa-category','PUT',{name:'QA Garden',sortOrder:0,version:0,active:true});
 const item=(name,sku,year=2027,company='irrigation',categoryId='mc_i_qa-category')=>({name,sku,catalogYear:year,externalId:'QA-'+year+'-'+sku,categoryId,unit:'ks',priceMinor:100,purchasePriceMinor:200,currency:'CZK',company,active:true,version:0});
 await call('/api/materials/catalog/items/mc_i_qa-old','PUT',item('QA Historický','SKU-00',2026));
 await call('/api/materials/catalog/items/mc_g_qa-garden','PUT',item('QA Garden','G',2027,'garden','mc_g_qa-category'));
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrKQAAAAASUVORK5CYII=','base64');
 for(let i=0;i<40;i++){
  const key=String(i).padStart(2,'0'),id='mc_i_qa-photo-'+key;
  await call('/api/materials/catalog/items/'+id,'PUT',item('QA Závlaha '+key,'SKU-'+key));
  if(i===1)continue;
  const response=await mf.dispatchFetch('http://test.local/api/materials/catalog/items/'+id+'/photo',{method:'PUT',headers:{...headers,'content-type':'image/png','x-material-version':'1'},body:png});
  assert.equal(response.status,200,await response.clone().text());
 }
 const photo=id=>'/api/materials/catalog/items/'+id+'/photo';
 const visible=id=>page.locator('[data-material-photo-detail="'+id+'"]:visible');
 const openCatalog=async(page)=>{
   await page.locator('.nav [data-page="materials"]').evaluate(e=>e.click());
   await page.waitForFunction(()=>document.querySelector('#materials-count')?.textContent.includes('položek'));
 };
 await page.route('**/api/materials/catalog/items/mc_i_qa-photo-02/photo',route=>route.fulfill({status:404,body:'QA missing image'}));
 await page.setViewportSize({width:1440,height:900});
 await page.goto(base);await page.locator('.shell').waitFor();
 if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await openCatalog(page);
 assert.equal(await page.locator('#catalog-year').inputValue(),'2027');
 assert.equal(await page.locator('#catalog-year').isVisible(),true);
 assert.equal((await page.locator('[data-material-category=""]').innerText()).replace(/\s+/g,' '),'Vše 41');
 assert.equal(await visible('mc_i_qa-old').count(),0);
 await visible('mc_i_qa-photo-00').locator('img').waitFor({state:'attached'});
 await page.waitForFunction(()=>document.querySelector('.catalog-desktop [data-material-photo-detail="mc_i_qa-photo-00"]')?.classList.contains('loaded'));
 assert.equal(await visible('mc_i_qa-photo-01').locator('img').count(),0,'Missing photo is only a placeholder');
 await page.waitForTimeout(300);
 assert.equal(await visible('mc_i_qa-photo-02').locator('img').getAttribute('src'),null,'Failed load uses placeholder');
 assert.equal(await visible('mc_i_qa-photo-02').evaluate(e=>e.classList.contains('loaded')),false);
 const initial=new Set(requestPaths);
 assert.ok(initial.size>0&&initial.size<20,'Bounded near-viewport initial photo requests: '+initial.size);
 assert.ok(!initial.has(photo('mc_i_qa-photo-39')),'Offscreen photo not requested');
 assert.equal(await visible('mc_i_qa-photo-39').locator('img').getAttribute('src'),null);
 assert.equal(await page.locator('.material-group [data-material-photo-detail]').count(),0,'Mobile cards do not render thumbnails');
 await visible('mc_i_qa-photo-39').scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>document.querySelector('.catalog-desktop [data-material-photo-detail="mc_i_qa-photo-39"]')?.classList.contains('loaded'));
 assert.ok(requestPaths.includes(photo('mc_i_qa-photo-39')));
 await page.locator('#material-search').fill('SKU-00');
 assert.equal(await visible('mc_i_qa-photo-00').count(),1);assert.equal(await visible('mc_i_qa-photo-01').count(),0);
 await visible('mc_i_qa-photo-00').click();await page.locator('.material-detail').waitFor();assert.match(await page.locator('.material-detail').innerText(),/Materiál 2027/);await page.locator('#modal [data-close]').click();
 await page.locator('#material-search').fill('');
 await page.locator('#catalog-year').selectOption('2026');assert.equal(await visible('mc_i_qa-old').count(),1);assert.equal(await visible('mc_i_qa-photo-00').count(),0);
 await page.locator('#catalog-year').selectOption('all');assert.equal(await visible('mc_i_qa-old').count(),1);
 await page.locator('#catalog-year').selectOption('2027');await page.locator('#material-filter-toggle').click();await page.locator('#catalog-company').selectOption('garden');
 assert.equal((await page.locator('[data-material-category=""]').innerText()).replace(/\s+/g,' '),'Vše 1');assert.equal(await visible('mc_g_qa-garden').count(),1);assert.equal(await visible('mc_i_qa-photo-00').count(),0);
 await page.locator('#materials-reset').click();assert.equal(await page.locator('#catalog-year').inputValue(),'2027');assert.equal(await page.locator('#catalog-company').inputValue(),'all');
 // New visits restore 2027. Mobile does not create thumbnails or request any photos.
 await page.locator('#catalog-year').selectOption('2026');
 await page.locator('.nav [data-page="attendance"]').evaluate(e=>e.click());await page.locator('#materials').waitFor({state:'detached'});
 await page.setViewportSize({width:390,height:844});requestPaths.length=0;await openCatalog(page);
 assert.equal(await page.locator('#catalog-year').inputValue(),'2027');
 await page.locator('.material-group [data-material-detail="mc_i_qa-photo-00"]').waitFor({state:'visible'});await page.waitForTimeout(250);
 assert.equal(await page.locator('[data-material-photo-detail]').count(),0,'No thumbnail DOM on mobile, including hidden desktop table');
 assert.equal(requestPaths.length,0,'Mobile catalog makes no photo requests');
 await page.locator('#material-search').fill('SKU-00');assert.equal(await page.locator('.material-group [data-material-detail="mc_i_qa-photo-00"]:visible').count(),1);await page.locator('#material-search').fill('');
 for(const width of [320,390,430,1024,1440,1920]){
  await page.setViewportSize({width,height:900});await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);
  if(width<1050)assert.equal(await page.locator('[data-material-photo-detail]').count(),0);else await page.waitForFunction(()=>document.querySelector('.catalog-desktop [data-material-photo-detail="mc_i_qa-photo-00"]')?.classList.contains('loaded'));
 }
 assert.deepEqual(errors,[]);
 console.log('PASS catalogue year default and new visits, scoped company counts, historical SKU, search and detail, no eager/hidden photo loads, failed and missing placeholders, near-viewport desktop scroll, no mobile photo requests, six widths; synthetic only');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await mf?.dispose();}
