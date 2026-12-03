import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare';
import {DEFAULT_FEATURES} from '../web/features.js';
const mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-08-06',d1Databases:{DB:'dispatch-qa-db'},r2Buckets:['BUCKET'],bindings:{TEAM_OWNER_EMAIL:'owner@example.com'}});
const call=(path,user='owner',method='GET',value)=>mf.dispatchFetch('https://dispatch.test'+path,{method,headers:{'oai-authenticated-user-id':user+'-id','oai-authenticated-user-email':user+'@example.com','x-zavlahy-request':'1','content-type':'application/json'},...(value===undefined?{}:{body:JSON.stringify(value)})});
const good=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
const base='/api/dispatch/conversations', messages=base+'/team/messages';
try{
 const db=await mf.getD1Database('DB');
 for(const e of JSON.parse(readFileSync('drizzle/meta/_journal.json')).entries)for(const sql of readFileSync('drizzle/'+e.tag+'.sql','utf8').split('--> statement-breakpoint'))if(sql.trim())await db.prepare(sql).run();
 await good(await call('/api/me'));
 for(const [user,role] of [['worker','worker'],['reader','reader'],['other','worker']]){await good(await call('/api/invitations','owner','POST',{email:user+'@example.com',role}));await good(await call('/api/me',user));}
 const team={id:'team',title:'Test',memberIds:['worker-id','reader-id']};
 assert.equal((await call(base,'owner','POST',team)).status,403);
 await good(await call('/api/features','owner','PUT',{version:0,features:{...DEFAULT_FEATURES,dispatch:true}}));
 assert.equal((await call(base,'reader','POST',team)).status,403);
 await good(await call(base,'owner','POST',team));
 assert.equal((await good(await call(base,'other'))).conversations.length,0);
 assert.equal((await call(messages,'other')).status,404);
 assert.equal((await call(messages,'other','POST',{id:'forbidden',text:'no'})).status,404);
 assert.equal((await call(messages,'outsider')).status,403);
 for(const user of ['owner','worker','reader'])await good(await call(messages,user,'POST',{id:'message-'+user,text:'Test '+user}));
 const payload={id:'repeat',text:'retry'};
 await good(await call(messages,'reader','POST',payload));await good(await call(messages,'reader','POST',payload));
 assert.equal((await db.prepare("SELECT count(*) n FROM dispatch_messages WHERE id='repeat'").first()).n,1);
 assert.equal((await call(messages,'reader','POST',{...payload,text:'changed'})).status,409);
 assert.equal((await call(messages,'reader','POST',{id:'blank',text:'  '})).status,400);
 for(let i=0;i<50;i++)await good(await call(messages,'worker','POST',{id:'page-'+i,text:'page'}));
 const page=await good(await call(messages,'reader'));assert.equal(page.messages.length,50);assert.ok(page.nextCursor);
 const next=await good(await call(messages+'?cursor='+encodeURIComponent(page.nextCursor),'reader'));assert.equal(next.messages.length,4);assert.equal(new Set([...page.messages,...next.messages].map(x=>x.id)).size,54);
 await db.prepare("DELETE FROM dispatch_members WHERE conversation_id='team' AND user_id='reader-id'").run();
 assert.equal((await call(messages,'reader')).status,404);assert.equal((await call(messages,'reader','POST',{id:'revoked',text:'no'})).status,404);
 console.log('PASS: dispatch migration, authenticated roles, isolation, retry, pagination, revocation');
}finally{await mf.dispose();}
