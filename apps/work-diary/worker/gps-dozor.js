const gpsDozorCache=new Map();
export function gpsDozorVehicle(value,now=Date.now()){
 const p=value?.LastPosition,latitude=Number(p?.Latitude),longitude=Number(p?.Longitude),at=Date.parse(value?.LastPositionTimestamp);
 if(p?.Latitude==null||p?.Longitude==null||!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isFinite(at))return null;
 return {id:String(value.Code||'').slice(0,100),name:String(value.Name||'Vozidlo').slice(0,160),plate:String(value.SPZ||'').slice(0,32),position:{latitude,longitude},address:String(value.Address||value.LastAddress||p?.Address||'').slice(0,300),addressSource:'gps-dozor',speed:value.Speed!=null&&Number.isFinite(Number(value.Speed))?Math.max(0,Number(value.Speed)):null,positionAt:at,stale:now-at>10*60000||at>now+5*60000};
}
export async function handleGpsDozor(request,env,m,h,features){
 if(!['owner','administrator','admin'].includes(m.role))h.fail(403,'Polohy vozidel jsou dostupné pouze správci.');
 if(features.location===false||features.jobMap===false)h.fail(403,'Mapa nebo poloha je vypnutá.');
 if(request.method!=='GET')h.fail(405,'Nepodporovaná operace.');
 if(!env.GPS_DOZOR_USER||!env.GPS_DOZOR_PASSWORD||!env.GPS_DOZOR_INSTALLATION_ID||env.GPS_DOZOR_INSTALLATION_ID!==env.INSTALLATION_ID)return h.json({configured:false,vehicles:[]});
 const key=env.INSTALLATION_ID+':'+env.GPS_DOZOR_USER,now=Date.now();let cache=gpsDozorCache.get(key);
 if(cache?.data&&now-cache.at<60000)return h.json(await gpsPresentVehicles(env,{...cache.data,cached:true},h));
 if(cache?.retryAt>now)return h.json(await gpsPresentVehicles(env,cache.data?{...cache.data,degraded:true,error:cache.error}:{configured:true,vehicles:[],degraded:true,error:cache.error},h));
 if(!cache){cache={};gpsDozorCache.set(key,cache);if(gpsDozorCache.size>20)gpsDozorCache.delete(gpsDozorCache.keys().next().value);}
 if(!cache.flight)cache.flight=(async()=>{
 const bytes=new TextEncoder().encode(env.GPS_DOZOR_USER+':'+env.GPS_DOZOR_PASSWORD),authorization='Basic '+btoa(String.fromCharCode(...bytes));
 const get=async path=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);try{const r=await fetch('https://a1.gpsguard.eu/api/v1/'+path,{headers:{authorization,accept:'application/json'},signal:controller.signal,redirect:'manual'});if(r.status>=300&&r.status<400)throw Error('gps_redirect');if(!r.ok)throw Error([401,403].includes(r.status)?'gps_auth':r.status===429?'gps_rate':'gps_http_'+r.status);const values=JSON.parse(new TextDecoder().decode(await h.boundedBytes(r,1000000)));if(!Array.isArray(values))throw Error('gps_response');return values;}finally{clearTimeout(timer);}};
 const groups=env.GPS_DOZOR_GROUPS?String(env.GPS_DOZOR_GROUPS).split(',').map(Code=>({Code:Code.trim()})):await get('groups');if(groups.length>10)throw Error('gps_groups');
 const vehicles=[];for(const group of groups){if(!/^[a-zA-Z0-9_-]{1,100}$/.test(group.Code))throw Error('gps_group');for(const v of await get('vehicles/group/'+encodeURIComponent(group.Code))){const vehicle=gpsDozorVehicle(v);if(vehicle)vehicles.push(vehicle);if(vehicles.length>500)throw Error('gps_size');}}
 cache.at=Date.now();cache.retryAt=0;cache.error=null;cache.data={configured:true,fetchedAt:cache.at,vehicles:[...new Map(vehicles.map(v=>[v.id,v])).values()]};return cache.data;
 })().catch(e=>{cache.error=/^gps_(auth|rate|redirect|response|groups|group|size|http_\d{3})$/.test(e.message)?e.message:e.name==='AbortError'?'gps_timeout':'gps_connection';cache.retryAt=Date.now()+60000;return cache.data&&Date.now()-cache.at<3600000?{...cache.data,degraded:true,error:cache.error}:{configured:true,vehicles:[],degraded:true,error:cache.error};}).finally(()=>{cache.flight=null;});
 return h.json(await gpsPresentVehicles(env,await cache.flight,h));
}

export async function gpsMapPreferences(env){return (await env.DB.prepare("SELECT key,value,version FROM settings WHERE key LIKE 'gps-map:%'").all()).results||[];}
export async function gpsPresentVehicles(env,data,h){
 const settings=await gpsMapPreferences(env),now=Date.now(),vehicles=[];
 for(const row of data.vehicles||[]){const stored=settings.find(s=>s.key==='gps-map:'+row.id),prefs=stored?JSON.parse(stored.value):{},stale=now-row.positionAt>600000||row.positionAt>now+300000;vehicles.push({...row,name:prefs.name||row.name,color:/^#[0-9a-f]{6}$/i.test(prefs.color)?prefs.color:'#17664d',vehicleId:prefs.vehicleId||null,mapVersion:stored?.version||0,stale,motion:stale||row.speed==null?'unknown':row.speed>0?'moving':'stopped'});}
 return {...data,vehicles};
}
export async function handleGpsMapSettings(request,env,m,h,code){
 if(!['owner','administrator','admin'].includes(m.role))h.fail(403,'Nastavení mapy vozidel mění správce.');
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(code))h.fail(400,'Neplatný GPS kód vozidla.');
 const key='gps-map:'+code,old=await env.DB.prepare('SELECT value,version FROM settings WHERE key=?').bind(key).first();
 if(request.method==='GET')return h.json({settings:old?JSON.parse(old.value):{name:'',color:'#17664d',vehicleId:null},version:old?.version||0});
 if(request.method!=='PUT')h.fail(405,'Nepodporovaná operace.');
 const b=await h.body(request,2000);if(Object.keys(b).some(k=>!['name','color','vehicleId','version'].includes(k))||!Number.isInteger(b.version)||b.version<0||!/^#[0-9a-f]{6}$/i.test(b.color))h.fail(400,'Zkontrolujte barvu a verzi nastavení.');
 const next={name:h.cleanText(b.name||'',160),color:b.color,vehicleId:b.vehicleId||null};
 if(next.vehicleId&&!await env.DB.prepare('SELECT id FROM vehicles WHERE id=? AND archived_at IS NULL').bind(h.validId(next.vehicleId)).first())h.fail(400,'Vyberte dostupné vozidlo.');
 if(next.vehicleId&&(await gpsMapPreferences(env)).some(r=>r.key!==key&&JSON.parse(r.value).vehicleId===next.vehicleId))h.fail(409,'Toto auto už je propojeno s jinou GPS jednotkou.');
 const gate="EXISTS(SELECT 1 FROM members WHERE user_id=? AND role IN ('owner','administrator','admin')) AND (? IS NULL OR NOT EXISTS(SELECT 1 FROM settings linked WHERE linked.key LIKE 'gps-map:%' AND linked.key<>? AND json_extract(linked.value,'$.vehicleId')=?))",args=[m.user_id,next.vehicleId,key,next.vehicleId];
 const result=old?await env.DB.prepare('UPDATE settings SET value=?,version=version+1 WHERE key=? AND version=? AND '+gate).bind(JSON.stringify(next),key,b.version,...args).run():b.version===0?await env.DB.prepare('INSERT OR IGNORE INTO settings(key,value,version) SELECT ?,?,1 WHERE '+gate).bind(key,JSON.stringify(next),...args).run():null;
 if(!result?.meta.changes)h.fail(409,'Nastavení se změnilo. Obnovte vozidla a zkuste znovu.');return h.json({settings:next,version:b.version+1});
}
