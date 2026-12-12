import {attendanceDayBounds,attendanceInstant,attendanceLocal} from './attendance-model.js?v=workspace-roles-v1';

export const absenceTypes=Object.freeze({
 holiday:{label:'Dovolená',defaultRange:'days'},
 sickness:{label:'Nemocenská',defaultRange:'days',private:true},
 doctor:{label:'Návštěva lékaře',defaultRange:'hours',private:true},
 care:{label:'Ošetřování člena rodiny (OČR)',defaultRange:'days',private:true},
 personal:{label:'Osobní volno',defaultRange:'hours'},
 unpaid:{label:'Neplacené volno',defaultRange:'days'},
 compensatory:{label:'Náhradní volno',defaultRange:'hours'},
 other:{label:'Jiná nepřítomnost',defaultRange:'hours'},
});
export const absenceType=key=>typeof key==='string'&&Object.hasOwn(absenceTypes,key)?absenceTypes[key]:null;
export const absenceLabel=key=>absenceType(key)?.label||'Nepřítomnost';

export function absenceFormRange(value){
 const parseDay=day=>{
  if(!/^20\d\d-\d\d-\d\d$/.test(day||''))throw Error('Vyberte platný začátek a konec volna.');
  const at=attendanceInstant(day+'T12:00');
  return attendanceDayBounds(at);
 };
 try{
  if(value.range==='days'){
   const first=parseDay(value.firstDay),last=parseDay(value.lastDay);
   if(last.date<first.date)throw Error();
   return {startAt:first.start,endAt:last.end};
  }
  if(value.range!=='hours')throw Error();
  const startAt=attendanceInstant(value.start),endAt=attendanceInstant(value.end);
  if(endAt<=startAt)throw Error();
  return {startAt,endAt};
 }catch{throw Error('Vyberte platný začátek a konec volna.');}
}
export const absenceToday=()=>attendanceLocal(Date.now()).slice(0,10);
