const gpsDozorCache=new Map();
export function gpsDozorVehicle(value,now=Date.now()){
 const p=value?.LastPosition,latitude=Number(p?.Latitude),longitude=Number(p?.Longitude),at=Date.parse(value?.LastPositionTimestamp);
 if(p?.Latitude==null||p?.Longitude==null||!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isFinite(at))return null;
 return {id:String(value.Code||'').slice(0,100),name:String(value.Name||'Vozidlo').slice(0,160),plate:String(value.SPZ||'').slice(0,32),position:{latitude,longitude},speed:Number.isFinite(Number(value.Speed))?Math.max(0,Number(value.Speed)):null,positionAt:at,stale:now-at>10*60000||at>now+5*60000};
}
export async function handleGpsDozor(request,env,m,h,features){
 if(!['owner','administrator','admin'].includes(m.role))h.fail(403,'Polohy vozidel jsou dostupné pouze správci.');
 if(features.location===false||features.jobMap===false)h.fail(403,'Mapa nebo poloha je vypnutá.');
 if(request.method!=='GET')h.fail(405,'Nepodporovaná operace.');
 if(!env.GPS_DOZOR_USER||!env.GPS_DOZOR_PASSWORD||!env.GPS_DOZOR_INSTALLATION_ID||env.GPS_DOZOR_INSTALLATION_ID!==env.INSTALLATION_ID)return h.json({configured:false,vehicles:[]});
 const key=env.INSTALLATION_ID+':'+env.GPS_DOZOR_USER,now=Date.now();let cache=gpsDozorCache.get(key);
 if(cache?.data&&now-cache.at<60000)return h.json({...cache.data,cached:true});
 if(cache?.retryAt>now)return h.json(cache.data?{...cache.data,degraded:true,error:cache.error}:{configured:true,vehicles:[],degraded:true,error:cache.error});
 if(!cache){cache={};gpsDozorCache.set(key,cache);if(gpsDozorCache.size>20)gpsDozorCache.delete(gpsDozorCache.keys().next().value);}
 if(!cache.flight)cache.flight=(async()=>{
 const bytes=new TextEncoder().encode(env.GPS_DOZOR_USER+':'+env.GPS_DOZOR_PASSWORD),authorization='Basic '+btoa(String.fromCharCode(...bytes));
 const get=async path=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);try{const r=await fetch('https://a1.gpsguard.eu/api/v1/'+path,{headers:{authorization,accept:'application/json'},signal:controller.signal,redirect:'manual'});if(r.status>=300&&r.status<400)throw Error('gps_redirect');if(!r.ok)throw Error([401,403].includes(r.status)?'gps_auth':r.status===429?'gps_rate':'gps_http_'+r.status);const values=JSON.parse(new TextDecoder().decode(await h.boundedBytes(r,1000000)));if(!Array.isArray(values))throw Error('gps_response');return values;}finally{clearTimeout(timer);}};
 const groups=env.GPS_DOZOR_GROUPS?String(env.GPS_DOZOR_GROUPS).split(',').map(Code=>({Code:Code.trim()})):await get('groups');if(groups.length>10)throw Error('gps_groups');
 const vehicles=[];for(const group of groups){if(!/^[a-zA-Z0-9_-]{1,100}$/.test(group.Code))throw Error('gps_group');for(const v of await get('vehicles/group/'+encodeURIComponent(group.Code))){const vehicle=gpsDozorVehicle(v);if(vehicle)vehicles.push(vehicle);if(vehicles.length>500)throw Error('gps_size');}}
 cache.at=Date.now();cache.retryAt=0;cache.error=null;cache.data={configured:true,fetchedAt:cache.at,vehicles:[...new Map(vehicles.map(v=>[v.id,v])).values()]};return cache.data;
 })().catch(e=>{cache.error=/^gps_(auth|rate|redirect|response|groups|group|size|http_\d{3})$/.test(e.message)?e.message:e.name==='AbortError'?'gps_timeout':'gps_connection';cache.retryAt=Date.now()+60000;return cache.data&&Date.now()-cache.at<3600000?{...cache.data,degraded:true,error:cache.error}:{configured:true,vehicles:[],degraded:true,error:cache.error};}).finally(()=>{cache.flight=null;});
 return h.json(await cache.flight);
}
