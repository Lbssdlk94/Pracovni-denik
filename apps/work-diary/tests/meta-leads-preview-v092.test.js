import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {INQUIRY_CONSENT,inquiryAllowsService} from '../web/inquiry-catalog.js';
import {previewMetaLeads,metaLeadClientToken,metaLeadPreviewSummary,META_LEAD_SOURCE,META_PREVIEW_LIMIT} from '../worker/meta-leads-preview.js';

const fixture=()=>JSON.parse(readFileSync(new URL('../docs/examples/web-0.9.2/meta-leads-synthetic.json',import.meta.url),'utf8'));
const sample=()=>{const input=fixture();input.records=input.records.slice(0,1);return input;};
function answer(row,name,value){row.field_data.find(f=>f.name===name).values=[value];}

test('synthetic form maps explicitly to existing inquiry shape; no invented fields',async()=>{
 const input=sample();answer(input.records[0],'email',' SAMPLE@EXAMPLE.INVALID ');
 const result=await previewMetaLeads(input),row=result.rows[0],candidate=row.candidate,v=candidate.value;
 assert.equal(row.status,'ready');assert.equal(result.mode,'dry-run');assert.equal(candidate.source,META_LEAD_SOURCE);
 assert.equal(v.category,'irrigation');assert.equal(v.serviceType,'service');assert.ok(inquiryAllowsService(v.category,v.serviceType));
 assert.equal(v.firstName,'TEST');assert.equal(v.lastName,'SYNTHETIC');assert.equal(v.email,'sample@example.invalid');assert.equal(v.emailKey,v.email);
 assert.equal(v.phoneKey,'000000000');assert.equal(v.company,'');assert.equal(v.address,'TEST STREET 0, TEST CITY');
 assert.equal(v.latitude,null);assert.equal(v.longitude,null);assert.equal(v.preferredDate,'');assert.deepEqual(v.extras,{area:'',water:''});
 assert.equal(candidate.consentEvidence.noticeText,INQUIRY_CONSENT);assert.equal(candidate.client_token,v.clientToken);assert.match(candidate.payload_hash,/^[a-f0-9]{64}$/);
 assert.equal(candidate.attribution.campaignId,'4000001');
});

test('same provider identity is stable for very large decimal IDs; no number conversion',async()=>{
 const a=await metaLeadClientToken('90071992547409931234567890'),b=await metaLeadClientToken('90071992547409931234567891');
 assert.notEqual(a,b);assert.match(a,/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.equal(a,await metaLeadClientToken('90071992547409931234567890'));
 await assert.rejects(metaLeadClientToken(9007199254740992),{code:'invalid_lead_id'});
});

test('identical rows and existing rows deduplicate without relying on contact name/email',async()=>{
 const input=sample();const original=structuredClone(input.records[0]);
 input.records.push(structuredClone(original),{...structuredClone(original),id:'3000004'});
 let result=await previewMetaLeads(input);
 assert.deepEqual(result.rows.map(row=>row.status),['ready','duplicate','ready']);
 assert.equal(result.rows[1].candidate,undefined);
 assert.notEqual(result.rows[0].candidate.client_token,result.rows[2].candidate.client_token);
 const {client_token,source,payload_hash}=result.rows[0].candidate;
 input.existing=[{client_token,source,payload_hash}];
 result=await previewMetaLeads(input);
 assert.deepEqual(result.rows.map(row=>row.status),['duplicate','duplicate','ready']);
 assert.equal(result.rows[0].code,'already_in_snapshot');
 assert.equal(result.byCampaign['4000001'].duplicate,2);
});

test('same lead with changed answer or remapped company blocks every valid candidate, not just later row',async()=>{
 const input=sample(),changed=structuredClone(input.records[0]);
 answer(changed,'message','Odlišná odpověď stejné poptávky.');input.records.push(changed);
 let result=await previewMetaLeads(input);
 assert.deepEqual(result.rows.map(row=>[row.status,row.candidate]),[['conflict',undefined],['conflict',undefined]]);
 input.records.pop();
 const old=(await previewMetaLeads(input)).rows[0].candidate;
 const {client_token,source,payload_hash}=old;input.existing=[{client_token,source,payload_hash}];
 input.mappings[0].category='garden';input.mappings[0].serviceType='maintenance';
 result=await previewMetaLeads(input);
 assert.equal(result.rows[0].code,'existing_identity_conflict');assert.equal(result.rows[0].candidate,undefined);
});

test('source namespace mismatch conflicts with existing inquiry instead of inserting new or matching by email',async()=>{
 const input=sample(),candidate=(await previewMetaLeads(input)).rows[0].candidate;
 input.existing=[{client_token:candidate.client_token,source:'public_form',payload_hash:candidate.payload_hash}];
 const result=await previewMetaLeads(input);assert.equal(result.rows[0].status,'conflict');assert.equal(result.rows[0].candidate,undefined);
});

test('field data order is immaterial, but changing campaign or consent version changes hash',async()=>{
 const input=sample(),first=(await previewMetaLeads(input)).rows[0].candidate;
 input.records[0].field_data.reverse();
 assert.equal((await previewMetaLeads(input)).rows[0].candidate.payload_hash,first.payload_hash);
 input.records[0].campaign_id='4000002';
 assert.notEqual((await previewMetaLeads(input)).rows[0].candidate.payload_hash,first.payload_hash);
 input.records[0].campaign_id='4000001';input.mappings[0].consent.noticeVersion='synthetic-v2';
 assert.notEqual((await previewMetaLeads(input)).rows[0].candidate.payload_hash,first.payload_hash);
});

test('missing, denied and ambiguous consent stop candidate creation',async()=>{
 for(const method of ['omitted','denied','multiple']){
  const input=sample(),record=input.records[0];
  if(method==='omitted')record.field_data=record.field_data.filter(a=>a.name!=='work_diary_consent');
  if(method==='denied')answer(record,'work_diary_consent','no');
  if(method==='multiple')record.field_data.find(a=>a.name==='work_diary_consent').values=['yes','no'];
  const row=(await previewMetaLeads(input)).rows[0];
  assert.equal(row.code,'consent_not_confirmed');assert.equal(row.candidate,undefined);
 }
});

test('incomplete contact or full name alone never becomes invented customer data',async()=>{
 const input=sample(),record=input.records[0];
 record.field_data=record.field_data.filter(a=>a.name!=='last_name');record.field_data.push({name:'full_name',values:['Synthetic Full Name']});
 const row=(await previewMetaLeads(input)).rows[0];assert.equal(row.status,'review');assert.equal(row.candidate,undefined);
});

test('invalid address/contact/date and ambiguous field mappings fail closed',async()=>{
 const fields=[['phone_number','+420 123'],['email','not an email'],['message','abc'],['street','']];
 for(const [field,value] of fields){
  const input=sample();answer(input.records[0],field,value);
  const row=(await previewMetaLeads(input)).rows[0];assert.equal(row.status,'review');assert.equal(row.candidate,undefined);
 }
 const input=sample();input.mappings[0].fieldMap.preferredDate='requested_date';input.records[0].field_data.push({name:'requested_date',values:['2026-02-30']});
 assert.equal((await previewMetaLeads(input)).rows[0].code,'invalid_preferred_date');
 input.records[0].field_data.find(a=>a.name==='requested_date').values=['2026-02-28','2026-03-01'];
 assert.equal((await previewMetaLeads(input)).rows[0].code,'ambiguous_field_value');
});

test('page and form must match exactly; a classification field in answers cannot reroute a lead',async()=>{
 const input=sample();input.records[0].field_data.push({name:'category',values:['garden']});
 assert.equal((await previewMetaLeads(input)).rows[0].candidate.value.category,'irrigation');
 input.records[0].page_id='1000002';const row=(await previewMetaLeads(input)).rows[0];
 assert.equal(row.code,'unknown_form');assert.equal(row.candidate,undefined);
});

test('invalid configuration and malformed snapshots cannot simulate a ready batch',async()=>{
 for(const update of [
  input=>input.synthetic=false,
  input=>input.mappings[0].category='both',
  input=>input.mappings[0].serviceType='planting',
  input=>input.mappings[0].source='public_form',
  input=>input.mappings[0].consent.noticeText='Unverified notice',
  input=>input.mappings[0].fieldMap.lastName='first_name',
  input=>input.mappings.push(structuredClone(input.mappings[0])),
  input=>input.existing=[{client_token:'invalid',source:META_LEAD_SOURCE,payload_hash:''}],
  input=>input.records=Array(META_PREVIEW_LIMIT.records+1).fill(input.records[0])
 ]){
  const input=sample();update(input);await assert.rejects(previewMetaLeads(input));
 }
});

test('malformed or incomplete duplicate in same batch blocks corresponding otherwise-ready candidate',async()=>{
 const input=sample(),broken=structuredClone(input.records[0]);
 broken.field_data=broken.field_data.filter(a=>a.name!=='work_diary_consent');input.records.push(broken);
 const result=await previewMetaLeads(input);assert.equal(result.rows[0].code,'batch_identity_conflict');assert.equal(result.rows[0].candidate,undefined);
 assert.equal(result.rows[1].code,'consent_not_confirmed');
});

test('extra Meta metadata fields, duplicates and excessive input are refused or dropped by contract',async()=>{
 const input=sample();input.records[0].field_data.push(structuredClone(input.records[0].field_data[0]));
 assert.equal((await previewMetaLeads(input)).rows[0].code,'invalid_field_data');
 input.records[0].field_data.pop();
 input.records[0].field_data.push({name:'extra',values:['x'.repeat(META_PREVIEW_LIMIT.fieldBytes+1)]});
 assert.equal((await previewMetaLeads(input)).rows[0].code,'invalid_field_data');
 input.records[0].field_data.pop();input.records[0].unexpected='not in contract';
 assert.equal((await previewMetaLeads(input)).rows[0].code,'invalid_record');
});

test('report counts validation outcomes; summaries omit contact values, token and hash, with no network access',async()=>{
 const previous=globalThis.fetch;globalThis.fetch=()=>{throw Error('External fetch must not be called');};
 try{
  const preview=await previewMetaLeads(fixture()),s=metaLeadPreviewSummary(preview),encoded=JSON.stringify(s);
  assert.deepEqual(s.counts,{ready:1,review:2,duplicate:1,conflict:0});assert.equal(s.byCategory.unmapped.review,1);
  assert.doesNotMatch(encoded,/TEST STREET|sample@example|000000000|payload_hash|clientToken|client_token|noticeText|acceptedValue/);
 }finally{globalThis.fetch=previous;}
});

test('local dry-run entry prints only redacted fixture summary; malformed arguments never activate anything',()=>{
 const path='docs/examples/web-0.9.2/meta-leads-synthetic.json',run=spawnSync(process.execPath,['scripts/preview-meta-leads.mjs',path],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);assert.equal(JSON.parse(run.stdout).counts.ready,1);assert.doesNotMatch(run.stdout,/example\.invalid|client_token/);
 const bad=spawnSync(process.execPath,['scripts/preview-meta-leads.mjs','--activate'],{encoding:'utf8'});
 assert.notEqual(bad.status,0);assert.equal(bad.stdout,'');
});
