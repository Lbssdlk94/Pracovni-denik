import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=async p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const nearby=data(await source('web/nearby.js'));
const maps=data((await source('web/map-links.js')).replace('./nearby.js?v=workspace-roles-v1',nearby));
const {jobNavigationLink,jobExactPosition,addressNavigationLink}=await import(maps);
const {validateAddressPosition}=await import('../worker/customer-position.js');
test('exact address position is optional and accepts zero and range boundaries',()=>{
 assert.equal(validateAddressPosition(null),null);
 for(const p of [{latitude:0,longitude:0},{latitude:-90,longitude:180},{latitude:90,longitude:-180}])assert.deepEqual(validateAddressPosition(p),p);
});
test('invalid coordinates are rejected rather than silently used for navigation',()=>{
 for(const p of [[],{latitude:91,longitude:14},{latitude:50,longitude:181},{latitude:'50',longitude:14},{latitude:NaN,longitude:14},{latitude:50},{latitude:50,longitude:14,accuracy:2}])assert.throws(()=>validateAddressPosition(p));
});
const job={customerId:'c',customerAddressId:'a',address:'Ulice 1',city:'Praha',customerContact:{id:'c',addresses:[{id:'b',position:{latitude:51,longitude:15}},{id:'a',position:{latitude:50,longitude:14}}]}};
test('navigation uses the selected address ID, never the first other address',()=>{
 assert.equal(new URL(jobNavigationLink(job,'google')).searchParams.get('destination'),'50, 14');
 assert.equal(new URL(jobNavigationLink(job,'apple')).searchParams.get('daddr'),'50, 14');
});
test('manual address and missing or mismatched customer use text fallback',()=>{
 for(const value of [{...job,customerAddressId:null},{...job,customerAddressId:'missing'},{...job,customerId:'other'}]){
  assert.equal(jobExactPosition(value),null);
  assert.equal(new URL(jobNavigationLink(value,'google')).searchParams.get('destination'),'Ulice 1, Praha');
 }
 assert.equal(addressNavigationLink('',''),null);
});
test('confirmed exact position supplies map point without geocoding',async()=>{
 const model=await import(data((await source('web/job-map-model.js')).replace('./nearby.js?v=workspace-roles-v1',nearby).replace('./map-links.js?v=workspace-roles-v1',maps)));
 assert.deepEqual(model.jobMapLocation(job).position,{latitude:50,longitude:14});
 assert.equal(model.jobMapPoints(job)[0].confirmed,true);
 assert.equal(model.jobMapLocation({...job,customerAddressId:'missing'}),null);
});
