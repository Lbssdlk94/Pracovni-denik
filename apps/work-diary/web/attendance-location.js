// Only the preference survives a restart. Never treat a previous fix as permission.
const pending=new Map();
const key=s=>'attendance-quiet:'+JSON.stringify([s.user.id,s.workspace]);
export function quietLocation(session){
 try{return localStorage.getItem(key(session))==='1';}catch{return false;}
}
export function setQuietLocation(session,value){
 try{localStorage.setItem(key(session),value?'1':'0');return true;}catch{return false;}
}
export async function locationPermission(){
 let timer;
 try{
  const permission=await Promise.race([
   navigator.permissions?.query({name:'geolocation'}),
   new Promise(resolve=>{timer=setTimeout(resolve,1200);})
  ]);
  return permission?.state;
 }catch{return undefined;}finally{clearTimeout(timer);}
}
async function capture(quiet){
 const permission=await locationPermission();
 if(permission==='denied')return {gpsStatus:'denied'};
 if(quiet&&permission!=='granted')return {gpsStatus:'unavailable'};
 return new Promise(resolve=>{
  const finish=result=>{clearTimeout(timer);resolve(result);};
  const timer=setTimeout(()=>finish({gpsStatus:'timeout'}),11000);
  try{
   navigator.geolocation.getCurrentPosition(({coords})=>{
    const {latitude,longitude,accuracy}=coords;
    finish({gpsStatus:'captured',position:{latitude,longitude,accuracy}});
   },error=>finish({gpsStatus:error.code===1?'denied':error.code===3?'timeout':'unavailable'}),
   {enableHighAccuracy:true,maximumAge:0,timeout:10000});
  }catch{finish({gpsStatus:'unavailable'});}
 });
}
export async function attendanceLocation(session){
 if(session?.features?.location===false)return {gpsStatus:'disabled'};
 if(!session?.user?.id||!navigator.geolocation)return {gpsStatus:'unavailable'};
 const quiet=quietLocation(session),id=key(session)+':'+quiet;
 if(!pending.has(id))pending.set(id,capture(quiet).finally(()=>pending.delete(id)));
 return pending.get(id);
}
