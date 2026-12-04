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
const delta=await readFile(path.join(root,'drizzle/0072_attendance_controls.sql'),'utf8');await writeFile(path.join(out,'drizzle/0001_attendance_controls.sql'),delta);const journalPath=path.join(out,'drizzle/meta/_journal.json'),journal=JSON.parse(await readFile(journalPath,'utf8'));journal.entries.push({idx:1,version:'6',when:1796425200000,tag:'0001_attendance_controls',breakpoints:true});await writeFile(journalPath,JSON.stringify(journal));await writeFile(path.join(generatedMigrations,'0007_attendance_controls.sql'),delta);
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
