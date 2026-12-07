import {workspaceJobScope} from './workspace-policy.js';
const LANGUAGE_MODEL='@cf/meta/m2m100-1.2b';
export const normalizeLanguage=value=>value==='ro-MD'?'ro-MD':'cs';
export async function readLanguage(env,userId){const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind('language:'+userId).first();try{return normalizeLanguage(JSON.parse(row?.value||'null')?.language);}catch{return 'cs';}}
export function translationChunks(text,max=400){
 const result=[];for(const line of text.split('\n')){let rest=line;while(rest.length>max){let cut=rest.lastIndexOf(' ',max);if(cut<max/2)cut=max;result.push(rest.slice(0,cut));rest=rest.slice(cut).trimStart();}result.push(rest);}return result;
}
export async function handleLanguage(request,env,m,{json,fail,body,features}){
 const path=new URL(request.url).pathname;
 if(path==='/api/preferences/language'){
  if(request.method==='GET')return json({language:await readLanguage(env,m.user_id)});
  if(request.method!=='PUT')fail(405,'Nepodporovaná akce.');
  const b=await body(request,100);if(!['cs','ro-MD'].includes(b.language)||Object.keys(b).some(k=>k!=='language'))fail(400,'Vyberte češtinu nebo rumunštinu.');
  await env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1').bind('language:'+m.user_id,JSON.stringify({language:b.language})).run();return json({language:b.language});
 }
 if(request.method!=='GET')fail(405,'Nepodporovaná akce.');if(!features.jobs)fail(403,'Zakázky jsou vypnuté.');
 const id=path.split('/')[3],job=await env.DB.prepare(`SELECT j.id,j.description,j.version FROM jobs j WHERE j.id=? AND j.deleted=0 AND ${workspaceJobScope()}`).bind(id,m.user_id).first();
 if(!job)fail(404,'Zakázka není dostupná.');
 const source=job.description||'';if(source.length>8000)fail(400,'Zadání je pro automatický překlad příliš dlouhé.');const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source))),v=>v.toString(16).padStart(2,'0')).join('');
 const key='job-translation:ro-MD:'+id,cached=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
 try{const value=JSON.parse(cached?.value||'null');if(value?.sourceHash===digest)return json({...value,jobId:id,jobVersion:job.version});}catch{}
 if(!source.trim())return json({jobId:id,jobVersion:job.version,language:'ro-MD',sourceHash:digest,original:source,text:'',machineTranslated:true});
 if(!env.AI?.run)fail(503,'Překlad zatím není dostupný. České zadání zůstává zobrazené.',{code:'translation_unavailable'});
 // Bound cost per account per day; cached text is free and does not consume quota.
 const quota='translation-quota:'+m.user_id+':'+new Date().toISOString().slice(0,10);
 const grant=await env.DB.prepare("INSERT INTO settings(key,value,version) VALUES(?,'1',1) ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(settings.value AS INTEGER)+1 AS TEXT),version=settings.version+1 WHERE CAST(settings.value AS INTEGER)<40 RETURNING key").bind(quota).first();if(!grant)fail(429,'Dnešní limit překladů byl vyčerpán. České zadání je stále dostupné.');
 const chunks=translationChunks(source),translated=[];
 try{for(let index=0;index<chunks.length;index+=3){const rows=await Promise.all(chunks.slice(index,index+3).map(async chunk=>{if(!chunk.trim())return '';const value=await env.AI.run(LANGUAGE_MODEL,{text:chunk,source_lang:'cs',target_lang:'ro'});if(typeof value?.translated_text!=='string'||!value.translated_text.trim())throw Error('Empty translation');return value.translated_text.trim();}));translated.push(...rows);}}
 catch{fail(503,'Překlad se nepodařil. Zkuste to znovu; české zadání zůstává dostupné.',{code:'translation_unavailable'});}
 const value={language:'ro-MD',sourceHash:digest,original:source,text:translated.join('\n'),machineTranslated:true,translatedAt:Date.now()};
 await env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1').bind(key,JSON.stringify(value)).run();return json({...value,jobId:id,jobVersion:job.version});
}
