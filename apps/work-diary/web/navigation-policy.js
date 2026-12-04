// Navigation is presentation only; existing server permissions still apply.
export function navigationPolicy(session,{mobile=false,attendance=true}={}){
 const role=session?.user?.role;
 const worker=role==='worker',manager=['owner','administrator','admin'].includes(role);
 return {landing:'overview',showCustomers:manager,primary:manager||worker?['overview','office']:['overview'],attendanceFirst:false};
}
