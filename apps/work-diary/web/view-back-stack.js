// History entries represent nested views. Disposed/replaced views are skipped on Back.
const layers=[];let serial=0,popping=false;
const token=()=>layers.at(-1)?.id||null;
globalThis.window?.addEventListener('popstate',event=>{
 const target=event.state?.workViewLayer??null;
 if(target===token()){if(event.state?.workViewEntry)history.back();return;}
 const index=layers.findIndex(layer=>layer.id===target),removed=layers.splice(index+1);popping=true;
 try{for(const layer of removed.reverse())if(layer.onBack()===false){layers.push(layer);history.pushState({...history.state,workViewEntry:true,workViewLayer:layer.id},'');break;}}finally{popping=false;}
});
export function pushViewBack(onBack,{signal}={}){
 const layer={id:'work-view-'+Date.now()+'-'+(++serial),onBack};layers.push(layer);history.pushState({...history.state,workViewEntry:true,workViewLayer:layer.id},'');let disposed=false;
 const dispose=()=>{if(disposed)return;disposed=true;const index=layers.indexOf(layer);if(index<0)return;layers.splice(index,1);if(!popping&&history.state?.workViewLayer===layer.id)history.replaceState({...history.state,workViewEntry:true,workViewLayer:token()},'');};
 signal?.addEventListener('abort',dispose,{once:true});return dispose;
}
export function bindDialogBack(dialog,{signal}={}){
 const dispose=pushViewBack(()=>{if(!dialog.open)return;const cancel=new Event('cancel',{cancelable:true});if(!dialog.dispatchEvent(cancel))return false;if(dialog.open)dialog.close();},{signal});dialog.addEventListener('close',dispose,{once:true,signal});return dispose;
}
