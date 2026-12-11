// Actual production-format Worker + D1 + R2 + IndexedDB; synthetic data only.
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';import {createRequire} from 'node:module';import {Miniflare} from 'miniflare';
const require=createRequire(import.meta.url);const {nav}=require('../tests/browser-nav.cjs');let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const baked=JSON.parse(readFileSync('dist/server/index.js','utf8').match(/const EXPECTED_INSTALLATION_ID=(null|"[^"]+");/)?.[1]||'null'),installation=baked||'inst-diary-isolated-test',user={id:'diary-owner',email:'owner@diary.test'},headers={'oai-authenticated-user-id':user.id,'oai-authenticated-user-email':user.email,'x-workspace-client-version':'shared-directory-v1','x-zavlahy-request':'1'};
let mf,server,browser,failWrites=false;const errors=[],requests=[];
try{
 mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'diary-isolated'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:user.email,INSTALLATION_ID:installation,DRIVE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,19).toString('base64url')}});
 const db=await mf.getD1Database('DB');for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();await db.prepare("UPDATE installation_state SET instance_id=? WHERE singleton='primary'").bind(installation).run();
 async function call(path,method='GET',value){const r=await mf.dispatchFetch('http://test.local'+path,{method,headers:{...headers,'content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});assert.equal(r.status,200,await r.clone().text());return r.json();}
 await call('/api/me');
 server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const r=await mf.dispatchFetch('http://127.0.0.1:'+server.address().port+req.url,{method:req.method,headers:{...req.headers,...headers},...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.statusCode=500;res.end(e.message);}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>{errors.push(e.message);console.log('Page error',e.message);});await page.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());let acceptConfirm=false;page.on('dialog',d=>d.type()==='confirm'?(acceptConfirm?d.accept():d.dismiss()):d.accept());







 const itemId='mc_i_qa_barcode', second='mc_i_qa_barcode_second', warehouse='qa-van';
 const item={name:'QA – potrubí 32 mm',sku:'QA-32',categoryId:'mc_i_material-category-pipes',unit:'m',priceMinor:2500,purchasePriceMinor:1200,currency:'CZK',active:true,company:'both',version:0,identifiers:[{type:'ean13',value:'4006381333931'}]};
 await call('/api/materials/catalog/items/'+itemId,'PUT',item);
 await call('/api/materials/catalog/items/'+second,'PUT',{...item,name:'QA – spojka',sku:'QA-02',unit:'ks',identifiers:[{type:'code128',value:'QA-CONNECTOR'}]});
 await call('/api/stock/warehouses/'+warehouse,'PUT',{name:'QA vozidlo',kind:'other',responsibleId:user.id,company:'both',active:true,version:0,operationId:crypto.randomUUID()});
 await call('/api/stock/movements','POST',{operationId:crypto.randomUUID(),kind:'receipt',targetId:warehouse,items:[{itemId,quantity:25}]});
 await call('/api/jobs/qa-barcode','PUT',{version:0,title:'QA – skenování',jobType:'service',assignedTo:user.id,dueDate:new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}),status:'planned'});
 await call('/api/jobs/qa-barcode/forms','POST',{id:'qa-scan-form',templateId:'internal',documentSystem:2,operationId:'qa-create-scan-form'});
 await page.goto(base);await page.locator('.shell').waitFor();if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();await page.waitForTimeout(1700);if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 mkdirSync('.qa/web-0.8.9',{recursive:true});
 await page.setViewportSize({width:1440,height:900});
 await page.locator('[data-page="materials"]:visible').first().click();
 await page.locator('#catalog-year').selectOption('2026');
 await page.locator('#material-search').fill('QA-32');
 await page.locator('[data-material-codes="'+itemId+'"]:visible').first().waitFor();
 await page.locator('[data-material-codes="'+itemId+'"]:visible').first().click();
 await page.locator('[data-code-type]').waitFor();
 await page.locator('[data-code-type]').selectOption('code128');await page.locator('[data-code-value]').fill('QA-PIPE-32');await page.locator('[data-code-assign]').click();await page.getByText('QA-PIPE-32',{exact:true}).first().waitFor();
 await page.screenshot({path:'.qa/web-0.8.9/codes-1440.png',fullPage:true});
 await page.locator('[data-code-print]').click();await page.locator('[data-label-format]').waitFor();const labelPromise=page.waitForEvent('download');await page.locator('[data-label-download]').click();const label=await labelPromise;await label.saveAs('.qa/web-0.8.9/qr-label.pdf');assert.ok(readFileSync('.qa/web-0.8.9/qr-label.pdf').subarray(0,5).toString()==='%PDF-');
 // Test the real service picker at mobile width. Manual entry is the safe alternative to a physical camera.
 await page.locator('#modal [data-close]').click();
 await page.setViewportSize({width:390,height:844});
 await nav(page,'jobs');await page.locator('[data-jobs-view="list"]:visible').first().click();await page.locator('[data-job-open="qa-barcode"]').first().click();
 if(await page.locator('[data-side-full]').isVisible())await page.locator('[data-side-full]').click();
 await page.locator('#job-open-service').waitFor({state:'attached'});if(!(await page.locator('#job-open-service').isVisible()))await page.locator('.job-detail-menu summary').click();await page.locator('#job-open-service').click();await page.locator('[data-form-open="qa-scan-form"]').waitFor();await page.locator('[data-form-open="qa-scan-form"]').click();await page.locator('[data-form-document]').waitFor();for(let i=0;i<8&&!(await page.locator('[data-material-scan]').isVisible());i++)await page.locator('[data-wizard-next]').click();
 await page.locator('[data-material-select] option[value="'+itemId+'"]').waitFor({state:'attached'});
 await page.locator('[data-material-scan]').click();
 // Manual input selectors will be determined by scanner implementation.
 await page.locator('[data-camera-manual] input').fill('4006381333931');
 await page.locator('[data-camera-manual] button').click();
 await page.locator('[data-scan-qty]').waitFor();
 await page.locator('[data-scan-warehouse]').selectOption(warehouse);
 await page.locator('[data-meter-qty="5"]').click();
 assert.equal(await page.locator('[data-scan-qty]').inputValue(),'5');
 await page.locator('[data-scan-qty]').fill('5.125');
 await page.screenshot({path:'.qa/web-0.8.9/scanner-390.png',fullPage:true});
 await page.locator('[data-scan-confirm]').click();
 assert.equal(await page.locator('[data-material-quantity="'+itemId+'"]').inputValue(),'5.125');
 // Known codes continue to work from the scoped IndexedDB catalogue while offline.
 await context.setOffline(true);
 await page.locator('[data-camera-manual] input').fill('4006381333931');await page.locator('[data-camera-manual] button').click();await page.locator('[data-scan-qty]').waitFor();
 await page.locator('[data-meter-qty="1"]').click();await page.locator('[data-scan-confirm]').click();
 assert.equal(await page.locator('[data-material-quantity="'+itemId+'"]').inputValue(),'6.125');
 await context.setOffline(false);
 // The scanner itself never moves stock.
 const balance=await db.prepare('SELECT quantity_milli FROM stock_balances WHERE item_id=? AND warehouse_id=?').bind(itemId,warehouse).first();
 assert.equal(balance.quantity_milli,25000);
 await page.locator('[data-camera-manual] input').fill('QA-CONNECTOR');await page.locator('[data-camera-manual] button').click();await page.locator('[data-scan-qty]').waitFor();await page.locator('[data-scan-warehouse]').selectOption(warehouse);await page.locator('[data-scan-confirm]').click();assert.equal(await page.locator('[data-material-quantity="'+second+'"]').inputValue(),'1');
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+width);}
 // Inventory scans set actual count in an editable draft, not stock movements.
 acceptConfirm=true;await page.locator('#modal [data-close]').click();if(await page.locator('#modal[open]').isVisible()){await page.waitForTimeout(400);await page.locator('#modal [data-close]').click();}
 await page.setViewportSize({width:1440,height:900});await nav(page,'stock');
 await page.locator('.stock-more > summary').waitFor();if(await page.locator('.stock-more:not([open]) > summary').isVisible())await page.locator('.stock-more:not([open]) > summary').click();await page.locator('[data-stock-inventory=""]').click();
 await page.locator('[data-stock-form] [name=warehouseId]').selectOption(warehouse);await page.locator('[data-inventory-scan]').click();
 await page.locator('[data-camera-manual] input').fill('QA-PIPE-32');await page.locator('[data-camera-manual] button').click();
 await page.locator('[data-inventory-scan-qty]').waitFor();await page.locator('[data-inventory-scan-qty]').fill('20.25');
 await page.screenshot({path:'.qa/web-0.8.9/inventory-1440.png',fullPage:true});await page.locator('[data-inventory-scan-confirm]').click();
 assert.equal((await db.prepare('SELECT quantity_milli FROM stock_balances WHERE item_id=? AND warehouse_id=?').bind(itemId,warehouse).first()).quantity_milli,25000);
 await page.locator('#modal [data-close]').click();
 // Authenticated direct link from an ordinary phone camera opens the item without editing.
 await page.goto(base+'/?materialCode='+encodeURIComponent('PD1:ITEM:'+itemId));await page.locator('.shell').waitFor();await page.locator('#modal').filter({hasText:item.name}).waitFor({state:'visible'});
 assert.deepEqual(errors,[]);console.log('PASS: actual Worker catalogue + mobile internal document picker, assignment, local vector PDF label, manual EAN and Code128, precise metres and source, continuous/offline scanning, inventory draft without stock movement, authenticated deep link, responsive 320–1440.');
}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));if(mf)await mf.dispose();}
