import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';

test('Cloudflare exchanges OAuth tokens and reads contacts without following redirects',async()=>{
 const bundle=await build({stdin:{contents:`import {gcOAuth,gcPeople} from './worker/google-contacts-core.js';
 export default {async fetch(request){try{const result=new URL(request.url).pathname==='/people'?await gcPeople({},'synthetic-token','people/me/connections?personFields=metadata&pageSize=1'):await gcOAuth({},{client_id:'isolated.apps.googleusercontent.com',client_secret:'synthetic-secret',code:'synthetic-code',grant_type:'authorization_code'});return Response.json(result);}catch(error){return Response.json({error:error.googleOAuthCode||error.googleStatus||'runtime_failure'},{status:502});}}};`,resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',write:false});
 let redirect=false;const calls=[];
 const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-08-06',outboundService:async request=>{
  calls.push(request.url);
  if(redirect)return Response.json({error:'invalid_grant'},{status:302,headers:{location:'https://must-not-follow.invalid/'}});
  if(request.url==='https://oauth2.googleapis.com/token'){assert.equal(request.method,'POST');assert.equal(new URLSearchParams(await request.text()).get('code'),'synthetic-code');return Response.json({access_token:'synthetic-token',expires_in:3600});}
  assert.equal(request.url,'https://people.googleapis.com/v1/people/me/connections?personFields=metadata&pageSize=1');assert.equal(request.headers.get('authorization'),'Bearer synthetic-token');return Response.json({connections:[]});
 }});
 try{
  let response=await mf.dispatchFetch('https://isolated.invalid/token');assert.equal(response.status,200);assert.equal((await response.json()).expires_in,3600);
  response=await mf.dispatchFetch('https://isolated.invalid/people');assert.equal(response.status,200);assert.deepEqual((await response.json()).connections,[]);
  redirect=true;response=await mf.dispatchFetch('https://isolated.invalid/token');assert.equal(response.status,502);assert.equal((await response.json()).error,'invalid_grant');assert.equal(calls.length,3);assert.ok(calls.every(url=>!url.includes('must-not-follow')));
 }finally{await mf.dispose();}
});
