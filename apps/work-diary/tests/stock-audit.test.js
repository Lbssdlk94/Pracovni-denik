import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
test('Open requests survive 201 newer resolutions, both histories page ties without crossing warehouse or item scope',async t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(`CREATE TABLE members(user_id TEXT,name TEXT);
 CREATE TABLE stock_requests(id TEXT,warehouse_id TEXT,item_id TEXT,created_by TEXT,state TEXT,created_at INTEGER,note TEXT);
 CREATE TABLE stock_inventories(id TEXT,warehouse_id TEXT,created_at INTEGER,lines TEXT);
 INSERT INTO stock_requests VALUES('old','A','a','u','open',1,'urgent'),('hidden','B','a','u','open',2,''),('blocked','A','b','u','open',2,'');`);
 for(let i=0;i<201;i++){
  db.prepare("INSERT INTO stock_requests VALUES(?,'A','a','u','done',2,'')").run(String(i));
  db.prepare("INSERT INTO stock_inventories VALUES(?,'A',2,?)").run(String(i),JSON.stringify([{itemId:'a'},{itemId:'b'}]));
 }
 const js=source('worker/stock.js');
 const read=runInNewContext(js.slice(js.indexOf('async function stockHistory'),js.indexOf('export async function stockRead'))+';stockHistory',{stockRows:(db,sql,...args)=>db.prepare(sql).all(...args)});
 const get=cursor=>read(db,['A'],new Map([['a',{name:'Ventil'}]]),cursor);
 const initial=await get();
 assert.equal(initial.requests[0].id,'old');
 assert.equal(initial.requests[0].note,'urgent');
 assert.equal(initial.requests[0].item_name,'Ventil');
 assert.ok(initial.inventories.every(i=>i.lines.length===1));
 for(const kind of ['requests','inventories']){
  const next=await get(initial[kind+'Cursor']);
  assert.equal(next[kind].length,1);
  assert.equal(next[kind+'Cursor'],undefined);
  assert.equal(new Set([...initial[kind],...next[kind]].map(r=>r.id)).size,kind==='requests'?202:201);
 }
});

test('Stock exports use current tab, filters, notes and inventory differences',()=>{
 const js=source('web/stock-ui.js').replace(/^import .*$/gm,'').replace('export function createStockUI','function createStockUI')
  .replace('return {markup,bind,focusObligation','return {rows:(state,filter,kind)=>{data=state;warehouse="A";query=filter;return stockTabRows(kind);},markup,bind,focusObligation');
 const ui=runInNewContext(js+';createStockUI({})',{materialSearchFold:s=>s.toLowerCase()});
 const state={warehouses:[{id:'A',name:'Auto'},{id:'B',name:'Centrála'}],
  requests:['A','B'].map(warehouse_id=>({warehouse_id,item_name:'Ventil',item_sku:'V-27',quantity_milli:1500,actor_name:'Josef',note:'zítra',state:'open',created_at:1})),
  inventories:[{warehouse_id:'A',created_at:1,state:'confirmed',id:'inv',lines:[{name:'Ventil',sku:'V-27',unit:'ks',expected:3,actual:2}]}]};
 for(const tab of ['inventories','requests']){
  assert.equal(ui.rows(state,'ventil',tab).length,2);
  assert.equal(ui.rows(state,'v-27',tab).length,2);
  assert.equal(ui.rows(state,'v-99',tab).length,1);
 }
 const rows=ui.rows(state,'zítra','requests');
 assert.equal(rows.length,2);
 assert.deepEqual([...rows[1]].slice(0,5),['Auto','Ventil',1.5,'Josef','zítra']);
 assert.equal(ui.rows(state,'jindy','requests').length,1);
 assert.deepEqual([...ui.rows(state,'','inventories')[1]].slice(-5),['Ventil','ks',3,2,-1]);
 assert.equal(ui.rows(state,'','warehouses').length,2);
 assert.match(js,/esc\(r\.note\|\|""\)/);
});
