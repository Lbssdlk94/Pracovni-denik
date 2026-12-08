import test from 'node:test';
import assert from 'node:assert/strict';
import {CURRENT_RELEASE,releaseNotesAllowed,releaseNotesKey} from '../web/release-notes.js';
test('Release notes are available only to actual management roles',()=>{
 for(const role of ['owner','administrator','admin'])assert.equal(releaseNotesAllowed({user:{id:'a',role}}),true);
 for(const role of ['worker','reader','unknown'])assert.equal(releaseNotesAllowed({user:{id:'a',role}}),false);
 assert.equal(releaseNotesAllowed(null),false);
 assert.equal(releaseNotesAllowed({user:{id:'a',role:'owner'},rolePreview:{active:true}}),false);
});
test('Read state is separated by account and release descriptions are present',()=>{
 const s=id=>({user:{id,role:'admin'}});assert.notEqual(releaseNotesKey(s('a')),releaseNotesKey(s('b')));
 assert.equal(releaseNotesKey({user:{id:'a',role:'worker'}}),null);
 assert(CURRENT_RELEASE.id);assert(CURRENT_RELEASE.items.length>0&&CURRENT_RELEASE.items.length<=5);
 for(const item of CURRENT_RELEASE.items)assert(item.title&&item.text);
});
