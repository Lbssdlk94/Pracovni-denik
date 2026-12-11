import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
const require=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json');
const {chromium}=require('playwright');
const base='http://127.0.0.1:5188';
const server=spawn(process.execPath,['scripts/preview-notifications.mjs'],{stdio:['ignore','pipe','pipe']});
let browser;
try{
 await new Promise((resolve,reject)=>{server.stdout.on('data',x=>{if(String(x).includes('Notification preview:'))resolve();});server.stderr.on('data',x=>process.stderr.write(x));server.on('exit',code=>reject(Error('Preview server exited: '+code)));setTimeout(()=>reject(Error('Preview server startup timeout')),12000).unref();});
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 mkdirSync('.qa/push-preview',{recursive:true});
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();page.setDefaultTimeout(15000);
 await page.goto(base+'/__qa/login?user=owner');await page.locator('.shell').waitFor();
 if(await page.locator('[data-device-later]').isVisible())await page.locator('[data-device-later]').click();
 if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 const bell=page.locator('[data-notifications-open]:visible').first();await bell.click();
 const settings=page.locator('.notification-push-options summary');await settings.click();
 const detail=page.locator('[data-notification-preferences] [name=detailedPreview]');await detail.waitFor();
 assert.equal(await detail.isChecked(),true);
 for(const width of [320,390,430,768,1440,1920]){
  await page.setViewportSize({width,height:900});await detail.scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);
  if([390,1440].includes(width))await page.screenshot({path:'.qa/push-preview/settings-'+width+'.png'});
 }
 await detail.uncheck();await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/notifications/preferences')&&r.request().method()==='PUT'&&r.status()===200),page.locator('[data-notification-preferences] button[type=submit]').click()]);
 await page.reload();await page.locator('.shell').waitFor();if(await page.locator('#release-notes[open]').isVisible())await page.locator('#release-notes footer button').click();
 await page.locator('[data-notifications-open]:visible').first().click();await page.locator('.notification-push-options summary').click();await detail.waitFor();assert.equal(await detail.isChecked(),false);
 await detail.check();await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/notifications/preferences')&&r.request().method()==='PUT'&&r.status()===200),page.locator('[data-notification-preferences] button[type=submit]').click()]);
 await context.close();
 console.log('PASS real notification center settings at 6 widths: on by default, explicit opt-out persists after reload, re-enable saves; no external delivery.');
}finally{await browser?.close();server.kill();}
