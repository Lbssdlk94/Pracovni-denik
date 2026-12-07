import test from 'node:test';
import assert from 'node:assert/strict';
import {isHeaderLanguageSelect,showHeaderLanguage,installLanguageHeaderPreference,languageHeaderSettingsMarkup} from '../web/settings-ui.js';

function select(labels,attrs={}){
 return {hidden:false,options:labels.map(textContent=>({textContent})),matches:selector=>Object.keys(attrs).some(key=>selector.includes('['+key+']')),getAttribute:key=>attrs[key]||null,closest:()=>null};
}
test('Language preference hides only the language dropdown and restores it without changing selection',()=>{
 const language=select(['Čeština','Română'],{}),workspace=select(['Obě firmy','Závlaha','Garden'],{'data-workspace-filter':''}),other=select(['Praha','Tábor']);
 language.value='ro';
 assert.equal(isHeaderLanguageSelect(language),true);
 assert.equal(isHeaderLanguageSelect(workspace),false);
 assert.equal(isHeaderLanguageSelect(other),false);
 assert.equal(isHeaderLanguageSelect(select(['CZ','EN'],{'aria-label':'Jazyk'})),true);
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
 let session={installation:{id:'a'},user:{id:'one'}},handler;
 const elements=[language,workspace,other],root={contains:e=>elements.includes(e),querySelectorAll:()=>elements,addEventListener:(type,cb)=>{handler=cb;}};
 const previous=globalThis.MutationObserver;globalThis.MutationObserver=class{constructor(cb){this.cb=cb;}observe(){}disconnect(){}};
 try{
  const controller=installLanguageHeaderPreference(root,()=>session,storage);
  assert.equal(showHeaderLanguage(session,storage),false);
  assert.equal(language.hidden,true);assert.equal(workspace.hidden,false);assert.equal(other.hidden,false);
  handler({target:{checked:true,matches:()=>true}});
  assert.equal(showHeaderLanguage(session,storage),true);assert.equal(language.hidden,false);assert.equal(language.value,'ro');
  session={installation:{id:'a'},user:{id:'two'}};controller.apply();
  assert.equal(language.hidden,true);assert.equal(showHeaderLanguage(session,storage),false);
  const late=select(['Čeština','English']);elements.push(late);controller.apply();assert.equal(late.hidden,true);
  assert.match(languageHeaderSettingsMarkup(session),/data-show-header-language/);
  controller.disconnect();
 }finally{if(previous===undefined)delete globalThis.MutationObserver;else globalThis.MutationObserver=previous;}
});
