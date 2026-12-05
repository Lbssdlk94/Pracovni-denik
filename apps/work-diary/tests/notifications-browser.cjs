const {nav}=require('./browser-nav.cjs');
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const base='http://127.0.0.1:5187',oc=await b.newContext({viewport:{width:1440,height:1000}}),wc=await b.newContext({viewport:{width:390,height:844},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'}),o=await oc.newPage(),w=await wc.newPage(),errors=[];
 for(const p of [o,w]){p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());}
 const send=(p,path,method='GET',value)=>p.evaluate(async({path,method,value})=>{const r=await fetch(path,{method,headers:{'content-type':'application/json','x-zavlahy-request':'1'},...(value?{body:JSON.stringify(value)}:{})});if(!r.ok)throw Error('Fixture '+r.status+' '+await r.text());return r.json();},{path,method,value});
 await o.goto(base+'/__qa/login?user=owner');await nav(o,'attendance');await o.locator('#attendance-arrival').waitFor();await send(o,'/api/invitations','POST',{email:'worker@example.com',role:'worker'});await w.goto(base+'/__qa/login?user=worker');await nav(w,'attendance');await w.locator('#attendance-arrival').waitFor();
 const job={version:0,title:'Montáž Novák',description:'Zkontrolovat filtr',address:'Praha 12',assignedTo:'worker-id',dueDate:'2026-10-20',status:'planned'};await send(o,'/api/jobs/push-job','PUT',job);
 await w.locator('.topbar [data-notifications-open]').click();await w.locator('#notifications-center .notification-item').waitFor();assert.equal(await w.locator('.notification-item').count(),1);assert.ok((await w.locator('.notification-item').innerText()).includes('Montáž Novák'));await w.locator('.notification-push-options summary').click();await w.getByText(/Na iPhonu otevřete aplikaci ze své plochy/).waitFor();assert.equal(await w.locator('[data-push-enable]').isDisabled(),true);
 // Redesigned inbox: filters, grouped same-job events and touch targets in both appearances.
 const inbox=w.locator('#notifications-center');
 await inbox.locator('[data-notification-filter="new"]').click();
 assert.equal(await inbox.locator('.notification-item.unread').count(),1);
 await inbox.locator('[data-notification-filter="important"]').click();
 assert.equal(await inbox.locator('.notification-item').count(),0);
 await inbox.locator('[data-notification-filter="all"]').click();
 assert.equal(await inbox.locator('.notification-item').count(),1);
 assert.equal(await inbox.locator('.notification-day').count(),1);
 assert.equal(await inbox.locator('.notification-icon-job').count(),1);
 for(const scheme of ['light','dark']){
  await w.emulateMedia({colorScheme:scheme});
  for(const width of [360,390,430]){
   await w.setViewportSize({width,height:844});
   assert.equal(await inbox.evaluate(el=>el.scrollWidth>el.clientWidth),false);
   const small=await inbox.locator('.notification-row,.notification-read,.notification-filters button,[data-notification-close]').evaluateAll(nodes=>nodes.filter(n=>{const r=n.getBoundingClientRect();return r.width<44||r.height<44}).length);
   assert.equal(small,0);
  }
  await w.screenshot({path:'.qa/notifications-'+scheme+'.png',fullPage:true});
 }
 await w.emulateMedia({colorScheme:'light'});await w.setViewportSize({width:390,height:844});
 await w.locator('[data-notification-all]').click();await w.getByText('Všechna upozornění',{exact:true}).waitFor();assert.equal(await w.locator('.notification-item.unread').count(),0);await inbox.locator('[data-notification-filter="new"]').click();assert.equal(await inbox.locator('.notification-item').count(),0);await inbox.locator('[data-notification-filter="all"]').click();assert.equal(await inbox.locator('.notification-item').count(),1);await w.screenshot({path:'.qa/notifications-mobile.png',fullPage:true});await w.locator('[data-notification-close]').click();
 for(const page of ['jobs','home','attendance','settings']){await w.locator('[data-page="'+page+'"]').click();assert.equal(await w.locator('.topbar [data-notifications-open]').isVisible(),true);assert.equal(await w.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await w.locator('[data-page="jobs"]').click();await w.locator('[data-job-open="push-job"]').click();await w.locator('#modal[open] .notification-dialog-bell button').waitFor();const rect=await w.locator('#modal .notification-dialog-bell button').boundingBox();assert.ok(rect.x>320&&rect.y<40,'Bell stays at top right in open detail');
 await w.locator('#modal .notification-dialog-bell button').click();await w.locator('#notifications-center[open]').waitFor();assert.equal(await w.locator('#modal[open]').count(),1);await w.locator('[data-notification-close]').click();assert.equal(await w.locator('#modal[open]').count(),1);
 // Opening an event leads to the actual scoped job without replacing any form just to read the center.
 await w.locator('#modal .notification-dialog-bell button').click();await w.locator('[data-notification-target]').click();await w.locator('#modal[open] h3').filter({hasText:'Montáž Novák'}).waitFor();
 await send(w,'/api/jobs/push-job/status','PATCH',{version:1,status:'incomplete',incompleteReason:'Chybí díl'});await o.locator('.topbar [data-notifications-open]').click();await o.locator('.notification-item').filter({hasText:'Nedokončeno'}).waitFor();assert.equal(await o.locator('.notification-item').count(),1);
 // In-memory inbox clears on loss of connection; private data isn't served by the service worker.
 await w.locator('#modal .notification-dialog-bell button').click();await w.locator('#notifications-center[open]').waitFor();await wc.setOffline(true);await w.getByText('Upozornění zobrazíte s připojením k internetu.',{exact:true}).waitFor();assert.equal(await w.locator('.notification-item').count(),0);await wc.setOffline(false);
 assert.deepEqual(errors,[]);console.log('PASS: private mobile inbox, unread state, iPhone installation guidance, navigation, top-right bell in modal, preserved detail, target opening, admin events, offline privacy.');
 }finally{await b.close();}})().catch(e=>{console.error(e);process.exit(1)});
