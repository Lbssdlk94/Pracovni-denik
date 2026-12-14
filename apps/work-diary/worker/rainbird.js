import {workspaceDisciplineSql,workspaceJobScope} from './workspace-policy.js';
const rbManagerRoles=['owner','administrator','admin'];
export async function handleRainBird(request,env,m,{body,json,fail,features}){
 const url=new URL(request.url),path=url.pathname,method=request.method;
 const db=env.DB, stmt=(sql,...args)=>db.prepare(sql).bind(...args),one=(sql,...args)=>stmt(sql,...args).first();
 const many=async(sql,...args)=>(await stmt(sql,...args).all()).results;
 const manager=rbManagerRoles.includes(m.role), actor=m.user_id;
 const no=()=>fail(404,'Závlahový systém není dostupný.');
 if(features.jobs===false||features.customers===false||env.WORKSPACE_ORGANIZATION_DISCIPLINE==='garden'||m._workspace&&(!m._workspace.disciplines.includes('irrigation')||m._workspace.selectedDiscipline==='garden'))return no();
 const valid=x=>typeof x==='string'&&/^[-\w]{1,100}$/.test(x);
 const customerGate=m._workspace?" AND EXISTS (SELECT 1 FROM customer_disciplines cd WHERE cd.customer_id=c.id AND cd.discipline='irrigation')":"";
 const customer=async id=>valid(id)?one('SELECT c.id,c.name FROM customers c WHERE c.id=? AND c.deleted=0'+customerGate,id):null;
 const unitGate="EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=? AND "+workspaceDisciplineSql('u.discipline','actor','customers')+")";
 const jobById=async id=>valid(id)?one("SELECT j.id,j.customer_id FROM jobs j WHERE j.id=? AND j.deleted=0 AND "+(m._workspace?"j.discipline='irrigation'":"COALESCE(j.discipline,'irrigation')='irrigation'")+" AND "+workspaceJobScope(),id,actor):null;
 const managerGate="EXISTS(SELECT 1 FROM members rb_actor WHERE rb_actor.user_id=? AND rb_actor.role IN ('owner','administrator','admin'))"+(m._workspace?" AND EXISTS(SELECT 1 FROM workspaces rb_ws WHERE rb_ws.id="+ "?" +" AND rb_ws.state='active' AND rb_ws.authorization_revision=?)":"");
 const managerArgs=m._workspace?[actor,m._workspace.workspaceId,m._workspace.authorizationVersion]:[actor];
 const unitById=(id)=>one("SELECT u.* FROM irrigation_units u WHERE u.id=? AND "+unitGate+" AND (u.customer_id IS NULL OR EXISTS (SELECT 1 FROM customers c WHERE c.id=u.customer_id AND c.deleted=0"+customerGate+"))",id,actor);
 const safeView=(r,{full=true}={})=>({id:r.id,name:r.name,model:r.model,address:r.address,latitude:r.latitude,longitude:r.longitude,sections:JSON.parse(r.sections),...(full?{customerId:r.customer_id,serial:r.serial,externalId:r.external_id,wifi:r.wifi,installed:r.installed,notes:r.notes,version:r.version}:{} )});
 if(path==='/api/irrigation-units/job'&&method==='GET'){
  const job=await jobById(url.searchParams.get('jobId'));if(!job)return no();
  const rows=await many("SELECT u.* FROM irrigation_units u JOIN irrigation_unit_jobs link ON link.unit_id=u.id WHERE link.job_id=? AND u.customer_id=? AND "+unitGate+" ORDER BY u.name",job.id,job.customer_id,actor);
  const available=manager&&job.customer_id&&await customer(job.customer_id)?await many("SELECT u.id,u.name FROM irrigation_units u WHERE u.customer_id=? AND "+unitGate+" ORDER BY u.name LIMIT 500",job.customer_id,actor):[];
  return json({units:rows.map(r=>safeView(r,{full:manager})),available,canEdit:manager});
 }
 if(!manager)return no();
 if(path==='/api/irrigation-units'&&method==='GET'){
  const customerId=url.searchParams.get('customerId');if(customerId&&!await customer(customerId))return no();
  const q=(url.searchParams.get('q')||'').trim().slice(0,100).toLowerCase();
  const offsetText=url.searchParams.get('offset')||'0';const offset=/^\d{1,7}$/.test(offsetText)?Number(offsetText):0;
  let filter="WHERE "+unitGate+" AND (u.customer_id IS NULL OR (c.id IS NOT NULL AND c.deleted=0"+customerGate+"))";
  const args=[actor];if(customerId){filter+=" AND u.customer_id=?";args.push(customerId);}
  if(url.searchParams.get('unassigned')==='1')filter+=" AND u.customer_id IS NULL";
  if(q){filter+=" AND instr(lower(u.name||' '||u.model||' '||u.address||' '||COALESCE(c.name,'')),?)>0";args.push(q);}
  const rows=await many("SELECT u.*,c.name customer_name FROM irrigation_units u LEFT JOIN customers c ON c.id=u.customer_id "+filter+" ORDER BY u.name,u.id LIMIT 101 OFFSET ?",...args,offset);
  return json({units:rows.slice(0,100).map(r=>({...safeView(r),customerName:r.customer_name})),next:rows.length>100?offset+100:null,canEdit:true});
 }
 if(path==='/api/irrigation-units/job'&&method==='POST'){
  const b=await body(request,3000);if(!valid(b?.unitId))return no();
  const job=await jobById(b.jobId), unit=await unitById(b.unitId);
  if(!job||!unit||!job.customer_id||job.customer_id!==unit.customer_id||!await customer(job.customer_id))return no();
  const gate="SELECT u.id,j.id,?,? FROM irrigation_units u JOIN jobs j ON j.customer_id=u.customer_id JOIN customers c ON c.id=u.customer_id AND c.deleted=0 WHERE u.id=? AND j.id=? AND j.deleted=0 AND "+(m._workspace?"j.discipline='irrigation'":"COALESCE(j.discipline,'irrigation')='irrigation'")+customerGate+" AND "+unitGate+" AND "+managerGate;
  await stmt("INSERT OR IGNORE INTO irrigation_unit_jobs(unit_id,job_id,linked_at,linked_by) "+gate,Date.now(),actor,unit.id,job.id,actor,...managerArgs).run();
  if(!await one("SELECT 1 FROM irrigation_unit_jobs WHERE unit_id=? AND job_id=?",unit.id,job.id))return no();
  return json({ok:true});
 }
 if(path==='/api/irrigation-units/job'&&method==='DELETE'){
  const b=await body(request,3000);if(!valid(b?.unitId))return no();
  const job=await jobById(b.jobId),unit=await unitById(b.unitId);
  if(!job||!unit||job.customer_id!==unit.customer_id||!await customer(job.customer_id))return no();
  const result=await stmt("DELETE FROM irrigation_unit_jobs WHERE unit_id=? AND job_id=? AND "+managerGate+" AND EXISTS(SELECT 1 FROM irrigation_units u JOIN jobs j ON j.customer_id=u.customer_id JOIN customers c ON c.id=u.customer_id AND c.deleted=0 WHERE u.id=irrigation_unit_jobs.unit_id AND j.id=irrigation_unit_jobs.job_id AND j.deleted=0 AND "+(m._workspace?"j.discipline='irrigation'":"COALESCE(j.discipline,'irrigation')='irrigation'")+customerGate+" AND "+unitGate+")",unit.id,job.id,...managerArgs,actor).run();
  if(!result.meta.changes)return no();
  return json({ok:true});
 }
 if(path==='/api/irrigation-units/history'&&method==='GET'){
  const id=url.searchParams.get('unitId');if(!valid(id)||!await unitById(id))return no();
  const source=" FROM irrigation_unit_jobs l JOIN irrigation_units u ON u.id=l.unit_id JOIN jobs j ON j.id=l.job_id AND j.customer_id=u.customer_id WHERE l.unit_id=? AND j.deleted=0 AND "+(m._workspace?"j.discipline='irrigation'":"COALESCE(j.discipline,'irrigation')='irrigation'")+" AND "+workspaceJobScope();
  const candidates=`WITH linked AS (
    SELECT j.id,j.title,j.job_type,j.status,j.due_date,j.service_approval${source}
  ), evidenced AS (
    SELECT lj.*,
     CASE WHEN lj.job_type='blowout' OR lj.title='Zazimování' COLLATE NOCASE THEN 'winter'
          WHEN lj.job_type IN ('spring_start','spring-start') OR lj.title='Jarní spuštění' COLLATE NOCASE THEN 'spring'
          WHEN lj.job_type='service' THEN 'service' ELSE NULL END milestone,
     CASE WHEN lj.status='done' AND lj.service_approval='confirmed' THEN (
      SELECT MAX(day) FROM (
       SELECT json_extract(s.value,'$.date') day FROM settings s
       WHERE s.key >= 'job-closeout:'||lj.id||':' AND s.key < 'job-closeout:'||lj.id||':~'
        AND json_extract(s.value,'$.state')='approved' AND json_extract(s.value,'$.outcome')='finished'
       UNION ALL
       SELECT sr.date day FROM service_reports sr WHERE sr.job_id=lj.id AND sr.document_state='ready' AND sr.customer_signature<>''
      ) WHERE day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(day)=day AND day<=date('now','+1 day')
     ) END AS observed_date,
     CASE WHEN lj.status='done' AND lj.service_approval='confirmed' THEN
      EXISTS(SELECT 1 FROM settings s WHERE s.key >= 'job-form:'||lj.id||':' AND s.key < 'job-form:'||lj.id||':~' AND json_extract(s.value,'$.jobId')=lj.id
       AND json_extract(s.value,'$.reviewState') IN ('approved','sent','archived')) ELSE 0 END AS has_protocols
    FROM linked lj
  )`;
  const args=[id,actor];
  const rows=await many(candidates+" SELECT id,title,job_type,status,due_date,observed_date,has_protocols FROM evidenced ORDER BY COALESCE(observed_date,due_date) DESC,id DESC LIMIT 100",...args);
  const recent=await one(candidates+" SELECT MAX(CASE WHEN milestone='service' THEN observed_date END) lastService, MAX(CASE WHEN milestone='winter' THEN observed_date END) lastWinter, MAX(CASE WHEN milestone='spring' THEN observed_date END) lastSpring FROM evidenced",...args);
  return json({jobs:rows,milestones:recent});
 }
 if(path==='/api/irrigation-units'&&method==='POST'){
  const b=await body(request,20000);
  if(!b||Array.isArray(b)||Object.keys(b).some(k=>!['id','version','name','model','serial','externalId','wifi','address','latitude','longitude','sections','installed','notes','customerId'].includes(k)))fail(400,'Neplatný záznam.');
  const field=(k,len)=>{const v=b[k]??'';if(typeof v!=='string'||v.length>len)fail(400,'Zkontrolujte zadané údaje.');return v.trim();};
  const name=field('name',120),model=field('model',120),serial=field('serial',120),external=field('externalId',120),wifi=field('wifi',120),address=field('address',300),installed=field('installed',10),notes=field('notes',2000);
  const latitude=b.latitude??null, longitude=b.longitude??null;
  if(!name||installed&&!/^\d{4}-\d{2}-\d{2}$/.test(installed)||((latitude===null)!==(longitude===null))||latitude!==null&&(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180)||!Array.isArray(b.sections)||b.sections.length>100||b.sections.some(s=>typeof s!=='string'||!s.trim()||s.length>100))fail(400,'Zkontrolujte zadané údaje.');
  const owner=b.customerId??null;if(owner&&!await customer(owner))return no();
  const sections=JSON.stringify(b.sections.map(s=>s.trim())), stamp=Date.now();
  const id=b.id??crypto.randomUUID();if(!valid(id))return no();
  const ownerGate="(? IS NULL OR EXISTS(SELECT 1 FROM customers c WHERE c.id=? AND c.deleted=0"+customerGate+"))";
  if(b.id){
   const old=await unitById(id);if(!old)return no();
   if(!Number.isSafeInteger(b.version)||b.version!==old.version)fail(409,'Záznam byl změněn. Obnovte seznam.');
   const result=await stmt("UPDATE irrigation_units SET name=?,model=?,serial=?,external_id=?,wifi=?,address=?,latitude=?,longitude=?,sections=?,installed=?,notes=?,customer_id=?,updated_at=?,updated_by=?,version=version+1 WHERE id=? AND version=? AND "+managerGate+" AND "+ownerGate+" AND (customer_id IS NULL OR EXISTS(SELECT 1 FROM customers c WHERE c.id=irrigation_units.customer_id AND c.deleted=0"+customerGate+")) AND EXISTS(SELECT 1 FROM irrigation_units u WHERE u.id=irrigation_units.id AND "+unitGate+") AND (customer_id IS ? OR NOT EXISTS(SELECT 1 FROM irrigation_unit_jobs WHERE unit_id=irrigation_units.id)) AND NOT EXISTS(SELECT 1 FROM irrigation_units x WHERE x.id<>? AND ((?<>'' AND x.external_id=? COLLATE NOCASE) OR (?<>'' AND x.serial=? COLLATE NOCASE)))",name,model,serial,external,wifi,address,latitude,longitude,sections,installed,notes,owner,stamp,actor,id,b.version,...managerArgs,owner,owner,actor,owner,id,external,external,serial,serial).run();
   if(!result.meta.changes)fail(409,'Záznam nelze uložit: zkontrolujte duplicitu, přiřazení a verzi.');
  }else{
   const result=await stmt("INSERT OR IGNORE INTO irrigation_units(id,customer_id,name,model,serial,external_id,wifi,address,latitude,longitude,sections,installed,notes,updated_at,updated_by) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE "+managerGate+" AND "+ownerGate,id,owner,name,model,serial,external,wifi,address,latitude,longitude,sections,installed,notes,stamp,actor,...managerArgs,owner,owner).run();
   if(!result.meta.changes)fail(409,'Záznam nelze uložit: zkontrolujte duplicitu, přiřazení a verzi.');
  }
  return json({unit:safeView(await unitById(id))});
 }
 return no();
}
