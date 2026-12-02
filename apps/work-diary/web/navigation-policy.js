// Navigation is presentation only; existing server permissions still apply.
export function navigationPolicy(session,{mobile=false,attendance=true}={}){
 const worker=session?.user?.role==='worker';
 return {
  landing:worker&&mobile&&attendance?'attendance':'overview',
  showCustomers:!worker,
  primary:worker?(attendance?['attendance','overview']:['overview']):['overview','customers'],
  attendanceFirst:worker&&attendance
 };
}
