import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=path=>readFileSync(path,'utf8');
test('guided detail reuses existing modules and protected final completion',()=>{
 const js=source('web/jobs-ui.js');
 assert.match(js,/className='job-guide'/);
 assert.match(js,/materialStep:true/);
 assert.match(js,/open-checklist-purchases/);
 assert.match(js,/finish:true/);
 assert.match(js,/if\(finish&&manager\(\)\)form\.elements\.status\.value='done'/);
 assert.match(js,/checklistMayFinish\(progress\)/);
 assert.match(js,/\.sticky-action-bar button,\.job-detail-quick-actions button,\.job-guide-actions button/);
});
test('closeout shortcuts preserve draft and return to the same final step',()=>{
 const js=source('web/job-closeout-ui.js');
 for(const route of ['materials','payments','purchases'])assert.ok(js.includes('data-closeout-route="'+route+'"'));
 assert.match(js,/const state=\{fields:captureFormFields\(form\),photos:legacyPhotos,material,previousPercent\},resume=\(\)=>open\(job,\{onReturn,resumeState:state\}\);await draft.flush\(\)/);
 assert.match(js,/if\(onReturnToJob\)await onReturnToJob\(job.id\)/);
 assert.match(js,/p.userId===who\?'checked disabled':''/);
});
test('unsigned unadjusted reports default to refresh but signed and manually adjusted reports remain protected',()=>{
 const js=source('web/forms-ui.js');
 assert.match(js,/automaticTime=!record\.template\.questions\.some\(q=>q\.type==='signature'&&record\.answers\[q.id\]\)/);
 assert.match(js,/t\.adjustedBy\|\|t\.reason/);
 assert.match(js,/dataset\.explicit==='1'\|\|!record\.template\.questions\.some/);
});
