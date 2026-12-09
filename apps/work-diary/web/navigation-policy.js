// Navigation is presentation only; existing server permissions still apply.
export function navigationPolicy(session,{mobile=false,attendance=true}={}){
 const worker=session?.user?.role==='worker';
 return {
  landing:'overview',
  showCustomers:!worker,
  primary:worker?(attendance?['overview','attendance']:['overview']):['overview','customers'],
  attendanceFirst:false
 };
}
