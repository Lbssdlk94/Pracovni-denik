import {normalizeAddress,parseAddressCandidates,automaticCandidate} from '../web/nearby.js';
const customerGeocodeCache=new Map();let customerGeocodeBackoffUntil=0;
export async function customerAddressCandidates(env,address,h){
 const key=normalizeAddress(address),cached=customerGeocodeCache.get(key);if(cached&&cached.until>Date.now())return structuredClone(await cached.value);if(customerGeocodeBackoffUntil>Date.now())throw Error('geocode_unavailable');
 const value=fetchCustomerAddressCandidates(env,address,h);customerGeocodeCache.set(key,{value,until:Date.now()+900000});if(customerGeocodeCache.size>512)customerGeocodeCache.delete(customerGeocodeCache.keys().next().value);try{return structuredClone(await value);}catch(e){customerGeocodeCache.delete(key);if(e.status!==429)customerGeocodeBackoffUntil=Date.now()+30000;throw e;}
}
async function fetchCustomerAddressCandidates(env,address,h){
 try{await h.checkGeocodeRate(env);}catch(e){if(e.status!==429)throw e;await new Promise(r=>setTimeout(r,1200));await h.checkGeocodeRate(env);}const target=new URL('https://photon.komoot.io/api/');target.searchParams.set('q',address);target.searchParams.set('limit','5');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{const response=await fetch(target,{headers:{accept:'application/json','User-Agent':'ZavlahovyDenik/1.0'},signal:controller.signal});if(!response.ok)throw Error();return parseAddressCandidates(JSON.parse(new TextDecoder().decode(await h.boundedBytes(response,300000))));}finally{clearTimeout(timer);}
}
export async function fillCustomerAddressPositions(addresses,previous,env,h){
 const result=[];for(const value of addresses){const a={...value},old=previous.find(p=>p.id===a.id),key=normalizeAddress([a.address,a.city].filter(Boolean).join(', '));
 const same=old?.position&&a.position&&old.position.latitude===a.position.latitude&&old.position.longitude===a.position.longitude;
 const automatic=a.positionSource==='address'||same&&old.positionSource==='address';
 if(automatic&&(a.positionAddress||old?.positionAddress)!==key)delete a.position;
 if(a.position){a.positionSource=automatic?'address':'manual';if(automatic)a.positionAddress=key;else delete a.positionAddress;result.push(a);continue;}
 delete a.positionSource;delete a.positionAddress;
 if(h.features?.location!==false&&key){try{const candidate=automaticCandidate(await customerAddressCandidates(env,[a.address,a.city].filter(Boolean).join(', '),h));if(candidate?.precision==='address'){a.position={latitude:candidate.position.latitude,longitude:candidate.position.longitude};a.positionSource='address';a.positionAddress=key;}}catch{/* Saving a contact must remain possible without the geocoder. */}}
 result.push(a);
 }return result;
}
