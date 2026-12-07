import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceFilterMarkup} from '../web/workspace-ui.js';
import {createOverviewUI} from '../web/overview-ui.js';

test('Overview contains exactly one company selector and preserves the active workspace selection',()=>{
 const previousWindow=globalThis.window,previousDocument=globalThis.document;
 globalThis.window={addEventListener(){}};
 globalThis.document={addEventListener(){}};
 try{
  const session={user:{id:'demo',role:'admin'},permissions:{manage:true},workspace:{disciplines:['irrigation','garden'],selectedDiscipline:'all'}};
  const ui=createOverviewUI({db:{},esc:String,getSession:()=>session,enabled:()=>false,getGardenCount:()=>0,toast:()=>{}});
  const markup=ui.markup();
  assert.match(markup,/<div class="overview-title-row"><h1>Dnes<\/h1><label/);
  assert.equal((markup.match(/data-workspace-filter/g)||[]).length,1);
  assert.match(markup,/<option value="all" selected>Obě firmy<\/option>/);
  const main=readFileSync('web/app.js','utf8');
  assert.ok(main.includes("page==='overview'?'':workspaceFilterMarkup(sessionInfo,esc)"));
  assert.match(workspaceFilterMarkup(session,String),/>Obě firmy<\/option>/);
  session.workspace={disciplines:['garden'],selectedDiscipline:'garden'};
  assert.match(ui.markup(),/<span class="role-pill">🌿 Dr. Garden<\/span>/);
  assert.doesNotMatch(ui.markup(),/data-workspace-filter/);
 }finally{if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;}
});
