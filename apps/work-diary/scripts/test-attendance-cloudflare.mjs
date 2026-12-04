import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {Miniflare} from 'miniflare';
import {environment,request,people} from '../tests/fixtures.mjs';import {attendanceInstant} from '../web/attendance-model.js';
const source=await readFile('dist/server/index.js','utf8'),{default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("isolated")}}',compatibilityDate:'2026-08-06',d1Databases:{DB:'attendance-release-test'}}),env=environment(),tasks=[],ctx={waitUntil:p=>tasks.push(p.catch(()=>{}))};
const realNow=Date.now;let now=attendanceInstant('2026-12-04T08:00');Date.now=()=>now;
try{
 env.DB=await mf.getD1Database('DB');env.INSTALLATION_ID=JSON.parse(source.match(/const EXPECTED_INSTALLATION_ID=([^;]+);/)[1]);env.COMPANY_NAME='Isolated attendance test';
 for(const name of ['0001_initial','0002_dispatch','0003_dispatch_reads','0004_job_map_completion','0005_dispatch_acknowledgements','0006_dispatch_scheduled','0007_attendance_controls'])for(const sql of (await readFile('cloudflare-migrations/'+name+'.sql','utf8')).split('--> statement-breakpoint'))if(sql.trim())await env.DB.prepare(sql).run();
 const call=async(path,person=people.owner,method='GET',value)=>{ctx.access={getIdentity:async()=>({id:person.id,email:person.email,name:person.email})};const response=await worker.fetch(request(path,person,method,value),env,ctx);assert.equal(response.status,200,await response.clone().text());return response.json();};
 await call('/api/me');await call('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});await call('/api/me',people.worker);
 let result=await call('/api/attendance/punch',people.worker,'POST',{kind:'arrival',mutationId:'gps-test',gpsStatus:'denied'});assert.equal(result.shift.reviewState,'pending');
 now=attendanceInstant('2026-12-04T16:00');result=await call('/api/attendance/punch',people.worker,'POST',{kind:'departure',mutationId:'end',shiftId:'gps-test',version:1,gpsStatus:'unavailable'});
 assert.equal((await call('/api/attendance?month=2026-12',people.worker)).summary[0].durationMs,0);
 await call('/api/attendance/shifts/gps-test/review',people.owner,'POST',{version:result.shift.version,decision:'approve',note:'Checked in isolated D1'});assert.equal((await call('/api/attendance?month=2026-12',people.worker)).summary[0].durationMs,8*3600000);
 await call('/api/attendance/punch',people.worker,'POST',{kind:'arrival',mutationId:'forgotten',gpsStatus:'unavailable'});now=attendanceInstant('2026-12-05T00:01');
 result=await call('/api/attendance?month=2026-12',people.worker);assert.equal(result.activeShift,null);const missing=result.pendingShiftReviews.find(s=>s.id==='forgotten');assert.equal(missing.endAt,null);assert.ok(missing.suspendedAt);assert.ok(missing.reviewReasons.includes('missing_departure'));
 await call('/api/vehicles/gps-settings/CAR',people.owner,'PUT',{name:'Isolated vehicle',color:'#cc3344',version:0});assert.equal((await call('/api/vehicles/gps-settings/CAR')).settings.color,'#cc3344');
 const lead={id:'lead-id',email:'lead@example.com'};await call('/api/invitations',people.owner,'POST',{email:lead.email,role:'administrator'});assert.equal((await call('/api/me',lead)).roleNames.administrator,'Vedoucí provozu');
 await Promise.all(tasks);console.log('PASS: existing/fresh Cloudflare migration sequence on real D1 SQLite, compiled Access identity, GPS attendance approval, midnight missing departure, car preferences and operations lead.');
}finally{Date.now=realNow;env.sqlite.close();await mf.dispose();}
