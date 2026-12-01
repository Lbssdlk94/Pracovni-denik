export function validateAddressPosition(value){
 if(value==null)return null;
 if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['latitude','longitude'].includes(k))||!Number.isFinite(value.latitude)||Math.abs(value.latitude)>90||!Number.isFinite(value.longitude)||Math.abs(value.longitude)>180)throw Error('Zkontrolujte přesnou pozici. Zadejte platnou zeměpisnou šířku a délku.');
 return {latitude:value.latitude,longitude:value.longitude};
}
