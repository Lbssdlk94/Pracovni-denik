// Isolated browser, actual desktop/mobile picker and production styles, synthetic catalogue.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const out=process.env.MATERIAL_QA_OUTPUT||'.qa/mobile-material-v098';mkdirSync(out,{recursive:true});
const html=`<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/field-nav.css"><body><main style="max-width:680px;margin:auto;padding:12px"><form class="technician-report" style="display:block;overflow:visible"><div class="report-scroll-body"><fieldset><legend>Materiál zakázky</legend><section id="picker"></section></fieldset></div></form></main><script type="module">
import {createMaterialPicker} from '/material-picker.js';
const category={id:'pipes',name:'Potrubí a spojky',active:true};
const items=[{id:'pipe',name:'Potrubí PE 32 mm',sku:'PE32',unit:'m',priceMinor:3400,currency:'CZK',categoryId:'pipes',version:1,active:true},{id:'connector',name:'Spojka 32 mm s dlouhým názvem pro mobilní zobrazení',sku:'SP32',unit:'ks',priceMinor:5800,currency:'CZK',categoryId:'pipes',version:1,active:true}];
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
if(new URLSearchParams(location.search).get('role')==='admin')document.querySelector('form').classList.remove('technician-report');
window.changeSnapshots=[];window.picker=createMaterialPicker({root:document.querySelector('#picker'),db:{session:()=>({user:{id:'synthetic',role:new URLSearchParams(location.search).get('role')||'worker'}}),materialCatalog:async()=>({items,categories:[category]})},esc,compact:true,onChange:()=>window.changeSnapshots.push(window.picker.read().map(l=>({id:l.itemId,quantity:l.quantity})))});
</script></body></html>`;
const server=createServer((req,res)=>{const path=new URL(req.url,'http://localhost').pathname;if(path==='/'){res.setHeader('content-type','text/html');res.end(html);return}if(!/^\/[\w.-]+\.(js|css)$/.test(path)){res.writeHead(404).end();return}try{res.setHeader('content-type',path.endsWith('.css')?'text/css':'text/javascript');res.end(readFileSync('web'+path))}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);await page.locator('.job-material-manual-toggle').click();
 await page.locator('[data-material-suggest="pipe"]').waitFor();await page.locator('[data-material-suggest="pipe"]').click();
 assert.equal(await page.evaluate(()=>window.picker.read().length),0,'mobile search result only selects');
 assert.equal(await page.locator('[data-material-suggest="pipe"]').getAttribute('aria-pressed'),'true');
 await page.locator('[data-material-quick="5"]').click();await page.locator('[data-material-add-step="1"]').click();
 assert.equal(await page.locator('[data-material-add-quantity]').inputValue(),'6');
 await page.screenshot({path:out+'/mobile-selected-390.png',fullPage:true});
 await page.locator('[data-material-add]').click();assert.equal(await page.evaluate(()=>window.picker.read()[0].quantity),6);
 assert.equal(await page.locator('[data-material-add]').isEnabled(),false);
 await page.locator('.job-material-manual-toggle').click();await page.locator('[data-material-query]').fill('SP32');await page.locator('[data-material-suggest="connector"]').click();
 assert.equal(await page.locator('[data-material-quick-qty]').isVisible(),false);
 await page.locator('[data-material-add]').click();assert.equal(await page.evaluate(()=>window.picker.read().length),2);
 for(const width of [320,360,390,430]){await page.setViewportSize({width,height:844});assert.equal(await page.locator('#picker').evaluate(el=>el.scrollWidth>el.clientWidth+1),false,'picker overflow '+width);const size=await page.locator('[data-material-step="1"]').first().boundingBox();assert.ok(size.width>=44&&size.height>=44,'stepper target');await page.screenshot({path:out+'/mobile-'+width+'.png',fullPage:true});}
 await page.locator('[data-material-step="1"]').first().click();assert.equal(await page.evaluate(()=>window.picker.read()[0].quantity),7);
 await page.locator('[data-material-remove="connector"]').click();assert.equal(await page.evaluate(()=>window.picker.read().length),1);
 await page.setViewportSize({width:1280,height:900});await page.locator('.job-material-manual-toggle').click();await page.locator('[data-material-query]').fill('PE32');await page.locator('[data-material-suggest="pipe"]').click();assert.equal(await page.evaluate(()=>window.picker.read()[0].quantity),8,'desktop keeps original immediate add behavior');assert.equal(await page.evaluate(()=>window.changeSnapshots.at(-1)[0].quantity),8,'draft callback observes newly added quantity immediately');
 const admin=await browser.newPage({viewport:{width:390,height:844}});await admin.goto('http://127.0.0.1:'+server.address().port+'/?role=admin');await admin.locator('.job-material-manual-toggle').click();await admin.locator('[data-material-query]').fill('PE32');await admin.locator('[data-material-suggest="pipe"]').click();assert.equal(await admin.evaluate(()=>window.picker.read()[0].quantity),1,'admin keeps original selection behavior');assert.equal(await admin.locator('.job-material-field-mode').count(),0);await admin.close();
 assert.deepEqual(errors,[]);console.log('PASS: mobile selection, explicit add, meter shortcuts, quantity stepper, 320–430 px layout, removal, desktop compatibility.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
