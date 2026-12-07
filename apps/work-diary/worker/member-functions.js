import {normalizeMemberFunctions} from '../web/member-functions.js';
import {canEditTeamMember} from '../web/team-roles.js';
export async function readMemberFunctions(db,id){const r=await db.prepare('SELECT value,version FROM settings WHERE key=?').bind('member-functions:'+id).first();return {functions:r?JSON.parse(r.value).functions:[],version:r?.version||0};}
export async function handleMemberFunctions(request,env,m,id,{body,fail,json}){
 const target=await env.DB.prepare('SELECT * FROM members WHERE user_id=?').bind(id).first();if(!target)fail(404,'Kolega nebyl nalezen.');
 const manager=['owner','administrator','admin'].includes(m.role);if(id!==m.user_id&&!manager)fail(403,'Funkce kolegů spravuje vedoucí.');
 if(request.method==='GET')return json(await readMemberFunctions(env.DB,id));
 if(request.method!=='PUT')fail(405,'Nepodporovaná operace.');if(!manager||id!==m.user_id&&!canEditTeamMember(m,target))fail(403,'Funkce tohoto kolegy nemůžete měnit.');
 const b=await body(request,3000);if(Object.keys(b).some(k=>!['functions','version'].includes(k))||!Number.isSafeInteger(b.version)||b.version<0)fail(400,'Zkontrolujte verzi funkcí.');let functions;try{functions=normalizeMemberFunctions(b.functions);}catch(e){fail(400,e.message);}
 const old=await readMemberFunctions(env.DB,id);if(old.version!==b.version)fail(409,'Funkce mezitím změnil kolega. Otevřete je znovu.');const now=Date.now(),key='member-functions:'+id,value=JSON.stringify({functions,updatedBy:m.user_id,updatedAt:now}),gate='EXISTS(SELECT 1 FROM settings WHERE key=? AND version=? AND value=?)';
 const hierarchy="EXISTS(SELECT 1 FROM members a JOIN members t ON t.user_id=? WHERE a.user_id=? AND a.role=? AND t.role=?)";
 const result=await env.DB.batch([
 env.DB.prepare('INSERT INTO settings(key,value,version) SELECT ?,?,1 WHERE '+hierarchy+' ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1 WHERE settings.version=?').bind(key,value,id,m.user_id,m.role,target.role,b.version),
 env.DB.prepare('INSERT INTO settings(key,value,version) SELECT ?,?,1 WHERE '+gate).bind('member-functions-audit:'+crypto.randomUUID(),JSON.stringify({userId:id,before:old.functions,after:functions,actor:m.user_id,at:now}),key,b.version+1,value),
 env.DB.prepare('INSERT INTO vehicle_drivers(user_id,enabled,vehicle_id,version,updated_at,updated_by) SELECT ?,?,NULL,1,?,? WHERE '+gate+' ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled,vehicle_id=CASE WHEN excluded.enabled=1 THEN vehicle_drivers.vehicle_id ELSE NULL END,version=vehicle_drivers.version+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by').bind(id,+functions.includes('driver'),now,m.user_id,key,b.version+1,value)]);
 if(!result[0].meta.changes)fail(409,'Oprávnění nebo funkce se změnily. Obnovte tým.');return json(await readMemberFunctions(env.DB,id));
}
