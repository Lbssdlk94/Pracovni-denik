// Local companies share one installation and its licence. They are not fake remote installations.
export const COMPANY_LABELS={irrigation:'Dr. Závlaha',garden:'Dr. Garden'};
export const companyMaterialTables=['material_categories','material_items','material_item_revisions'];
export function companyMaterialDatabase(db,discipline){
 if(discipline!=='garden')return db;const rewrite=sql=>sql.replace(/'(?:(?:'')|[^'])*'|\b(?:material_categories|material_items|material_item_revisions)\b/g,(part,offset,source)=>{if(part.startsWith("'"))return part;const before=source.slice(0,offset),after=source.slice(offset+part.length);return /(?:FROM|JOIN|INTO|UPDATE|REFERENCES|TABLE)\s+[`"]?$/i.test(before)||/^\s*\./.test(after)&&!/[.]\s*$/.test(before)?'garden_'+part:part;});
 return {prepare:sql=>db.prepare(rewrite(sql)),batch:statements=>db.batch(statements),exec:sql=>db.exec(rewrite(sql))};
}
export async function localCompanyContext(env,request,member){
 const config=await env.DB.prepare("SELECT value FROM settings WHERE key='local-companies'").first();if(!config)return null;
 const path=request?new URL(request.url).pathname:'',requested=request?(new URL(request.url).searchParams.get('discipline')||request.headers.get('x-work-discipline')):null;let discipline=['garden','irrigation'].includes(requested)?requested:'irrigation';
 const job=path.match(/^\/api\/jobs\/([-\w]+)(?:\/|$)/);if(job){const r=await env.DB.prepare('SELECT discipline FROM jobs WHERE id=?').bind(job[1]).first();if(r?.discipline)discipline=r.discipline;}
 const linked=path.match(/^\/api\/(subscriptions|defects)\/([-\w]+)(?:\/|$)/);if(linked){const table=linked[1]==='subscriptions'?'subscriptions':'garden_defects',r=await env.DB.prepare('SELECT discipline FROM '+table+' WHERE id=?').bind(linked[2]).first();if(r?.discipline)discipline=r.discipline;}
 const contexts=['irrigation','garden'].map(key=>({...env,MATERIAL_BASE_DB:env.MATERIAL_BASE_DB||env.DB,DB:/^\/api\/(?:materials|jobs|subscriptions)(?:\/|$)/.test(path)?companyMaterialDatabase(env.DB,key):env.DB,WORKSPACE_LOCAL_COMPANIES:true,WORKSPACE_ORGANIZATION_ID:'local-'+key,WORKSPACE_ORGANIZATION_DISCIPLINE:key,WORKSPACE_ORGANIZATION_NAME:COMPANY_LABELS[key],WORKSPACE_SETTINGS_PREFIX:key==='garden'?'company:garden:':'',WORKSPACE_POLICY_INSTALLATION_ID:env.INSTALLATION_ID}));
 // Authoritative policies are refreshed from the single installation's existing licence by workspaceRequestContext.
 return {contexts,selected:contexts.find(c=>c.WORKSPACE_ORGANIZATION_DISCIPLINE===discipline)};
}
export async function handleCompanies(request,env,m,h){
 const {json,body,fail}=h;if(!['owner','administrator','admin'].includes(m.role))fail(403,'Firmy spravuje vedoucí.');const path=new URL(request.url).pathname,db=env.DB;
 if(path==='/api/companies'&&request.method==='GET'){const enabled=await db.prepare("SELECT value FROM settings WHERE key='local-companies'").first();return json({enabled:!!enabled,companies:COMPANY_LABELS});}
 if(path==='/api/companies/enable'&&request.method==='POST'){
  if(m.role!=='owner')fail(403,'Společné firmy zapíná vlastník.');const input=await body(request,1000);if(input.confirm!==true)fail(400,'Potvrďte zapnutí dvou firem.');if(await db.prepare("SELECT key FROM settings WHERE key='local-companies'").first())return json({enabled:true,replayed:true});if(await db.prepare('SELECT id FROM workspaces LIMIT 1').first())fail(409,'Existující společný prostor musí nejdříve prověřit správce.');
  const now=Date.now(),physical=(await db.prepare("SELECT instance_id FROM installation_state WHERE singleton='primary'").first()).instance_id;
  // Classification happens before activation, within one atomic batch. Existing work stays with Závlaha.
  const statements=[db.prepare("INSERT INTO workspaces VALUES('local-companies','preparing',1,?,?)").bind(now,now),db.prepare("INSERT INTO workspace_organizations VALUES('local-irrigation','local-companies',?,'irrigation','Dr. Závlaha')").bind(physical),db.prepare("INSERT INTO workspace_organizations VALUES('local-garden','local-companies','local-brand-garden','garden','Dr. Garden')")];
  for(const table of ['jobs','service_logs','garden_defects','subscriptions','service_tariffs'])statements.push(db.prepare('UPDATE '+table+" SET discipline='irrigation' WHERE discipline IS NULL"));
  for(const table of ['work_finances','work_inquiries','finance_settlements','office_records','office_finance'])statements.push(db.prepare('UPDATE '+table+" SET discipline='irrigation' WHERE discipline IS NULL OR discipline='local'"));
  statements.push(db.prepare("INSERT OR IGNORE INTO customer_disciplines SELECT id,'irrigation' FROM customers"),db.prepare("INSERT OR IGNORE INTO garden_disciplines SELECT id,'irrigation' FROM gardens"));
  for(const key of ['irrigation','garden'])statements.push(db.prepare('INSERT OR IGNORE INTO member_disciplines SELECT user_id,? FROM members').bind(key),db.prepare('INSERT OR IGNORE INTO workspace_member_grants SELECT user_id,?,role FROM members').bind('local-'+key),db.prepare("INSERT INTO workspace_organization_policies(organization_id,active,expires_at,revision,features,max_users,checked_at) VALUES(?,1,?,0,?,10000,?)").bind('local-'+key,now+300000,JSON.stringify(h.features||{}),now));
  statements.push(db.prepare("INSERT OR IGNORE INTO workspace_identity_aliases(installation_id,external_user_id,canonical_user_id,original_role,original_email,original_name,approved_by,approved_at,method) SELECT ?,user_id,user_id,role,email,name,?,?,'original' FROM members").bind(physical,m.user_id,now));
  if(m._sourceIdentity&&m._sourceIdentity!==m.user_id)statements.push(db.prepare("INSERT OR IGNORE INTO workspace_identity_aliases(installation_id,external_user_id,canonical_user_id,original_role,original_email,original_name,approved_by,approved_at,method) VALUES(?,?,?,?,?,?,?,?,'original')").bind(physical,m._sourceIdentity,m.user_id,m.role,m.email,m.name,m.user_id,now));
  statements.push(db.prepare("INSERT INTO settings(key,value,version) VALUES('local-companies',?,1)").bind(JSON.stringify({enabledAt:now,enabledBy:m.user_id})),db.prepare("UPDATE workspaces SET state='active' WHERE id='local-companies'"));await db.batch(statements);env._workspaceTransferResponse=true;return json({enabled:true});
 }
 fail(404,'Nenalezeno.');
}
