// Tests import dist/server/index.js: prepare the development artifact before them.
import {spawnSync} from 'node:child_process';
const steps=[['npm',['run','check']],[process.execPath,['scripts/build.mjs']],[process.execPath,['scripts/validate-artifact.mjs','--allow-unbound']],['npm',['test']],['npm',['run','test:operations-worker']],['npm',['run','test:planning-worker']],['npm',['run','test:administrator-worker']]];
for(const [cmd,args]of steps){const result=spawnSync(cmd,args,{stdio:'inherit',shell:false});if(result.status!==0)process.exit(result.status||1);}
