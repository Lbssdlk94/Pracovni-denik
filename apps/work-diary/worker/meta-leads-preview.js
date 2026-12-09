// Off-platform fixture preview only. No database, fetch, credentials, notifications,
// or routes: the caller must separately design and authorize live ingestion.
import {INQUIRY_CONSENT,inquiryAllowsService} from '../web/inquiry-catalog.js';

export const META_LEAD_SOURCE='meta_lead_ads';
export const META_PREVIEW_LIMIT=Object.freeze({records:1000,forms:100,existing:5000,fields:64,valuesPerField:16,fieldBytes:4000});
const REQUIRED={firstName:80,lastName:80,phone:50,email:254,street:160,city:80,description:4000};
const OPTIONAL={company:160,zip:12,preferredDate:10};
const ALL_FIELDS={...REQUIRED,...OPTIONAL};
const id=value=>typeof value==='string'&&/^[1-9][0-9]{0,31}$/.test(value);
const fieldName=value=>typeof value==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const exactKeys=(value,allowed)=>plain(value)&&Object.keys(value).every(key=>allowed.includes(key));
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const bad=code=>{const e=new Error(code);e.code=code;throw e;};
function string(value,max,required=false){
 if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)||(required&&!value.trim()))bad('invalid_field_value');
 return value.trim();
}
const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
const digest=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
const hash=async value=>hex(await digest(JSON.stringify(value)));

// Stable across form mapping changes. Same lead cannot silently become a new inquiry
// if a form is remapped to another company or fetched a second time.
export async function metaLeadClientToken(leadId){
 if(!id(leadId))bad('invalid_lead_id');
 const bytes=(await digest(JSON.stringify(['work-diary',META_LEAD_SOURCE,leadId]))).slice(0,16);
 bytes[6]=(bytes[6]&0x0f)|0x80;bytes[8]=(bytes[8]&0x3f)|0x80;
 const key=hex(bytes);
 return [key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20)].join('-');
}

function mappingsByForm(mappings){
 if(!Array.isArray(mappings)||!mappings.length||mappings.length>META_PREVIEW_LIMIT.forms)bad('invalid_form_mappings');
 const index=new Map();
 for(const map of mappings){
  if(!exactKeys(map,['pageId','formId','source','category','serviceType','fieldMap','consent'])||!id(map.pageId)||!id(map.formId)||map.source!==META_LEAD_SOURCE||!['irrigation','garden'].includes(map.category)||!inquiryAllowsService(map.category,map.serviceType))bad('invalid_form_mapping');
  const fields=map.fieldMap;
  if(!exactKeys(fields,Object.keys(ALL_FIELDS))||Object.keys(REQUIRED).some(key=>!own(fields,key))||Object.values(fields).some(value=>!fieldName(value)))bad('invalid_field_mapping');
  const consent=map.consent;
  if(!exactKeys(consent,['field','acceptedValue','noticeVersion','noticeText'])||!fieldName(consent.field)||typeof consent.acceptedValue!=='string'||!consent.acceptedValue.trim()||consent.acceptedValue.length>160||consent.acceptedValue!==consent.acceptedValue.trim()||!fieldName(consent.noticeVersion)||consent.noticeText!==INQUIRY_CONSENT)bad('invalid_consent_mapping');
  if(new Set([...Object.values(fields),consent.field]).size!==Object.values(fields).length+1)bad('duplicate_field_mapping');
  const key=JSON.stringify([map.pageId,map.formId]);if(index.has(key))bad('duplicate_form_mapping');
  index.set(key,map);
 }
 return index;
}

function priorByToken(existing){
 if(!Array.isArray(existing)||existing.length>META_PREVIEW_LIMIT.existing)bad('invalid_existing_snapshot');
 const index=new Map();
 for(const row of existing){
  if(!exactKeys(row,['client_token','source','payload_hash'])||!uuid(row.client_token)||typeof row.source!=='string'||!row.source||row.source.length>100||typeof row.payload_hash!=='string'||!/^(?:[a-f0-9]{64})?$/.test(row.payload_hash)||index.has(row.client_token))bad('invalid_existing_snapshot');
  index.set(row.client_token,row);
 }
 return index;
}

function answers(record,form){
 if(!Array.isArray(record.field_data)||record.field_data.length>META_PREVIEW_LIMIT.fields)bad('invalid_field_data');
 const entries=new Map();
 for(const answer of record.field_data){
  if(!exactKeys(answer,['name','values'])||!fieldName(answer.name)||!Array.isArray(answer.values)||answer.values.length>META_PREVIEW_LIMIT.valuesPerField||entries.has(answer.name)||answer.values.some(value=>typeof value!=='string'||value.length>META_PREVIEW_LIMIT.fieldBytes||new TextEncoder().encode(value).length>META_PREVIEW_LIMIT.fieldBytes))bad('invalid_field_data');
  entries.set(answer.name,answer.values);
 }
 function one(name,max,required){
  if(!name)return '';
  const values=entries.get(name)||[];
  if(values.length>1)bad('ambiguous_field_value');
  return string(values[0]??'',max,required);
 }
 const consent=entries.get(form.consent.field)||[];
 if(consent.length!==1||consent[0]!==form.consent.acceptedValue)bad('consent_not_confirmed');
 const normalized={};
 for(const [key,max] of Object.entries(ALL_FIELDS))normalized[key]=one(form.fieldMap[key],max,own(REQUIRED,key));
 const {firstName,lastName,company,phone,street,city,zip,description,preferredDate}=normalized,email=normalized.email.toLowerCase(),phoneKey=phone.replace(/\D/g,'').slice(-9);
 if(!/^\+?[0-9 ()\-./]{6,50}$/.test(phone)||phoneKey.length<9||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)||zip&&!/^[0-9 ]{4,8}$/.test(zip)||description.length<8)bad('invalid_contact_or_request');
 if(preferredDate){
  const millis=Date.parse(preferredDate+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)||!Number.isFinite(millis)||new Date(millis).toISOString().slice(0,10)!==preferredDate)bad('invalid_preferred_date');
 }
 // Same normalized fields as the existing web/ingress inquiry model. No
 // coordinates, name splitting, inferred address, contact or consent.
 return {firstName,lastName,company,phone,phoneKey,email,emailKey:email,street,city,zip,address:[street,zip,city].filter(Boolean).join(', '),latitude:null,longitude:null,category:form.category,serviceType:form.serviceType,description,preferredDate,extras:form.category==='irrigation'?{area:'',water:''}:{gardenNote:''}};
}

// Normalize from the explicit mapping, never a company, consent or service asserted by
// a submitted form field. Ad/campaign IDs are local fixture attribution, not verified.
async function prepareRecord(record,rowIndex,forms){
 const base={index:rowIndex,status:'review',source:META_LEAD_SOURCE};
 if(!plain(record)||!id(record.id))return {...base,code:'invalid_lead_id'};
 const clientToken=await metaLeadClientToken(record.id);base.clientToken=clientToken;
 if(!exactKeys(record,['id','page_id','form_id','campaign_id','ad_id','field_data'])||!id(record.page_id)||!id(record.form_id)||own(record,'campaign_id')&&!id(record.campaign_id)||own(record,'ad_id')&&!id(record.ad_id))return {...base,code:'invalid_record'};
 const form=forms.get(JSON.stringify([record.page_id,record.form_id]));
 if(!form)return {...base,code:'unknown_form'};
 const attribution={pageId:record.page_id,formId:record.form_id,campaignId:record.campaign_id??null,adId:record.ad_id??null};
 const context={...base,category:form.category,serviceType:form.serviceType,attribution};
 try{
  const value={...answers(record,form),clientToken};
  const consentEvidence={noticeVersion:form.consent.noticeVersion,noticeText:form.consent.noticeText,acceptedValue:form.consent.acceptedValue};
  const payloadHash=await hash({source:META_LEAD_SOURCE,value,attribution,consentEvidence});
  return {...context,status:'ready',code:'candidate_only',candidate:{source:META_LEAD_SOURCE,client_token:clientToken,payload_hash:payloadHash,value,attribution,consentEvidence}};
 }catch(error){if(!error.code)throw error;return {...context,code:error.code};}
}

function mark(row,status,code){
 row.status=status;row.code=code;delete row.candidate;
}

export async function previewMetaLeads(input){
 if(!exactKeys(input,['synthetic','mappings','records','existing'])||input.synthetic!==true||!Array.isArray(input.records)||input.records.length>META_PREVIEW_LIMIT.records)bad('synthetic_preview_only');
 const forms=mappingsByForm(input.mappings),prior=priorByToken(input.existing??[]);
 const rows=[],byToken=new Map();
 for(let i=0;i<input.records.length;i++){
  const row=await prepareRecord(input.records[i],i+1,forms);rows.push(row);
  if(row.clientToken){if(!byToken.has(row.clientToken))byToken.set(row.clientToken,[]);byToken.get(row.clientToken).push(row);}
 }
 for(const [token,group] of byToken){
  const valid=group.filter(row=>row.candidate);
  if(!valid.length)continue;
  if(group.length!==valid.length||new Set(valid.map(row=>row.candidate.payload_hash)).size>1){
   valid.forEach(row=>mark(row,'conflict','batch_identity_conflict'));continue;
  }
  if(prior.has(token)){
   const previous=prior.get(token),same=previous.source===META_LEAD_SOURCE&&previous.payload_hash===valid[0].candidate.payload_hash;
   valid.forEach(row=>mark(row,same?'duplicate':'conflict',same?'already_in_snapshot':'existing_identity_conflict'));continue;
  }
  valid.slice(1).forEach(row=>mark(row,'duplicate','same_batch'));
 }
 const counts={ready:0,review:0,duplicate:0,conflict:0},byCategory={},byCampaign={};
 const increment=(bucket,key,status)=>{
  bucket[key]??={ready:0,review:0,duplicate:0,conflict:0};
  bucket[key][status]++;
 };
 for(const row of rows){
  counts[row.status]++;
  increment(byCategory,row.category||'unmapped',row.status);
  if(row.category)increment(byCampaign,row.attribution.campaignId||'unattributed',row.status);
 }
 return {mode:'dry-run',source:META_LEAD_SOURCE,records:rows.length,counts,byCategory,byCampaign,rows};
}

// CLI/report callers must use only this projection; it contains no personal
// fields, consent answer, deterministic client token or payload hash.
export function metaLeadPreviewSummary(result){
 const {rows,...summary}=result;
 return {...summary,rows:rows.map(({index,status,code,category,serviceType})=>({index,status,code,...(category?{category,serviceType}:{})}))};
}
