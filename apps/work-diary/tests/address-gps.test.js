import test from 'node:test';import assert from 'node:assert/strict';
import {fillCustomerAddressPositions} from '../worker/address-geocoding.js';
import {handleGpsDozor,gpsDozorVehicle} from '../worker/gps-dozor.js';
const h={checkGeocodeRate:async()=>{},boundedBytes:async r=>new Uint8Array(await r.arrayBuffer()),features:{location:true},fail:(s,msg)=>{const e=Error(msg);e.status=s;throw e;},json:v=>Response.json(v)};
const point=(lat=50)=>({geometry:{type:'Point',coordinates:[14,lat]},properties:{street:'Test',housenumber:'1',city:'Praha'}});
test('Automatic address GPS is saved, refreshed on address changes, and never overwrites manual GPS',async()=>{const original=fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({features:[point()]});};try{
 const [a]=await fillCustomerAddressPositions([{id:'a',address:'Test 1',city:'Praha'}],[],{},h);assert.equal(a.positionSource,'address');assert.deepEqual(a.position,{latitude:50,longitude:14});
 const [same]=await fillCustomerAddressPositions([a],[a],{},h);assert.deepEqual(same,a);assert.equal(calls,1);
 const [changed]=await fillCustomerAddressPositions([{...a,address:'Test 2'}],[a],{},h);assert.notEqual(changed.positionAddress,a.positionAddress);assert.equal(calls,2);
 const [manual]=await fillCustomerAddressPositions([{...a,position:{latitude:49,longitude:15},positionSource:'manual',address:'Elsewhere'}],[a],{},h);assert.deepEqual(manual.position,{latitude:49,longitude:15});assert.equal(calls,2);

 }finally{globalThis.fetch=original;}});
test('GPS provider is isolated to its installation, manager only, cached and sanitised',async()=>{
 const env={DB:{prepare:()=>({all:async()=>({results:[]})})},INSTALLATION_ID:'gps-test',GPS_DOZOR_INSTALLATION_ID:'gps-test',GPS_DOZOR_USER:'test',GPS_DOZOR_PASSWORD:'private'},req=new Request('https://app.test/api/vehicles/gps'),original=fetch;let calls=0;
 globalThis.fetch=async (url,options)=>{assert.equal(options.redirect,'manual');calls++;return Response.json(String(url).endsWith('/groups')?[{Code:'TEST'}]:[{Code:'car',Name:'Auto',SPZ:'TEST',LastPosition:{Latitude:'50',Longitude:'14'},LastPositionTimestamp:new Date().toISOString(),Speed:30,Address:'Test 1, Praha',Secret:'never'}]);};try{
 await assert.rejects(()=>handleGpsDozor(req,env,{role:'worker'},h,{}),{status:403});assert.equal(calls,0);
 const mismatch=await(await handleGpsDozor(req,{...env,INSTALLATION_ID:'other'},{role:'owner'},h,{})).json();assert.equal(mismatch.configured,false);assert.equal(calls,0);
 const result=await(await handleGpsDozor(req,env,{role:'owner'},h,{})).json();assert.equal(result.vehicles.length,1);assert.equal(result.vehicles[0].speed,30);assert.doesNotMatch(JSON.stringify(result),/Secret|private/);assert.equal(result.vehicles[0].motion,'moving');assert.equal(result.vehicles[0].address,'Test 1, Praha');assert.equal(calls,2);
 await handleGpsDozor(req,env,{role:'owner'},h,{});assert.equal(calls,2);
 assert.equal(gpsDozorVehicle({LastPosition:{Latitude:999,Longitude:14},LastPositionTimestamp:new Date().toISOString()}),null);
 }finally{globalThis.fetch=original;}
});
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';
test('Customer API persists automatic GPS and replays creation without another geocode',async()=>{
 const env=environment(),original=fetch,ctx={waitUntil:p=>p.catch(()=>{})},call=(path,method='GET',b)=>api(request(path,people.owner,method,b),env,ctx);let count=0;
 globalThis.fetch=async()=>{count++;return Response.json({features:[point()]});};try{await call('/api/me');const value={version:0,name:'GPS test',phones:[],addresses:[{id:'home',label:'',address:'API Test 1',city:'Praha'}]};let r=await call('/api/customers/gps-customer','PUT',value);assert.equal(r.status,200);const customer=(await r.json()).customer;assert.equal(customer.addresses[0].positionSource,'address');assert.equal(count,1);r=await call('/api/customers/gps-customer','PUT',value);assert.equal(r.status,200);assert.equal((await r.json()).replayed,true);assert.equal(count,1);
 }finally{globalThis.fetch=original;env.sqlite.close();}
});

test('Contact remains saveable during a geocoder outage',async()=>{const original=fetch;globalThis.fetch=async()=>{throw Error('offline');};try{const [a]=await fillCustomerAddressPositions([{id:'offline',address:'Uncached 999'}],[],{},h);assert.equal(a.position,undefined);}finally{globalThis.fetch=original;}});
