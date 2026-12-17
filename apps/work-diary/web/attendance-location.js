// Share only concurrent reads. A previous permission or location is never a punch.
const pending=new Map();
export function locationScope(session){
 return JSON.stringify([session?.user?.id,session?.workspace,session?.rolePreview]);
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
function capture(){
 return new Promise((resolve,reject)=>{
  let done=false;
  function finish(result,error){
   if(done)return;
   done=true;
   clearTimeout(timer);
   if(error)reject(error);
   else resolve(result);
  }
  function fail(error){
   const denied=error?.code===1;
   const message=denied?'Docházka nebyla zapsána. Povolte přístup k poloze a zkuste to znovu.':
    'Docházka nebyla zapsána. Polohu se nepodařilo zjistit. Zkuste to znovu.';
   finish(null,Object.assign(new Error(message),{denied}));
  }
  const timer=setTimeout(fail,16000);
  try{
   // Call directly from the user action, even when Safari reports "prompt".
   navigator.geolocation.getCurrentPosition(position=>{
    const {latitude,longitude,accuracy}=position?.coords||{};
    if(!Number.isFinite(latitude)||Math.abs(latitude)>90||
       !Number.isFinite(longitude)||Math.abs(longitude)>180||
       !Number.isFinite(accuracy)||accuracy<0||accuracy>100000)return fail();
    finish({gpsStatus:'captured',position:{latitude,longitude,accuracy}});
   },fail,{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  }catch(error){fail(error);}
 });
}
export async function attendanceLocation(session){
 if(session?.features?.location===false)throw Error('Docházka nebyla zapsána. Správce musí zapnout funkci GPS a poloha.');
 if(!session?.user?.id)throw Error('Přihlášení se změnilo.');
 const scope=locationScope(session);
 function notify(state){
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('attendance-location-state',{detail:{scope,state}}));
 }
 if(!pending.has(scope)){
  const read=capture().then(result=>{
   notify('position-success');
   return result;
  },error=>{
   if(error.denied)notify('denied');
   throw error;
  }).finally(()=>pending.delete(scope));
  pending.set(scope,read);
 }
 return pending.get(scope);
}
