import {fileURLToPath} from 'node:url';
import {collectUI} from './ui-catalog.mjs';
import {ROMANIAN_UI} from '../web/i18n.js';
export function checkUITranslations(inventory=collectUI(),catalog=ROMANIAN_UI){
 const errors=[];
 for(const [text,files]of Object.entries(inventory)){
  const value=catalog[text];
  if(typeof value!=='string'||!value.trim())errors.push(`Missing Romanian: ${JSON.stringify(text)} (${files.join(', ')})`);
  else if(JSON.stringify((text.match(/__VAR_\d+__/g)||[]).sort())!==JSON.stringify((value.match(/__VAR_\d+__/g)||[]).sort()))errors.push(`Changed interpolation slots: ${JSON.stringify(text)}`);
 }
 if(errors.length)throw Error(errors.join('\n')+'\nAdd the Romanian text to web/i18n-ro.js before building.');
 return Object.keys(inventory).length;
}
if(process.argv[1]===fileURLToPath(import.meta.url))console.log(`Romanian UI coverage: ${checkUITranslations()} source texts checked.`);
