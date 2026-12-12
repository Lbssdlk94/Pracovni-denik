import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

// Exercise the real SQL and browser routines with an isolated D1 adapter.
// Select only the relevant blocks of the monolithic Worker and browser modules.
const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
function block(file,start,end){
 const text=source(file),a=text.indexOf(start),b=text.indexOf(end,a+1);
 assert.ok(a>=0&&b>a,file+' '+start);
 return text.slice(a,b).replaceAll('export async function','async function');
}
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const same=v=>v;
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
function database(t){
 const sql=new DatabaseSync(':memory:'),bindings=[];
 t.after(()=>sql.close());
 const DB={prepare(text){
  const stmt=sql.prepare(text);
  return {bind(...args){
   bindings.push(args.length);
   assert.ok(args.length<=100,'D1 bind limit');
   return {
    all:async()=>({results:stmt.all(...args)}),
    run:async()=>{DB.beforeWrite?.();return {meta:stmt.run(...args)};}
   };
  }};
 }};
 return {DB,sql,bindings};
}
function catalog(t,n){
 const env=database(t);
 env.sql.exec(`CREATE TABLE members(user_id TEXT,role TEXT);
 INSERT INTO members VALUES('m','admin');
 CREATE TABLE material_items(id TEXT PRIMARY KEY,version INTEGER,active INTEGER,deleted INTEGER,
 name TEXT,price_minor INTEGER,currency TEXT,unit TEXT,updated_at INTEGER,updated_by TEXT);`);
 const items=Array.from({length:n},(_,i)=>({id:'i'+i,version:i+1}));
 for(const row of items)env.sql.prepare("INSERT INTO material_items VALUES(?,?,1,0,'Trubka',5,'CZK','m',0,'')").run(row.id,row.version);
 const handle=Function(source('worker/materials.js').replace(/^import .*$/gm,'').replaceAll('export async function','async function')+';return handleMaterials;')();
 const run=()=>handle({method:'POST',url:'https://test.invalid/api/materials/preferred'},env,{role:'admin',user_id:'m'},
  {fail,validId:same,json:same,expectedVersion:same,body:async()=>({primaryId:'i0',items})});
 return {...env,run};
}
for(const n of [2,31,32,50])test('preferred material group of '+n+' uses three bounded queries',async t=>{
 const f=catalog(t,n);
 assert.equal((await f.run()).hidden,n-1);
 assert.equal(f.bindings.length,3);
 assert.deepEqual(f.sql.prepare('SELECT id FROM material_items WHERE active=1').all().map(row=>row.id),['i0']);
});
test('concurrent primary change prevents the entire update',async t=>{
 const f=catalog(t,50);
 f.DB.beforeWrite=()=>f.sql.exec("UPDATE material_items SET version=version+1 WHERE id='i0'");
 await assert.rejects(f.run(),{status:409});
 assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM material_items WHERE active=0').get().n,0);
});
test('one query checks 100 defects, discipline, garden and existing links',async t=>{
 const env=database(t);
 env.sql.exec(`CREATE TABLE garden_defects(id TEXT PRIMARY KEY,garden_id TEXT,discipline TEXT,status TEXT);
 CREATE TABLE garden_defect_jobs(defect_id TEXT,job_id TEXT);`);
 const ids=Array.from({length:100},(_,i)=>'d'+i);
 for(const id of ids)env.sql.prepare("INSERT INTO garden_defects VALUES(?,'g','garden','open')").run(id);
 const fn=Function('env','all','fail','validId','return async(b,m,gardenId,id,discipline)=>{'+
  block('worker/jobs.js','const defectIds=b.defectIds','const fieldPutDay=')+'}')(env,all,fail,same);
 const check=()=>fn({defectIds:ids},{_workspace:true},'g','j','garden');
 await check();
 assert.deepEqual(env.bindings,[3]);
 env.sql.exec("UPDATE garden_defects SET status='resolved' WHERE id='d4'");
 await assert.rejects(check(),{status:400});
 env.sql.exec("INSERT INTO garden_defect_jobs VALUES('d4','j')");
 await check();
 env.sql.exec("UPDATE garden_defects SET discipline='irrigation' WHERE id='d4'");
 await assert.rejects(check(),/oboru/);
 env.sql.exec("UPDATE garden_defects SET discipline='garden',garden_id='other' WHERE id='d4'");
 await assert.rejects(check(),/zahradě/);
});
test('SQL garden filter intersects actor scope with both discipline sources',async t=>{
 const env=database(t);
 env.sql.exec(`CREATE TABLE gardens(id TEXT,customer_id TEXT,deleted INTEGER,name TEXT,actor TEXT);
 CREATE TABLE garden_geocodes(garden_id TEXT,address TEXT,candidates TEXT,checked_at INTEGER);
 CREATE TABLE customer_disciplines(customer_id TEXT,discipline TEXT);
 CREATE TABLE garden_disciplines(garden_id TEXT,discipline TEXT);
 INSERT INTO gardens VALUES ('a','c',0,'C','m'),('b',NULL,0,'B','m'),('c',NULL,0,'A','m'),('d','c',0,'D','other'),('e','c',1,'E','m');
 INSERT INTO customer_disciplines VALUES ('c','garden');
 INSERT INTO garden_disciplines VALUES ('b','garden'),('c','irrigation');`);
 const fn=Function('accessHash','env','all','featureSettingsOnce','workspaceGardenScope','gardenAddressLinks','garden','json',
  'return async(url,m,path="/api/gardens",method="GET")=>{'+block('worker/api.js',"if(path==='/api/gardens'&&method==='GET')","if(path==='/api/gardens'&&method==='POST')")+'}')(
  async value=>value===JSON.stringify(['b','a'])?'a'.repeat(64):'b'.repeat(64),env,all,async()=>({features:{}}),()=>'gardens.actor=?',async(e,m,rows)=>rows,r=>r.id,same);
 const read=async(d,_workspace=true)=>(await fn(new URL('https://test.invalid/?discipline='+d),{_workspace,user_id:'m'})).gardens;
 assert.deepEqual(await read('garden'),['b','a']);
 assert.deepEqual(await read('irrigation'),['c']);
 assert.deepEqual(await read('all'),['c','b','a']);
 assert.deepEqual(await read('garden',false),['c','b','a']);
 assert.deepEqual(env.bindings,[3,3,1,1]);
 const sameScope=new URL('https://test.invalid/?discipline=garden&known='+'a'.repeat(64));
 const user={_workspace:true,user_id:'m'};
 // Raw rows must reach workspace projection even if the unfiltered digest matches.
 assert.deepEqual(await fn(sameScope,user),{gardens:['b','a']});
 env.sql.exec("UPDATE gardens SET deleted=1 WHERE id='a'");
 assert.deepEqual(await fn(sameScope,user),{gardens:['b']});
});
test('garden restore refreshes once at each boundary and preserves version conflicts',async()=>{
 const rows=new Map([['g',{id:'g',version:7}]]),writes=[];
 let reads=0;
 const get=async()=>{reads++;return [...rows.values()];};
 const request=async(path,{body})=>{
  const g=JSON.parse(body);
  if(g.id==='conflict')fail(409,'conflict');
  writes.push(g.version);
  const garden={...g,version:(g.version||0)+1};
  rows.set(g.id,garden);
  return {garden};
 };
 const {restoreGardens,saveGarden}=Function('requireLiveRole','request','getGardens',
  block('web/cloud.js','export async function saveGarden(','export async function getPlan(')+
  block('web/cloud.js','export async function restoreGardens(','export async function restoreBackup(')+
  'return {restoreGardens,saveGarden};')(()=>{},request,get);
 await restoreGardens([{id:'g'},{id:'g'},{id:'a'},{id:'b'}]);
 assert.deepEqual(writes,[7,8,undefined,undefined]);
 assert.equal(reads,2);
 await assert.rejects(restoreGardens([{id:'c'},{id:'conflict'}]),{status:409});
 assert.equal(reads,4);
 await saveGarden({id:'z'});
 assert.equal(reads,5);
});
