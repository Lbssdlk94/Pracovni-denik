// The login form uses the same session, password flow and translations as the
// workspace. Leave existing/offline accounts and special entry links to app.js.
import * as db from './cloud.js?v=startup-v1';
import {createAccessUI} from './access-ui.js?v=attendance-gps-v2';
import {createWorkspaceRecoveryUI} from './workspace-recovery-ui.js?v=attendance-gps-v2';

const root=document.querySelector('#app');
const scripts=document.querySelector('#workspace-scripts').content;
const main=scripts.querySelector('script[type=module]').src;
const leaflet=scripts.querySelector('script[defer]').src;
let loading;
const early=new AbortController();
let preloaded=false;
function preloadMain(){
  if(preloaded)return;
  preloaded=true;
  const link=document.createElement('link');
  link.rel='modulepreload';
  link.href=main;
  document.head.append(link);
}
function workspace(){
  if(!loading){
    const map=document.createElement('script');
    const ready=new Promise(resolve=>{map.onload=map.onerror=resolve;});
    map.src=leaflet;
    document.head.append(map);
    preloadMain();
    loading=ready.then(()=>import(main)).then(module=>{
      early.abort();
      return module;
    });
  }
  return loading;
}

async function login(error){
  root.dataset.loginEntry='true';
  const esc=value=>{
    const span=document.createElement('span');
    span.textContent=String(value??'');
    return span.innerHTML.replaceAll('"','&quot;').replaceAll("'",'&#39;');
  };
  const access=createAccessUI({
    app:root,db,esc,
    onBeforeSwitch:async id=>(await workspace()).beforeAccountSwitch(id),
    onReady:async ()=>(await workspace()).enterFromAccess()
  });
  // Start fetching while the user is entering credentials, never on a timer.
  if(!navigator.connection?.saveData)root.addEventListener('input',preloadMain,{once:true,signal:early.signal});
  const form=access.login(error);
  root.querySelector('main')?.insertAdjacentHTML('beforeend',createWorkspaceRecoveryUI({db,esc}).markup());
  const recovery=root.querySelector('[data-workspace-recovery-open]');
  if(recovery)recovery.onclick=async()=>{
    try{await (await workspace()).openLoginRecovery();}
    catch(e){root.querySelector('.access-error').textContent=e.message;}
  };
  await form;
}

async function init(){
  const params=new URLSearchParams(location.search);
  if(globalThis.webkit?.messageHandlers?.workDiaryState || location.hash || !navigator.onLine ||
     (location.search && params.get('login')!=='1'))return workspace();
  window.addEventListener('workspace-access-reset',()=>location.reload(),{signal:early.signal});
  window.addEventListener('hashchange',()=>location.reload(),{signal:early.signal});
  if(params.get('login')==='1')return login();
  if(navigator.serviceWorker?.controller || await db.hasLocalSession())return workspace();
  try{await db.connect();}
  catch(error){
    if(error.status===401 && error.code!=='connection_timeout'){
      await db.lockSession({sessionExpired:true}).catch(()=>{});
      return login(error);
    }
  }
  return workspace();
}
init().catch(async()=>{
  delete root.dataset.loginEntry;
  try{await workspace();}
  catch{
    const retry=document.createElement('button');
    retry.className='btn';
    retry.textContent='Zkusit znovu';
    retry.onclick=()=>location.reload();
    root.replaceChildren(retry);
  }
});
