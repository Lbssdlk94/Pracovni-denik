import {translate} from './i18n.js?v=referrals-v097';

function qrLabelRows(labels){
 if(!Array.isArray(labels)||!labels.length||labels.length>200)throw Error('Vyberte 1 až 200 štítků.');
 return labels.map(label=>{const value=String(label.value??'').trim();if(!value||value.length>1000)throw Error('Neplatný kód štítku.');return {value,name:String(label.name||'').slice(0,120),sku:String(label.sku||'').slice(0,80)};});
}
export async function buildQrLabelsPDF(labels,{title='QR štítky'}={}){
 labels=qrLabelRows(labels);
 const [{generateQrMatrix}]=await Promise.all([import('./barcode-vendor.js?v=barcode-v089'),import('./jspdf.umd.min.js?v=4.2.1')]);
 const response=await fetch('./protocol-font.ttf?v=workspace-roles-v1');if(!response.ok)throw Error('Písmo PDF není dostupné.');
 const bytes=new Uint8Array(await response.arrayBuffer());let font='';for(let i=0;i<bytes.length;i+=8192)font+=String.fromCharCode(...bytes.subarray(i,i+8192));
 const pdf=new globalThis.jspdf.jsPDF({unit:'mm',format:'a4',compress:true});
 pdf.addFileToVFS('labels.ttf',btoa(font));pdf.addFont('labels.ttf','Label','normal');pdf.setFont('Label');pdf.setProperties({title});
 const width=62,height=45,margin=9,cols=3,rows=6;
 for(let index=0;index<labels.length;index++){
  if(index&&index%(cols*rows)===0)pdf.addPage();
  const l=labels[index],slot=index%(cols*rows),x=margin+(slot%cols)*64,y=margin+Math.floor(slot/cols)*46;
  pdf.setDrawColor(205);pdf.setLineWidth(.15);pdf.rect(x,y,width,height);
  const qr=generateQrMatrix(l.value),step=32/(qr.size+8),qx=x+1+4*step,qy=y+2+4*step;
  pdf.setFillColor(0);
  for(let r=0;r<qr.size;r++)for(let c=0;c<qr.size;){if(!qr.data[r*qr.size+c]){c++;continue;}let j=c+1;while(j<qr.size&&qr.data[r*qr.size+j])j++;pdf.rect(qx+c*step,qy+r*step,(j-c)*step,step,'F');c=j;}
  pdf.setFontSize(8);const names=pdf.splitTextToSize(l.name||l.value,25).slice(0,4);pdf.text(names,x+34,y+7);
  pdf.setFontSize(7);pdf.text(pdf.splitTextToSize(l.sku,25).slice(0,3),x+34,y+25);
  pdf.setFontSize(6);pdf.text(pdf.splitTextToSize(l.value,58).slice(0,3),x+2,y+37);
 }
 return pdf;
}
export async function printQrLabels(labels,{title='QR štítky'}={}){
 // Download a real local PDF. A user can open/print this A4 sheet in any PDF viewer,
 // including iOS, without an external service or a popup request.
 const pdf=await buildQrLabelsPDF(labels,{title:translate(title)});
 const filename=title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'-')||'QR-labels';
 pdf.save(filename+'.pdf');
 return pdf;
}
