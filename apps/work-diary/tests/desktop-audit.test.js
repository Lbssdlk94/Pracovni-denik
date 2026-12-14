import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {rainBirdAllowed} from '../web/rainbird-ui.js';

const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
function section(from,to){
  const start=source.indexOf(from),end=source.indexOf(to,start);
  assert.ok(start>=0&&end>start);
  return source.slice(start,end);
}
// Exercise the production markup and scroll logic without bootstrapping the cloud client.
function fixture({worker=false,gardens=true,desktop=true,discipline='irrigation'}={}){
  const media={matches:desktop,addEventListener(_,fn){this.change=fn;}};
  const nav={};
  const noop=()=>'';
  const context={
    page:'home',document:{},app:{querySelector:()=>nav},matchMedia:()=>media,
    rainBirdAllowed,sessionInfo:{workspace:{selectedDiscipline:discipline,disciplines:[discipline]},user:{role:worker?'worker':'admin'},license:{labels:{sites:'Parky & sady'}}},
    manageable:()=>!worker,enabled:key=>key!=='dispatch'&&(key!=='gardens'||gardens),
    navigationPolicy:()=>({showCustomers:!worker,primary:['overview',worker?'attendance':'customers']}),
    esc:x=>String(x).replaceAll('&','&amp;'),navigationIcon:noop,closeInterfaceIcon:noop,
    connection:'online',connectionState:noop,appDisplayName:noop,workspaceFilterMarkup:noop,
    notificationsUI:{bell:noop},closeMobileMore:noop,sizeBottomNavigation:noop,inquiriesUI:{mountBadge:noop}
  };
  runInNewContext(section('function siteLabel(','function closeMobileMore(')+section('function shell(','function settingsPageMarkup('),context);
  return {context,media,nav};
}

test('desktop page buttons follow their visual order for managers and workers',()=>{
  for(const worker of [true,false]){
    const html=fixture({worker}).context.navigationMarkup('jobs');
    const pages=[...html.matchAll(/style="order:(\d+);[^"]*" data-page="([^"]+)"/g)];
    assert.deepEqual(pages.slice(0,3).map(m=>m[2]),['overview','jobs','attendance']);
    assert.equal(pages.some(m=>m[2]==='customers'),!worker);
    assert.equal(pages.some(m=>m[2]==='rainbird'),!worker);
    assert.ok(pages.every((m,i)=>!i||Number(m[1])>Number(pages[i-1][1])));
    assert.equal(html.match(/aria-current="page"/g)?.length,1);
  }
});
test('Rain Bird navigation is unavailable on the Garden side',()=>{
  assert.doesNotMatch(fixture({discipline:'garden'}).context.navigationMarkup('jobs'),/data-page="rainbird"/);
});
test('breadcrumb uses the same escaped site name as the sidebar',()=>{
  for(const gardens of [true,false]){
    const html=fixture({gardens}).context.shell('');
    const label=gardens?'Parky &amp; sady':'Šachty';
    assert.ok(html.includes('data-page="home" aria-label="'+label+'"'));
    assert.ok(html.includes('<span>/</span> <strong>'+label+'</strong>'));
  }
});
test('changing layout restores mobile shortcuts and More without replacing the shell',()=>{
  const {media,nav}=fixture({worker:true});
  media.matches=false;media.change();
  assert.match(nav.innerHTML,/data-page="overview".*data-page="attendance".*data-open-assistant.*id="mobile-more-menu".*data-page="jobs"/);
  media.matches=true;media.change();
  assert.doesNotMatch(nav.innerHTML,/mobile-more-menu/);
  assert.match(nav.innerHTML,/data-page="overview".*data-page="jobs".*data-page="attendance"/);
});
test('sidebar restores focus and scroll and keeps the selected item visible',()=>{
  const {context,nav}=fixture();
  const old={dataset:{page:'settings'}};
  context.document.activeElement=old;
  Object.assign(nav,{scrollTop:230,contains:el=>el===old,querySelector:()=>({dataset:{page:'jobs'}})});
  const state=context.desktopNavigationState();
  let focused=false;
  const button={dataset:{page:'settings'},focus:opts=>{focused=opts.preventScroll;},getBoundingClientRect:()=>({top:175,bottom:211})};
  Object.assign(nav,{scrollTop:0,querySelector:()=>button,querySelectorAll:()=>[button],getBoundingClientRect:()=>({top:10,bottom:250})});
  context.restoreDesktopNavigation(state);
  assert.equal(focused,true);
  assert.equal(nav.scrollTop,230);
  button.getBoundingClientRect=()=>({top:236,bottom:272});
  context.restoreDesktopNavigation({...state,focused:null});
  assert.equal(nav.scrollTop,252);
});
