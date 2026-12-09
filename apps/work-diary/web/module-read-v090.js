// Read-only module coalescing; never queue a commercial mutation.
export function moduleReadScope(identity,previewRole=null){
 if(!identity?.user?.id)return null;
 const w=identity.workspace||{},license=identity.license;
 return JSON.stringify([identity.user.id,identity.user.role,previewRole,w.workspaceId||w.id,w.authorizationVersion,w.disciplines,w.selectedDiscipline,identity.features?.materials,license?.active,license?.expiresAt]);
}
export function createModuleReadFlights(scope){
 const flights=new Map();
 return async function read(key,load){
  const who=scope();if(!who)throw Error('Přihlášení se změnilo.');
  const id=who+'|'+key;
  if(!flights.has(id)){const task=Promise.resolve().then(load);flights.set(id,task);task.finally(()=>{if(flights.get(id)===task)flights.delete(id);}).catch(()=>{});}
  const result=await flights.get(id);
  if(who!==scope())throw Error('Přihlášení se změnilo.');
  return structuredClone(result);
 };
}
export function moduleCacheFresh(entry,context,now=Date.now()){
 return !!entry&&entry.context===context&&entry.expiresAt>now;
}
