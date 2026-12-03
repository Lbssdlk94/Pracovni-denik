import test from 'node:test';
import assert from 'node:assert/strict';
import {api} from '../worker/api.js';
import {runJobBreakReminders,runScheduledBreakReminders,dispatchNotifications} from '../worker/notifications.js';
import {apnsPayload} from '../worker/apns.js';
import {environment,people,request} from './fixtures.mjs';
const ctx={waitUntil:p=>p.catch(()=>{})};
async function setup(){
 const env=environment(),call=async(path,person=people.owner,method='GET',body)=>{const response=await api(request(path,person,method,body),env,ctx);assert.equal(response.status,200,await response.clone().text());return response.json();};
 await call('/api/me');await call('/api/invitations',people.owner,'POST',{email:people.worker.email,role:'worker'});await call('/api/me',people.worker);
 await call('/api/jobs/a',people.owner,'PUT',{version:0,title:'Oprava',assignedTos:[people.worker.id],status:'planned'});
 const start=Date.now()-31*60000;await call('/api/jobs/a/time/actions',people.worker,'POST',{operationId:'start-pause',action:'break',at:start,workers:[{userId:people.worker.id,version:0}]});
 return {env,call,start};
}
test('Break reminder appears at thirty minutes once per interval, only for its worker; resuming removes stale reminders',async()=>{
 const {env,call,start}=await setup();assert.equal((await runJobBreakReminders(env,{now:start+30*60000-1})).created,0);
 assert.equal((await runJobBreakReminders(env,{now:start+30*60000})).created,1);assert.equal((await runJobBreakReminders(env)).created,0);
 const inbox=await call('/api/notifications',people.worker);const reminder=inbox.notifications.find(n=>n.kind==='job_break_reminder');assert.ok(reminder);assert.equal(reminder.resourceId,'a');assert.match(reminder.body,/Pokračovat/);
 assert.equal((await call('/api/notifications')).notifications.some(n=>n.kind==='job_break_reminder'),false);
 await call('/api/jobs/a/time/actions',people.worker,'POST',{operationId:'resume',action:'work',at:Date.now(),workers:[{userId:people.worker.id,version:1}]});
 assert.equal((await call('/api/notifications',people.worker)).notifications.some(n=>n.kind==='job_break_reminder'),false);
 assert.equal((await runJobBreakReminders(env)).created,0);
 await call('/api/jobs/a/time/actions',people.worker,'POST',{operationId:'second-pause',action:'break',at:Date.now()+1,workers:[{userId:people.worker.id,version:2}]});
 assert.equal((await runJobBreakReminders(env,{now:Date.now()+31*60000})).created,1);
});
test('Disabled notifications, user preferences, assignment removal and ended attendance prevent break reminders',async()=>{
 for(const change of ["INSERT INTO settings(key,value,version) VALUES('features','{\"notifications\":false}',1)","INSERT INTO settings(key,value,version) VALUES('features','{\"attendance\":false}',1)","INSERT INTO notification_preferences(user_id,jobs,attendance) VALUES('worker-id',0,1)","UPDATE jobs SET assigned_to='',assigned_users='[]' WHERE id='a'","UPDATE attendance_shifts SET end_at=start_at+60000"]){
  const {env}=await setup();env.sqlite.exec(change);assert.equal((await runJobBreakReminders(env)).created,0,change);
 }
});
test('Scheduled runner works without an HTTP request, and native pause alert contains a reminder without private job data',async()=>{
 const {env}=await setup();await runScheduledBreakReminders(env);assert.equal(env.sqlite.prepare("SELECT count(*) n FROM notifications WHERE kind='job_break_reminder'").get().n,1);
 assert.match(apnsPayload(false,true).aps.alert.body,/30 minut/);assert.doesNotMatch(JSON.stringify(apnsPayload(false,true)),/Oprava|worker-id/);
});
test('A resumed interval cannot enqueue a pending push even when its reminder already exists',async()=>{
 const {env,call}=await setup();await runJobBreakReminders(env);
 const n=env.sqlite.prepare("SELECT id FROM notifications WHERE kind='job_break_reminder'").get();
 env.sqlite.prepare("INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at,updated_at) VALUES('test-device',?,'https://fcm.googleapis.com/fcm/send/test','unused','unused',0,0)").run(people.worker.id);
 await call('/api/jobs/a/time/actions',people.worker,'POST',{operationId:'resume',action:'work',at:Date.now(),workers:[{userId:people.worker.id,version:1}]});
 env.WEB_PUSH_PUBLIC_KEY='key';env.WEB_PUSH_PRIVATE_KEY='key';env.PUBLIC_APP_URL='https://example.com';await dispatchNotifications(env);
 assert.equal(env.sqlite.prepare('SELECT count(*) n FROM push_deliveries WHERE notification_id=?').get(n.id).n,0);
});
