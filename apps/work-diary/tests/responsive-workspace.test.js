import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('Responsive contract is part of the entry page, offline cache and repository guidance',()=>{
 const html=readFileSync('web/index.html','utf8'),sw=readFileSync('web/sw.js','utf8'),rules=readFileSync('AGENTS.md','utf8'),assets=JSON.parse(sw.match(/const ASSETS=(\[[^\n]+\]);/)[1]);
 const styles=['responsive-workspace','mobile-stock-unification','mobile-jobs-unification','mobile-records-unification','mobile-office-unification','mobile-documents-unification','mobile-shell-pages-unification'];
 const linked=[...html.matchAll(/href="([^"]+)"/g)].map(x=>x[1]);
 for(const name of styles){const path=linked.find(x=>x.startsWith('./'+name+'.css?'));assert.ok(path,name+' stylesheet present');assert.ok(assets.includes(path),name+' offline');assert.ok(html.indexOf(path)>=html.indexOf('./responsive-workspace.css?'));}
 assert.match(rules,/test-responsive-workspace-browser\.mjs/);assert.match(rules,/320, 390, 430, 768, 1440 a 1920 px/);assert.match(rules,/Finance/);
});
