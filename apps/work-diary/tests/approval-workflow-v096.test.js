import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=path=>readFileSync(path,'utf8');
test('review controls are at the beginning of detail and use separate protected completion',()=>{
 const js=source('web/jobs-ui.js');
 assert.match(js,/querySelector\('\.job-detail-summary'\)\.before\(reviewBar\)/);
 assert.match(js,/data-job-review-next/);
 assert.match(js,/pending\?jumpSection\('review',true\):openDetailAction/);
 assert.match(js,/attentionFilter='closeoutReview'/);
 assert.match(js,/status==='done'&&!progressController\?\.mayFinish\(\)/);
});
test('pending reports are first; return requires a visible reason and decision colors',()=>{
 const js=source('web/job-closeout-ui.js'),css=source('web/detail-links.css');
 assert.match(js,/sort\(\(a,b\)=>Number\(b.state==='pending'\)-Number\(a.state==='pending'\)\)/);
 assert.match(js,/approval-approve.*data-state="approved"/);
 assert.match(js,/approval-return.*data-state="returned"/);
 assert.match(js,/field.closest\('details'\).open=true;field.focus\(\)/);
 assert.match(css,/\.btn\.approval-approve:not\(:disabled\)\{background:#17683f/);
 assert.match(css,/\.btn\.approval-return:not\(:disabled\)\{background:#fff0d9/);
});
test('document approval keeps unsaved edits and cancellation in the editor',()=>{
 const js=source('web/forms-ui.js'),ui=source('web/document-ui.js');
 assert.match(js,/form.insertAdjacentHTML\('afterbegin','<section class="approval-panel document-approval"/);
 assert.match(js,/if\(dirty\)\{toast\('Nejdříve uložte rozepsané změny.'/);
 assert.match(js,/if\(await documentsUI.transition\(record,button.dataset.documentAction\)\)await onReturn\(\)/);
 assert.match(ui,/if\(!confirm\('Potvrdit změnu stavu dokumentu\?'\)\)return;/);
 assert.match(ui,/reviewReason,answers:record.answers\}\);return true/);
});
