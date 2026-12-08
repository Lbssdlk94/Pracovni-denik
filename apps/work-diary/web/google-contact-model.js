// One identity survives the conversion from inquiry to customer.
const contactParse=(s,fallback=[])=>{try{return typeof s==='string'?JSON.parse(s):s||fallback;}catch{return fallback;}};
const contactName=s=>String(s||'').trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\s+/g,' ');
const contactPhone=s=>{let p=String(s||'').replace(/\D/g,'');if(p.startsWith('00'))p=p.slice(2);if(p.length===9)p='420'+p;return p;};
export function googleContactRecords(customers,inquiries){
 const result=[],byId=new Map();
 for(const c of customers){if(c.deleted||c.directory_archived||c.contact_kind==='supplier')continue;const record={aliases:['customer:'+c.id],name:c.name,client:true,companies:new Set(contactParse(c.disciplines)),phones:contactParse(c.phones).map(p=>p.number).filter(Boolean),emails:[c.email].filter(Boolean),addresses:contactParse(c.addresses).map(a=>[a.address,a.city].filter(Boolean).join(', ')).filter(Boolean)};if(!record.companies.size)record.companies.add('irrigation');result.push(record);byId.set(c.id,record);}
 for(const q of inquiries){const name=[q.first_name,q.last_name].filter(Boolean).join(' ')||q.company||'Bez jména';let record=byId.get(q.customer_id);
 // Match only one exact name + contact identity; never a shared phone alone.
 if(!record){const matches=result.filter(r=>contactName(r.name)===contactName(name)&&((q.phone&&r.phones.some(p=>contactPhone(p)===contactPhone(q.phone)))||(q.email&&r.emails.some(e=>e.toLowerCase()===q.email.toLowerCase()))));if(matches.length===1)record=matches[0];}
 if(!record){if(['rejected','archived'].includes(q.status))continue;record={aliases:[],name,client:q.status==='converted',companies:new Set(),phones:[],emails:[],addresses:[]};result.push(record);}
 record.aliases.push('inquiry:'+q.id);for(const d of q.category==='both'?['irrigation','garden']:[q.category])if(['irrigation','garden'].includes(d))record.companies.add(d);
 if(q.phone&&!record.phones.some(p=>contactPhone(p)===contactPhone(q.phone)))record.phones.push(q.phone);if(q.email&&!record.emails.some(e=>e.toLowerCase()===q.email.toLowerCase()))record.emails.push(q.email);
 const address=q.address||[q.street,q.city,q.zip].filter(Boolean).join(', ');if(address&&!record.addresses.includes(address))record.addresses.push(address);
 }
 return result.filter(r=>r.phones.length||r.emails.length).map(r=>{const company=r.companies.size>1?'Obojí':r.companies.has('garden')?'Garden':'Závlaha',label=(r.client?'Zákazník':'Poptávka')+' · '+company+' – '+r.name+(r.addresses[0]?', '+r.addresses[0]:'');return {aliases:r.aliases.sort(),label,company,stage:r.client?'customer':'inquiry',names:[{givenName:label}],phoneNumbers:r.phones.slice(0,100).map(value=>({value,type:'work'})),emailAddresses:r.emails.slice(0,100).map(value=>({value,type:'work'})),addresses:r.addresses.slice(0,100).map(formattedValue=>({formattedValue,type:'work'}))};});
}
export function googleContactPerson(record,installation){return {names:record.names,phoneNumbers:record.phoneNumbers,emailAddresses:record.emailAddresses,addresses:record.addresses,userDefined:[{key:'workDiaryInstallation',value:installation},{key:'workDiarySources',value:JSON.stringify(record.aliases)}]};}
export function googleContactAliases(person,installation){if(!person.userDefined?.some(p=>p.key==='workDiaryInstallation'&&p.value===installation))return [];return contactParse(person.userDefined.find(p=>p.key==='workDiarySources')?.value).filter(s=>typeof s==='string');}
