// The shared shell owns desktop navigation; individual modules never mount another menu.
const media=matchMedia('(min-width:761px)');
let pinned=false, current=null;
export function mountDesktopNavigation(root){
 const bar=root.querySelector('.shell:not(.admin-shell)>.sidebar');
 if(!bar||bar===current)return;
 current=bar;
 const toggle=document.createElement('button');
 toggle.type='button';toggle.className='desktop-nav-toggle';toggle.textContent='☰';
 bar.prepend(toggle);
 let hover=false,keyboard=false;
 const update=()=>{
  const open=media.matches&&(pinned||hover||keyboard);
  bar.classList.toggle('desktop-nav-expanded',open);
  bar.classList.toggle('desktop-nav-pinned',media.matches&&pinned);
  toggle.hidden=!media.matches;
  toggle.setAttribute('aria-expanded',String(open));
  toggle.setAttribute('aria-pressed',String(pinned));
  const label=pinned?'Odepnout hlavní navigaci':'Připnout hlavní navigaci';
  toggle.title=label;toggle.setAttribute('aria-label',label);
 };
 bar.addEventListener('pointerenter',e=>{if(media.matches&&e.pointerType==='mouse'){hover=true;update();}});
 bar.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'){hover=false;update();}});
 bar.addEventListener('focusin',e=>{if(media.matches&&e.target.matches(':focus-visible')){keyboard=true;update();}});
 bar.addEventListener('focusout',e=>{if(!bar.contains(e.relatedTarget)){keyboard=false;update();}});
 bar.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pinned){hover=false;keyboard=false;update();}});
 toggle.onclick=()=>{pinned=!pinned;update();};
 // Update on viewport change without retaining detached shell nodes.
 current.updateDesktopNavigation=()=>{hover=false;keyboard=false;update();};
 update();
}
media.addEventListener('change',()=>{if(current?.isConnected)current.updateDesktopNavigation();});
