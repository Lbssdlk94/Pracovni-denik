import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('D1 – minutové kontroly EET a poptávek vyhledávají v indexu oznámení',()=>{
 const db=new DatabaseSync(':memory:');
 try {
  db.exec(`CREATE TABLE notifications(kind TEXT,resource_id TEXT,created_at INTEGER,event_key TEXT);
    CREATE TABLE inquiry_directory(id TEXT,assignee_id TEXT,status TEXT,created_at INTEGER);
    INSERT INTO inquiry_directory VALUES ('a',NULL,'open',1),('b',NULL,'open',2);
    INSERT INTO notifications VALUES ('eet_alert','garden',1,'wait:1'),('eet_alert','garden',2,'ok:2'),
      ('eet_alert','irrigation',3,'wait:3'),('inquiry_reminder','a',5,'reminder');`);
  const alerts=read('worker/notifications.js').match(/SELECT event_key FROM notifications WHERE kind='eet_alert'[^"]+/g);
  const reminders=read('worker/inquiries.js').match(/SELECT inquiries\.\* FROM inquiry_directory inquiries WHERE assignee_id IS NULL[^"]+/)[0];
  assert.ok(alerts?.length);
  const cases=[...alerts.map(sql=>[sql,['garden','wait:%','ok:%']]),[reminders,[10]]];
  const results=()=>cases.map(([sql,args])=>db.prepare(sql).all(...args));
  const before=results();
  assert.equal(before[0][0].event_key,'ok:2');
  assert.deepEqual(Array.from(before.at(-1),row=>row.id),['b','a']);
  db.exec(read('drizzle/0097_notification_lookup.sql'));
  assert.deepEqual(results(),before);
  for(const [sql,args] of cases){
   const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail).join('\n');
   assert.match(plan,/SEARCH (notifications|n) USING (COVERING )?INDEX notifications_kind_resource_created_idx/);
  }
 } finally {db.close();}
});
