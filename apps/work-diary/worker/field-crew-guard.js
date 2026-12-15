export const fieldNoActiveCrewSql=`NOT EXISTS(SELECT 1 FROM field_crew_visits f,json_each(f.payload) c WHERE f.job_id=? AND f.day=? AND json_extract(c.value,'$.phase') IN ('travel','onsite'))`;
export async function assertFieldLegacySafe(env,id,day,fail){
 if(!(await env.DB.prepare('SELECT 1 ok WHERE '+fieldNoActiveCrewSql).bind(id,day).first()))fail(409,'Zakázka má aktivní posádku. Změnu proveďte v přehledu Moje směna.',{code:'field_crew_active'});
}
