import test from 'node:test';
import assert from 'node:assert/strict';
import {environment,people,request} from './fixtures.mjs';
import {api} from '../worker/api.js';
import {checklistTemplates,checklistProgress,formTemplateApplies,formVisibleQuestions,normalizeFormTemplate,validateFormAnswers} from '../web/form-schema.js';
import {documentSignatureHash} from '../web/document-model.js';
const ctx={waitUntil:p=>p.catch(()=>{})},id=()=>crypto.randomUUID();
async function setup(fn){
 const e=environment(),call=(path,who=people.owner,method='GET',b)=>api(request(path,who,method,b),e,ctx),ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
 try{
  await ok(await call('/api/me'));for(const role of ['worker','reader','admin']){await ok(await call('/api/invitations',people.owner,'POST',{email:people[role].email,role:role==='admin'?'administrator':role}));await ok(await call('/api/me',people[role]));}
  await ok(await call('/api/jobs/i',people.owner,'PUT',{version:0,title:'Syntetický servis',jobType:'service',assignedTo:people.worker.id,status:'planned'}));
  await ok(await call('/api/jobs/g',people.owner,'PUT',{version:0,title:'Syntetická údržba',jobType:'maintenance',assignedTo:people.worker.id,status:'planned'}));
  e.sqlite.prepare("UPDATE jobs SET discipline='irrigation' WHERE id='i'").run();e.sqlite.prepare("UPDATE jobs SET discipline='garden' WHERE id='g'").run();
  const create=async(job,templateId,doc)=>{const r=await ok(await call('/api/jobs/'+job+'/forms',people.worker,'POST',{id:doc,templateId,documentSystem:2,operationId:id()}));return r.documents.find(d=>d.id===doc);};
  const save=(job,d,answers,who=people.worker,extra={})=>call('/api/jobs/'+job+'/forms/'+d.id,who,'PUT',{version:d.version,answers,operationId:id(),submit:true,...extra});
  await fn({e,call,ok,create,save});
 }finally{e.sqlite.close();}
}
test('Six edit-ready checklist presets per company, actual work-kind scoping and no mandatory default',()=>setup(async({call,ok,create})=>{
 const names={irrigation:['Nová realizace','Běžný servis','Jarní spuštění','Zazimování','Předání zakázky','Kontrola technického stavu'],garden:['Údržba zahrady','Sečení trávníku','Výsadba','Údržba záhonů','Realizace zahrady','Předání zakázky']};
 for(const company of ['irrigation','garden']){
  const tpl=checklistTemplates(company);assert.deepEqual(tpl.map(t=>t.name),names[company]);for(const t of tpl){assert.equal(t.company,company);assert.equal(t.active,true);assert.equal(t.automatic,false);assert.equal(t.required,false);assert.ok(t.questions.some(q=>q.proof==='inspection'));}
  const data=await ok(await call('/api/forms/templates?company='+company));assert.deepEqual(data.templates.filter(t=>t.id.startsWith('checklist-')).map(t=>t.name),names[company]);
 }
 const i=await ok(await call('/api/jobs/i/forms',people.worker)),g=await ok(await call('/api/jobs/g/forms',people.worker));
 assert.ok(i.templates.some(t=>t.id==='checklist-irrigation-service'));assert.ok(!i.templates.some(t=>t.id==='checklist-irrigation-installation'||t.id.startsWith('checklist-garden-')));
 assert.ok(g.templates.some(t=>t.id==='checklist-garden-mowing'));assert.ok(!g.templates.some(t=>t.id.startsWith('checklist-irrigation-')));
 assert.equal((await call('/api/jobs/i/forms',people.worker,'POST',{id:'wrong',operationId:id(),templateId:'checklist-garden-mowing'})).status,400);
 assert.equal((await call('/api/jobs/i/forms',people.worker,'POST',{id:'wrong-type',operationId:id(),templateId:'checklist-irrigation-installation'})).status,400);
 const d=await create('g','checklist-garden-mowing','one');assert.equal(d.companyName,'Dr. Garden');assert.equal(d.template.company,'garden');
 assert.equal(formTemplateApplies(d.template,{discipline:'garden',jobType:'maintenance'}),true);
}));
test('Conditional fields are normalized left to right and required yes differs from an answered no',()=>{
 const t=normalizeFormTemplate({name:'Kontrola',kind:'checklist',questions:[{id:'start',type:'yesno',label:'Začít',required:true,completion:'yes'},{id:'detail',type:'select',label:'Druh',options:['x'],condition:{field:'start',value:'yes'}},{id:'photo',type:'photos',label:'Foto',required:true,condition:{field:'detail',value:'x'}}]});
 const source={start:'no',detail:'x',photo:['stale']};
 assert.deepEqual([...formVisibleQuestions(t,source)],['start']);
 assert.deepEqual(validateFormAnswers(t,source,{submit:true}),{start:'no',detail:null,photo:null});
 assert.deepEqual(checklistProgress(t,source),{total:1,completed:0,percent:0,missing:[{id:'start',label:'Začít'}]});
 assert.equal(checklistProgress(t,{start:'yes',detail:'x'}).percent,50);
 assert.equal(checklistProgress(t,{start:'yes',detail:'x',photo:['p']}).percent,100);
});
test('Manager archives editable checklist template without rewriting completed snapshots or stock',()=>setup(async({e,call,ok,create,save})=>{
 const template={id:'my-checklist',version:0,kind:'checklist',company:'irrigation',name:'Vlastní kontrola',active:true,automatic:false,required:true,stage:'finish',jobTypes:['service'],questions:[{id:'check',type:'yesno',label:'Kontrola',required:true,completion:'yes',proof:'inspection'},{id:'note',type:'text',label:'Poznámka',required:true,condition:{field:'check',value:'no'}}]};
 assert.equal((await call('/api/forms/templates',people.worker,'PUT',template)).status,403);
 await ok(await call('/api/forms/templates',people.owner,'PUT',template));
 let d=await create('i','my-checklist','custom');const clock=e.sqlite.prepare('SELECT version FROM stock_clock WHERE id=1').get().version;
 d=(await ok(await save('i',d,{check:'no',note:'Nedokončeno'},people.worker,{stockConfirmed:true}))).document;
 assert.equal(d.checklistProgress.percent,50);assert.equal(d.stockConfirmed,false);assert.equal(e.sqlite.prepare('SELECT version FROM stock_clock WHERE id=1').get().version,clock);
 d=(await ok(await save('i',d,{check:'yes'}))).document;assert.equal(d.checklistProgress.percent,100);
 const archived=(await ok(await call('/api/forms/templates',people.owner,'PUT',{...template,name:'Historická šablona',version:1,archived:true}))).template;assert.equal(archived.active,false);
 const history=await ok(await call('/api/forms/templates/my-checklist/history?company=irrigation'));assert.equal(history.revisions.length,2);assert.equal(history.revisions[1].before.name,template.name);
 const data=await ok(await call('/api/jobs/i/forms',people.worker));assert.equal(data.documents.find(x=>x.id==='custom').template.name,template.name);assert.ok(!data.templates.some(t=>t.id==='my-checklist'));
 assert.equal((await call('/api/jobs/i/forms',people.worker,'POST',{id:'archived',operationId:id(),templateId:'my-checklist'})).status,400);
}));
const png1='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const png2='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S0AAAAASUVORK5CYII=';
test('Checklist signature verifies actual PNG, content binding, proof metadata and immutable signed revision',()=>setup(async({call,ok,create,save})=>{
 const t={id:'signed-list',version:0,kind:'checklist',name:'Podepsaná kontrola',company:'irrigation',active:true,stage:'finish',jobTypes:['service'],questions:[{id:'work',type:'text',label:'Popis',required:true},{id:'signature',type:'signature',label:'Podpis zákazníka',required:true}]};
 await ok(await call('/api/forms/templates',people.owner,'PUT',t));let d=await create('i',t.id,'signed');
 const bad={work:'Hotovo',signature:'data:image/png;base64,AA=='};
 assert.equal((await save('i',d,bad,people.worker,{checklistContentHash:await documentSignatureHash(d.template,bad,[]),checklistSignatures:{signature:{name:'Testovací podpis',nonce:id()}}})).status,400);
 const answers={work:'Hotovo',signature:png1};
 assert.equal((await save('i',d,answers,people.worker,{checklistContentHash:'bad',checklistSignatures:{signature:{name:'Testovací podpis',nonce:id()}}})).status,409);
 d=(await ok(await save('i',d,answers,people.worker,{checklistContentHash:await documentSignatureHash(d.template,answers,[]),checklistSignatures:{signature:{name:'Testovací podpis',nonce:id()}}}))).document;
 assert.equal(d.checklistProgress.percent,100);assert.ok(d.checklistSignatures.signature.at);assert.equal(d.checklistSignatures.signature.name,'Testovací podpis');
 assert.equal((await save('i',d,{...answers,work:'Změna'},people.owner)).status,409);
 assert.equal((await save('i',d,{...answers,work:'Změna'},people.owner,{newChecklistRevision:true})).status,400);
 const next={work:'Nová revize',signature:png2};
 d=(await ok(await save('i',d,next,people.owner,{newChecklistRevision:true,checklistContentHash:await documentSignatureHash(d.template,next,[]),checklistSignatures:{signature:{name:'Druhý podpis',nonce:id()}}}))).document;assert.equal(d.checklistRevision,2);
 const history=await ok(await call('/api/jobs/i/forms/signed/history'));assert.equal(history.revisions[0].answers.signature,png1);assert.equal(history.revisions[1].answers.signature,png2);
}));
