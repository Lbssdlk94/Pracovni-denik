import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationPolicy} from '../web/navigation-policy.js';
const session=role=>({user:{role}});
test('mobile worker starts in attendance, has attendance and Today in bottom bar, and no customer navigation',()=>{const p=navigationPolicy(session('worker'),{mobile:true});assert.equal(p.landing,'attendance');assert.deepEqual(p.primary,['attendance','overview']);assert.equal(p.showCustomers,false);assert.equal(p.attendanceFirst,true);});
test('worker desktop keeps overview landing; attendance disabled never opens a disabled section',()=>{assert.equal(navigationPolicy(session('worker')).landing,'overview');for(const mobile of [false,true]){const p=navigationPolicy(session('worker'),{mobile,attendance:false});assert.equal(p.landing,'overview');assert.deepEqual(p.primary,['overview']);assert.equal(p.attendanceFirst,false);}});
test('owner, administrators and reader retain their existing navigation',()=>{for(const role of ['owner','administrator','admin','reader'])for(const mobile of [true,false]){const p=navigationPolicy(session(role),{mobile});assert.equal(p.landing,'overview');assert.equal(p.showCustomers,true);assert.deepEqual(p.primary,['overview','customers']);assert.equal(p.attendanceFirst,false);}});
