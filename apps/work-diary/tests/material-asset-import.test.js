import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from '../web/fflate.js';
import {readAssetZip,planAssetImport,uploadAssetPlan,ASSET_ZIP_LIMIT} from '../web/material-asset-import.js';

const externalId='MEANDR-2027:QA test';
const idPath=encodeURIComponent(externalId);
const jpg=Uint8Array.of(255,216,255,217);
const pdf=strToU8('%PDF-1.4\n% Test fixture');
const zip=entries=>zipSync(entries,{level:0});
const photo='photos/'+idPath+'.jpg',doc='docs/'+idPath+'/Návod.pdf';
const item={id:'mc_i_qa',catalogYear:2027,externalId,name:'Synthetic catalogue material',version:3,hasPhoto:false,documentFiles:[],priceMinor:100};
test('ZIP: exact photo and PDF paths, signatures, UTF-8 names, and only the approved year',()=>{
 const assets=readAssetZip(zip({[photo]:jpg,[doc]:pdf}));
 assert.equal(assets.length,2);assert.equal(assets[0].externalId,externalId);assert.equal(assets[1].name,'Návod.pdf');
 const plan=planAssetImport(assets,[{...item,id:'old',catalogYear:2026},{...item,externalId:'OTHER'},item]);
 assert.deepEqual(plan.map(r=>r.item.id),['mc_i_qa','mc_i_qa']);assert.ok(plan.every(r=>!r.reason));
 assert.ok(planAssetImport(assets,[{...item,catalogYear:2026}]).every(r=>r.reason));
 assert.ok(planAssetImport(assets,[item,{...item,id:'duplicate'}]).every(r=>r.reason));
});
test('ZIP rejects unsafe paths, file types, size and label ambiguities',()=>{
 for(const path of ['../evil.jpg','photos/../evil.jpg','docs/'+idPath+'/../evil.pdf','docs/'+idPath+'/file.pdf.exe','photos/'+idPath.replace('%3A',':')+'.jpg','photos/'+encodeURIComponent('MEANDR-2026:X')+'.jpg','docs/'+idPath+'/sub\\evil.pdf','docs/'+idPath+'/file\u0000.pdf'])assert.throws(()=>readAssetZip(zip({[path]:jpg})),undefined,path);
 assert.throws(()=>readAssetZip(zip({[photo]:pdf})));
 assert.throws(()=>readAssetZip(zip({[doc]:jpg})));
 assert.throws(()=>readAssetZip(new Uint8Array(ASSET_ZIP_LIMIT+1)));
 assert.throws(()=>readAssetZip(zipSync({[doc]:new Uint8Array(10*1024*1024+1)})));
 assert.throws(()=>readAssetZip(zipSync(Object.fromEntries(Array.from({length:6},(_,i)=>[doc.replace('Návod','Manual'+i),new Uint8Array(9*1024*1024).fill(1)])))));
});
test('preview never overwrites photo or a same-named document and rejects duplicates',()=>{
 const assets=readAssetZip(zip({[photo]:jpg,[doc]:pdf}));
 assert.ok(planAssetImport(assets,[{...item,hasPhoto:true,documentFiles:[{name:'NÁVOD.pdf',size:pdf.length}]}]).every(r=>r.reason));
 assert.match(planAssetImport(assets,[{...item,documentFiles:[{name:'Návod.pdf',size:pdf.length+1}]}])[1].reason,/jinou velikost/);
 assert.ok(planAssetImport([assets[0],{...assets[0],path:photo.replace('.jpg','.png')}],[item]).every(r=>r.reason));
});
test('upload only sends original photo and document requests in item-version sequence, never price or year',async()=>{
 const writes=[],assets=readAssetZip(zip({[photo]:jpg,[doc]:pdf})),plan=planAssetImport(assets,[item]);
 const result=await uploadAssetPlan(plan,{request:async(path,opts)=>{writes.push([path,opts]);return {version:Number(opts.headers['x-material-version'])+1};},uuid:()=> 'test-doc'});
 assert.equal(result.succeeded,2);assert.equal(result.failures.length,0);
 assert.deepEqual(writes.map(([path,opts])=>[path,opts.method,opts.headers['x-material-version'],opts.headers['content-type']]),[['/api/materials/catalog/items/mc_i_qa/photo','PUT','3','image/jpeg'],['/api/materials/catalog/items/mc_i_qa/documents/test-doc','PUT','4','application/pdf']]);
 assert.equal(writes[1][1].headers['x-material-document-name'],encodeURIComponent('Návod.pdf'));assert.deepEqual(writes[0][1].body,jpg);
 assert.throws(()=>planAssetImport(null,[item]));
 await assert.rejects(()=>uploadAssetPlan([{...plan[0],item:{...item,catalogYear:2026}}],{request:()=>assert.fail('wrong year written')}));
});
test('version conflicts stop that material; access revocation, cancellation and network errors stop remaining writes',async()=>{
 const rows=planAssetImport(readAssetZip(zip({[photo]:jpg,[doc]:pdf})),[item]);
 let called=0;
 const r=await uploadAssetPlan(rows,{request:async()=>{called++;throw Object.assign(Error('changed'),{status:409});}});
 assert.equal(called,1);assert.equal(r.succeeded,0);assert.equal(r.failures.length,2);
 const cancelled=await uploadAssetPlan(rows,{allowed:()=>false,request:()=>assert.fail('cancelled')});
 assert.equal(cancelled.remaining,2);assert.equal(cancelled.stopped,true);
 const denied=await uploadAssetPlan(rows,{request:async()=>{throw Object.assign(Error('forbidden'),{status:403});}});
 assert.equal(denied.stopped,true);assert.equal(denied.succeeded,0);
});
