import {readFileSync} from 'node:fs';
import {envelope,verifyReceipt} from '../worker/eet/wire.js';
const {key,cert,xml,uuid}=JSON.parse(readFileSync(0,'utf8'));
const pin='b810009edeaf22f6004fb5951e4a10a17ee71e41ab207f912c086ef4cafbf93b';
if(xml){
 const result=await verifyReceipt(xml,uuid,pin,true);
 if(!result.pok)throw Error('Missing test POK');
 for(const changed of [xml.replace('test="true"','test="false"'),xml.replace('URI="#Body-', 'URI="#Fake-'),xml.replace('<SignatureValue>','<SignatureValue>AAAA')]){
  if(changed===xml)continue;
  await verifyReceipt(changed,uuid,pin,true).then(()=>{throw Error('Tampering accepted')},()=>{});
 }
 console.log('PASS Worker verified test POK');
}else{
 const occurred=new Date(Date.now()-30000).toISOString().slice(0,19)+'Z';
 process.stdout.write(await envelope({key,cert,pin,eic:'CZ00000019',unit:'303',register:'PD-TEST'},
 {occurred,amount:12345,seq:Date.now(),uuid:crypto.randomUUID(),attempts:1},true));
}
