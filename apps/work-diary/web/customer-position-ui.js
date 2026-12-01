import {validCoordinates} from './nearby.js?v=workspace-roles-v1';
import {parseMapPosition} from './map-links.js?v=workspace-roles-v1';
export function readAddressPosition(row){
 const value=row.querySelector('[data-address-position]').value;
 return value?parseMapPosition(value):null;
}
export function addressPositionMarkup(a,esc){
 const p=validCoordinates(a.position)?a.position:null,value=p?p.latitude+', '+p.longitude:'';
 return `<section class="customer-position"><strong>Přesná pozice</strong><p class="mini-empty" data-position-summary>${p?esc(value):'Nepovinné · pro navigaci ke vchodu nebo bráně.'}</p><input type="hidden" data-address-position value="${esc(value)}"><button type="button" class="btn small" data-position-open>${p?'Upravit bod na mapě':'Vybrat bod na mapě'}</button><button type="button" class="text-link" data-position-clear ${p?'':'hidden'}>Odebrat přesnou pozici</button><div data-position-editor hidden></div></section>`;
}
export function bindCustomerPositions({form,db,esc,signal,onChange}){
 const active=new Map();
 const dispose=row=>{active.get(row)?.();active.delete(row);};
 const observer=new MutationObserver(()=>{for(const row of active.keys())if(!row.isConnected)dispose(row);});
 observer.observe(form,{childList:true,subtree:true});
 signal.addEventListener('abort',()=>{observer.disconnect();for(const row of active.keys())dispose(row);},{once:true});
 form.addEventListener('click',event=>{
  const button=event.target.closest('[data-position-open],[data-position-clear]');if(!button)return;
  const row=button.closest('[data-contact-address]'),input=row.querySelector('[data-address-position]'),summary=row.querySelector('[data-position-summary]'),clear=row.querySelector('[data-position-clear]'),editor=row.querySelector('[data-position-editor]');
  if(button.hasAttribute('data-position-clear')){dispose(row);editor.hidden=true;input.value='';summary.textContent='Nepovinné · pro navigaci ke vchodu nebo bráně.';clear.hidden=true;row.querySelector('[data-position-open]').textContent='Vybrat bod na mapě';onChange();return;}
  if(!editor.hidden)return;
  editor.hidden=false;
  editor.innerHTML=`<p>Klepněte na místo vchodu nebo brány. Špendlík můžete přetáhnout.</p><div data-position-map style="height:320px;min-height:240px;isolation:isolate" aria-label="Mapa přesné pozice"></div><button type="button" class="btn small" data-position-find>Najít zadanou adresu</button><div data-position-results></div><label class="field">Souřadnice nebo odkaz z Apple Map<input data-position-coordinates maxlength="2000" placeholder="50.087, 14.421" autocomplete="off"></label><button type="button" class="btn small" data-position-import>Zobrazit souřadnice v mapě</button><p class="mini-empty" data-position-status role="status"></p><p class="mini-empty">Adresu vyhledává Photon. Mapový podklad © OpenStreetMap.</p><div class="actions"><button type="button" class="btn" data-position-cancel>Zrušit výběr</button><button type="button" class="btn primary" data-position-confirm disabled>Použít polohu</button></div>`;
  let map=null,marker=null,selected=readAddressPosition(row),alive=true,request=0;
  const status=editor.querySelector('[data-position-status]'),coords=editor.querySelector('[data-position-coordinates]'),confirm=editor.querySelector('[data-position-confirm]');
  const live=()=>alive&&row.isConnected&&!signal.aborted;
  const select=(p,pan=false)=>{if(!live()||!validCoordinates(p))return;selected={latitude:p.latitude,longitude:p.longitude};coords.value=p.latitude.toFixed(6)+', '+p.longitude.toFixed(6);confirm.disabled=false;status.textContent='Zkontrolujte bod a potvrďte „Použít polohu“.';
   if(map){const point=[p.latitude,p.longitude];if(marker)marker.setLatLng(point);else marker=L.marker(point,{draggable:true,title:'Přesná pozice – přesuňte na vchod nebo bránu',icon:L.divIcon({className:'job-map-pin',html:'<span>●</span>',iconSize:[36,38],iconAnchor:[18,38]})}).addTo(map).on('dragend',()=>{const p=marker.getLatLng().wrap();select({latitude:p.lat,longitude:p.lng});});if(pan)map.setView(point,18);}
  };
  active.set(row,()=>{alive=false;request++;map?.remove();});
  if(window.L){map=L.map(editor.querySelector('[data-position-map]'),{scrollWheelZoom:false}).setView(selected?[selected.latitude,selected.longitude]:[49.8,15.4],selected?18:7);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).on('tileerror',()=>{if(live())status.textContent='Podklad mapy se nenačetl. Můžete vložit souřadnice.';}).addTo(map);map.on('click',e=>{const p=e.latlng.wrap();select({latitude:p.lat,longitude:p.lng});});requestAnimationFrame(()=>{if(live())map.invalidateSize();});}
  else status.textContent='Mapa není dostupná. Můžete vložit souřadnice.';
  if(selected)select(selected);
  coords.oninput=()=>{confirm.disabled=true;};
  editor.querySelector('[data-position-import]').onclick=()=>{try{select(parseMapPosition(coords.value),true);}catch(e){status.textContent=e.message;}};
  editor.querySelector('[data-position-cancel]').onclick=()=>{dispose(row);editor.hidden=true;};
  confirm.onclick=()=>{if(!live()||!selected)return;input.value=selected.latitude+', '+selected.longitude;summary.textContent=input.value+' · uloží se se zákazníkem';clear.hidden=false;row.querySelector('[data-position-open]').textContent='Upravit bod na mapě';dispose(row);editor.hidden=true;onChange();};
  const find=editor.querySelector('[data-position-find]');
  find.onclick=async()=>{const address=[row.querySelector('[data-address-text]').value,row.querySelector('[data-address-city]').value].filter(Boolean).join(', ').trim();if(!address){status.textContent='Nejdříve vyplňte adresu nebo vložte souřadnice.';return;}const token=++request;find.disabled=true;status.textContent='Hledám adresu…';
   try{const data=await db.request('/api/customers/address-position',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address})});if(!live()||token!==request)return;const results=editor.querySelector('[data-position-results]');results.innerHTML=data.candidates.map((c,i)=>`<button class="btn small" type="button" data-position-candidate="${i}">${esc(c.label)}</button>`).join('');for(const b of results.querySelectorAll('[data-position-candidate]'))b.onclick=()=>select(data.candidates[Number(b.dataset.positionCandidate)].position,true);if(data.candidates.length===1){const p=data.candidates[0].position;if(map)map.setView([p.latitude,p.longitude],17);status.textContent='Adresa nalezena. Klepněte na přesné místo vchodu nebo brány.';}else if(data.candidates.length)status.textContent='Vyberte nalezenou adresu a upřesněte špendlík.';else status.textContent='Adresu se nepodařilo najít. Vyberte bod ručně nebo vložte souřadnice.';}
   catch(e){if(live())status.textContent=e.message||'Hledání se nepodařilo. Vyberte bod ručně.';}finally{if(live())find.disabled=false;}
  };
  if(!selected&&row.querySelector('[data-address-text]').value.trim())find.click();
 },{signal});
}
