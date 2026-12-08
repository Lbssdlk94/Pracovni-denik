import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectUI} from '../scripts/ui-catalog.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {translate,ROMANIAN_UI} from '../web/i18n.js';
import {checkUITranslations} from '../scripts/check-ui-translations.mjs';
test('all inventoried UI and server messages have Romanian translations',()=>assert(checkUITranslations()>6000));
test('future text and broken interpolation fail the build gate',()=>{
 assert.throws(()=>checkUITranslations({'Nová funkce':['web/example-ui.js']},{}),/Missing Romanian/);
 assert.throws(()=>checkUITranslations({'Záznam __VAR_0__':['web/example-ui.js']},{'Záznam __VAR_0__':'Înregistrare'}),/interpolation/);
});
test('critical worker and reader flows use reviewed terminology',()=>{
 for(const source of ['Budeš dnes řídit?','Jaké auto?','Potvrdit a zapsat příchod','Rychlé akce','Moje docházka','Dokončit práci','Deník realizace','Zapsat práci / materiál','PŘÍCHOD','ODCHOD','Čtenář','Pracovník']){
  assert.notEqual(translate(source,'ro-MD'),source,source);assert.equal(translate(source,'cs'),source);
 }
 assert.equal(translate('  Rychlé   akce  ','ro-MD'),'  Acțiuni rapide  ');
 assert.equal(translate('Kontakt:','ro-MD'),'Contact:');
});
test('templates preserve interpolated customer data, numbers and punctuation',()=>{
 const key=Object.keys(ROMANIAN_UI).find(k=>k.startsWith('Smazat ')&&k.includes('__VAR_0__')&&k.endsWith('?'));
 assert(key);const data='Zdeněk Částka + [filtr]';
 assert(translate(key.replace('__VAR_0__',data),'ro-MD').includes(data));
 assert.equal(translate('Krok 2 z 5','ro-MD'),'Pasul 2 din 5');
 assert.equal(translate('Zdeněk Částka, Lesní 15','ro-MD'),'Zdeněk Částka, Lesní 15');
});

test('Romanian dates retain the day and year on a restored Czech-rendered screen',()=>{assert.equal(translate('Pondělí 7. 12.','ro-MD'),'luni 7. 12.');assert.equal(translate('pondělí 7. prosince 2026','ro-MD'),'luni 7 decembrie 2026');});

test('future object labels, renderer functions and dynamic templates are inventoried',()=>{
 const root=mkdtempSync(join(tmpdir(),'diary-i18n-'))+'/';
 try{mkdirSync(root+'web');mkdirSync(root+'worker');writeFileSync(root+'web/future-ui.js',"export const future={label:'Budoucí akce',render:count=>`<h2>Nová obrazovka</h2><p>Počet záznamů: ${count}</p>`};");
 const inventory=collectUI(root);assert(inventory['Budoucí akce']);assert(inventory['Nová obrazovka']);assert(inventory['Počet záznamů: __VAR_0__']);assert.throws(()=>checkUITranslations(inventory,{}),/Missing Romanian/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
