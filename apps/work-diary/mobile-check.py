from playwright.sync_api import sync_playwright
from pathlib import Path
import fitz,os
doc=fitz.open()
sheet=doc.new_page(width=250,height=300)
sheet.insert_text((20,50),'QA PDF')
pdf=doc.tobytes()
photo=sheet.get_pixmap().tobytes('png')
web=Path('web').resolve()
calls=[]
def serve(route):
 u=route.request.url.split('?')[0]
 if u=='https://local.invalid/':
  return route.fulfill(content_type='text/html',body='<meta name="viewport" content="width=device-width,initial-scale=1"><dialog id="modal"></dialog>')
 if u.startswith('https://local.invalid/web/'):
  path=(web/u.split('/web/',1)[1]).resolve()
  if web in path.parents and path.suffix=='.js' and path.is_file():return route.fulfill(content_type='text/javascript',body=path.read_text())
 if u.startswith('https://local.invalid/api/mwork/files/'):
  calls.append(route.request.headers)
  if mode in (403,404):return route.fulfill(status=mode,content_type='application/json',body='{"code":"client_update_required"}')
  return route.fulfill(content_type='image/png' if mode=='photo' else 'application/pdf',body=photo if mode=='photo' else pdf)
 route.abort()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('MW_CHROME'),args=['--disable-dev-shm-usage'])
 page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 page.route('**/*',serve)
 page.on('pageerror',lambda e:print('error',e))
 page.goto('https://local.invalid/')
 page.set_default_timeout(4500)
 page.evaluate("""async ()=>{
 const {createCustomersUI}=await import('/web/customers-ui.js');
 const {createAttachmentViewer}=await import('/web/attachment-viewer.js');
 const session=window.qa={user:{role:'owner',id:'qa'},features:{jobs:true,customers:true},permissions:{manage:true},workspace:{selectedDiscipline:'irrigation'}};
 const modal=document.querySelector('#modal'), getSession=()=>session;
 createAttachmentViewer({getSession});
 const files=['qa-pdf-0000000000','qa-img-0000000000'];
 const url=i=>'https://drive.google.com/file/d/'+files[i]+'/view';
 const db={request:async path=>path==='/api/mwork'?{files,people:[{customerId:'c1',orders:{},events:[],files:[['QA foto',url(1)]],w:[{num:1,url:url(0),kind:'missing'}]}]}:{customer:{id:'c1',name:'QA',addresses:[],phones:[],billing:{},contacts:[],disciplines:[],gardens:[]}}};
 const ui=createCustomersUI({modal,db,getSession,esc:v=>String(v??''),isOnline:()=>true,showModal:(_,html)=>{modal.innerHTML=html;modal.showModal()}});
 await ui.open('c1');
 }""")
 page.locator('[data-mwork-profile-history] article summary').first.tap()
 btn=page.get_by_role('button',name='Předávací protokol PDF')
 for mode in ('pdf','photo',404,403):
  if mode=='photo':
   page.locator('[data-mwork-profile-history] summary').filter(has_text='Přílohy').first.tap()
   page.get_by_role('button',name='QA foto').tap()
  else:btn.tap()
  view=page.locator('.attachment-viewer')
  view.locator('canvas' if mode=='pdf' else 'img' if mode=='photo' else '[role=alert]').wait_for()
  if isinstance(mode,int):assert 'Soubor nelze načíst' in view.inner_text()
  assert len(page.context.pages)==1 and page.url=='https://local.invalid/'
  view.locator('[data-attachment-close]').tap()
  print('OK',mode)
 assert len(calls)==4 and all(h.get('x-workspace-client-version')=='shared-directory-v1' and h.get('x-work-discipline')=='irrigation' for h in calls)
 for change in ["qa.user.role='worker'","qa.user.role='owner';qa.rolePreview={active:true}"]:
  page.evaluate(change)
  btn.tap()
  assert not page.locator('.attachment-viewer[open]').count()
 assert len(calls)==4
 print('OK non-owner, preview, headers')
 browser.close()
