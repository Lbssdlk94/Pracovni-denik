import test from 'node:test';import assert from 'node:assert/strict';
import {environment,people,request} from './fixtures.mjs';import {api} from '../worker/api.js';import {gpsPresentVehicles} from '../worker/gps-dozor.js';
const ctx={waitUntil:p=>p.catch(()=>{})};
test('Car names, colors and fleet links have manager-only CAS and no cross-installation data',async()=>{
 const env=environment(),other=environment(),call=async(path,who=people.owner,method='GET',b)=>{const r=await api(request(path,who,method,b),env,ctx);return {status:r.status,...await r.json()};};try{
 await call('/api/me');await call('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});await call('/api/me',people.worker);
 assert.equal((await call('/api/vehicles/gps-settings/CAR',people.worker)).status,403);
 assert.equal((await call('/api/vehicles/gps-settings/CAR',people.owner,'PUT',{name:'Dodávka',color:'red',version:0})).status,400);
 let r=await call('/api/vehicles/gps-settings/CAR',people.owner,'PUT',{name:'Dodávka týmu',color:'#cf3434',version:0});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.version,1);
 assert.equal((await call('/api/vehicles/gps-settings/CAR',people.owner,'PUT',{name:'Lost update',color:'#223344',version:0})).status,409);
 assert.equal((await call('/api/vehicles/gps-settings/CAR',people.owner,'PUT',{name:'Car',color:'#223344',vehicleId:'missing',version:1})).status,400);
 const data={configured:true,vehicles:[{id:'CAR',name:'Provider',position:{latitude:50,longitude:14},positionAt:Date.now(),speed:0}]};
 let present=await gpsPresentVehicles(env,data,{});assert.equal(present.vehicles[0].name,'Dodávka týmu');assert.equal(present.vehicles[0].color,'#cf3434');assert.equal(present.vehicles[0].motion,'stopped');assert.equal((await gpsPresentVehicles(other,data,{})).vehicles[0].name,'Provider');
 present=await gpsPresentVehicles(env,{...data,vehicles:[{...data.vehicles[0],positionAt:Date.now()-11*60000,speed:30}]},{});assert.equal(present.vehicles[0].motion,'unknown');assert.equal(present.vehicles[0].stale,true);
 // No coordinate leaves the app to obtain a missing address.
 const original=globalThis.fetch;globalThis.fetch=()=>{throw Error('No external lookup permitted');};try{await gpsPresentVehicles(env,data,{});}finally{globalThis.fetch=original;}
 }finally{env.sqlite.close();other.sqlite.close();}
});
