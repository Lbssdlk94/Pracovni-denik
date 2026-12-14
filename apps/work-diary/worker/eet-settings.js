import {officeManager,officeAll,officeOne,officeDiscipline} from './team-office.js';
import {eetProfile,eetProfileInfo} from './eet-service.js';

const eetRegisterRoles="('owner','administrator','admin','worker')";
async function eetAssignable(env,m,discipline){
 const filter=m._workspace?" AND (role<>'worker' OR EXISTS(SELECT 1 FROM member_disciplines md WHERE md.user_id=members.user_id AND md.discipline=?))":"";
 return officeAll(env,'SELECT user_id id,name FROM members WHERE role IN '+eetRegisterRoles+filter+' ORDER BY name,user_id',...(m._workspace?[discipline]:[]));
}
async function eetDiagnosticProbe(){
 const start=Date.now();
 try{
  // Restrict all diagnostics to a fixed non-production origin. No secret,
  // authentication header, user data or fiscal message can enter this request.
  const r=await fetch('https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4?wsdl',{
   method:'HEAD',redirect:'error',signal:AbortSignal.timeout(6000)
  });
  return {reachable:true,status:r.status,elapsed:Date.now()-start};
 }catch{return {reachable:false};}
}
export async function handleEetSettings(request,env,m,h){
 const {fail,json}=h;
 const denied=()=>fail(403,'Platby nejsou v této roli dostupné.');
 if(!officeManager(m)||request.headers.has('x-work-diary-preview-role'))denied();
 const disciplines=['irrigation','garden'].filter(d=>!m._workspace||
  (m._workspace.disciplines?.includes(d)&&['all',d,null,undefined].includes(m._workspace.selectedDiscipline)));
 const ensureRole=async()=>{
  if((await officeOne(env,'SELECT role FROM members WHERE user_id=?',m.user_id))?.role!==m.role)denied();
 };
 await ensureRole();
 if(request.method==='GET'){
  const profiles=[];
  for(const discipline of disciplines){
   await officeDiscipline(env,m,{discipline},fail);
   const config=eetProfile(env,discipline),info=await eetProfileInfo(env,discipline);
   const row=await officeOne(env,'SELECT version,assignments,updated FROM eet_register_plans WHERE discipline=?',discipline);
   const members=await eetAssignable(env,m,discipline);
   const saved=new Map(JSON.parse(row?.assignments||'[]').map(a=>[a.member,a.register]));
   profiles.push({...info,from:config?.from||null,auto:!!info.enabled&&config?.auto===true,
    version:row?.version||0,updated:row?.updated||null,members:members.map(user=>({...user,register:saved.get(user.id)||''}))});
  }
  await ensureRole();
  return json({profiles});
 }
 if(request.method!=='POST')fail(405,'Nepodporovaná operace platby.');
 const data=await h.body(request,64000);
 if(!data||!disciplines.includes(data.discipline))denied();
 const discipline=await officeDiscipline(env,m,data,fail);
 if(data.action==='probe')return json(await eetDiagnosticProbe());
 const invalid=()=>fail(400,'Zkontrolujte přiřazení pokladen.');
 if(data.action!=='assign'||data.confirm!==true||!Array.isArray(data.assignments)||!Number.isSafeInteger(data.version)||data.version<0)invalid();
 const users=new Set((await eetAssignable(env,m,discipline)).map(x=>x.id));
 const assignments=data.assignments.map(a=>{
  if(!a||!users.delete(a.member)||typeof a.register!=='string'||!/^[A-Za-z0-9_-]{1,20}$/.test(a.register))invalid();
  return {member:a.member,register:a.register};
 });
 const guard="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role=?) AND NOT EXISTS(SELECT 1 FROM workspaces WHERE state<>'active')";
 const result=await env.DB.prepare(`INSERT INTO eet_register_plans(discipline,version,assignments,actor,updated)
  SELECT ?,1,?,?,? WHERE ${guard} AND (?=0 OR EXISTS(SELECT 1 FROM eet_register_plans WHERE discipline=? AND version=?))
  ON CONFLICT(discipline) DO UPDATE SET version=version+1,assignments=excluded.assignments,actor=excluded.actor,updated=excluded.updated
  WHERE eet_register_plans.version=?`).bind(discipline,JSON.stringify(assignments),m.user_id,Date.now(),m.user_id,m.role,data.version,discipline,data.version,data.version).run();
 if(result.meta.changes!==1)fail(409,'Záznam se změnil. Obnovte přehled.');
 return json({ok:true});
}
