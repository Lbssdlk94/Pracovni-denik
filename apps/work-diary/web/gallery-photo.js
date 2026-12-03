export function galleryPhotoDimensions(width,height){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)throw Error('Fotografie nemá platné rozměry.');
 const scale=Math.min(1,4096/Math.max(width,height),Math.sqrt(12582912/(width*height)));
 return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))};
}
export async function prepareGalleryPhoto(file){
 if(file.size>100*1024*1024)throw Error('Vyberte fotografii do 100 MB.');
 let image,objectURL;
 try{
  if(globalThis.createImageBitmap)try{image=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{/* Some phones decode HEIC only through an image element. */}
  if(!image){objectURL=URL.createObjectURL(file);image=new Image();image.src=objectURL;await image.decode();}
  const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height,target=galleryPhotoDimensions(width,height),resize=target.width!==width||target.height!==height;
  if(!resize&&file.size<=4*1024*1024)return file;
  const canvas=document.createElement('canvas');canvas.width=target.width;canvas.height=target.height;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));if(!blob)throw Error('Fotografii nelze připravit.');
  if(!resize&&blob.size>=file.size)return file;
  return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg',lastModified:file.lastModified});
 }catch(error){throw Error('Fotografii '+(file.name||'')+' se nepodařilo upravit. Zkuste ji z telefonu vybrat ve formátu JPG.');}
 finally{image?.close?.();if(objectURL)URL.revokeObjectURL(objectURL);}
}
