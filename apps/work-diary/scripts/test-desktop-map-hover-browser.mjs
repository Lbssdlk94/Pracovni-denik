import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);let chromium;
try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const links=readFileSync('web/index.html','utf8').match(/<link rel="stylesheet"[^>]+>/g).join('');
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">${links}</head><body><div id="app"><div class="shell"><aside class="sidebar"><div class="brand brand-full"><div>Pracovní deník</div></div><nav class="nav"><p class="nav-kicker">Práce</p><button data-page="jobs"><span>▣</span><span class="nav-long">Zakázky</span></button><button data-page="attendance"><span>◷</span><span class="nav-long">Docházka</span></button></nav></aside><main class="main"><header class="topbar"><button id="outside">Mimo menu</button></header><section id="jobs" data-active-view="map"><div class="job-map-section"><div class="job-map-toolbar"><select id="map-view"><option>Mapa</option></select></div><div class="job-map-layout"><div id="job-map-list"></div></div><div class="job-map-plan"><details><summary>Časová osa</summary></details></div></div></section></main></div></div><script type="module">import {mountJobMapDesktop} from '/job-map-desktop.js';import {mountDesktopNavigation} from '/desktop-navigation.js';window.cleanup=mountJobMapDesktop(document.querySelector('#jobs'),{onOpen(){}});mountDesktopNavigation(document.querySelector('#app'));</script></body></html>`;
const server=createServer((req,res)=>{const url=new URL(req.url,'http://localhost');if(url.pathname==='/'){res.setHeader('content-type','text/html');res.end(html);return;}const path='web'+url.pathname;if(!existsSync(path)){res.writeHead(404).end();return;}res.setHeader('content-type',path.endsWith('.css')?'text/css':'application/javascript');res.end(readFileSync(path));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.DIARY_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:1920,height:900}});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const bar=page.locator('.sidebar'),toggle=page.locator('.desktop-nav-toggle'),main=page.locator('.main');
 await toggle.waitFor();await page.mouse.move(800,400);
 const before=await main.boundingBox();assert.equal((await bar.boundingBox()).width,64);
 await bar.hover({position:{x:20,y:10}});await page.waitForTimeout(180);
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');assert.equal((await bar.boundingBox()).width,244);assert.equal((await main.boundingBox()).x,before.x);
 const overlap=await page.evaluate(()=>{const select=document.querySelector('#map-view'),r=select.getBoundingClientRect();return document.elementFromPoint(r.x+10,r.y+10)?.closest('.sidebar')!==null;});assert.equal(overlap,true,'map select must stay behind expanded sidebar');
 await page.mouse.move(500,400);await page.waitForTimeout(180);assert.equal((await bar.boundingBox()).width,64);
 await toggle.click();await page.mouse.move(500,400);assert.equal(await toggle.getAttribute('aria-pressed'),'true');assert.equal((await bar.boundingBox()).width,244);assert.equal((await main.boundingBox()).x,before.x+180);
 await toggle.click();await page.mouse.move(500,400);assert.equal((await bar.boundingBox()).width,64);
 await page.locator('#outside').focus();await page.keyboard.press('Shift+Tab');assert.equal(await toggle.getAttribute('aria-expanded'),'true');await page.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);assert.equal(await toggle.isVisible(),false);assert.equal((await bar.boundingBox()).width,390);
 console.log('desktop mouse overlay, pin, keyboard, and mobile resize verified');
} finally {await browser?.close();server.close();}
