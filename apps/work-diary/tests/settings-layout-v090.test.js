import test from 'node:test';
import assert from 'node:assert/strict';
import {settingsDirectoryMarkup,settingsPage} from '../web/settings-ui.js';
import {DEFAULT_FEATURES} from '../web/features.js';

const pages=['team','jobs','inquiries','attendance','materials','stock','pricing','office','forms'];
const slots={pages,language:'<div id="language-fixture"></div>',roles:'<div id="role-preview-fixture"></div>',release:'<div id="release-fixture"></div>',notifications:'<div id="notice-fixture"></div>',drive:'<div id="drive-fixture"></div>',email:'<div id="email-fixture"></div>',invoice:'<div id="invoice-fixture"></div>',reminders:'<div id="reminder-fixture"></div>',operations:'<div id="operations-fixture"></div>',backup:'<div id="backup-fixture"></div>',recovery:'<div id="recovery-fixture"></div>'};
const session=role=>({user:{role},permissions:{manage:['owner','administrator','admin'].includes(role)},features:DEFAULT_FEATURES});
const categoryIds=html=>[...html.matchAll(/data-settings-category="([^"]+)"/g)].map(m=>m[1]);
const count=(html,needle)=>html.split(needle).length-1;

test('Owner settings contains the fourteen named categories and preserves each original module only once',()=>{
 const html=settingsDirectoryMarkup(session('owner'),slots);
 assert.deepEqual(categoryIds(html),['account','appearance','companies','roles','planning','attendance','stock','prices','finance','documents','notifications','integrations','backup-security','about']);
 for(const marker of ['language','role-preview','release','notice','drive','email','invoice','reminder','operations','backup','recovery'])assert.equal(count(html,'id="'+marker+'-fixture"'),1);
 assert.equal(count(html,'id="features-form"'),1);
 assert.equal(count(html,'data-password-policy'),1);
 assert.equal(count(html,'data-language-picker'),1);
 assert.equal(count(html,'<h1>'),1);
 for(const p of pages) assert.equal(count(html,'data-page="'+p+'"'),1);
});

test('Workers and readers retain only account, language, notifications, help and allowed recovery; never management slot contents',()=>{
 for(const role of ['worker','reader']){
  const html=settingsDirectoryMarkup(session(role),{...slots,roles:'',release:'',recovery:''});
  assert.deepEqual(categoryIds(html),['account','appearance','notifications','about']);
  for(const marker of ['drive','email','invoice','reminder','operations','backup'])assert.equal(count(html,'id="'+marker+'-fixture"'),0);
  assert.ok(!html.includes('data-password-policy'));
  assert.ok(!html.includes('features-form'));
  assert.ok(!html.includes('data-page="team"'));
  assert.ok(html.includes('data-password-self'));
 }
});

test('Management categories hide unavailable module shortcuts, retain licensed policy and existing owner-only feature gate',()=>{
 const html=settingsDirectoryMarkup({...session('admin'),license:{active:true}},{pages:['jobs']});
 assert.ok(html.includes('Super Admin'));
 assert.ok(!html.includes('features-form'));
 assert.ok(html.includes('data-page="jobs"'));
 assert.ok(!html.includes('data-settings-category="stock"'));
 assert.ok(!html.includes('data-settings-category="finance"'));
 assert.ok(!html.includes('data-password-policy'));
 assert.ok(!settingsPage(session('admin')).includes('id="feature-workCharges"'));
});
