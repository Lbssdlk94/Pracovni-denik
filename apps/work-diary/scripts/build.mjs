import {checkUITranslations} from './check-ui-translations.mjs';
import {collectUI} from './ui-catalog.mjs';
import {ROMANIAN_CATALOG} from '../web/i18n-ro.js';
const uiInventory=collectUI();checkUITranslations(uiInventory);
import {createHash} from 'node:crypto';
import {transform,build} from 'esbuild';
import {readFile,writeFile,mkdir,readdir,rm,cp} from 'node:fs/promises';
import path from 'node:path';
const cloudflare=process.argv.includes('--cloudflare');
const root=process.cwd(),assets={};let installationExpected=null;try{installationExpected=JSON.parse(await readFile(path.join(root,'.openai/installation.json'),'utf8')).instanceId;if(typeof installationExpected!=='string'||!/^inst-[-a-zA-Z0-9]{10,80}$/.test(installationExpected))throw Error('Neplatné ID instalace.');}catch(e){if(e.code!=='ENOENT')throw e;}
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8','.wasm':'application/wasm'};
for(const name of await readdir(path.join(root,'web'))){let data=await readFile(path.join(root,'web',name));const ext=path.extname(name);
if(ext==='.css'||ext==='.js'&&!['leaflet.js','jspdf.umd.min.js'].includes(name)){const result=await transform(data.toString('utf8'),{loader:ext==='.css'?'css':'js',minify:true,keepNames:ext==='.js',target:'es2022',legalComments:'inline'});data=Buffer.from(result.code);}
assets['/'+name]={type:types[ext]||'application/octet-stream',data:data.toString('base64'),etag:'"'+createHash('sha256').update(data).digest('hex')+'"'};}
// Both entry points must share a single instance of the session and language
// modules. The HTML and offline manifest are emitted from the same build.
const browser=await build({
 entryPoints:['app','startup'].map(name=>path.join(root,'web',name+'.js')),
 bundle:true,splitting:true,metafile:true,external:['./barcode-vendor.js?*'],write:false,
 outdir:'browser',chunkNames:'part-[hash]',format:'esm',platform:'browser',
 target:'es2022',minify:true,keepNames:true,legalComments:'inline'
});
function installAsset(name,bytes){
 const data=Buffer.from(bytes);
 const hash=createHash('sha256').update(data).digest('hex');
 assets['/'+name]={type:types[path.extname(name)],data:data.toString('base64'),etag:'"'+hash+'"'};
 return hash.slice(0,16);
}
const generated=[];
let html=await readFile('web/index.html','utf8');
let sw=await readFile('web/sw.js','utf8');
for(const file of browser.outputFiles){
 const name=path.basename(file.path);
 const hash=installAsset(name,file.contents);
 if(name.startsWith('part-'))generated.push('./'+name);
 else {
  const url='./'+name+'?v=';
  const original=html.split(url)[1]?.split('"')[0];
  if(!original||!sw.includes(url+original))throw Error('Missing offline entry for '+name);
  html=html.replaceAll(url+original,url+hash);
  sw=sw.replaceAll(url+original,url+hash);
 }
}
// Preserve the cascade (including the late body styles) and avoid dozens
// of blocking round trips. All source styles live in the same directory.
const links=[...html.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+\.css)\?[^"]+">/g)];
if(!links.length||links.length!==(html.match(/<link rel="stylesheet"/g)||[]).length)throw Error('Unrecognized stylesheet in index.html');
const css=links.map(([,name])=>Buffer.from(assets['/'+name].data,'base64').toString()).join('\n');
const cssURL='./workspace.css?v='+installAsset('workspace.css',css);
generated.push(cssURL);
for(const [i,[tag]] of links.entries())html=html.replace(tag,i===0?'<link rel="stylesheet" href="'+cssURL+'">':'');
// Discover the sign-in module graph from esbuild rather than guessing chunk
// names. Dynamic dependencies (maps, reports, PDF) are not on the hot path.
const preload=new Set();
function preloadDependencies(entry){
 for(const dependency of browser.metafile.outputs[entry].imports){
  if(dependency.external||dependency.kind!=='import-statement'||preload.has(dependency.path))continue;
  preload.add(dependency.path);
  preloadDependencies(dependency.path);
 }
}
preloadDependencies('browser/startup.js');
const hints=[...preload].map(file=>'<link rel="modulepreload" href="./'+path.basename(file)+'">');
const brand=(await readFile('web/access-ui.js','utf8')).match(/<img src="(\.\/[\w.-]+)"/);
if(brand)hints.push('<link rel="preload" as="image" href="'+brand[1]+'">');
html=html.replace('</head>',hints.join('\n')+'\n</head>');
const revision=installAsset('index.html',html);
sw=sw.replace(/const CACHE='([^']+)';/,(_,name)=>"const CACHE='"+name+"-"+revision+"';")
 .replace(/\.\/index\.html\?v=[\w.-]+/g,'./index.html?v='+revision)
 .replace(/const ASSETS=(\[.*\]);/,(_,json)=>{
  const urls=JSON.parse(json).filter(url=>!links.some(([,name])=>url.startsWith('./'+name+'?')));
  return 'const ASSETS='+JSON.stringify([...urls,...generated])+';';
 });
const offline=new Set(JSON.parse(sw.match(/const ASSETS=(\[.*\]);/)[1]));
for(const url of [...generated,...Array.from(html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g),m=>m[1])]){
 if(!offline.has(url))throw Error('Missing built offline asset '+url);
}
installAsset('sw.js',sw);
const staticAssets=(await readFile(path.join(root,'worker/static-assets.js'),'utf8')).replace('export function staticAssetResponse','function staticAssetResponse');
const webPush=(await readFile(path.join(root,'worker/web-push.js'),'utf8')).replaceAll('export const ','const ').replaceAll('export async function ','async function ').replaceAll('export function ','function ').replaceAll('export class ','class ');
const nativePush=(await readFile(path.join(root,'worker/apns.js'),'utf8')).replaceAll('export function ','function ').replaceAll('export async function ','async function ');
const pushPreviewTranslations=Object.fromEntries(Object.entries(ROMANIAN_CATALOG).filter(([key])=>uiInventory[key]?.includes('worker/notifications.js')));
const notifications='const pushPreviewTranslations='+JSON.stringify(pushPreviewTranslations)+';\n'+(await readFile(path.join(root,'worker/notifications.js'),'utf8')).replace(/^import .*;$/gm,'').replaceAll('export async function ','async function ').replaceAll('export function ','function ');
const passwordBundle=await build({entryPoints:[path.join(root,'worker/password-crypto.js')],bundle:true,write:false,format:'esm',target:'es2022'});
const passwordCrypto=passwordBundle.outputFiles[0].text.replace(/export \{[\s\S]*?\};?\s*$/,'');
const localAuth=(await readFile(path.join(root,'worker/local-auth.js'),'utf8')).replace(/^import .*;$/gm,'').replaceAll('export async function ','async function ');
const mwork=(await readFile(path.join(root,'worker/mwork.js'),'utf8')).replace(/^export /gm,'');
const api=(await readFile(path.join(root,'worker/api.js'),'utf8')).replace("import {handleMwork} from './mwork.js';",()=>`const handleMwork=(()=>{
${mwork}
return handleMwork;})();`).replace("import {handleMworkOwnerV2} from './mwork-owner-v2.js';",'');
const approvedImport=(await readFile(path.join(root,'worker/approved-import.js'),'utf8')).replace('export async function handleApprovedImport','async function handleApprovedImport');
const features=(await readFile(path.join(root,'web/features.js'),'utf8')).replaceAll('export const ','const ');
const nearby=(await readFile(path.join(root,'web/nearby.js'),'utf8')).replaceAll('export const ','const ').replaceAll('export function ','function ');
const attendanceModel=(await readFile(path.join(root,'web/attendance-model.js'),'utf8')).replaceAll('export const ','const ').replaceAll('export function ','function ');
const attendance=(await readFile(path.join(root,'worker/attendance.js'),'utf8')).replace(/^import .*;$/gm,'').replace('export async function handleAttendance','async function handleAttendance');
const blowout=(await readFile(path.join(root,'worker/blowout.js'),'utf8')).replace('export async function handleBlowout','async function handleBlowout');
const customers=(await readFile(path.join(root,'worker/customers.js'),'utf8')).replace(/^import .*;$/gm,'').replace('export async function handleCustomers','async function handleCustomers');
const assignments=(await readFile(path.join(root,'worker/assignments.js'),'utf8')).replaceAll('export function ','function ').replaceAll('export async function ','async function ');
const jobs=(await readFile(path.join(root,'worker/jobs.js'),'utf8')).replace(/^import .*;$/gm,'').replace('export async function handleJobs','async function handleJobs');
const driveCore=(await readFile(path.join(root,'worker/drive-core.js'),'utf8')).replace(/^import .*;$/gm,'').replaceAll('export const ','const ').replaceAll('export async function ','async function ').replaceAll('export function ','function ');
const drive=(await readFile(path.join(root,'worker/drive.js'),'utf8')).replace(/^import .*;$/m,'').replaceAll('export async function ','async function ');
const jobPhotos=(await readFile(path.join(root,'worker/job-photos.js'),'utf8')).replace(/^import .*;$/m,'').replace('export async function handleJobPhotos','async function handleJobPhotos');
const subscriptionFiles=['worker/customer-mail-storage.js','worker/customer-communication.js','web/google-contact-model.js','worker/google-contacts-core.js','worker/google-contacts.js','web/member-functions.js','worker/member-functions.js','worker/attendance-repair.js','worker/language.js','worker/companies.js','worker/intercompany.js','web/form-charge-model.js','web/form-schema.js','web/document-model.js','worker/document-core.js','worker/forms.js','web/job-request-model.js','worker/attendance-policy.js','worker/customer-position.js','worker/address-geocoding.js','worker/gps-dozor.js','worker/volume-fixture-cleanup-statements.js','worker/volume-fixture-cleanup.js','worker/workspace-transfer-tables.js','worker/workspace-transfer-control.js','worker/workspace-transfer.js','web/discipline-model.js','worker/workspace-preferences.js','worker/workspace-context.js','worker/workspace-policy.js','worker/workspace-memberships.js','worker/workspace-api.js','worker/workspace-manifest.js','worker/workspace-identities.js','web/workspace-recovery-crypto.js','worker/workspace-recovery.js','worker/workspace-resources.js','worker/workspace-gateway.js','web/team-roles.js','web/role-preview-model.js','worker/role-preview.js','worker/team-setup.js','web/backup-archive.js','worker/installation.js','worker/access-sessions.js','worker/recovery-kit.js','worker/system-backups.js','worker/privacy.js','worker/operations.js','web/job-workflow-model.js','worker/job-workflow.js','worker/garden-address-links.js','worker/record-links.js','worker/paired-records.js','web/planning-model.js','worker/planning.js','worker/job-visits.js','worker/job-actual-work.js','worker/job-handoffs.js','web/job-map-model.js','worker/job-map.js','worker/garden-history.js','worker/job-planner.js','worker/email-config.js','worker/protocol-billing.js','web/work-charge-model.js','worker/work-charges.js','web/pricing-model.js','worker/pricing.js','worker/protocol-emails.js','web/material-model.js','web/material-code-model.js','worker/material-catalog-fields.js','worker/material-storage.js','worker/material-catalog.js','worker/stock-core.js','worker/stock.js','worker/materials.js','worker/material-codes.js','web/reminder-model.js','web/subscription-model.js','worker/subscriptions.js','web/protocol-model.js','worker/protocol-design.js','worker/service-work.js','worker/job-diary.js','worker/dispatch.js','worker/service-reminders.js'];
// Standalone installations may add an idempotent company initializer.
// Keep it when refreshing the shared build script.
if((await readdir(path.join(root,'worker'))).includes('company-bootstrap.js'))subscriptionFiles.push('worker/company-bootstrap.js');
subscriptionFiles.push('worker/field-crew-guard.js','worker/field-crews.js','web/absence-types.js','worker/team-office.js','worker/office-finance.js','worker/eet-draft.js','worker/eet-service.js','worker/eet-report.js','worker/eet-settings.js','worker/receipt-service.js','worker/comgate.js','worker/job-payments.js','worker/office.js','web/job-time-model.js','worker/job-time.js','worker/attendance-detail.js','worker/attendance-rewards.js','worker/attendance-month-control.js','worker/job-completion.js','worker/checklist-completion.js','worker/job-reopen.js','worker/job-closeout.js','worker/job-projection.js','worker/dashboard-filters.js','worker/obligations.js','worker/dashboard.js','web/job-plan.js','web/job-selection.js','worker/job-kinds.js','web/assistant-intent.js','web/assistant-commands.js','web/customer-import-model.js','web/assistant-import.js','worker/customer-directory-import.js','worker/assistant-operations.js','worker/assistant-language.js','worker/assistant-visible.js','worker/assistant.js','web/inquiry-catalog.js','worker/inquiries.js');
subscriptionFiles.push('worker/mwork-owner-v2.js');
const subscriptionSource=(await Promise.all(subscriptionFiles.map(f=>readFile(path.join(root,f),'utf8')))).map(s=>s.replace(/^import .*;$/gm,'').replace(/^export \{[^}]+\} from '\.\/(?:workspace-preferences|field-crew-guard)\.js';$/gm,'').replaceAll('export const ','const ').replaceAll('export async function ','async function ').replaceAll('export function ','function ')).join('\n');
const tenantPlatform=(await readFile(path.join(root,'worker/tenant-platform.js'),'utf8')).replace(/^import .*;$/gm,'').replaceAll('export async function ','async function ');
const vehicles=(await readFile(path.join(root,'worker/vehicles.js'),'utf8')).replace(/^import .*;$/gm,'').replaceAll('export async function ','async function ');
const fleetModel=(await readFile(path.join(root,'web/fleet-model.js'),'utf8')).replaceAll('export function ','function ');
// Only XML canonicalization uses xml-crypto. WebCrypto handles all signing and
// verification. Node-only certificate helpers are unreachable in this bundle.
const eetBundle=await build({entryPoints:['worker/eet/wire.js'],bundle:true,format:'iife',globalName:'eetWire',write:false,minify:true,platform:'browser',target:'es2022',
 plugins:[{name:'eet-canonicalization',setup(b){
  b.onResolve({filter:/^(util|crypto)$/},args=>args.importer.includes('xml-crypto')?{path:args.path,namespace:'eet-only'}:null);
  b.onLoad({filter:/.*/,namespace:'eet-only'},a=>({contents:a.path==='util'?'exports.deprecate=f=>f':'module.exports={}' }));
 }}]});
const source=`${eetBundle.outputFiles[0].text}\n${staticAssets}\n${fleetModel}\n${vehicles}\n${tenantPlatform}\n${assignments}\n${subscriptionSource}\n${approvedImport}\n${webPush}\n${nativePush}\n${notifications}\n${driveCore}\n${drive}\n${jobPhotos}\n${customers}\n${jobs}\n${blowout}\n${attendanceModel}\n${attendance}\n${nearby}\n${features}\n${passwordCrypto}\n${localAuth}\n${api.replace("import {comgateWebhook} from './comgate.js';",'').replace("import {handlePricing} from './pricing.js';",'').replace("import {handleStock} from './stock.js';",'').replace("import {handleGoogleContacts} from './google-contacts.js';",'').replace("import {runGoogleContactsSync} from './google-contacts-core.js';",'').replace("import {handleMemberFunctions} from './member-functions.js';",'').replace("import {handleLanguage} from './language.js';",'').replace("import {handleIntercompany} from './intercompany.js';",'').replace("import {handleCompanies} from './companies.js';",'').replace("import {handleForms} from './forms.js';",'').replace("import {runAttendanceRules} from './attendance-policy.js';",'').replace("import {handleOffice} from './office.js';",'').replace("import {handleOfficeFinance} from './office-finance.js';",'').replace("import {handleJobPayments} from './job-payments.js';",'').replace("import {handleChecklistCompletion} from './checklist-completion.js';",'').replace("import {handleTeamOffice} from './team-office.js';",'').replace("import {validateRolePreviewRequest,denyRolePreviewMutation} from './role-preview.js';",'').replace("import {passwordOnly,handleLocalPublicAuth,handleLocalSelf,handleLocalAccounts} from './local-auth.js';",'').replace("import {normalizeDisciplines} from '../web/discipline-model.js';",'').replace(/^import .* from '\.\/workspace-.*';$/gm,'').replace("import {handleWorkspace} from './workspace-api.js';",'').replace("import {handleVehicles} from './vehicles.js';",'').replace("import {tenantPolicy,tenantFeaturePolicy,tenantPlatformGate,tenantHeartbeat,tenantClaimInvitation} from './tenant-platform.js';",'').replace(/^import .* from '(?:\.\.\/web\/team-roles|\.\/team-setup)\.js';$/gm,'').replace(/^import \{(?:handlePrivacy|handleSystemBackups|operationsHealth|installationInfo,handleInstallation,assertInstallation|sessionMember,handleAccessSessions)\} from .*;$/gm,'').replace("import {gardenAddressLinks} from './garden-address-links.js';",'').replace("import {insertGardenWithCustomer} from './paired-records.js';",'').replace(/^import \{handle(?:ProtocolTemplates|Dispatch|VolumeFixtureCleanup|Subscriptions|ServiceWork|JobDiary|ServiceReminders|GardenHistory|RecordLinks|Materials|MaterialCodes|WorkRates|ProtocolEmails|InvoiceCompany|EmailConfiguration|JobPlanner|JobHandoffs)\} from .*;$/gm,'').replace("import {handleCustomerDirectoryImport} from './customer-directory-import.js';",'').replace("import {handleApprovedImport} from './approved-import.js';",'').replace("import {handleCustomerMailStorage} from './customer-mail-storage.js';",'').replace("import {handleCustomers} from './customers.js';",'').replace("import {handleNotifications,dispatchNotifications} from './notifications.js';",'').replace("import {handleDrive,nativeDriveMember} from './drive.js';",'').replace("import {handleJobPhotos} from './job-photos.js';",'').replace("import {handleJobs} from './jobs.js';",'').replace("import {handleFieldCrews} from './field-crews.js';",'').replace("import {handleJobTime} from './job-time.js';",'').replace("import {handleAssistant} from './assistant.js';",'').replace("import {handlePublicInquiry,handleInquiries,handleInquiryIngress} from './inquiries.js';",'').replace("import {handleDashboard} from './dashboard.js';",'').replace("import {handleObligations} from './obligations.js';",'').replace("import {handleBlowout} from './blowout.js';",'').replace("import {handleAttendance} from './attendance.js';",'').replace("import {handleAttendanceRewards} from './attendance-rewards.js';",'').replace("import {DEFAULT_FEATURES,normalizeFeatures,FEATURE_OPTIONS,licensedFeature,featureEnabled} from '../web/features.js';",'').replace("import {normalizeAddress,parseAddressCandidates} from '../web/nearby.js';",'').replace('export async function api','async function api')}\nconst ASSETS=${JSON.stringify(assets)};\nconst EXPECTED_INSTALLATION_ID=${JSON.stringify(installationExpected)};\nconst SOURCE_SECURITY_HEADERS={'content-security-policy':\"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org https://ags.cuzk.gov.cz; font-src 'self' data:; media-src 'self' blob:; connect-src 'self' https://*.tile.openstreetmap.org https://tile.openstreetmap.org https://ags.cuzk.gov.cz; frame-src 'self' blob:; object-src 'self' blob:; worker-src 'self' blob:; base-uri 'self'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com\",'x-frame-options':'SAMEORIGIN','referrer-policy':'strict-origin-when-cross-origin','permissions-policy':'camera=(self), geolocation=(self), microphone=(self)'};\nconst rawSiteWorker={async fetch(request,env,ctx){const path=new URL(request.url).pathname;if(path.startsWith('/api/')){const shared=await workspaceGateway(request,env,ctx,api);return shared||api(request,env,ctx);}if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});const asset=ASSETS[path==='/'?'/index.html':path];if(!asset)return new Response('Not found',{status:404});return staticAssetResponse(request,asset);}};\nexport default {
 async scheduled(event,env,ctx){if(EXPECTED_INSTALLATION_ID)env={...env,INSTALLATION_ID:EXPECTED_INSTALLATION_ID};ctx.waitUntil(runEet(env));ctx.waitUntil(runScheduledBreakReminders(env));ctx.waitUntil(runGoogleContactsSync(env));},
 async fetch(request,env,ctx){
  if(${cloudflare}){
   const headers=new Headers(request.headers);
   // Strip browser-supplied identity headers and add only verified Cloudflare Access claims.
   for(const name of [...headers.keys()])if(name.startsWith('oai-authenticated-user-'))headers.delete(name);
   const identity=ctx.access?await ctx.access.getIdentity():null;
   if(identity?.id&&identity?.email){
    headers.set('oai-authenticated-user-id',String(identity.id));
    headers.set('oai-authenticated-user-email',String(identity.email));
    if(identity.name){headers.set('oai-authenticated-user-full-name',encodeURIComponent(String(identity.name)));headers.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');}
   }
   request=new Request(request,{headers});
   env={...env,STANDALONE_PASSWORD_AUTH:undefined};
  } else if(env.STANDALONE_PASSWORD_AUTH==='1'){
   const headers=new Headers(request.headers);
   for(const name of [...headers.keys()])if(name.startsWith('oai-authenticated-user-'))headers.delete(name);
   request=new Request(request,{headers});
   env={...env,STANDALONE_PASSWORD_AUTH:true};
  }
  if(EXPECTED_INSTALLATION_ID)env={...env,INSTALLATION_ID:EXPECTED_INSTALLATION_ID};
  const response=await rawSiteWorker.fetch(request,env,ctx);
  const safe=new Response(response.body,response);
  for(const [key,value] of Object.entries(SOURCE_SECURITY_HEADERS))safe.headers.set(key,value);
  return safe;
 }
};\n`;
await rm(path.join(root,'dist'),{recursive:true,force:true});await mkdir(path.join(root,'dist/server'),{recursive:true});await mkdir(path.join(root,'dist/.openai'),{recursive:true});
await writeFile(path.join(root,'dist/server/index.js'),source);await cp(path.join(root,'.openai/hosting.json'),path.join(root,'dist/.openai/hosting.json'));
await cp(path.join(root,'drizzle'),path.join(root,'dist/drizzle'),{recursive:true});
console.log('Built Worker ESM with embedded application assets and D1 migrations.');
