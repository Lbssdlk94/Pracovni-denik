// Identifiers are exact strings (leading zeroes significant), except equivalent
// GTIN retail encodings. Never interpret a product code as a quantity.
const materialCodeAliases={ean_8:'ean8',ean_13:'ean13',upc_a:'upca',upc_e:'upce','upc-a':'upca','upc-e':'upce',upc:'upca',code_128:'code128','code-128':'code128',qr_code:'qr',qrcode:'qr'};
const materialCodeTypes=new Set(['ean8','ean13','upca','upce','code128','qr','barcode','other','ean','auto','unknown']);
function materialRetailCheck(value){
 if(!/^\d+$/.test(value))return false;
 let sum=0;for(let i=value.length-2,m=3;i>=0;i--,m=4-m)sum+=Number(value[i])*m;
 return (10-sum%10)%10===Number(value.at(-1));
}
function materialExpandUpce(value){
 if(!/^[01]\d{7}$/.test(value))return null;
 const [n,a,b,c,d,e,f,k]=value;
 return n+(f==='0'||f==='1'||f==='2'?a+b+f+'00'+'00'+c+d+e:f==='3'?a+b+c+'00'+'000'+d+e:f==='4'?a+b+c+d+'0'+'0000'+e:a+b+c+d+e+'0000'+f)+k;
}
export function materialAppCode(itemId){
 if(typeof itemId!=='string'||!/^mc_[ig]_[-\w]{1,100}$/.test(itemId))throw Error('Neplatné ID materiálu.');
 return 'PD1:ITEM:'+itemId;
}
export function normalizeMaterialCode(type,value,{strict=true}={}){
 if(typeof value!=='string')throw Error('Zadejte kód jako text.');
 value=value.trim();if(!value||value.length>200||/[\x00-\x1f\x7f]/.test(value))throw Error('Kód musí být text o délce 1 až 200 znaků.');
 type=String(type||'auto').trim().toLowerCase();type=materialCodeAliases[type]||type;
 if(!materialCodeTypes.has(type)){if(strict)throw Error('Nepodporovaný formát kódu.');type='other';}
 if(['auto','unknown','ean','barcode'].includes(type)&&/^\d+$/.test(value)){
  const inferred={8:'ean8',12:'upca',13:'ean13'}[value.length];
  // Old metadata may contain non-standard retail numbers. A lookup still
  // recognizes their exact string, but no invalid EAN is newly assigned.
  if(inferred&&(!strict||type!=='barcode'||materialRetailCheck(value)))type=inferred;
 }
 if(type==='auto'||type==='unknown')type='other';
 if(type==='ean'){if(strict)throw Error('Zadejte platný osmimístný nebo třináctimístný EAN.');type='barcode';}
 const length={ean8:8,ean13:13,upca:12,upce:8}[type];
 if(length){
  let gtin=type==='upce'?materialExpandUpce(value):value;
  const shape=value.length===length&&/^\d+$/.test(value)&&!!gtin;
  if(strict&&(!shape||!materialRetailCheck(gtin)))throw Error('Zkontrolujte délku a kontrolní číslici EAN/UPC.');
  if(shape)return {type,value,key:'gtin:'+gtin.padStart(14,'0')};
 }
 return {type,value,key:'raw:'+value};
}
export const materialCodeMatches=(a,b)=>!!a&&!!b&&(a.value===b.value||a.key===b.key);
// Stable label alias, independent of mutable name, company assignment or SKU.
// The PDL prefix is reserved; a collision must return ambiguity, never pick a winner.
export function materialLabelCode(itemId){
 materialAppCode(itemId);
 let hash=14695981039346656037n;
 for(const byte of new TextEncoder().encode(itemId))hash=BigInt.asUintN(64,(hash^BigInt(byte))*1099511628211n);
 return 'PDL'+String(hash%100000000000000n).padStart(14,'0');
}
export const materialCodeReserved=value=>String(value).startsWith('PD1:ITEM:')||/^PDL\d{14}$/.test(String(value));
