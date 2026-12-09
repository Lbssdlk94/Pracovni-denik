import {materialAppCode,materialLabelCode} from './material-code-model.js?v=labels-v099';

// Code 128 symbol widths (ISO/IEC 15417), also used by the existing ZXing decoder.
const PATTERNS=["212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112"];
export const MATERIAL_LABEL_FORMATS={'50x30':{width:50,height:30},'60x40':{width:60,height:40},'62x45':{width:62,height:45},a4:{width:62,height:45}};
export function materialLabelRows(items){
 if(!Array.isArray(items)||!items.length||items.length>2000)throw Error('Vyberte 1 až 2000 štítků.');
 const codes=new Set(),ids=new Set();
 return items.map(item=>{
  const value=materialAppCode(item.id),barcode=materialLabelCode(item.id);
  if(ids.has(item.id)||codes.has(barcode))throw Error('Duplicitní kód štítku. Tisk byl zastaven.');
  ids.add(item.id);codes.add(barcode);
  return {value,barcode,name:String(item.name||'').slice(0,160),sku:String(item.sku||'').slice(0,80)};
 });
}
// Fixed internal alias: start B, three letters, switch to C, seven pairs,
// weighted checksum, stop. Quiet zones (10 modules on each side) are explicit.
export function materialLabelBarcode(value){
 if(!/^PDL\d{14}$/.test(value))throw Error('Neplatný kód štítku.');
 const symbols=[104,...Array.from('PDL',c=>c.charCodeAt(0)-32),99,...value.slice(3).match(/../g).map(Number)];
 symbols.push(symbols.reduce((sum,v,i)=>sum+v*(i||1),0)%103,106);
 const bars=[];let x=10;
 for(const symbol of symbols)Array.from(PATTERNS[symbol],Number).forEach((width,i)=>{if(i%2===0)bars.push({x,width});x+=width;});
 return {modules:x+10,bars};
}
