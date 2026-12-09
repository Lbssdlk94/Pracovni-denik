import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {documentTemplates,documentWizardGroup,documentWizardSteps} from '../web/document-model.js';
import {validateFormAnswers} from '../web/form-schema.js';
import {buildFormPDF} from '../web/forms-pdf.js';

test('Mobile wizard keeps stable keyboard/material group and skips empty document sections',()=>{
 const templates=documentTemplates('irrigation'),working=templates.find(t=>t.id==='working'),internal=templates.find(t=>t.id==='internal'),service=templates.find(t=>t.id==='service');
 assert.deepEqual(documentWizardSteps(working),[0,1,2,5,6,7]);
 assert.deepEqual(documentWizardSteps(internal),[0,1,2,3,4,7]);
 assert.deepEqual(documentWizardSteps(service),[0,1,2,3,4,5,6,7]);
 assert.deepEqual(documentWizardSteps({questions:[{id:'one',type:'text'}]},{hasTime:false}),[0,7]);
 assert.equal(documentWizardGroup({id:'materials',type:'materials'}),2);
 assert.equal(documentWizardGroup({id:'signature',type:'signature'}),6);
});

test('PDF long multi-line item stays within page dimensions and repeats its table header',async()=>{
 const font=readFileSync(new URL('../web/protocol-font.ttf',import.meta.url));const original=globalThis.fetch;
 globalThis.fetch=async url=>{assert.equal(url,'./protocol-font.ttf?v=workspace-roles-v1');return new Response(font);};
 try{
  const q={id:'items',type:'items',label:'Položky'},template={name:'Dokument',kind:'internal',questions:[q]};
  // Valid 299-character item with 75 short newline-delimited description rows.
  const name=Array.from({length:75},(_,i)=>String(i+1).padStart(3,'0')).join('\n');
  const answers=validateFormAnswers(template,{items:[{name,quantity:1,unit:'ks'}]},{submit:true});
  const pdf=await buildFormPDF({id:'qa',day:'2026-12-09',companyName:'QA',discipline:'garden',template,answers,state:'draft'},{language:'cs'});
  assert(pdf.getNumberOfPages()>=2,'long table row must span pages');
  const pages=pdf.internal.pages.slice(1).map(lines=>lines.join('\n'));
  // All text origins must remain on their page, above the footer in the margin.
  for(const page of pages)for(const pos of page.matchAll(/(-?[0-9.]+) (-?[0-9.]+) Td/g)){
   assert(Number(pos[1])>=0&&Number(pos[1])<595,'text x origin outside A4');
   assert(Number(pos[2])>=0&&Number(pos[2])<842,'text y origin outside A4');
  }
  let itemLines=0;
  for(const page of pdf.internal.pages.slice(1))for(const chunk of page.filter(v=>v.includes('T* '))){
   const lineHeight=Number(chunk.match(/([0-9.]+) TL/)?.[1]),yOrigin=Number(chunk.match(/([0-9.]+) Td/)?.[1]),newlines=[...chunk.matchAll(/T\*/g)].length;
   assert(yOrigin-newlines*lineHeight>=40,'last line must remain above footer');
   itemLines+=newlines+1;
  }
  assert.equal(itemLines,75,'every item description line is rendered once');
  // Every page containing row data contains a repeated shaded table header.
  assert(pages[0].includes('498.8976377952756')); // 176 mm table width in points
  assert(pages[1].includes('498.8976377952756'));
 } finally {globalThis.fetch=original;}
});

test('Legacy service report explicitly warns on an unavailable photo and still creates readable PDF',async()=>{
 const {createServiceProtocolPDF}=await import('../web/service-protocol-pdf.js');
 const font=readFileSync(new URL('../web/protocol-font.ttf',import.meta.url)),original=globalThis.fetch;
 globalThis.fetch=async url=>{assert.equal(url,'./protocol-font.ttf?v=workspace-roles-v1');return new Response(font);};
 try{
  const entry={snapshot:{job:{id:'qa-service',title:'QA servis',status:'done'},report:{date:'2026-12-09',work:'QA provedená práce',photoIds:['missing-photo']},photos:[{id:'missing-photo',name:'nedostupna.jpg'}]}};
  const result=await createServiceProtocolPDF(entry,{loadPhoto:async()=>{throw Error('Fotografie není dostupná.');}});
  assert.deepEqual(result.warnings,['nedostupna.jpg']);
  assert.equal(result.blob.type,'application/pdf');assert(result.blob.size>1000);
  assert.match(await result.blob.slice(0,8).text(),/^%PDF-/);
  const controller=new AbortController();
  await assert.rejects(createServiceProtocolPDF(entry,{signal:controller.signal,loadPhoto:async()=>{controller.abort();throw new DOMException('Cancelled','AbortError');}}),{name:'AbortError'});
 }finally{globalThis.fetch=original;}
});
