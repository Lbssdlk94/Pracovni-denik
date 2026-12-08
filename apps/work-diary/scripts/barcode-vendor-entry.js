// Offline browser entry point: ZXing and QRCode only; see docs/licenses.
import BarcodeFormat from '@zxing/library/esm/core/BarcodeFormat.js';
import DecodeHintType from '@zxing/library/esm/core/DecodeHintType.js';
import RGBLuminanceSource from '@zxing/library/esm/core/RGBLuminanceSource.js';
import BinaryBitmap from '@zxing/library/esm/core/BinaryBitmap.js';
import HybridBinarizer from '@zxing/library/esm/core/common/HybridBinarizer.js';
import QRCodeReader from '@zxing/library/esm/core/qrcode/QRCodeReader.js';
import MultiFormatUPCEANReader from '@zxing/library/esm/core/oned/MultiFormatUPCEANReader.js';
import Code128Reader from '@zxing/library/esm/core/oned/Code128Reader.js';
import UPCEReader from '@zxing/library/esm/core/oned/UPCEReader.js';
import UPCEANReader from '@zxing/library/esm/core/oned/UPCEANReader.js';
import Result from '@zxing/library/esm/core/Result.js';
import ResultPoint from '@zxing/library/esm/core/ResultPoint.js';
import NotFoundException from '@zxing/library/esm/core/NotFoundException.js';
import QRCode from 'qrcode/lib/browser.js';
const formats={ [BarcodeFormat.QR_CODE]:'qr',[BarcodeFormat.EAN_8]:'ean8',[BarcodeFormat.EAN_13]:'ean13',[BarcodeFormat.UPC_A]:'upca',[BarcodeFormat.UPC_E]:'upce',[BarcodeFormat.CODE_128]:'code128' };
// ZXing-js 0.21.3 marks UPC-E experimental: its decodeMiddle return
// shape and static checksum/end dispatch are incompatible. Reuse the
// upstream row scanner and digit/guard pattern functions, with UPC-E's
// parity and expanded UPC-A checksum rather than accepting unchecked data.
class CompatibleUPCEReader extends UPCEReader {
 decodeRow(rowNumber,row){
  const guard=UPCEANReader.findStartGuardPattern(row),counter=new Int32Array(4);
  let offset=guard[1],digits='',parity=0;
  for(let i=0;i<6;i++){
   const match=UPCEANReader.decodeDigit(row,counter,offset,UPCEANReader.L_AND_G_PATTERNS);
   digits+=String(match%10);if(match>=10)parity|=1<<(5-i);
   for(const width of counter)offset+=width;
  }
  const end=UPCEANReader.findGuardPatternWithoutCounters(row,offset,true,Int32Array.from([1,1,1,1,1,1]));
  if(end[0]!==offset||end[1]+(end[1]-end[0])>=row.getSize()||!row.isRange(end[1],end[1]+(end[1]-end[0]),false))throw new NotFoundException();
  const patterns=UPCEReader.NUMSYS_AND_CHECK_DIGIT_PATTERNS;
  for(let n=0;n<2;n++)for(let k=0;k<10;k++)if(patterns[n][k]===parity){
   const [a,b,c,d,e,f]=digits;
   const expanded=String(n)+(f<='2'?a+b+f+'0000'+c+d+e:f==='3'?a+b+c+'00000'+d+e:f==='4'?a+b+c+d+'00000'+e:a+b+c+d+e+'0000'+f)+k;
   if(!UPCEANReader.checkStandardUPCEANChecksum(expanded))throw new NotFoundException();
   return new Result(String(n)+digits+k,null,0,[new ResultPoint((guard[0]+guard[1])/2,rowNumber),new ResultPoint((end[0]+end[1])/2,rowNumber)],BarcodeFormat.UPC_E,Date.now());
  }
  throw new NotFoundException();
 }
}
export function decodeBarcodePixels(rgba,width,height){
  if(!width||!height||rgba.length!==width*height*4)return null;
  const luminance=new Uint8ClampedArray(width*height);
  for(let i=0,p=0;i<rgba.length;i+=4,p++)luminance[p]=(rgba[i]+2*rgba[i+1]+rgba[i+2])/4;
  const hints=new Map([[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.EAN_8,BarcodeFormat.EAN_13,BarcodeFormat.UPC_A]],[DecodeHintType.TRY_HARDER,true]]);
  const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance,width,height)));
  for(const reader of [new MultiFormatUPCEANReader(hints),new CompatibleUPCEReader(),new Code128Reader(),new QRCodeReader()]){
    try{const r=reader.decode(bitmap,hints);return {value:r.getText(),format:formats[r.getBarcodeFormat()]};}catch{}
  }
  try{const r=new QRCodeReader().decode(bitmap,new Map([[DecodeHintType.PURE_BARCODE,true]]));return {value:r.getText(),format:'qr'};}catch{}
  return null;
}
export function generateQrMatrix(value){
  const {modules}=QRCode.create(String(value),{ errorCorrectionLevel:'M' });
  return {size:modules.size,data:Uint8Array.from(modules.data)};
}
