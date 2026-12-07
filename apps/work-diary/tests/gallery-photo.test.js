import test from 'node:test';import assert from 'node:assert/strict';
import {galleryPhotoDimensions,prepareGalleryPhoto} from '../web/gallery-photo.js';
test('Gallery limit matches a 4096x3072 photo, preserves ratio, caps square megapixels and never enlarges',()=>{
 for(const [w,h]of [[8192,6144],[6144,8192],[8000,8000],[6000,2000],[1024,768]]){const out=galleryPhotoDimensions(w,h);assert.ok(out.width<=w&&out.height<=h);assert.ok(Math.max(out.width,out.height)<=4096);assert.ok(out.width*out.height<=12582912);assert.ok(Math.abs(out.width/out.height-w/h)<.002);}
 assert.deepEqual(galleryPhotoDimensions(8192,6144),{width:4096,height:3072});assert.deepEqual(galleryPhotoDimensions(1024,768),{width:1024,height:768});assert.throws(()=>galleryPhotoDimensions(0,20));
});
test('Small originals stay intact; oversized gallery files become bounded JPEGs and release decoded memory',async()=>{
 let dimensions={width:1024,height:768},closed=0,canvas;
 const oldBitmap=globalThis.createImageBitmap,oldDocument=globalThis.document;globalThis.createImageBitmap=async()=>({...dimensions,close:()=>closed++});globalThis.document={createElement:()=>canvas={getContext:()=>({fillRect(){},drawImage(){}}),toBlob:callback=>callback(new Blob(['jpeg-result'],{type:'image/jpeg'}))}};
 try{const source=new File(['original'],'small.jpg',{type:'image/jpeg'});assert.equal(await prepareGalleryPhoto(source),source);dimensions={width:8000,height:6000};const big=new File(['source'],'big.jpg',{type:'image/jpeg'}),result=await prepareGalleryPhoto(big);assert.equal(result.type,'image/jpeg');assert.equal(canvas.width,4096);assert.equal(canvas.height,3072);assert.equal(await result.text(),'jpeg-result');assert.equal(await big.text(),'source');assert.equal(closed,2);}finally{globalThis.createImageBitmap=oldBitmap;globalThis.document=oldDocument;}
});
