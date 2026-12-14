import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
let chromium;
try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 const page=await browser.newPage();
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!=='https://test.invalid')return r.abort();
  if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'});
  if(!['/comgate-ui.js','/receipt-tools.js','/barcode-vendor.js'].includes(u.pathname))return r.abort();
  return r.fulfill({contentType:'text/javascript',body:await readFile('web'+u.pathname)});
 });
 await page.goto('https://test.invalid/');
 for(const width of [320,390,430,768,1440,1920]){
  await page.setViewportSize({width,height:800});
  await page.evaluate(async()=>{
   const {mountComgate}=await import('./comgate-ui.js');
   const root=document.querySelector('#root');root.replaceChildren();
   const db={request:async(path,o)=>{
    const b=JSON.parse(o.body);
    if(b.action==='current')return {state:'empty'};
    if(b.action==='create'&&b.amountMinor===345000&&b.contactMode==='onsite'&&b.mode==='test')return {state:'pending',amountMinor:b.amountMinor,redirect:'https://payments.comgate.cz/sample',id:b.id};
    if(b.action==='check')return {state:'paid'};
    throw Error('Unexpected request');
   }};
   mountComgate(root,{job:{id:'job'},db,data:{comgateMode:'test',summary:{remainingMinor:345000}},esc:x=>x,live:()=>true,load:()=>{}});
  });
  await page.locator('summary').press('Enter');
  await page.locator('input[name=email]').fill('customer@example.test');
  await page.locator('select').selectOption('onsite');
  await page.locator('[type=submit]').click();
  await page.waitForSelector('canvas:not([hidden])',{timeout:3000});
  assert.ok(await page.locator('canvas').evaluate(c=>c.width===c.height&&c.width>100));
  await page.getByText('Ověřit platbu').click();
  await page.getByText('Testovací platba potvrzena.').waitFor();
 }
 await page.evaluate(async()=>{
  const {mountComgate}=await import('./comgate-ui.js');
  const root=document.querySelector('#root');root.replaceChildren();
  const db={request:async(path,o)=>{window.refund=JSON.parse(o.body);return {state:'accepted'};}};
  mountComgate(root,{job:{id:'job'},db,data:{canManage:true,comgateMode:'test',gatewayPayments:[{reference:'QA-TEST',amount:12000,id:'demo',reserved:1000}]},esc:x=>x,live:()=>true,load:()=>{}});
 });
 await page.getByText('Comgate · Vrácení platby').click();
 await page.locator('input[name=reason]').fill('QA');
 await page.locator('input[name=amount]').fill('10,45');
 page.once('dialog',d=>d.dismiss());
 await page.getByText('Test vrácení').click();
 assert.equal(await page.evaluate(()=>window.refund),undefined);
 page.once('dialog',d=>d.accept());
 await page.getByText('Test vrácení').click();
 await page.getByText('Comgate přijala žádost o vrácení.').waitFor({timeout:3000});
 const refund=await page.evaluate(()=>window.refund);
 assert.equal(refund.mode,'test');assert.equal(refund.amountMinor,1045);
 assert.equal(refund.reserved,1000);assert.equal(refund.action,'refund');
 console.log('Comgate browser mock passed');
}finally{await browser.close();}
