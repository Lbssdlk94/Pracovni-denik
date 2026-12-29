import {cp,mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {prepareCompanyInstallation} from './prepare-company-installation.mjs';

const root=process.cwd();
const out=path.join(tmpdir(),'work-diary-cloudflare-test-installation');
const instanceId='inst-workdiary-cf-test-20261127';
const run=(command,args,cwd)=>{
  const result=spawnSync(command,args,{cwd,stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(command+' exited with '+result.status);
};
await rm(out,{recursive:true,force:true});
await rm(path.join(root,'dist'),{recursive:true,force:true});
await rm(path.join(root,'cloudflare-migrations'),{recursive:true,force:true});
await prepareCompanyInstallation({name:'Závlahový deník – TEST',owner:'info@drzavlaha.cz',out,throughMigration:71},{root});
await writeFile(path.join(out,'.openai/installation.json'),JSON.stringify({instanceId},null,2)+'\n');
await cp(path.join(root,'wrangler.toml'),path.join(out,'wrangler.toml'));
const generatedMigration=path.join(out,'drizzle/0000_company_schema.sql');
const generatedMigrations=path.join(out,'migrations');
await mkdir(generatedMigrations,{recursive:true});
await cp(generatedMigration,path.join(generatedMigrations,'0001_initial.sql'));
const journalPath=path.join(out,'drizzle/meta/_journal.json');
const journal=JSON.parse(await readFile(journalPath,'utf8'));
for (const [source, installation, migration, when] of [
  ['0072_attendance_controls','0001_attendance_controls','0007_attendance_controls',1796425200000],
  ['0073_dispatch_interactions','0002_dispatch_interactions','0008_dispatch_interactions',1796425200001],
  ['0074_customer_reliability', '0003_customer_reliability', '0009_customer_reliability', 1796425200002],
  ['0075_job_date_ranges', '0004_job_date_ranges', '0010_job_date_ranges', 1796425200003],
  ['0076_job_daily_schedule', '0005_job_daily_schedule', '0011_job_daily_schedule', 1796425200004],
  ['0077_inquiries_finances', '0006_inquiries_finances', '0012_inquiries_finances', 1796425200005],
  ['0078_finance_receipts', '0007_finance_receipts', '0013_finance_receipts', 1796425200006],
  ['0079_finance_settlements', '0008_finance_settlements', '0014_finance_settlements', 1796425200007],
  ['0080_job_visits', '0009_job_visits', '0015_job_visits', 1796425200008],
  ['0081_local_companies_materials', '0010_local_companies_materials', '0016_local_companies_materials', 1796620000000],
  ['0082_inquiry_workflow', '0011_inquiry_workflow', '0017_inquiry_workflow', 1796750000000],
  ['0083_material_catalog', '0012_material_catalog', '0018_material_catalog', 1796755000000],
  ['0084_stock', '0013_stock', '0019_stock', 1796800000000],
  ['0085_document_emails', '0014_document_emails', '0020_document_emails', 1796801000000],
  ['0086_job_payments', '0015_job_payments', '0021_job_payments', 1796802000000],
  ['0087_attendance_month_control', '0016_attendance_month_control', '0022_attendance_month_control', 1796803000000],
  ['0088_checklist_completion', '0017_checklist_completion', '0023_checklist_completion', 1796804000000],
  ['0089_material_codes', '0018_material_codes', '0024_material_codes', 1796805000000],
  ['0090_customer_communication', '0019_customer_communication', '0025_customer_communication', 1797000000000],
  ['0091_customer_mail_storage', '0020_customer_mail_storage', '0026_customer_mail_storage', 1797000000001],
  ['0092_field_crews', '0021_field_crews', '0027_field_crews', 1797060000000],
  ['0093_eet_outbox','0022_eet_outbox','0028_eet_outbox',1797271026745],
  ['0094_eet_dispatch','0023_eet_dispatch','0029_eet_dispatch',1797271601476],
  ['0095_eet_extended','0024_eet_extended','0030_eet_extended',1797279000000],
  ['0096_payment_followup','0025_payment_followup','0031_payment_followup',1797283913369],
  ['0097_notification_lookup','0026_notification_lookup','0032_notification_lookup',1798549200000]
]) {
  const sql=await readFile(path.join(root,'drizzle',source+'.sql'),'utf8');
  await writeFile(path.join(out,'drizzle',installation+'.sql'),sql);
  await writeFile(path.join(generatedMigrations,migration+'.sql'),sql);
  journal.entries.push({idx:journal.entries.length,version:'6',when,tag:installation,breakpoints:true});
}
await writeFile(journalPath,JSON.stringify(journal));
// Existing D1 installations have already applied the original baseline.
for (const [source, target] of [['0067_dispatch','0002_dispatch'], ['0068_dispatch_reads','0003_dispatch_reads'], ['0069_job_map_completion','0004_job_map_completion'], ['0070_dispatch_acknowledgements','0005_dispatch_acknowledgements'], ['0071_dispatch_scheduled','0006_dispatch_scheduled']]) {
  const sql = await readFile(path.join(root,'drizzle',source+'.sql'),'utf8');
  await writeFile(path.join(generatedMigrations,target+'.sql'),sql.replace(/CREATE (TABLE|INDEX) /g,'CREATE $1 IF NOT EXISTS '));
}
run('npm',['ci'],out);
run(process.execPath,['scripts/build.mjs','--cloudflare'],out);
run(process.execPath,['scripts/validate-artifact.mjs','--allow-unbound','--cloudflare'],out);
await cp(path.join(out,'dist'),path.join(root,'dist'),{recursive:true});
await cp(generatedMigrations,path.join(root,'cloudflare-migrations'),{recursive:true});
console.log('Built and validated the isolated Cloudflare test Worker.');
