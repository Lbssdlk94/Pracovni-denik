import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {decodeBarcodePixels,generateQrMatrix} from '../web/barcode-vendor.js';
import {createBarcodeScanGate} from '../web/barcode-scanner.js';
import {buildQrLabelsPDF} from '../web/qr-labels.js';

function rasterQr(value){
 const q=generateQrMatrix(value),scale=6,pad=4,width=(q.size+2*pad)*scale,data=new Uint8ClampedArray(width*width*4).fill(255);
 for(let r=0;r<q.size;r++)for(let c=0;c<q.size;c++)if(q.data[r*q.size+c])for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){let i=(((r+pad)*scale+dy)*width+(c+pad)*scale+dx)*4;data[i]=data[i+1]=data[i+2]=0;}
 return [data,width,width];
}
const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const invert=s=>s.replace(/[01]/g,c=>c==='0'?'1':'0');
const reverse=s=>[...s].reverse().join('');
function eanBits(value){
 const right=d=>invert(left[Number(d)]),L=d=>left[Number(d)],G=d=>reverse(right(d));
 if(value.length===8)return '101'+[...value.slice(0,4)].map(L).join('')+'01010'+[...value.slice(4)].map(right).join('')+'101';
 if(value.length===12)value='0'+value;
 const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'][Number(value[0])];
 return '101'+[...value.slice(1,7)].map((d,i)=>parity[i]==='L'?L(d):G(d)).join('')+'01010'+[...value.slice(7)].map(right).join('')+'101';
}
function raster1d(bits){
 bits='0'.repeat(14)+bits+'0'.repeat(14);const scale=4,width=bits.length*scale,height=120,data=new Uint8ClampedArray(width*height*4).fill(255);
 for(let x=0;x<width;x++)if(bits[Math.floor(x/scale)]==='1')for(let y=10;y<height-10;y++){const i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=0;}
 return [data,width,height];
}
test('bundled fallback decodes stable item QR, URL QR and non-ASCII QR locally',()=>{
 for(const value of ['PD1:ITEM:mc_i_synthetic','https://example.invalid/?materialCode=PD1%3AITEM%3Amc_i_synthetic','Zahrada Č']){
  assert.deepEqual(decodeBarcodePixels(...rasterQr(value)),{value,format:'qr'});
 }
});
test('bundled fallback decodes EAN8, EAN13, UPC-A/E and Code128 synthetic pixels',()=>{
 assert.deepEqual(decodeBarcodePixels(...raster1d(eanBits('96385074'))),{value:'96385074',format:'ean8'});
 assert.deepEqual(decodeBarcodePixels(...raster1d(eanBits('4006381333931'))),{value:'4006381333931',format:'ean13'});
 assert.deepEqual(decodeBarcodePixels(...raster1d(eanBits('036000291452'))),{value:'036000291452',format:'upca'});
 const upce='04252614',parity=0x2c,upceBits='101'+[...upce.slice(1,7)].map((d,i)=>parity&(1<<(5-i))?reverse(invert(left[Number(d)])):left[Number(d)]).join('')+'010101';
 assert.deepEqual(decodeBarcodePixels(...raster1d(upceBits)),{value:upce,format:'upce'});
 const wrongParity=0x26,badUpceBits='101'+[...upce.slice(1,7)].map((d,i)=>wrongParity&(1<<(5-i))?reverse(invert(left[Number(d)])):left[Number(d)]).join('')+'010101';
 assert.equal(decodeBarcodePixels(...raster1d(badUpceBits)),null);
 // Start B, ABC, checksum 1, Stop; GS1/Code128 bar-space widths.
 const bits=[104,33,34,35,1,106].map(i=>({104:'211214',33:'111323',34:'131123',35:'131321',1:'222122',106:'2331112'}[i])).map(pattern=>[...pattern].map((v,i)=>(i%2?'0':'1').repeat(Number(v))).join('')).join('');
 assert.deepEqual(decodeBarcodePixels(...raster1d(bits)),{value:'ABC',format:'code128'});
});
test('scan gate prevents repeats until intentional manual entry or camera moves away',()=>{
 const gate=createBarcodeScanGate(),a={value:'A'},b={value:'B'};
 assert.equal(gate.consider(a),true);assert.equal(gate.consider(b),false);gate.resume();
 assert.equal(gate.consider(a),false);gate.consider(null);gate.consider(null);assert.equal(gate.consider(a),false);
 gate.consider(null);gate.consider(null);gate.consider(null);assert.equal(gate.consider(a),true);gate.resume();
 assert.equal(gate.consider(a,{manual:true}),true);gate.resume();assert.equal(gate.consider(b),true);
});
test('label PDF renders actual A4 vector QR, Czech text, and multiple sheets without network',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async url=>{assert.match(String(url),/protocol-font\.ttf/);return new Response(await fs.readFile(new URL('../web/protocol-font.ttf',import.meta.url)));};
 try{
  const labels=Array.from({length:20},(_,i)=>({value:'PD1:ITEM:mc_i_fixture'+i,name:'Trubka Příbram '+i,sku:'SYN-'+i}));
  const pdf=await buildQrLabelsPDF(labels);assert.equal(pdf.getNumberOfPages(),2);assert.equal(Math.round(pdf.internal.pageSize.getWidth()),210);assert.equal(Math.round(pdf.internal.pageSize.getHeight()),297);const bytes=new Uint8Array(pdf.output('arraybuffer'));assert.equal(new TextDecoder().decode(bytes.slice(0,5)),'%PDF-');assert.ok(bytes.length>50000);
 }finally{globalThis.fetch=original;}
});

test('embedded scanner manual controls do not create a nested form or block report validation',async()=>{
 const scanner=await fs.readFile(new URL('../web/barcode-scanner.js',import.meta.url),'utf8');
 assert.match(scanner,/<div data-camera-manual/);assert.doesNotMatch(scanner,/<form data-camera-manual/);
 assert.match(scanner,/<button class="btn primary" type="button"/);
 assert.doesNotMatch(scanner,/<input[^>]*required/);
 assert.match(scanner,/e\.key==='Enter'\)manual\(e\)/);
});
