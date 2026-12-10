// Isolated local browser, synthetic document, no live endpoints or external requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const {chromium}=require('playwright');
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA účtenka</title><style>body{background:#f7f9fa;color:#283b32;font:16px system-ui;margin:16px}.field{display:block;margin:9px 0}.field input,.field select{display:block;width:100%;box-sizing:border-box;padding:6px}.office-form-grid,.office-actions{display:flex;gap:8px;flex-wrap:wrap}.office-form-grid>*{flex:1 1 130px}.btn{padding:9px;border:1px solid #a3a3a3;border-radius:8px;background:white;color:#222}.primary{background:#206c4c;color:white}canvas{max-width:100%}</style><main id="receipt"></main>');return;}
 if(['/receipt-image-ui.js','/receipt-image-model.js'].includes(path)){res.writeHead(200,{'content-type':'text/javascript'});res.end(readFileSync('web'+path));return;}
 res.writeHead(404);res.end();
});
let browser;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();
 const external=[],errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():(external.push(r.request().url()),r.abort()));
 await page.goto(base);
 await page.evaluate(async()=>{const canvas=document.createElement('canvas');canvas.width=480;canvas.height=600;const ctx=canvas.getContext('2d');ctx.fillStyle='#bbb';ctx.fillRect(0,0,480,600);ctx.fillStyle='#f5f1e6';ctx.beginPath();ctx.moveTo(70,30);ctx.lineTo(430,70);ctx.lineTo(395,555);ctx.lineTo(40,525);ctx.closePath();ctx.fill();ctx.fillStyle='#444';ctx.font='22px monospace';ctx.fillText('SYNTHETICKÁ ÚČTENKA',80,100);ctx.font='18px monospace';for(let i=0;i<10;i++)ctx.fillText('Ukázková položka   0 Kč',80,145+i*32);ctx.fillText('ŽÁDNÁ SKUTEČNÁ PLATBA',80,510);const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));const {editReceiptPhoto}=await import('/receipt-image-ui.js');window.result=null;await editReceiptPhoto(document.querySelector('#receipt'),new File([blob],'synthetic.png',{type:'image/png'}),{onConfirm:async file=>{const bitmap=await createImageBitmap(file);window.result={type:file.type,size:file.size,width:bitmap.width,height:bitmap.height};bitmap.close();}});});
 for(const [index,x,y] of [[0,15,5],[1,90,12],[2,82,92],[3,8,87]]){await page.locator('[data-receipt-corner]').selectOption(String(index));await page.locator('[data-receipt-x]').fill(String(x));await page.locator('[data-receipt-x]').dispatchEvent('change');await page.locator('[data-receipt-y]').fill(String(y));await page.locator('[data-receipt-y]').dispatchEvent('change');}
 await page.locator('[data-receipt-contrast]').evaluate(e=>{e.value='1.5';e.dispatchEvent(new Event('input',{bubbles:true}));});
 await page.locator('[data-receipt-preview]').click();await page.locator('[data-receipt-result] canvas').waitFor();
 mkdirSync('.qa/web-0.8.6',{recursive:true});for(const width of [320,390,430,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'.qa/web-0.8.6/receipt-scan-'+width+'.png',fullPage:true});}
 await page.locator('[data-receipt-confirm]').click();await page.waitForFunction(()=>window.result!==null);
 const result=await page.evaluate(()=>window.result);assert.equal(result.type,'image/jpeg');assert.ok(result.width<480&&result.height<600&&result.size<4*1024*1024);
 await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=480;c.height=600;c.getContext('2d').fillRect(0,0,480,600);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const {editReceiptPhoto}=await import('/receipt-image-ui.js');window.result=null;await editReceiptPhoto(document.querySelector('#receipt'),new File([blob],'synthetic-full.png',{type:'image/png'}),{onConfirm:async f=>{const bitmap=await createImageBitmap(f);window.result={type:f.type,size:f.size,width:bitmap.width,height:bitmap.height};bitmap.close();}});});
 await page.locator('[data-receipt-original]').click();await page.waitForFunction(()=>window.result!==null);const full=await page.evaluate(()=>window.result);assert.equal(full.width,480);assert.equal(full.height,600);assert.equal(full.type,'image/jpeg');assert.ok(full.size<4*1024*1024);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log('PASS local receipt crop, perspective, contrast, full photo without clipping, JPEG, four widths, no external network');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
