// Local-only document scanning: the four corners map a receding quadrilateral
// to a rectangle using a projective (not merely affine) transform.
export const receiptCorners=()=>[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
export function validateReceiptCorners(points){
 if(!Array.isArray(points)||points.length!==4||points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>1||p.y<0||p.y>1))throw Error('Zkontrolujte rohy účtenky.');
 const cross=(a,b,c)=>(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
 if(points.some((p,i)=>cross(p,points[(i+1)%4],points[(i+2)%4])<.0005))throw Error('Rohy musí ohraničovat nepřekříženou plochu účtenky.');
 return points;
}
export function receiptOutputDimensions(points,width,height,max=1800){
 const p=validateReceiptCorners(points),length=(a,b)=>Math.hypot((a.x-b.x)*width,(a.y-b.y)*height);
 const w=Math.max(length(p[0],p[1]),length(p[3],p[2])),h=Math.max(length(p[0],p[3]),length(p[1],p[2]));
 const scale=Math.min(1,max/Math.max(w,h));return {width:Math.max(2,Math.round(w*scale)),height:Math.max(2,Math.round(h*scale))};
}
export function rectifyReceiptRGBA(source,points,{contrast=1,max=1800}={}){
 const p=validateReceiptCorners(points),w=source.width,h=source.height;
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<2||h<2||source.data.length!==w*h*4||!Number.isFinite(contrast)||contrast<.5||contrast>2.5)throw Error('Fotografii účtenky nelze upravit.');
 const target=receiptOutputDimensions(p,w,h,max),out=new Uint8ClampedArray(target.width*target.height*4),[a,b,c,d]=p;
 const dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x,dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
 let g=0,k=0;if(Math.abs(dx3)+Math.abs(dy3)>1e-9){const determinant=dx1*dy2-dx2*dy1;if(Math.abs(determinant)<1e-8)throw Error('Zkontrolujte rohy účtenky.');g=(dx3*dy2-dx2*dy3)/determinant;k=(dx1*dy3-dx3*dy1)/determinant;}
 const aa=b.x-a.x+g*b.x,bb=d.x-a.x+k*d.x,dd=b.y-a.y+g*b.y,ee=d.y-a.y+k*d.y;
 for(let y=0;y<target.height;y++)for(let x=0;x<target.width;x++){
  const u=x/(target.width-1),v=y/(target.height-1),den=g*u+k*v+1;
  const sx=Math.max(0,Math.min(w-1,((aa*u+bb*v+a.x)/den)*(w-1))),sy=Math.max(0,Math.min(h-1,((dd*u+ee*v+a.y)/den)*(h-1)));
  const lx=Math.floor(sx),ly=Math.floor(sy),rx=Math.min(lx+1,w-1),ry=Math.min(ly+1,h-1),fx=sx-lx,fy=sy-ly,i=(y*target.width+x)*4;
  for(let c=0;c<3;c++){const top=source.data[(ly*w+lx)*4+c]*(1-fx)+source.data[(ly*w+rx)*4+c]*fx,bottom=source.data[(ry*w+lx)*4+c]*(1-fx)+source.data[(ry*w+rx)*4+c]*fx;out[i+c]=(top*(1-fy)+bottom*fy-128)*contrast+128;}
  out[i+3]=255;
 }
 return {...target,data:out};
}
