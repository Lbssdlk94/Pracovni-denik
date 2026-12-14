import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
let chromium;
try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try {
 const p=await browser.newPage({viewport:{width:390,height:844}});
 p.setDefaultTimeout(5000);
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.route('**/*',route=>{
  const u=new URL(route.request().url()),name=u.pathname.slice(1);
  if(u.origin!=='https://cashier.invalid')return route.abort();
  if(!name)return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main id="root"></main>'});
  if(!/^[a-zA-Z0-9.-]+\.(js|ttf)$/.test(name))return route.abort();
  return route.fulfill({contentType:name.endsWith('js')?'text/javascript':'font/ttf',body:readFileSync('web/'+name)});
 });
 await p.goto('https://cashier.invalid/');
 await p.evaluate(async()=>{
  const {mountJobPayments}=await import('/job-payments-ui.js');
  const job={id:'j',title:'QA'},session={user:{id:'qa'},permissions:{write:true}},row={method:'qr',id:'receipt',operationId:'qa-1',jobId:'j',amountMinor:10000,date:'2026-12-01'};
  const db={request:async(path,opts)=>{if(opts.method==='POST')window.record=JSON.parse(opts.body);return {job,summary:{remainingMinor:10000},items:[row]};}};
  Object.defineProperties(navigator,{canShare:{value:()=>true},share:{value:async({files})=>{window.shareResult=await files[0].arrayBuffer().then(b=>Array.from(new Uint8Array(b)));}}});
  mountJobPayments(document.querySelector('main'),{db,job,esc:x=>x,getSession:()=>session,toast:(msg,bad)=>{if(bad)console.error(msg);}});
 });
 const [download]=await Promise.all([p.waitForEvent('download'),p.locator('[data-payment-pdf]').click()]);
 const bytes=readFileSync(await download.path());
 assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
 await p.locator('[data-receipt-share]').click();
 await p.waitForFunction(()=>window.shareResult?.length>1000);
 assert.deepEqual(Buffer.from(await p.evaluate(()=>window.shareResult)),bytes);
 await p.locator('[data-job-payments-new]').click();
 await p.locator('[data-payment-amount]').fill('40');
 await p.locator('[data-payment-tendered]').fill('100');
 await p.locator('[data-job-payment-add]').click();
 await p.locator('[data-payment-method]').last().selectOption('qr');
 assert.equal(await p.locator('[data-payment-amount]').last().inputValue(),'60.00');
 assert.match(await p.locator('[data-payment-status]').innerText(),/60,00/);
 await p.locator('[data-time-now]').click();
 await p.locator('[name=confirmed]').check();
 await p.locator('[type=submit]').click();
 const saved=await p.evaluate(()=>window.record);
 assert.equal(saved.payments[1].contactMode,'onsite');
 assert.equal(saved.payments[0].paymentTime,saved.payments[1].paymentTime);
 assert.equal(saved.payments[0].amountMinor,4000);
 assert.equal(saved.payments[0].tenderedMinor,undefined);
 assert.deepEqual(errors,[]);
 await p.evaluate(async()=>{
  const {mountPractice,bleSlip}=await import('/receipt-tools.js?v=pay-followup-v1');
  const main=document.querySelector('main');
  main.replaceChildren();main.className='office-detail';main.style.cssText='max-width:640px;margin:auto;padding:16px';
  const heading=document.createElement('h2');heading.textContent='Pokladna technika';main.append(heading);
  const chunks=[];
  const ch={properties:{write:true},writeValueWithResponse:async a=>chunks.push(...a)};
  const gatt={connect:async()=>({getPrimaryService:async()=>({getCharacteristic:async()=>ch})}),disconnect:()=>{},connected:true};
  Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async()=>({gatt})}});
  await bleSlip(['Příjem 100 Kč','\x1bTest']);
  if(new TextDecoder().decode(Uint8Array.from(chunks))!=='Prijem 100 Kc\n Test\n\n\n')throw Error('printer output');
  mountPractice(main);
  window.record=null;
 });
 for(const name of ['design-tokens','style','team-office','responsive-workspace'])await p.addStyleTag({content:readFileSync('web/'+name+'.css','utf8')});
 await p.locator('summary').click();
 await p.locator('input').nth(1).fill('250');
 await p.getByText('Vyzkoušet platbu').click();
 assert.match(await p.locator('[role=status]').innerText(),/250,00/);
 assert.equal(await p.evaluate(()=>window.record),null);
 for(const width of [320,390,430,768,1440,1920]){
  await p.setViewportSize({width,height:844});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if([390,1440].includes(width))await p.screenshot({path:'.qa/web-0.8.6/practice-'+width+'.png'});
 }
 await p.getByText('Vymazat zkoušku').click();
 assert.equal(await p.locator('[data-trial] button').count(),0);
 console.log('PASS combined cash + QR, change, downloaded and shared identical receipt PDF');
}finally{await browser.close();}
