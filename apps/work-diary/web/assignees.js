export function extraAssigneeFields(people,selected,esc,{mode=false,primary=''}={}){
 const fields=people.map(person=>`<label class="subscription-check"><input type="checkbox" name="extraAssignee" value="${esc(person.id)}" ${selected.includes(person.id)&&(!mode||person.id!==primary)?'checked':''}> ${esc(person.name)}</label>`).join('');
 if(!mode)return `<details class="job-extra-assignees"><summary>Další kolegové (nepovinné)</summary>${fields||'<p class="mini-empty">Žádní další kolegové.</p>'}</details>`;
 const team=selected.some(id=>id&&id!==primary);
 return `<fieldset class="job-extra-assignees job-assignment-mode"><legend>Kdo pojede?</legend><div class="job-assignment-options"><label><input type="radio" name="assignmentMode" value="solo" ${team?'':'checked'}> Jednotlivec</label><label><input type="radio" name="assignmentMode" value="team" ${team?'checked':''}> Tým</label></div><div data-team-assignees ${team?'':'hidden'}><p class="mini-empty">Vyberte hlavního pracovníka a nejméně jednoho kolegu.</p>${fields||'<p class="mini-empty">Žádní další kolegové.</p>'}</div><p data-solo-assignment-note class="mini-empty" hidden>Uložením pro jednotlivce zůstane přiřazený jen hlavní pracovník.</p></fieldset>`;
}
export function bindExtraAssignees(root,select){
 const modes=[...root.querySelectorAll('[name=assignmentMode]')],extra=()=>[...root.querySelectorAll('[name=extraAssignee]')],hasModes=modes.length>0;
 let previous=select.value;
 const inTeam=()=>modes.some(input=>input.value==='team'&&input.checked);
 const update=event=>{
  const fields=extra();
  if(hasModes&&inTeam()&&previous!==select.value&&fields.some(f=>f.value===select.value&&f.checked)){
   const old=fields.find(f=>f.value===previous);if(old)old.checked=true;
  }
  previous=select.value;
  for(const field of fields){field.closest('label').hidden=field.value===select.value;if(field.value===select.value)field.checked=false;}
  if(!hasModes)return;
  const needed=inTeam(),others=fields.some(f=>f.checked&&f.value!==select.value),list=root.querySelector('[data-team-assignees]'),hint=root.querySelector('[data-solo-assignment-note]');
  if(list)list.hidden=!needed;
  if(hint)hint.hidden=needed||!others;
  select.setCustomValidity(needed&&(!select.value||!others)?'Pro tým vyberte hlavního pracovníka a nejméně jednoho kolegu.':'');
 };
 select.addEventListener('change',update);
 if(hasModes){
  for(const input of modes)input.addEventListener('change',update);
  for(const input of extra())input.addEventListener('change',update);
  root.addEventListener('input',e=>{if(e.target===root)update(e);});
 }
 update();
}
export function selectedAssignees(root,primary){
 const solo=root.querySelector('[name=assignmentMode][value=solo]:checked');
 return [...(primary?[primary]:[]),...(solo?[]:[...root.querySelectorAll('[name=extraAssignee]:checked')].map(field=>field.value).filter(id=>id&&id!==primary))];
}
