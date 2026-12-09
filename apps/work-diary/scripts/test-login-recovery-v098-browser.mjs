// Local synthetic account and IndexedDB only. Does not contact production.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let chromium;try{({chromium}=require('playwright'));}catch{({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/package.json')('playwright'));}
const stores=['records','gardens','services','serviceWork','defects'];
const current={user:{id:'synthetic-worker',role:'worker',authMethod:'password'},verifiedAt:Date.now(),permissions:{write:true,manage:false},installation:{id:'isolated-installation'},features:{offline:true,shafts:true,jobs:true,service:true,defects:true},workspace:{workspaceId:'isolated-workspace',authorizationVersion:1,role:'worker',disciplines:['irrigation'],selectedDiscipline:'irrigation',entryInstallations:[{id:'isolated-installation',discipline:'irrigation'}]},recovery:null};
let status=401;
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><title>Isolated login QA</title>');return;}
 if(path.startsWith('/api/')){res.setHeader('content-type','application/json');if(path==='/api/me'){res.statusCode=status;res.end(JSON.stringify(status===200?current:{error:'Synthetic session expired',code:'session_expired'}));return;}
 if(path==='/api/workspace/recovery-key'){res.end(JSON.stringify({recovery:null}));return;}
 if(path==='/api/workspace/manifest'){const chunks=[];for await(const c of req)chunks.push(c);const input=JSON.parse(Buffer.concat(chunks));res.end(JSON.stringify({stamp:'isolated:1',completeForRequestedIds:true,requestedCounts:Object.fromEntries(stores.map(s=>[s,input[s].length])),allowed:Object.fromEntries(stores.map(s=>[s,input[s]])),workspace:current.workspace,features:current.features,writable:true,jobVersions:{}}));return;}
 res.writeHead(404).end('{}');return;}
 if(!/^\/[a-z0-9-]+\.js$/.test(path)){res.writeHead(404).end();return;}res.setHeader('content-type','text/javascript');res.end(await readFile('web'+path));
 }catch(error){res.statusCode=500;res.end(JSON.stringify({error:error.message}));}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(async current=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('zavlahovy-denik-team',4);r.onupgradeneeded=()=>{for(const s of ['records','services','serviceWork','defects'])r.result.createObjectStore(s,{keyPath:'id'});r.result.createObjectStore('settings');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const tx=db.transaction(['settings','records','serviceWork'],'readwrite');tx.objectStore('settings').put(current,'session');tx.objectStore('settings').put([{id:'garden'}],'gardens');tx.objectStore('settings').put({ownerId:current.user.id,role:'worker',value:{fields:{text:'synthetic unsent form'}}},'form-draft:synthetic');tx.objectStore('records').put({id:'pending-shaft',gardenId:'garden',version:1,_pending:true,notes:'synthetic pending'});tx.objectStore('serviceWork').put({id:'synthetic-worker|pending-job',jobId:'pending-job',ownerId:'synthetic-worker',pending:true,payload:{operationId:'synthetic-operation'},photos:[]});
  await new Promise((r,j)=>{tx.oncomplete=r;tx.onerror=()=>j(tx.error)});db.close();
 },current);
 const snapshot=()=>page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('zavlahovy-denik-team');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});const tx=db.transaction(['settings','records','serviceWork','recovery'],'readonly');const get=(s,k)=>new Promise(r=>{const request=tx.objectStore(s).get(k);request.onsuccess=()=>r(request.result)});const locked=await get('settings','locked'),draft=await get('settings','form-draft:synthetic'),record=await get('records','pending-shaft'),work=await get('serviceWork','synthetic-worker|pending-job'),archives=await new Promise(r=>{const q=tx.objectStore('recovery').count();q.onsuccess=()=>r(q.result)});db.close();return {locked,draft,record,work,archives};});
 let result=await page.evaluate(async()=>{const cloud=await import('/cloud.js');let status;try{await cloud.connect()}catch(e){status=e.status;}await cloud.lockSession({sessionExpired:true});return {status,offline:await cloud.offlineSession()};});assert.equal(result.status,401);assert.equal(result.offline,null);
 let after=await snapshot();assert.equal(after.locked,true);assert.equal(after.record.notes,'synthetic pending');assert.equal(after.draft.value.fields.text,'synthetic unsent form');assert.equal(after.archives,0);assert.equal(after.work.pending,true);assert.equal(!!after.work.blocked,false);
 status=200;await page.reload();result=await page.evaluate(async()=>{const cloud=await import('/cloud.js');const session=await cloud.connect();return {user:session.user.id,offline:!!await cloud.offlineSession()};});assert.equal(result.user,current.user.id);assert.equal(result.offline,true);
 after=await snapshot();assert.equal(after.locked,false);assert.equal(after.record.notes,'synthetic pending');assert.equal(after.draft.value.fields.text,'synthetic unsent form');
 status=403;await page.reload();result=await page.evaluate(async()=>{const cloud=await import('/cloud.js');const events=[];window.addEventListener('workspace-access-freeze',()=>events.push('freeze'));window.addEventListener('workspace-recovery-failed',()=>events.push('failure'));let code;try{await cloud.connect()}catch(e){code=e.code;}return {code,events,offline:await cloud.offlineSession()};});assert.equal(result.code,'workspace_recovery_failed');assert.deepEqual(result.events,['freeze','failure']);assert.equal(result.offline,null);
 after=await snapshot();assert.equal(after.locked,true);assert.equal(after.record.notes,'synthetic pending');assert.equal(after.draft.value.fields.text,'synthetic unsent form');assert.equal(after.archives,0);assert.equal(after.work.pending,true);assert.equal(!!after.work.blocked,false);
 await page.reload();result=await page.evaluate(async()=>{const cloud=await import('/cloud.js');return {offline:await cloud.offlineSession()};});assert.equal(result.offline,null);
 console.log('PASS: expired session locks without discarding pending records/drafts; same-account reauthentication restores access; denied access with missing key remains locked and data stays intact after reload.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
