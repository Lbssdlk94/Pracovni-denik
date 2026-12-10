import test from 'node:test';import assert from 'node:assert/strict';
import {api} from '../worker/api.js';import {environment,people,request} from './fixtures.mjs';import {resolveMaterialLines} from '../worker/materials.js';
import {materialCsv,materialCsvExport,materialMapping,materialImportPreview,materialExportRows,materialCategorySuggestions} from '../web/material-import-model.js';
const ctx={waitUntil:p=>p.catch(()=>{})},call=(e,path,p=people.owner,method='GET',value,headers)=>api(request(path,p,method,value,headers),e,ctx),ok=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
async function setup(){const e=environment();await ok(await call(e,'/api/me'));for(const role of ['worker','reader','admin']){await ok(await call(e,'/api/invitations',people.owner,'POST',{email:people[role].email,role}));await ok(await call(e,'/api/me',people[role]));}return e;}
const base={name:'Izolovaná testovací položka',sku:'TEST-32',manufacturer:'Test',variant:'32 mm',categoryId:'mc_i_material-category-pipes',unit:'m',priceMinor:2500,purchasePriceMinor:1200,currency:'CZK',active:true,company:'both',note:'Test only',identifiers:[{type:'ean',value:'1234567890123'}],version:0};
test('Unified catalogue preserves metadata and hides purchase prices on every read for workers/readers',async()=>{const e=await setup();try{
 const saved=await ok(await call(e,'/api/materials/catalog/items/mc_i_test',people.owner,'PUT',base));assert.equal(saved.item.purchasePriceMinor,1200);assert.equal(saved.item.variant,'32 mm');
 const full=await ok(await call(e,'/api/materials/catalog'));assert.equal(full.items.find(i=>i.id==='mc_i_test').company,'both');
 for(const role of ['worker','reader']){for(const path of ['/api/materials/catalog','/api/materials']){const result=await ok(await call(e,path,people[role]));assert.ok(result.items.every(i=>!Object.hasOwn(i,'purchasePriceMinor')));}assert.equal((await call(e,'/api/materials/catalog/items/mc_i_test',people[role],'PUT',{...base,version:1})).status,403);assert.equal((await call(e,'/api/materials/catalog/batch',people[role],'POST',{items:[{...base,id:'mc_i_test',version:1}]})).status,403);}
 await ok(await call(e,'/api/materials/items/test',people.owner,'PUT',{name:base.name,sku:base.sku,categoryId:'material-category-pipes',unit:'m',priceMinor:2600,currency:'CZK',active:true,version:1}));const raw=e.sqlite.prepare("SELECT * FROM material_items WHERE id='test'").get();assert.equal(raw.purchase_price_minor,1200);assert.equal(JSON.parse(raw.catalog_details).variant,'32 mm');assert.equal(raw.catalog_company,'both');
 }finally{e.sqlite.close();}});
test('Batch uses existing revision writer, reports stale rows, does not repeat creations and preserves frozen prices',async()=>{const e=await setup();try{
 const item={...base,id:'mc_i_bulk'};let response=await ok(await call(e,'/api/materials/catalog/batch',people.owner,'POST',{items:[item]}));assert.equal(response.complete,true);
 const member={user_id:people.worker.id,role:'worker'},fail=(status,message)=>{throw Object.assign(Error(message),{status});};const lines=await resolveMaterialLines(e,member,[{itemId:item.id,itemVersion:1,quantity:1.25}],[],fail);assert.equal(lines[0].priceMinor,2500);assert.equal(lines[0].itemId,item.id);assert.equal(Object.hasOwn(lines[0],'purchasePriceMinor'),false);
 response=await ok(await call(e,'/api/materials/catalog/batch',people.owner,'POST',{items:[item]}));assert.equal(response.complete,false);assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM material_items WHERE id='bulk'").get().n,1);
 await ok(await call(e,'/api/materials/catalog/items/'+item.id,people.owner,'PUT',{...base,version:1,priceMinor:9999,active:false}));const frozen=await resolveMaterialLines(e,member,[{itemId:item.id,itemVersion:1,quantity:2}],lines,fail);assert.equal(frozen[0].priceMinor,2500);await assert.rejects(resolveMaterialLines(e,member,[{itemId:item.id,itemVersion:2,quantity:1}],[],fail));
 assert.equal(JSON.parse(e.sqlite.prepare("SELECT snapshot FROM material_item_revisions WHERE item_id='bulk' AND item_version=1").get().snapshot).priceMinor,2500);
 }finally{e.sqlite.close();}});
test('Parent categories reject cycles and explicit identifiers reject duplicates',async()=>{const e=await setup();try{
 for(const id of ['parent','child'])await ok(await call(e,'/api/materials/catalog/categories/mc_i_'+id,people.owner,'PUT',{name:id,active:true,sortOrder:1,version:0,parentId:id==='child'?'mc_i_parent':null}));
 assert.equal((await call(e,'/api/materials/catalog/categories/mc_i_parent',people.owner,'PUT',{name:'parent',active:true,sortOrder:1,version:1,parentId:'mc_i_child'})).status,400);
 assert.equal((await call(e,'/api/materials/catalog/items/mc_i_bad',people.owner,'PUT',{...base,identifiers:[{type:'ean',value:'x'},{type:'ean',value:'x'}]})).status,400);
 }finally{e.sqlite.close();}});
test('Import mapping preserves variants, detects duplicates/errors, uses existing IDs and exports safely',()=>{
 const categories=[{id:'mc_i_pipes',origin:'irrigation',name:'Potrubí',active:true}],old={...base,id:'mc_i_old',originalId:'old',origin:'irrigation',version:4,categoryId:'mc_i_pipes'};
 const input='Název;Kód / SKU;Kategorie;Výrobce;Rozměr / varianta;Jednotka;Prodejní cena;Firma\r\n"Izolovaná testovací položka";TEST-32;Potrubí;Test;32 mm;m;25,00;Obojí\r\nJiná varianta;TEST-32;Potrubí;Test;40 mm;m;27;Závlaha\r\nChyba;BAD;Neexistuje;;;ks;0;Garden';
 const table=materialCsv(input),preview=materialImportPreview(table,materialMapping(table.headers),{items:[old],categories});assert.deepEqual(preview.map(r=>r.kind),['existing','new','error']);assert.equal(preview[0].item.id,old.id);assert.equal(preview[0].item.purchasePriceMinor,1200);assert.equal(preview[1].item.variant,'40 mm');
 const repeated=materialImportPreview({headers:table.headers,rows:[table.rows[0],table.rows[0]]},materialMapping(table.headers),{items:[old],categories});assert.equal(repeated[1].kind,'duplicate');
 const exported=materialCsvExport(materialExportRows([{...old,name:'=HYPERLINK("bad")'}],categories));assert.ok(exported.includes("'=HYPERLINK"));assert.equal(materialCsv(exported).rows.length,1);
 assert.equal(materialExportRows([old],categories,{purchase:false})[0].includes('Nákupní cena'),false);
});
test('Category review only proposes suspicious pumps and does not change originals',()=>{const categories=[{id:'pump',origin:'irrigation',name:'Čerpací technika',active:true},{id:'pipes',origin:'irrigation',name:'Potrubí a hadice',active:true}];const items=[{id:'a',origin:'irrigation',categoryId:'pump',name:'PE potrubí 32 mm',sku:''},{id:'b',origin:'irrigation',categoryId:'pump',name:'Čerpadlo',sku:''}];const suggested=materialCategorySuggestions(items,categories);assert.equal(suggested.length,1);assert.equal(suggested[0].categoryId,'pipes');assert.equal(items[0].categoryId,'pump');});

test('Both companies use one shared item without copying it; Garden worker cannot read irrigation-only material',async()=>{const e=await setup();try{
 await ok(await call(e,'/api/companies/enable',people.owner,'POST',{confirm:true}));
 await ok(await call(e,'/api/materials/catalog/items/mc_i_shared',people.owner,'PUT',base,{'x-work-discipline':'all'}));
 await ok(await call(e,'/api/materials/catalog/items/mc_i_private',people.owner,'PUT',{...base,company:'irrigation',identifiers:[{type:'code128',value:'PRIVATE-FIXTURE'}]}, {'x-work-discipline':'all'}));
 await ok(await call(e,'/api/materials/catalog/categories/mc_g_cat',people.owner,'PUT',{version:0,name:'Garden test',sortOrder:0,active:true},{'x-work-discipline':'all'}));
 await ok(await call(e,'/api/materials/catalog/items/mc_g_garden',people.owner,'PUT',{...base,categoryId:'mc_g_cat',company:'garden',identifiers:[{type:'code128',value:'GARDEN-FIXTURE'}]},{'x-work-discipline':'all'}));
 e.sqlite.prepare("DELETE FROM member_disciplines WHERE user_id=? AND discipline='irrigation'").run(people.worker.id);
 const result=await ok(await call(e,'/api/materials/catalog?company=all',people.worker,'GET',undefined,{'x-work-discipline':'garden'}));assert.ok(result.items.some(i=>i.id==='mc_i_shared'));assert.ok(result.items.some(i=>i.id==='mc_g_garden'));assert.ok(!result.items.some(i=>i.id==='mc_i_private'));assert.ok(result.items.every(i=>!Object.hasOwn(i,'purchasePriceMinor')));assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM garden_material_items WHERE id='shared'").get().n,0);
 await ok(await call(e,'/api/jobs/garden-test',people.owner,'PUT',{title:'Garden report',version:0,status:'planned',assignedTo:people.worker.id,discipline:'garden'},{'x-work-discipline':'garden'}));
 const created=await ok(await call(e,'/api/jobs/garden-test/forms',people.worker,'POST',{id:'catalog-report',templateId:'internal',operationId:'create-catalog-report'},{'x-work-discipline':'garden'}));
 const listing=await ok(await call(e,'/api/jobs/garden-test/forms',people.worker,'GET',undefined,{'x-work-discipline':'garden'}));const doc=listing.documents.find(d=>d.id==='catalog-report');
 const saved=await ok(await call(e,'/api/jobs/garden-test/forms/catalog-report',people.worker,'PUT',{version:doc.version,submit:true,operationId:'save-catalog-report',answers:{materials:[{itemId:'mc_i_shared',itemVersion:1,quantity:3.5}]}},{'x-work-discipline':'garden'}));assert.equal(saved.document.answers.materials[0].priceMinor,2500);assert.equal(saved.document.answers.materials[0].quantity,3.5);
 }finally{e.sqlite.close();}});
test('External import IDs are unique and photos require manager plus current version',async()=>{const e=await setup();try{
 await ok(await call(e,'/api/materials/catalog/items/mc_i_external',people.owner,'PUT',{...base,externalId:'MWORK-TEST'}));assert.equal((await call(e,'/api/materials/catalog/items/mc_i_duplicate',people.owner,'PUT',{...base,externalId:'MWORK-TEST'})).status,409);
 const png=new Uint8Array([137,80,78,71,13,10,26,10]);const upload=person=>api(new Request('https://zavlahy.test/api/materials/catalog/items/mc_i_external/photo',{method:'PUT',headers:{'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email,'x-zavlahy-request':'1','x-material-version':'1','content-type':'image/png'},body:png}),e,ctx);
 assert.equal((await upload(people.worker)).status,403);const uploaded=await ok(await upload(people.owner));assert.equal(uploaded.version,2);assert.equal((await upload(people.owner)).status,409);assert.equal((await call(e,'/api/materials/catalog/items/mc_i_external/photo',people.worker)).status,200);assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM material_item_revisions WHERE item_id='external'").get().n,2);
 }finally{e.sqlite.close();}});

test('Recategorizing across company catalogues keeps the original item and report revision',async()=>{const e=await setup();try{
 await ok(await call(e,'/api/materials/catalog/categories/mc_g_cross',people.owner,'PUT',{name:'Garden category',active:true,sortOrder:0,version:0}));await ok(await call(e,'/api/materials/catalog/items/mc_i_move',people.owner,'PUT',base));
 const result=await ok(await call(e,'/api/materials/catalog/items/mc_i_move',people.owner,'PUT',{...base,version:1,categoryId:'mc_g_cross',company:'garden'}));assert.equal(result.item.id,'mc_i_move');assert.equal(result.item.categoryId,'mc_g_cross');const legacy=await ok(await call(e,'/api/materials',people.worker));assert.ok(!legacy.items.some(i=>i.id==='move'));
 const listing=await ok(await call(e,'/api/materials/catalog?company=garden'));assert.equal(listing.items.find(i=>i.id==='mc_i_move').categoryId,'mc_g_cross');assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM garden_material_items WHERE id='move'").get().n,0);assert.equal(JSON.parse(e.sqlite.prepare("SELECT snapshot FROM material_item_revisions WHERE item_id='move' AND item_version=1").get().snapshot).priceMinor,2500);
 const fail=(status,message)=>{throw Object.assign(Error(message),{status});};const lines=await resolveMaterialLines({...e,WORKSPACE_ORGANIZATION_DISCIPLINE:'garden'},{user_id:people.worker.id,role:'worker'},[{itemId:'mc_i_move',itemVersion:2,quantity:1}],[],fail);assert.equal(lines[0].categoryId,'mc_g_cross');
 }finally{e.sqlite.close();}});

test('Material detail stores document links and authorized PDF attachments without exposing storage keys or purchase price',async()=>{const e=await setup();try{
 const docs=[{name:'Schéma',url:'https://example.test/schema.pdf'}];
 const item='mc_i_document-detail',route='/api/materials/catalog/items/'+item;
 let saved=await ok(await call(e,route,people.owner,'PUT',{...base,documentation:docs}));
 assert.deepEqual(saved.item.documentation,docs);
 assert.equal((await call(e,route,people.owner,'PUT',{...base,version:1,documentation:[{name:'Bad',url:'javascript:void(0)'}]})).status,400);
 assert.equal((await call(e,route,people.owner,'PUT',{...base,version:1,documentation:[{name:'Bad',url:'https://user:pass@example.test/file.pdf'}]})).status,400);
 const path=route+'/documents/manual-1';
 const upload=(person,version=1,bytes='%PDF-1.4\n%%EOF\n')=>api(new Request('https://zavlahy.test'+path,{method:'PUT',headers:{'oai-authenticated-user-id':person.id,'oai-authenticated-user-email':person.email,'x-zavlahy-request':'1','x-material-version':String(version),'x-material-document-name':encodeURIComponent('Schéma.pdf'),'content-type':'application/pdf'},body:bytes}),e,ctx);
 assert.equal((await upload(people.worker)).status,403);
 assert.equal((await upload(people.owner,1,'not a pdf')).status,400);
 const attached=await ok(await upload(people.owner));assert.equal(attached.version,2);
 assert.equal((await upload(people.owner)).status,409);
 for(const person of [people.worker,people.reader]){
  const result=await ok(await call(e,'/api/materials/catalog',person));const found=result.items.find(i=>i.id===item);
  assert.deepEqual(found.documentation,docs);assert.equal(found.documentFiles[0].name,'Schéma.pdf');assert.equal(Object.hasOwn(found.documentFiles[0],'key'),false);assert.equal(Object.hasOwn(found,'purchasePriceMinor'),false);
  const download=await call(e,path,person);assert.equal(download.status,200);assert.equal(download.headers.get('content-type'),'application/pdf');
 }
 saved=await ok(await call(e,route,people.owner,'PUT',{...base,version:2}));assert.equal(saved.item.documentFiles.length,1);assert.deepEqual(saved.item.documentation,docs);
 }finally{e.sqlite.close();}});

test('Catalogue years preserve old items as 2026 and permit explicit 2027 without changing IDs',async()=>{const e=await setup();try{
 const old=await ok(await call(e,'/api/materials/catalog/items/mc_i_year_old',people.owner,'PUT',base));assert.equal(old.item.catalogYear,2026);
 const fresh=await ok(await call(e,'/api/materials/catalog/items/mc_i_year_new',people.owner,'PUT',{...base,sku:'TEST-2027',identifiers:[],catalogYear:2027}));assert.equal(fresh.item.catalogYear,2027);
 const read=await ok(await call(e,'/api/materials/catalog',people.worker));assert.equal(read.items.find(i=>i.id==='mc_i_year_old').catalogYear,2026);assert.equal(read.items.find(i=>i.id==='mc_i_year_new').catalogYear,2027);
 const update=await ok(await call(e,'/api/materials/catalog/items/mc_i_year_new',people.owner,'PUT',{...base,sku:'TEST-2027',identifiers:[],version:1}));assert.equal(update.item.catalogYear,2027);
 }finally{e.sqlite.close();}});

test('Import treats new supplier-year external IDs as distinct from historical SKU and preserves purchase price',()=>{
 const categories=[{id:'mc_i_2027',origin:'irrigation',name:'Materiál 2027 – Meandr',active:true}],old={...base,id:'mc_i_old',origin:'irrigation',catalogYear:2026,categoryId:'mc_i_2027'};
 const table=materialCsv('Externí ID;Název;Kód / SKU;Kategorie;Jednotka;Nákupní cena;Prodejní cena;Firma;Rok katalogu;Aktivní\nMEANDR-2027:TEST-32;Nová položka;TEST-32;Materiál 2027 – Meandr;m;12.34;1;Závlaha;2027;ano');
 const preview=materialImportPreview(table,materialMapping(table.headers),{items:[old],categories});assert.equal(preview[0].kind,'new');assert.equal(preview[0].item.catalogYear,2027);assert.equal(preview[0].item.purchasePriceMinor,1234);assert.equal(preview[0].item.priceMinor,100);assert.equal(preview[0].item.active,true);
});
