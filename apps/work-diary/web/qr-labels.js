import {translate} from './i18n.js?v=customer-communication-v1';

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

// Small label printers need an exact page per label, not a scaled A4 sheet.
// The A4 option remains available for ordinary desktop printers.
export async function buildMaterialLabelsPDF(items,{format='50x30',title='Štítky materiálu'}={}){
 const {MATERIAL_LABEL_FORMATS,materialLabelRows,materialLabelBarcode}=await import('./material-label-model.js?v=labels-v099');
 const size=MATERIAL_LABEL_FORMATS[format];if(!size)throw Error('Vyberte velikost štítku.');
 const labels=materialLabelRows(items);
 const [{generateQrMatrix}]=await Promise.all([import('./barcode-vendor.js?v=barcode-v089'),import('./jspdf.umd.min.js?v=4.2.1')]);
 const response=await fetch('./protocol-font.ttf?v=workspace-roles-v1');if(!response.ok)throw Error('Písmo PDF není dostupné.');
 const bytes=new Uint8Array(await response.arrayBuffer());let font='';for(let i=0;i<bytes.length;i+=8192)font+=String.fromCharCode(...bytes.subarray(i,i+8192));
 const {width,height}=size,a4=format==='a4',page=a4?'a4':[width,height];
 const pdf=new globalThis.jspdf.jsPDF({unit:'mm',format:page,orientation:a4?'portrait':'landscape',compress:true});
 pdf.addFileToVFS('labels.ttf',btoa(font));pdf.addFont('labels.ttf','Label','normal');pdf.setFont('Label');pdf.setProperties({title});
 const margin=2,qrSize=height===30?15:21,barHeight=height===30?7:10;
 for(let index=0;index<labels.length;index++){
  if(index&&(!a4||index%18===0))pdf.addPage(page,a4?'portrait':'landscape');
  const slot=index%18,x=a4?9+slot%3*64:0,y=a4?9+Math.floor(slot/3)*46:0,l=labels[index];
  if(a4){pdf.setDrawColor(205);pdf.setLineWidth(.15);pdf.rect(x,y,width,height);}
  const qr=generateQrMatrix(l.value),step=Math.floor(qrSize/(qr.size+8)*8)/8,qx=x+width-margin-qrSize+(qrSize-(qr.size+8)*step)/2+4*step,qy=y+margin+4*step;
  pdf.setFillColor(0);pdf.setTextColor(0);
  for(let r=0;r<qr.size;r++)for(let c=0;c<qr.size;){if(!qr.data[r*qr.size+c]){c++;continue;}let j=c+1;while(j<qr.size&&qr.data[r*qr.size+j])j++;pdf.rect(qx+c*step,qy+r*step,(j-c)*step,step,'F');c=j;}
  const textWidth=width-margin*2-qrSize-1,nameHeight=height===30?13:19,name=l.name||l.barcode;
  let fontSize=height===30?8:10,lines;
  for(;fontSize>5;fontSize--){pdf.setFontSize(fontSize);lines=pdf.splitTextToSize(name,textWidth);if(lines.length*fontSize*.42<=nameHeight)break;}
  pdf.setFontSize(fontSize);lines=pdf.splitTextToSize(name,textWidth);
  const maxLines=Math.floor(nameHeight/(fontSize*.42));if(lines.length>maxLines)throw Error('Název materiálu se nevejde na štítek. Vyberte větší velikost.');
  pdf.text(lines,x+margin,y+margin+fontSize*.35);
  if(l.sku&&lines.length*fontSize*.42+2.8<=nameHeight){pdf.setFontSize(6);const sku=pdf.splitTextToSize(l.sku,textWidth);if(sku.length===1)pdf.text(sku,x+margin,y+margin+nameHeight-.5);}
  const barcode=materialLabelBarcode(l.barcode),module=Math.floor((width-margin*2)/barcode.modules*8)/8,barY=y+height-barHeight-5,barX=x+(width-barcode.modules*module)/2;
  for(const bar of barcode.bars)pdf.rect(barX+bar.x*module,barY,bar.width*module,barHeight,'F');
  pdf.setFontSize(height===30?7:8);pdf.text(l.barcode,x+width/2,y+height-2,{align:'center'});
 }
 return pdf;
}
export async function printFullMaterialLabels(items,options){
 const pdf=await buildMaterialLabelsPDF(items,options);
 pdf.save('materialove-stitky.pdf');return pdf;
}
