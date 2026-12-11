import {formQuestionVisible} from './form-schema.js?v=checklists-v088';
import {documentPublic,DOCUMENT_STATES,supportsDocumentPriceVariant} from './document-model.js?v=documents-simple-v1';
import {translate,getLanguage} from './i18n.js?v=customer-communication-v1';
import './jspdf.umd.min.js?v=4.2.1';
export const formPDFFilename=(record,{showPrices}={})=>(record.template.name+(supportsDocumentPriceVariant(record.template)&&showPrices!==undefined?(showPrices?'-s-cenami':'-bez-cen'):'')+'-'+record.day+'-r'+(record.version||1)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w-]/g,'-')+'.pdf';
export async function buildFormPDF(input,{language=getLanguage(),showPrices}={}){
 const record=documentPublic(input),tr=v=>translate(v,language),response=await fetch('./protocol-font.ttf?v=workspace-roles-v1');if(!response.ok)throw Error('Písmo PDF není dostupné. Zkuste to s připojením.');const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 const pdf=new globalThis.jspdf.jsPDF({unit:'mm',format:'a4',compress:true});pdf.addFileToVFS('form.ttf',btoa(binary));pdf.addFont('form.ttf','Form','normal');pdf.setFont('Form');pdf.setTextColor(24,62,55);let y=18;const internal=record.template.kind==='internal',prices=internal||(supportsDocumentPriceVariant(record.template)&&typeof showPrices==='boolean'?showPrices:record.template.kind==='working'),amount=l=>l.totalMinor??Math.round(l.quantity*l.priceMinor),money=n=>new Intl.NumberFormat(language==='ro-MD'?'ro-MD':'cs-CZ',{style:'currency',currency:'CZK'}).format(n/100);
 const header=()=>{pdf.setFillColor(232,241,236);pdf.rect(0,0,210,12,'F');pdf.setFontSize(9);pdf.text(record.companyName||'Pracovní deník',17,8);};header();const page=height=>{if(y+height>274){pdf.addPage();header();y=22;}};
 const text=(value,size=10)=>{pdf.setFontSize(size);for(const line of pdf.splitTextToSize(String(value??''),176)){page(size*.45+3);pdf.text(line,17,y);y+=size*.45+2;}y+=3;};
 const table=(headers,rows,widths)=>{
 const head=()=>{page(12);pdf.setFillColor(232,241,236);pdf.rect(17,y-5,176,9,'F');pdf.setFontSize(9);let x=19;headers.forEach((v,i)=>{pdf.text(tr(v),x,y);x+=widths[i];});y+=9;};
 const next=()=>{pdf.addPage();header();y=22;head();};
 const available=()=>Math.max(0,Math.floor((274-y-5)/5));
 head();for(const row of rows){
  const lines=row.map((v,i)=>pdf.splitTextToSize(String(v??''),widths[i]-4)),length=Math.max(1,...lines.map(l=>l.length));
  // Normal rows stay together. An oversized multi-line item is continued on
  // subsequent pages; no quantity/price is repeated and nothing is clipped.
  if(length>available()&&length<=47)next();
  for(let offset=0;offset<length;){
   if(available()<1)next();
   const count=Math.min(available(),length-offset);let x=19;pdf.setFontSize(9);
   lines.forEach((ls,i)=>{const part=ls.slice(offset,offset+count);if(part.length)pdf.text(part,x,y);x+=widths[i];});
   y+=count*5+5;pdf.setDrawColor(225,232,228);pdf.line(17,y-4,193,y-4);offset+=count;
   if(offset<length)next();
  }
 }y+=5;
 };
 if(record.companyLogoData){try{pdf.addImage(record.companyLogoData,record.companyLogoData.startsWith('data:image/png')?'PNG':'JPEG',153,17,40,18);}catch{}}else if(record.discipline!=='garden'){try{const r=await fetch('./logo-dr-zavlaha.jpg');if(r.ok)pdf.addImage(new Uint8Array(await r.arrayBuffer()),'JPEG',153,17,40,18);}catch{}}else {pdf.setFontSize(15);pdf.text('Dr. Garden',153,25);}
 y=40;text(record.template.name,19);text((internal?tr('INTERNÍ DOKUMENT')+' · ':'')+tr(DOCUMENT_STATES[record.reviewState]||DOCUMENT_STATES[record.state]||'Rozpracováno'),11);text((record.documentNumber||record.id)+' · '+tr('Revize')+' '+(record.version||1)+' · '+record.day);text([record.job?.customerName,record.job?.title,record.job?.address].filter(Boolean).join('\n'));if(record.billingSnapshot){text([record.billingSnapshot.company?.name,record.billingSnapshot.company?.companyId,record.billingSnapshot.customer?.name,record.billingSnapshot.customer?.address,record.billingSnapshot.customer?.companyId,record.billingSnapshot.customer?.taxId].filter(Boolean).join(' · '),9);}text(tr('Vyplnil')+': '+(record.updatedName||record.authorName||''),9);if(prices&&record.pricingLevelName)text(tr('Cenová hladina')+': '+record.pricingLevelName,9);
 if(record.time?.length)table(internal?['Pracovník','Skutečný čas','Doprava','Přestávky','Účtovaný čas']:['Pracovník','Účtovaný čas'],record.time.map(t=>internal?[t.name,(t.actualMinutes||0).toFixed(1)+' min',(t.travelMinutes||0).toFixed(1)+' min',(t.breakMinutes||0).toFixed(1)+' min',t.billedMinutes+' min']:[t.name,t.billedMinutes+' min']),internal?[56,30,30,30,30]:[116,60]);
 let total=0;for(const q of record.template.questions){if(!formQuestionVisible(q,record.answers))continue;const value=record.answers[q.id];if(q.type==='photos'&&record.template.photoExport===false)continue;if(value==null&&!record.signatures?.[q.id]&&!record.checklistSignatures?.[q.id])continue;text(tr(q.label),12);
 if(q.type==='signature'){const meta=record.signatures?.[q.id]||record.checklistSignatures?.[q.id];if(meta)text([meta.name,new Date(meta.at).toLocaleString(language==='ro-MD'?'ro-MD':'cs-CZ'),meta.reason?tr('Důvod nepodepsání')+': '+meta.reason:''].filter(Boolean).join(' · '),9);if(value){page(36);pdf.addImage(value,'PNG',17,y,85,32);y+=37;}}
 else if(['labor','travel','materials'].includes(q.type)){const rows=(value||[]).map(l=>prices?[l.name,l.quantity+' '+l.unit,money(l.priceMinor),money(amount(l))]:[l.name,l.quantity+' '+l.unit]);table(prices?['Položka','Množství','Jednotková cena','Celkem']:['Položka','Množství'],rows,prices?[78,30,34,34]:[126,50]);if(prices)total+=(value||[]).reduce((n,l)=>n+amount(l),0);}
 else if(q.type==='photos'){for(const id of value){const photo=record.photos?.find(p=>p.id===id);if(!photo){text(tr('Fotografie')+': '+id);continue;}try{const url='/api/jobs/'+encodeURIComponent(record.jobId)+(photo.source==='drive'?'/photos/'+encodeURIComponent(id)+'/content':'/service/photos/'+encodeURIComponent(id)),r=await fetch(url,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const bitmap=await createImageBitmap(await r.blob()),scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=bitmap.width*scale;canvas.height=bitmap.height*scale;canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const height=Math.min(100,160*canvas.height/canvas.width),width=height*canvas.width/canvas.height;page(height+7);pdf.addImage(canvas.toDataURL('image/jpeg',.8),'JPEG',17,y,width,height);y+=height+6;}catch{text(tr('Fotografie není dostupná')+': '+(photo.name||id));}}}
 else if(q.type==='items')table(['Položka','Množství'],value.map(l=>[l.name,l.quantity+' '+l.unit]),[126,50]);else text(q.type==='yesno'?tr({yes:'Ano',no:'Ne',na:'Netýká se'}[value]||value):Array.isArray(value)?value.join(', '):value+(q.unit?' '+q.unit:''));}
 if(prices)text(tr('Celková cena')+': '+money(total),15);const count=pdf.getNumberOfPages();for(let i=1;i<=count;i++){pdf.setPage(i);pdf.setFontSize(8);pdf.text((internal?tr('INTERNÍ DOKUMENT')+' · ':'')+(record.documentNumber||record.id)+' · '+i+'/'+count,17,288);}return pdf;
}
export async function downloadFormPDF(record){const pdf=await buildFormPDF(record);pdf.save(formPDFFilename(record));}
