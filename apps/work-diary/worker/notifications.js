import {deliverReceipts} from './receipt-service.js';
import {pollComgate} from './comgate.js';
import {eetProfileInfo} from './eet-service.js';
import {stockNotificationAccess,runStockAlerts} from './stock.js';
import {runInquiryReminders} from './inquiries.js';
import {runAttendanceRules} from './attendance-policy.js';
import {workspaceTransferFrozen} from './workspace-transfer-control.js';
import {apnsConfiguration,apnsDeviceToken,sendAPNs} from './apns.js';
import {workspacePreferenceKey,workspaceScheduledContexts} from './workspace-context.js';
import {workspaceDisciplineSql} from './workspace-policy.js';
import {normalizeFeatures,featureEnabled} from '../web/features.js';
import {tenantPolicy,tenantFeaturePolicy} from './tenant-platform.js';
import {pushBytes,pushEndpoint,sendWebPush,pushDiagnostic} from './web-push.js';
import {dispatchScope,dispatchScheduledMessages} from './dispatch.js';
import {readLanguage} from './language.js';
import {ROMANIAN_CATALOG as pushPreviewTranslations} from '../web/i18n-ro.js';
// Recheck access on every inbox read, mark-read and delivery, including assignment/role changes.
const notificationDispatchAccess=`EXISTS(SELECT 1 FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id WHERE msg.id=n.resource_id AND msg.author_id<>actor.user_id AND ${dispatchScope('actor')} AND ((c.id='team-'||c.discipline AND c.kind='group') OR EXISTS(SELECT 1 FROM dispatch_members dm WHERE dm.conversation_id=c.id AND dm.user_id=actor.user_id)))`;
const manualInquiryAccess="(n.kind='inquiry_new' AND actor.role IN ('owner','administrator','admin') AND EXISTS(SELECT 1 FROM work_inquiries r WHERE r.id=n.resource_id AND "+workspaceDisciplineSql('r.discipline','actor','notifications')+"))";
const notificationOtherAccess=`EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=n.user_id AND (
 ${manualInquiryAccess} OR (n.kind='dispatch_message' AND ${notificationDispatchAccess}) OR
 (n.kind='attendance_start_reminder' AND n.resource_id=actor.user_id AND NOT EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.user_id=actor.user_id AND s.deleted_at IS NULL AND s.end_at IS NULL AND s.suspended_at IS NULL)) OR
 (n.kind='attendance_end_reminder' AND EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.id=n.resource_id AND s.user_id=actor.user_id AND s.deleted_at IS NULL AND s.end_at IS NULL AND s.suspended_at IS NULL)) OR
 (n.kind='attendance_missing_departure' AND EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.id=n.resource_id AND s.deleted_at IS NULL AND s.review_state='pending' AND (s.user_id=actor.user_id OR actor.role IN ('owner','administrator','admin')))) OR
 (n.kind='job_break_reminder' AND actor.role IN ('owner','administrator','admin','worker') AND EXISTS(SELECT 1 FROM job_time_intervals i JOIN jobs j ON j.id=i.job_id JOIN attendance_shifts shift ON shift.id=i.shift_id WHERE i.user_id=actor.user_id AND i.job_id=n.resource_id AND n.event_key='job-break:'||i.id AND i.kind='break' AND i.end_at IS NULL AND i.suspended_at IS NULL AND shift.end_at IS NULL AND shift.suspended_at IS NULL AND shift.deleted_at IS NULL AND j.deleted=0 AND j.service_approval='confirmed' AND j.status NOT IN ('done','incomplete') AND ${workspaceDisciplineSql('j.discipline','actor','jobs')} AND (j.assigned_to=actor.user_id OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) selected WHERE selected.value=actor.user_id) OR actor.role IN ('owner','administrator','admin')))) OR
 (n.kind IN ('job_assigned','job_reminder','job_handoff','job_closeout_review','job_checklist') AND EXISTS(SELECT 1 FROM jobs j WHERE j.id=n.resource_id AND ${workspaceDisciplineSql('j.discipline','actor','jobs')} AND j.deleted=0 AND j.service_approval='confirmed' AND (n.kind<>'job_checklist' OR (j.status<>'done' AND actor.role IN ('owner','administrator','admin','worker'))) AND (n.kind<>'job_reminder' OR (j.job_type='installation' AND j.status<>'done' AND n.event_key='service-reminder:'||j.id||':'||j.due_date||':'||n.user_id)) AND ((j.assigned_to=actor.user_id OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) selected WHERE selected.value=actor.user_id)) OR actor.role IN ('owner','administrator','admin')))) OR
 (n.kind IN ('job_status','job_material') AND actor.role IN ('owner','administrator','admin') AND EXISTS(SELECT 1 FROM jobs j WHERE j.id=n.resource_id AND ${workspaceDisciplineSql('j.discipline','actor','jobs')} AND j.deleted=0)) OR
 (n.kind IN ('job_time_request','job_time_review') AND EXISTS(SELECT 1 FROM jobs j WHERE j.id=n.resource_id AND j.deleted=0 AND ${workspaceDisciplineSql('j.discipline','actor','jobs')} AND ((n.kind='job_time_request' AND actor.role IN ('owner','administrator','admin')) OR (n.kind='job_time_review' AND (actor.role IN ('owner','administrator','admin') OR ((j.assigned_to=actor.user_id OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) selected WHERE selected.value=actor.user_id)) AND j.service_approval='confirmed')))))) OR
 (n.kind='attendance_request' AND actor.role IN ('owner','administrator','admin') AND EXISTS(SELECT 1 FROM attendance_corrections c WHERE c.id=n.resource_id)) OR
 (n.kind='vehicle_deadline' AND EXISTS(SELECT 1 FROM vehicles v WHERE v.id=n.resource_id AND v.archived_at IS NULL AND (actor.role IN ('owner','administrator','admin') OR EXISTS(SELECT 1 FROM vehicle_drivers d WHERE d.user_id=actor.user_id AND d.enabled=1 AND d.vehicle_id=v.id)))) OR
 (n.kind='attendance_review' AND EXISTS(SELECT 1 FROM attendance_corrections c WHERE c.id=n.resource_id AND c.user_id=actor.user_id)) OR (n.kind IN ('inquiry_new','inquiry_status','inquiry_reminder') AND actor.role IN ('owner','administrator','admin') AND EXISTS(SELECT 1 FROM inquiry_directory iq WHERE iq.id=n.resource_id AND (n.kind<>'inquiry_reminder' OR (iq.assignee_id IS NULL AND iq.status NOT IN ('converted','rejected','archived') AND COALESCE((SELECT json_extract(value,'$.enabled') FROM settings WHERE key='inquiries:reminders'),1)=1)) AND (NOT EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) OR ((iq.category='irrigation' AND EXISTS(SELECT 1 FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE o.discipline='irrigation' AND p.active=1 AND p.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000)) OR (iq.category='garden' AND EXISTS(SELECT 1 FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE o.discipline='garden' AND p.active=1 AND p.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000)) OR (iq.category='both' AND EXISTS(SELECT 1 FROM workspace_organizations o JOIN workspace_organization_policies p ON p.organization_id=o.id WHERE o.discipline='irrigation' AND p.active=1 AND p.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000) AND EXISTS(SELECT 1 FROM workspace_organizations o2 JOIN workspace_organization_policies p2 ON p2.organization_id=o2.id WHERE o2.discipline='garden' AND p2.active=1 AND p2.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000))))))))`;
const notificationEetAccess=`EXISTS(SELECT 1 FROM members actor JOIN (SELECT 'garden' discipline UNION ALL SELECT 'irrigation') scope ON scope.discipline=n.resource_id WHERE actor.user_id=n.user_id AND actor.role IN ('owner','administrator','admin') AND ${workspaceDisciplineSql('scope.discipline','actor','finances')})`;
const notificationAccess=`CASE WHEN n.kind='eet_alert' THEN ${notificationEetAccess} WHEN n.kind='stock_alert' THEN EXISTS(SELECT 1 FROM members actor WHERE actor.user_id=n.user_id AND ${stockNotificationAccess}) ELSE (${notificationOtherAccess}) END`;
const notificationLegacyFeatureGate=`(n.kind<>'job_handoff' OR COALESCE((SELECT json_extract(value,'$.jobHandoffs') FROM settings WHERE key='features'),1)=1) AND (n.kind<>'job_reminder' OR COALESCE((SELECT json_extract(value,'$.enabled') FROM settings WHERE key='material-reminders'),1)=1) AND (n.kind<>'job_material' OR COALESCE((SELECT json_extract(value,'$.subscriptions') FROM settings WHERE key='features'),1)=1) AND COALESCE((SELECT json_extract(value,'$.notifications') FROM settings WHERE key='features'),1)=1 AND ((n.kind='eet_alert' AND COALESCE((SELECT json_extract(value,'$.finances') FROM settings WHERE key='features'),1)=1) OR (n.kind='dispatch_message') OR (n.kind LIKE 'job_%' AND COALESCE((SELECT json_extract(value,'$.jobs') FROM settings WHERE key='features'),1)=1) OR (n.kind LIKE 'attendance_%' AND COALESCE((SELECT json_extract(value,'$.attendance') FROM settings WHERE key='features'),1)=1) OR n.kind='vehicle_deadline' OR (n.kind='stock_alert' AND COALESCE((SELECT json_extract(value,'$.materials') FROM settings WHERE key='features'),1)=1) OR n.kind IN ('inquiry_new','inquiry_status','inquiry_reminder'))`;
const notificationBaseFeatureGate=`(n.kind NOT IN ('job_time_request','job_time_review','job_break_reminder') OR CASE WHEN EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) THEN EXISTS(SELECT 1 FROM jobs j JOIN workspace_organizations o ON o.discipline=j.discipline JOIN workspace_organization_policies wp ON wp.organization_id=o.id WHERE j.id=n.resource_id AND json_extract(wp.features,'$.attendance')=1) ELSE COALESCE((SELECT json_extract(value,'$.attendance') FROM settings WHERE key='features'),1)=1 END) AND (CASE WHEN n.kind='eet_alert' AND EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) THEN EXISTS(SELECT 1 FROM workspace_organizations o JOIN workspace_organization_policies wp ON wp.organization_id=o.id WHERE o.discipline=n.resource_id AND wp.active=1 AND wp.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000 AND json_extract(wp.features,'$.finances')=1 AND json_extract(wp.features,'$.notifications')=1) WHEN n.kind='dispatch_message' AND EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) THEN EXISTS(SELECT 1 FROM dispatch_messages msg JOIN dispatch_conversations c ON c.id=msg.conversation_id JOIN workspace_organizations o ON o.discipline=c.discipline JOIN workspace_organization_policies wp ON wp.organization_id=o.id WHERE msg.id=n.resource_id AND wp.active=1 AND wp.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000 AND json_extract(wp.features,'$.dispatch')=1 AND json_extract(wp.features,'$.notifications')=1) WHEN EXISTS(SELECT 1 FROM workspaces WHERE state IN ('active','read_only')) AND n.kind LIKE 'job_%' THEN EXISTS(SELECT 1 FROM jobs j JOIN workspace_organizations o ON o.discipline=j.discipline JOIN workspace_organization_policies wp ON wp.organization_id=o.id WHERE j.id=n.resource_id AND wp.active=1 AND wp.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000 AND json_extract(wp.features,'$.jobs')=1 AND json_extract(wp.features,'$.notifications')=1 AND (n.kind<>'job_handoff' OR json_extract(wp.features,'$.jobHandoffs')=1) AND (n.kind<>'job_material' OR json_extract(wp.features,'$.subscriptions')=1) AND (n.kind<>'job_reminder' OR COALESCE((SELECT json_extract(value,'$.enabled') FROM settings WHERE key=CASE WHEN o.installation_id=(SELECT instance_id FROM installation_state WHERE singleton='primary') THEN 'material-reminders' ELSE 'workspace:'||o.id||':material-reminders' END),1)=1)) ELSE (${notificationLegacyFeatureGate}) END)`;
const notificationPreferenceGate="((n.kind='eet_alert' AND COALESCE(p.jobs,1)=1) OR (n.kind='dispatch_message') OR (n.kind LIKE 'job_%' AND COALESCE(p.jobs,1)=1) OR (n.kind LIKE 'attendance_%' AND COALESCE(p.attendance,1)=1) OR (n.kind='vehicle_deadline' AND COALESCE(p.jobs,1)=1) OR n.kind='stock_alert' OR n.kind IN ('inquiry_new','inquiry_status','inquiry_reminder'))";
const notificationGate=features=>notificationBaseFeatureGate+(features.finances===false?" AND n.kind<>'eet_alert'":'')+(!featureEnabled('fleetAlerts',features)?" AND n.kind<>'vehicle_deadline'":(!featureEnabled('fleetStk',features)?" AND NOT(n.kind='vehicle_deadline' AND n.title LIKE 'STK · %')":'')+(!featureEnabled('fleetVignette',features)?" AND NOT(n.kind='vehicle_deadline' AND n.title LIKE 'Dálniční známka · %')":''));
const pushKeys=env=>env.WEB_PUSH_PUBLIC_KEY&&env.WEB_PUSH_PRIVATE_KEY&&/^https:\/\//.test(env.PUBLIC_APP_URL||'')?{publicKey:env.WEB_PUSH_PUBLIC_KEY,privateKey:env.WEB_PUSH_PRIVATE_KEY,subject:env.PUBLIC_APP_URL}:null;
const notificationRows=(db,sql,...args)=>db.prepare(sql).bind(...args).all().then(r=>r.results);
const notificationRun=(db,sql,...args)=>db.prepare(sql).bind(...args).run();
// Atomic INSERT plus unique (event_key,user_id) makes each continuous break notify once.
// The same access gate is checked again by both inbox reads and push delivery.
export async function runJobBreakReminders(env,{now=Date.now()}={}){
 if(env._workspaceLicenseActive===false||await workspaceTransferFrozen(env))return {created:0};
 const flags=(await tenantFeaturePolicy(env,normalizeFeatures(JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(workspacePreferenceKey(env,'features')).first())?.value||'{}')))).features;
 const scope=env.WORKSPACE_ORGANIZATION_DISCIPLINE||null;
 const result=await env.DB.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at)
 SELECT lower(hex(randomblob(16))),n.event_key,n.user_id,n.kind,n.resource_id,'Pauza trvá déle než 30 minut','Nezapomněli jste znovu spustit práci? Otevřete zakázku a stiskněte Pokračovat.',?
 FROM (SELECT i.user_id,i.job_id resource_id,'job-break:'||i.id event_key,'job_break_reminder' kind FROM job_time_intervals i JOIN jobs job ON job.id=i.job_id WHERE i.kind='break' AND i.end_at IS NULL AND i.suspended_at IS NULL AND i.start_at<=? AND (? IS NULL OR job.discipline=?)) n
 LEFT JOIN notification_preferences p ON p.user_id=n.user_id
 WHERE ${notificationAccess} AND ${notificationGate(flags)} AND ${notificationPreferenceGate}`).bind(now,now-30*60000,scope,scope).run();
 return {created:result.meta.changes};
}
// One alert per team, severity and incident. No payment, customer or employee
// identifiers are exposed in a push preview. Recheck scope on inbox/delivery.
export async function runEetAlerts(env,now=Date.now(),profile=eetProfileInfo){
 if(env._workspaceLicenseActive===false||await workspaceTransferFrozen(env))return;
 const flags=(await tenantFeaturePolicy(env,normalizeFeatures(JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(workspacePreferenceKey(env,'features')).first())?.value||'{}')))).features;
 if(flags.finances===false||flags.notifications===false)return;
 for(const discipline of ['garden','irrigation']){
  if(env.WORKSPACE_ORGANIZATION_DISCIPLINE&&env.WORKSPACE_ORGANIZATION_DISCIPLINE!==discipline)continue;
  const status=await profile(env,discipline),company=discipline==='garden'?'Dr. Garden':'Dr. Závlaha';
  const add=async(key,title,body)=>{
   await env.DB.prepare(`INSERT OR IGNORE INTO notifications(id,event_key,user_id,kind,resource_id,title,body,created_at)
     SELECT lower(hex(randomblob(16))),?,n.user_id,n.kind,n.resource_id,?,?,?
     FROM (SELECT user_id,'eet_alert' kind,? resource_id FROM members) n
     LEFT JOIN notification_preferences p ON p.user_id=n.user_id
     WHERE ${notificationEetAccess} AND ${notificationPreferenceGate}`)
    .bind('eet:'+discipline+':'+key,title,company+' · '+body,now,discipline).run();
  };
  if(status.invalid)await add('invalid:'+Math.floor(now/86400000),'Neplatný certifikát EET','Zkontrolujte certifikát a nastavení.');
  if(status.expires){
   const days=Math.ceil((status.expires-now)/86400000);
   const limit=[1,7,30].find(d=>days<=d);
   if(limit)await add('expiry:'+status.expires+':'+limit,'Končí platnost certifikátu EET',new Date(status.expires).toLocaleDateString('cs-CZ',{timeZone:'Europe/Prague'}));
  }
  const problem=await env.DB.prepare(`SELECT count(*) n,min(o.created_at) oldest,
    max(CASE WHEN d.state='blocked' THEN 1 ELSE 0 END) blocked
    FROM eet_outbox o LEFT JOIN eet_submissions d ON d.op=o.operation_id
    WHERE o.discipline=? AND (d.state='blocked' OR (d.state IN ('retry','sending','pending') AND d.created<=?)
    OR (d.seq IS NULL AND o.state='review' AND ?=1 AND o.created_at<=?))`).bind(discipline,now-300000,+!!status.enabled,now-300000).first();
  // D1 (12/2026): obě větve hledají poslední stav EET každou minutu pro každou divizi.
  // Ponechte filtr kind + resource_id a řazení podle created_at kvůli indexu
  // notifications_kind_resource_created_idx. I bez chyby EET se jinak čte celá historie.
  if(problem.n){
   const hours=Math.floor((now-problem.oldest)/3600000);
   const level=hours>=44?44:hours>=24?24:hours>=12?12:0;
   // Escalate from first detection, then at 12, 24 and 44 hours.
   const last=await env.DB.prepare("SELECT event_key FROM notifications WHERE kind='eet_alert' AND resource_id=? AND (event_key LIKE ? OR event_key LIKE ?) ORDER BY created_at DESC LIMIT 1").bind(discipline,'eet:'+discipline+':wait:%','eet:'+discipline+':ok:%').first();
   const incident=last?.event_key.includes(':wait:')?last.event_key.split(':')[3]:String(now);
   await add('wait:'+incident+':'+level+':'+problem.blocked,problem.blocked?'EET odmítlo tržbu':'EET čeká na vyřízení',String(problem.n)+' · '+hours+' h');
  }else{
   const last=await env.DB.prepare("SELECT event_key FROM notifications WHERE kind='eet_alert' AND resource_id=? AND (event_key LIKE ? OR event_key LIKE ?) ORDER BY created_at DESC LIMIT 1").bind(discipline,'eet:'+discipline+':wait:%','eet:'+discipline+':ok:%').first();
   if(last?.event_key.includes(':wait:')&&status.enabled){
    const waiting=await env.DB.prepare("SELECT 1 FROM eet_outbox o LEFT JOIN eet_submissions d ON d.op=o.operation_id WHERE o.discipline=? AND (d.state<>'confirmed' OR (d.seq IS NULL AND o.state='review')) LIMIT 1").bind(discipline).first();
    if(!waiting)await add('ok:'+last.event_key.split(':')[3],'Fronta EET je vyřízená','Zkontrolujte potvrzení ve Financích.');
   }
  }
 }
}

export async function runScheduledBreakReminders(env){
 if(await workspaceTransferFrozen(env)||await env.DB.prepare("SELECT 1 FROM system_backups WHERE state='restoring' LIMIT 1").first())return;
 if(!(await env.DB.prepare("SELECT 1 FROM system_backups WHERE state='restoring' LIMIT 1").first()))await dispatchScheduledMessages(env);
 await runInquiryReminders(env);
 await runStockAlerts(env);
 for(const context of await workspaceScheduledContexts(env)){
  if(context._workspaceLicenseActive!==false){
   await pollComgate(context).catch(e=>console.warn('gateway_check',e.name));
   await deliverReceipts(context).catch(e=>console.warn('receipt_delivery',e.name));
  }
  await runAttendanceRules(context);await runJobBreakReminders(context);await runEetAlerts(context).catch(e=>console.warn('eet_alert_error',e.name));await dispatchNotifications(context);}
}
// Lock-screen previews are enabled by default; an explicit account opt-out stays in force. Never
// forward free-form notification bodies, job titles, notes, financial values,
// addresses, coordinates, telephone numbers, email addresses or resource IDs.
const pushPreviewPreferenceKey=userId=>'push-preview:'+userId;
const pushPreviewLabels={
 eet_alert:'Kontrola EET ve Financích',
 job_assigned:'Přiřazená zakázka',
 job_reminder:'Kontrola materiálu před realizací',
 job_handoff:'Převzetí zakázky',
 job_closeout_review:'Kontrola výkazu',
 job_checklist:'Chybí povinné kroky zakázky',
 job_status:'Změna stavu zakázky',
 job_material:'Chybí materiál k servisu',
 job_time_request:'Žádost o změnu pracovního času',
 job_time_review:'Rozhodnutí o pracovním čase',
 job_break_reminder:'Pauza trvá déle než 30 minut',
 attendance_start_reminder:'Připomínka příchodu',
 attendance_end_reminder:'Připomínka odchodu',
 attendance_missing_departure:'Chybí odchod z docházky',
 attendance_request:'Žádost o změnu docházky',
 attendance_review:'Rozhodnutí o docházce',
 vehicle_deadline:'Termín vozidla',
 inquiry_new:'Nová poptávka',
 inquiry_status:'Změna poptávky',
 inquiry_reminder:'Nepřevzatá poptávka',
 stock_alert:'Upozornění skladu',
 dispatch_message:'Nová zpráva v Dispečinku'
};
const pushPreviewExactTitles=new Set(['Nová zakázka','Změna zakázky','Změna zakázky – potvrďte převzetí','Změna termínu zakázky','Změna druhu zakázky','Pracovník je na cestě','Výkaz práce ke kontrole','Výkaz práce schválen','Výkaz byl vrácen k doplnění','Úprava účtovaného času','Urgentní Dispečink','Dlouho nepřevzatá poptávka','Žádost o docházku schválena','Žádost o docházku zamítnuta']);
const pushPreviewJobKinds={service:'Servis',installation:'Realizace',survey:'Zaměření',blowout:'Zazimování',maintenance:'Údržba zahrady',spring_start:'Jarní spuštění'};
function pushPreviewName(value){
 const name=String(value||'').normalize('NFC').trim().replace(/\s+/g,' ');
 // Only names from named subject fields. Unusual values (including arbitrary
 // numbers/contact details) are omitted; the type of event remains available.
 return name.length<=72&&/^[\p{L}\p{M} .’'&-]+$/u.test(name)?name:'';
}
export function buildNotificationPreview(row,language='cs'){
 if(!row?.preview_enabled)return null;
 const translate=value=>language==='ro-MD'?(pushPreviewTranslations[value]||value):value,base=pushPreviewLabels[row.kind];if(!base)return null;
 let title=base;
 if(pushPreviewExactTitles.has(row.title))title=row.title;
 // Only exact system-generated status suffixes, never the free-form prefix.
 if(row.kind==='job_status'&&row.title==='Změna stavu zakázky'){
  const end=String(row.body||'').split(' · ').at(-1);
  const status={Hotovo:'Zakázka dokončena',Probíhá:'Práce zahájena',Naplánováno:'Zakázka naplánována',Nedokončeno:'Zakázka nedokončena'};
  if(Object.hasOwn(status,end))title=status[end];
 }
 const subject=pushPreviewName(row.subject_name),type=Object.hasOwn(pushPreviewJobKinds,row.job_type)?translate(pushPreviewJobKinds[row.job_type]):'';
 const actor=pushPreviewName(row.event_actor_name);
 const body=[type,subject,actor&&actor!==subject?actor:''].filter(Boolean).join(' · ').slice(0,150)||translate('Otevřete Pracovní deník.');
 return {v:1,title:translate(title),body};
}

export async function dispatchNotifications(env){if(env.PLATFORM_CONTROL_URL){const policy=await tenantPolicy(env);if(!policy.active||!policy.modules.notifications)return {sent:0,skipped:'license'};}
 const flags=(await tenantFeaturePolicy(env,normalizeFeatures(JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(workspacePreferenceKey(env,'features')).first())?.value||'{}')))).features,notificationFeatureGate=notificationGate(flags)+(env.PLATFORM_CONTROL_URL&&!flags.dispatch?" AND n.kind<>'dispatch_message'":"");
 const keys=pushKeys(env),native=apnsConfiguration(env);if(!keys&&!native.configured)return;const transports=[...(keys?["'web'"]:[]),...(native.configured?["'apns'"]:[])].join(',');const transportGate="s.transport IN ("+transports+") AND (s.transport<>'apns' OR s.native_topic=?)";
 const now=Date.now(),db=env.DB;
 await notificationRun(db,`INSERT OR IGNORE INTO push_deliveries(id,notification_id,subscription_id) SELECT n.id||':'||s.id,n.id,s.id FROM notifications n JOIN push_subscriptions s ON s.user_id=n.user_id LEFT JOIN notification_preferences p ON p.user_id=n.user_id WHERE ${transportGate} AND NOT EXISTS(SELECT 1 FROM push_deliveries old WHERE old.id=n.id||':'||s.id) AND n.read_at IS NULL AND (n.kind<>'dispatch_message' OR NOT EXISTS(SELECT 1 FROM dispatch_reads dr WHERE dr.message_id=n.resource_id AND dr.user_id=n.user_id)) AND n.created_at>=s.created_at AND n.created_at>? AND ${notificationAccess} AND ${notificationFeatureGate} AND ${notificationPreferenceGate} ORDER BY n.created_at DESC LIMIT 100`,env.APNS_BUNDLE_ID||'',now-86400000);
 const rows=await notificationRows(db,`SELECT d.id AS delivery_id,d.attempts,s.id AS subscription_id,s.endpoint,s.p256dh,s.auth,s.transport,s.native_token,s.native_environment,s.native_topic,n.id AS notification_id,n.kind FROM push_deliveries d JOIN notifications n ON n.id=d.notification_id JOIN push_subscriptions s ON s.id=d.subscription_id AND s.user_id=n.user_id LEFT JOIN notification_preferences p ON p.user_id=n.user_id WHERE ${transportGate} AND d.state='pending' AND d.attempts<5 AND d.next_attempt_at<=? AND d.lease_until<? AND n.read_at IS NULL AND (n.kind<>'dispatch_message' OR NOT EXISTS(SELECT 1 FROM dispatch_reads dr WHERE dr.message_id=n.resource_id AND dr.user_id=n.user_id)) AND n.created_at>? AND ${notificationAccess} AND ${notificationFeatureGate} AND ${notificationPreferenceGate} ORDER BY n.created_at LIMIT 24`,env.APNS_BUNDLE_ID||'',now,now,now-86400000);
 const started=Date.now();
 for(let offset=0;offset<rows.length&&Date.now()-started<20000;offset+=4){await Promise.all(rows.slice(offset,offset+4).map(async row=>{
  const token=crypto.randomUUID(),id=row.subscription_id,deliveryId=row.delivery_id;
  const claim=await notificationRun(db,"UPDATE push_deliveries SET lease_token=?,lease_until=?,attempts=attempts+1 WHERE id=? AND state='pending' AND lease_until<? AND next_attempt_at<=? AND attempts<5",token,Date.now()+30000,deliveryId,Date.now(),Date.now());if(!claim.meta.changes)return;
  let status=0,reason='',expired=false;
  try{
   // Recheck the leased delivery and the CURRENT account preference just
   // before sending. Subjects are selected from specific existing fields.
   const current=await db.prepare(`SELECT n.kind,n.title,n.body,n.user_id,
    COALESCE((SELECT pv.value FROM settings pv WHERE pv.key='push-preview:'||n.user_id),'1')='1' AS preview_enabled,
    CASE WHEN n.kind LIKE 'job_%' THEN (SELECT j.job_type FROM jobs j WHERE j.id=n.resource_id) END AS job_type,
    CASE
     WHEN n.kind LIKE 'job_%' THEN (SELECT COALESCE(NULLIF(j.customer_name,''),(SELECT c.name FROM customers c WHERE c.id=j.customer_id AND c.deleted=0)) FROM jobs j WHERE j.id=n.resource_id)
     WHEN n.kind='dispatch_message' THEN (SELECT author.name FROM dispatch_messages msg JOIN members author ON author.user_id=msg.author_id WHERE msg.id=n.resource_id)
     WHEN n.kind IN ('attendance_request','attendance_review') THEN (SELECT subject.name FROM attendance_corrections c JOIN members subject ON subject.user_id=c.user_id WHERE c.id=n.resource_id)
     WHEN n.kind IN ('attendance_missing_departure','attendance_end_reminder') THEN (SELECT subject.name FROM attendance_shifts sh JOIN members subject ON subject.user_id=sh.user_id WHERE sh.id=n.resource_id)
     WHEN n.kind='attendance_start_reminder' THEN (SELECT subject.name FROM members subject WHERE subject.user_id=n.user_id)
     WHEN n.kind LIKE 'inquiry_%' THEN (SELECT trim(iq.first_name||' '||iq.last_name) FROM inquiry_directory iq WHERE iq.id=n.resource_id)
     WHEN n.kind='vehicle_deadline' THEN (SELECT v.name FROM vehicles v WHERE v.id=n.resource_id)
     WHEN n.kind='stock_alert' THEN (SELECT w.name FROM stock_alerts st JOIN stock_warehouses w ON w.id=st.warehouse_id WHERE st.id=n.resource_id)
    END AS subject_name,
    CASE WHEN n.kind='job_status' THEN (SELECT actor.name FROM jobs j JOIN members actor ON actor.user_id=j.updated_by WHERE j.id=n.resource_id AND n.event_key='job:'||j.id||':'||j.version||':status') END AS event_actor_name
    FROM push_deliveries d JOIN notifications n ON n.id=d.notification_id JOIN push_subscriptions s ON s.id=d.subscription_id AND s.user_id=n.user_id LEFT JOIN notification_preferences p ON p.user_id=n.user_id WHERE d.id=? AND d.lease_token=? AND ${transportGate} AND n.read_at IS NULL AND n.created_at>=s.created_at AND n.created_at>? AND (n.kind<>'dispatch_message' OR NOT EXISTS(SELECT 1 FROM dispatch_reads dr WHERE dr.message_id=n.resource_id AND dr.user_id=n.user_id)) AND ${notificationAccess} AND ${notificationFeatureGate} AND ${notificationPreferenceGate}`).bind(deliveryId,token,env.APNS_BUNDLE_ID||'',now-86400000).first();
   if(!current){await notificationRun(db,"UPDATE push_deliveries SET lease_until=0,lease_token=NULL WHERE id=? AND lease_token=?",deliveryId,token);return;}
   const preview=current.preview_enabled?buildNotificationPreview(current,await readLanguage(env,current.user_id)):null;
   const response=row.transport==='apns'?await sendAPNs(row,env,{breakReminder:row.kind==='job_break_reminder',preview}):await sendWebPush(row,keys,{title:row.kind==='dispatch_message'?'Dispečink':'Závlahový deník',body:row.kind==='job_break_reminder'?'Pauza trvá přes 30 minut. Nezapomněli jste znovu spustit práci?':'Máte nové upozornění. Otevřete aplikaci.',tag:row.kind==='job_break_reminder'?'zavlahy-pause':'zavlahy-inbox',url:'/?notifications=1',...(preview?{preview}:{})});status=response.status;reason=response.reason||'';expired=!!response.expired;
  }catch(error){if(row.transport==='apns'){reason='TransportError';}else{const info=pushDiagnostic(error);status=info.status||0;}}
  if(expired||status===404||status===410){await notificationRun(db,'DELETE FROM push_subscriptions WHERE id=?',id);return;}
  await notificationRun(db,"UPDATE push_deliveries SET state=?,next_attempt_at=?,last_error=?,lease_until=0,lease_token=NULL WHERE id=? AND lease_token=?",status>=200&&status<300?'sent':'pending',Date.now()+Math.min(3600000,30000*2**row.attempts),status>=200&&status<300?'':String(status)+':'+reason,deliveryId,token);
 }));}
}
// A target contains only IDs already authorised by notificationAccess; destination modules
// independently recheck access before showing any details.
function notificationTarget(row){
 const kind=row.kind,id=row.resource_id;
 if(kind==='eet_alert')return {page:'office',filter:'eet',discipline:id};
 if(kind==='dispatch_message')return {page:'dispatch',recordId:id};
 if(kind==='job_status'&&row.event_key?.startsWith('billed-time:'+id+':')){const recordId=row.event_key.split(':')[2];if(/^[-a-zA-Z0-9_]{1,100}$/.test(recordId))return {page:'jobs',jobId:id,filter:'forms',recordId};}
 if(kind.startsWith('job_'))return {page:'jobs',jobId:id};
 if(kind==='vehicle_deadline')return {page:'vehicles',recordId:id};
 if(kind.startsWith('inquiry_'))return {page:'inquiries',recordId:id};
 if(kind==='stock_alert'){
  if(row.target_job_id)return {page:'jobs',jobId:row.target_job_id};
  const warehouseId=row.target_warehouse_id;
  const prefix='balance:'+warehouseId+':';
  if(warehouseId&&id.startsWith(prefix))return {page:'stock',warehouseId,recordId:id.slice(prefix.length),filter:'shortages'};
  if(id.startsWith('inventory:'))return {page:'stock',warehouseId,recordId:id.slice(10),filter:'inventories'};
  if(id.startsWith('request:'))return {page:'stock',warehouseId,recordId:id.slice(8),filter:'requests'};
  return {page:'stock',warehouseId,filter:'shortages'};
 }
 if(kind.startsWith('attendance_')){
  const month=row.target_shift_start?new Date(row.target_shift_start).toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}).slice(0,7):undefined;
  return {page:'attendance',recordId:id,userId:row.target_user_id||(kind==='attendance_start_reminder'?id:undefined),month};
 }
 return null;
}
export async function handleNotifications(request,env,m,h){
 const notificationFeatureGate=notificationGate(h.features||normalizeFeatures({vehicles:false}))+(h.features?.dispatch===false?" AND n.kind<>'dispatch_message'":"");
 const {body,fail,json,one,all,execute}=h,url=new URL(request.url),path=url.pathname,method=request.method;
 if(path.startsWith('/api/notifications/native'))return handleNativeNotifications(request,env,m,h);
 const preferences=async()=>{const p=await one(env.DB,'SELECT jobs,attendance FROM notification_preferences WHERE user_id=?',m.user_id);const detail=await one(env.DB,'SELECT value FROM settings WHERE key=?',pushPreviewPreferenceKey(m.user_id));return {jobs:p?.jobs!==0,attendance:p?.attendance!==0,detailedPreview:(detail?.value??'1')==='1'};};
 if(path==='/api/notifications'&&method==='GET'){
  const cursor=url.searchParams.get('before');if(cursor&&(!/^\d{1,16}:[a-f0-9]{32}$/.test(cursor)||!Number.isSafeInteger(Number(cursor.split(':')[0]))))fail(400,'Neplatná stránka upozornění.');
  const filter=cursor?' AND (n.created_at<? OR (n.created_at=? AND n.id<?))':'',args=cursor?[Number(cursor.split(':')[0]),Number(cursor.split(':')[0]),cursor.split(':')[1]]:[];
  const rows=await all(env.DB,`SELECT n.*,sa.warehouse_id AS target_warehouse_id,sa.job_id AS target_job_id,COALESCE(ac.user_id,sh.user_id) AS target_user_id,COALESCE(sh.start_at,ac.proposed_start_at,ac.created_at) AS target_shift_start FROM notifications n LEFT JOIN stock_alerts sa ON n.kind='stock_alert' AND sa.id=n.resource_id LEFT JOIN attendance_corrections ac ON n.kind IN ('attendance_request','attendance_review') AND ac.id=n.resource_id LEFT JOIN attendance_shifts sh ON ((n.kind IN ('attendance_missing_departure','attendance_end_reminder') AND sh.id=n.resource_id) OR (ac.id IS NOT NULL AND sh.id=ac.shift_id)) WHERE n.user_id=? AND ${notificationAccess} AND ${notificationFeatureGate}${filter} ORDER BY n.created_at DESC,n.id DESC LIMIT 51`,m.user_id,...args),list=rows.slice(0,50),last=list.at(-1);
  // Keep the scoped inbox query below D1's expression-depth limit. Only enrich rows already authorised above.
  const actionIds=h.features?.jobHandoffs===false?[]:list.filter(r=>r.kind==='job_assigned').map(r=>r.id);
  const actions=new Map();
  if(actionIds.length){
   const candidates=await all(env.DB,`SELECT n.id,CASE WHEN n.kind='job_assigned' AND j.status<>'done' AND j.service_approval='confirmed' AND j.deleted=0 AND hand.status='pending' AND hand.revision=j.handoff_revision AND (j.assigned_to=n.user_id OR EXISTS(SELECT 1 FROM json_each(j.assigned_users) chosen WHERE chosen.value=n.user_id)) AND n.created_at>=COALESCE((SELECT MAX(e.at) FROM job_handoff_events e WHERE e.job_id=j.id AND e.user_id=n.user_id AND e.kind='requested' AND e.revision=j.handoff_revision),j.created_at) AND NOT EXISTS(SELECT 1 FROM notifications newer WHERE newer.kind='job_assigned' AND newer.resource_id=n.resource_id AND newer.user_id=n.user_id AND (newer.created_at>n.created_at OR (newer.created_at=n.created_at AND newer.event_key='job:'||j.id||':'||j.version||':assigned' AND newer.id<>n.id))) THEN json_object('jobVersion',j.version,'revision',j.handoff_revision,'version',hand.version) END AS handoff_action FROM notifications n JOIN jobs j ON j.id=n.resource_id JOIN job_handoffs hand ON hand.job_id=j.id AND hand.user_id=n.user_id WHERE n.user_id=? AND n.id IN (${actionIds.map(()=>'?').join(',')})`,m.user_id,...actionIds);
   for(const row of candidates)if(row.handoff_action)actions.set(row.id,JSON.parse(row.handoff_action));
  }
  const count=await one(env.DB,`SELECT COUNT(*) AS count FROM notifications n WHERE n.user_id=? AND n.read_at IS NULL AND ${notificationAccess} AND ${notificationFeatureGate}`,m.user_id);
  return json({notifications:list.map(r=>({id:r.id,kind:r.kind,resourceId:r.resource_id,title:r.title,body:r.body,createdAt:r.created_at,readAt:r.read_at,target:notificationTarget(r),handoffAction:actions.get(r.id)||null})),unread:count.count,nextCursor:rows.length>50?last.created_at+':'+last.id:null});
 }
 if(path==='/api/notifications/read'&&method==='POST'){
  const b=await body(request,4000);if(b.all!==true&&(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>50||b.ids.some(id=>typeof id!=='string'||!/^([a-f0-9]{32})$/.test(id))))fail(400,'Vyberte upozornění.');
  await execute(env.DB,`UPDATE notifications AS n SET read_at=? WHERE n.user_id=? AND n.read_at IS NULL AND ${notificationAccess} AND ${notificationFeatureGate}`+(b.all===true?'':` AND n.id IN (${b.ids.map(()=>'?').join(',')})`),Date.now(),m.user_id,...(b.all===true?[]:b.ids));return json({ok:true});
 }
 if(path==='/api/notifications/preferences'&&method==='GET')return json({preferences:await preferences(),publicKey:pushKeys(env)?.publicKey||null});
 if(path==='/api/notifications/preferences'&&method==='PUT'){
  const b=await body(request,1000);if(typeof b.jobs!=='boolean'||typeof b.attendance!=='boolean'||(b.detailedPreview!==undefined&&typeof b.detailedPreview!=='boolean')||Object.keys(b).some(k=>!['jobs','attendance','detailedPreview'].includes(k)))fail(400,'Zkontrolujte nastavení upozornění.');
  await env.DB.batch([env.DB.prepare('INSERT INTO notification_preferences(user_id,jobs,attendance) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET jobs=excluded.jobs,attendance=excluded.attendance').bind(m.user_id,+b.jobs,+b.attendance),...(b.detailedPreview===undefined?[]:[env.DB.prepare('INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1').bind(pushPreviewPreferenceKey(m.user_id),b.detailedPreview?'1':'0')])]);return json({preferences:await preferences()});
 }
 if(path==='/api/notifications/test'&&method==='POST'){
  const keys=pushKeys(env);if(!keys)fail(503,'Push oznámení nejsou nastavena.');const b=await body(request,3000);if(typeof b.endpoint!=='string')fail(400,'Nejdříve zapněte oznámení.');
  const sub=await one(env.DB,"SELECT * FROM push_subscriptions WHERE transport='web' AND endpoint=? AND user_id=?",b.endpoint,m.user_id);if(!sub)fail(404,'Zapněte oznámení v tomto zařízení.');
  const now=Date.now(),rate=await execute(env.DB,"INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(settings.value AS INTEGER)<?",'push-test:'+m.user_id,String(now),now-30000);if(!rate.meta.changes)fail(429,'Další zkoušku odešlete za půl minuty.');
  try{const detail=(await preferences()).detailedPreview,language=detail?await readLanguage(env,m.user_id):'cs',translate=value=>language==='ro-MD'?(pushPreviewTranslations[value]||value):value;await sendWebPush(sub,keys,{title:'Závlahový deník',body:'Zkušební oznámení funguje.',tag:'zavlahy-test',url:'/?notifications=1',...(detail?{preview:{v:1,title:translate('Zkušební oznámení'),body:translate('Ukázka: Servis · Testovací zákazník')}}:{})});}catch(error){const info=pushDiagnostic(error);if(info.status===404||info.status===410){await execute(env.DB,'DELETE FROM push_subscriptions WHERE id=?',sub.id);fail(503,'Přihlášení k oznámením vypršelo. Vypněte a znovu zapněte oznámení.',{code:'PUSH_EXPIRED'});}const hint=info.code==='PUSH_CRYPTO'?'Server nedokázal připravit oznámení.':info.code==='PUSH_NETWORK'?'Server se nemohl spojit se službou oznámení.':'Služba oznámení zprávu odmítla.';fail(503,hint+' Kód: '+info.code+(info.status?' / '+info.status:'')+(info.reason?' / '+info.reason:'')+'.',{code:info.code});}return json({ok:true});
 }
 if(path==='/api/notifications/subscription'&&method==='POST'){
  if(!pushKeys(env))fail(503,'Push oznámení zatím nejsou na serveru nastavena.');const b=await body(request,5000);let endpoint,dh,auth;
  try{endpoint=pushEndpoint(b.endpoint);dh=pushBytes(b.keys?.p256dh);auth=pushBytes(b.keys?.auth);if(dh.length!==65||dh[0]!==4||auth.length!==16)throw new Error();await crypto.subtle.importKey('raw',dh,{name:'ECDH',namedCurve:'P-256'},false,[]);}catch{fail(400,'Telefon neposlal platné přihlášení k oznámením.');}
  const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint))),v=>v.toString(16).padStart(2,'0')).join(''),now=Date.now();
  // Endpoint is an unguessable capability; a shared browser can explicitly move it to its new signed-in user.
  await execute(env.DB,'INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,created_at=CASE WHEN push_subscriptions.user_id<>excluded.user_id THEN excluded.created_at ELSE push_subscriptions.created_at END,updated_at=excluded.updated_at',id,m.user_id,endpoint,b.keys.p256dh,b.keys.auth,now,now);return json({ok:true});
 }
 if(path==='/api/notifications/subscription'&&['GET','DELETE'].includes(method)){
  const endpoint=url.searchParams.get('endpoint');if(!endpoint||endpoint.length>2048)fail(400,'Chybí přihlášení zařízení.');
  if(method==='GET'){const s=await one(env.DB,"SELECT id FROM push_subscriptions WHERE transport='web' AND endpoint=? AND user_id=?",endpoint,m.user_id);return json({subscribed:!!s});}
  await execute(env.DB,"DELETE FROM push_subscriptions WHERE transport='web' AND endpoint=? AND user_id=?",endpoint,m.user_id);return json({ok:true});
 }
 fail(404,'Upozornění nebylo nalezeno.');
}

// Native device registrations share the existing inbox, leases, preferences and
// delivery queue. They never create a second stream of business notifications.
async function handleNativeNotifications(request,env,m,h){
 const {body,fail,json,one,execute}=h,path=new URL(request.url).pathname,method=request.method,config=apnsConfiguration(env);
 if(path==='/api/notifications/native/config'&&method==='GET'){const p=await one(env.DB,'SELECT jobs,attendance FROM notification_preferences WHERE user_id=?',m.user_id);return json({...config,enabled:h.features?.notifications!==false,preferences:{jobs:p?.jobs!==0,attendance:p?.attendance!==0}});}
 const idValue=value=>{if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))fail(400,'Neplatné přihlášení telefonu.');return value;};
 if(path==='/api/notifications/native'&&method==='GET'){
  const id=idValue(new URL(request.url).searchParams.get('deviceId')),device=await one(env.DB,"SELECT id,updated_at FROM push_subscriptions WHERE id=? AND user_id=? AND transport='apns'",id,m.user_id);
  const last=device?await one(env.DB,'SELECT state,attempts,last_error FROM push_deliveries WHERE subscription_id=? ORDER BY rowid DESC LIMIT 1',id):null;
  return json({registered:!!device,deviceId:device?.id||null,lastDelivery:last?{state:last.state,attempts:last.attempts,error:last.last_error}:null});
 }
 if(path==='/api/notifications/native'&&method==='DELETE'){
  const b=await body(request,500),id=idValue(b.deviceId);await execute(env.DB,"DELETE FROM push_subscriptions WHERE id=? AND user_id=? AND transport='apns'",id,m.user_id);return json({ok:true});
 }
 if(!config.configured)fail(503,'Nativní push čeká na nastavení Apple Developer klíče na serveru.',{code:config.code});
 if(path==='/api/notifications/native'&&method==='POST'){
  const b=await body(request,2000);if(Object.keys(b).some(k=>!['token','environment','bundleId'].includes(k))||!['development','production'].includes(b.environment)||b.bundleId!==config.topic)fail(400,'Podepsaná aplikace neodpovídá nastavení push na serveru.');
  let token;try{token=apnsDeviceToken(b.token);}catch{fail(400,'Telefon neposlal platný APNs token.');}
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('apns|'+config.topic+'|'+b.environment+'|'+token)),id=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join(''),now=Date.now();
  await env.DB.batch([
   env.DB.prepare('DELETE FROM push_deliveries WHERE subscription_id=? AND EXISTS(SELECT 1 FROM push_subscriptions WHERE id=? AND user_id<>?)').bind(id,id,m.user_id),
   env.DB.prepare("INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at,updated_at,transport,native_token,native_environment,native_topic) VALUES(?,?,?,'','',?,?,'apns',?,?,?) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,created_at=CASE WHEN push_subscriptions.user_id<>excluded.user_id THEN excluded.created_at ELSE push_subscriptions.created_at END,updated_at=excluded.updated_at,native_token=excluded.native_token,native_environment=excluded.native_environment,native_topic=excluded.native_topic").bind(id,m.user_id,'apns:'+id,now,now,token,b.environment,config.topic)
  ]);return json({registered:true,deviceId:id});
 }
 if(path==='/api/notifications/native/test'&&method==='POST'){
  const b=await body(request,500),id=idValue(b.deviceId),device=await one(env.DB,"SELECT * FROM push_subscriptions WHERE id=? AND user_id=? AND transport='apns'",id,m.user_id);if(!device)fail(404,'Nejdříve zapněte oznámení v tomto telefonu.');
  const now=Date.now(),rate=await execute(env.DB,"INSERT INTO settings(key,value,version) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(settings.value AS INTEGER)<?",'native-push-test:'+m.user_id,String(now),now-30000);if(!rate.meta.changes)fail(429,'Další zkoušku odešlete za půl minuty.');
  let result;try{result=await sendAPNs(device,env,{test:true});}catch{fail(503,'Server se nespojil s APNs. Ověřte Apple klíč a spojení.',{code:'apns_transport_failed'});}
  if(result.expired)await execute(env.DB,'DELETE FROM push_subscriptions WHERE id=? AND user_id=?',id,m.user_id);
  if(result.status!==200)fail(503,'APNs zprávu odmítlo: '+result.status+(result.reason?' / '+result.reason:''),{code:'apns_provider_rejected'});
  return json({accepted:true,message:'APNs zprávu přijalo. Doručení do telefonu zatím není potvrzené.'});
 }
 fail(404,'Nativní upozornění nebylo nalezeno.');
}
