import test from 'node:test';
import assert from 'node:assert/strict';
import {handleJobs} from '../worker/jobs.js';
function fixture({role='owner',allowed=true}={}){
 const objects=new Map(),reads=[];
 const env={DB:{},BUCKET:{async put(key,bytes,options){objects.set(key,{size:bytes.length,body:bytes,...options});},async get(key){return objects.get(key);},async delete(key){objects.delete(key);},async list({prefix}){return {objects:[...objects].filter(([key])=>key.startsWith(prefix)).map(([key,v])=>({key,...v})),truncated:false};}}};
 const h={one:async(db,sql,...args)=>{reads.push({sql,args});if(sql.includes('FROM jobs'))return allowed?{id:'job1'}:null;return {role};},json:data=>Response.json(data),fail:(status,message)=>{throw Object.assign(Error(message),{status});},cleanText:(v,n)=>v.slice(0,n),boundedBytes:async(req,n)=>{const bytes=new Uint8Array(await req.arrayBuffer());if(bytes.length>n)h.fail(413,'limit');return bytes;}};
 const run=(suffix='',options={})=>handleJobs(new Request('https://test/api/jobs/job1/attachments'+suffix,options),env,{user_id:'user1',role},h);
 return {run,objects,reads};
}
test('assignment PDF survives upload, listing and authenticated download',async()=>{const f=fixture();await f.run('/file1',{method:'PUT',headers:{'content-type':'application/pdf','x-file-name':encodeURIComponent('Výkres.pdf')},body:'%PDF-test'});const list=await (await f.run()).json();assert.equal(list.files[0].name,'Výkres.pdf');const response=await f.run('/file1');assert.equal(await response.text(),'%PDF-test');assert.equal(response.headers.get('cache-control'),'private, no-store');assert.match(response.headers.get('content-disposition'),/^attachment;/);assert.ok(f.reads.filter(r=>r.sql.includes('FROM jobs')).every(r=>r.args[0]==='job1'&&r.args[1]==='user1'));});
test('assigned technician reads but cannot upload',async()=>{const f=fixture({role:'worker'});assert.deepEqual(await(await f.run()).json(),{files:[]});await assert.rejects(f.run('/file1',{method:'PUT',body:'data'}),{status:403});assert.equal(f.objects.size,0);});
test('unavailable job rejects listing, upload and download',async()=>{const f=fixture({allowed:false});for(const [suffix,options]of [['',{}],['/file1',{}],['/file1',{method:'PUT',body:'data'}]])await assert.rejects(f.run(suffix,options),{status:404});assert.equal(f.objects.size,0);});
test('oversize and empty uploads never reach storage',async()=>{const f=fixture();await assert.rejects(f.run('/empty',{method:'PUT',body:''}),{status:400});await assert.rejects(f.run('/huge',{method:'PUT',body:new Uint8Array(20*1024*1024+1)}),{status:413});assert.equal(f.objects.size,0);});
