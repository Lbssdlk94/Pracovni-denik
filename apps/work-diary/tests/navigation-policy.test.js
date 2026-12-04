import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationPolicy} from '../web/navigation-policy.js';

test('Today opens for all roles. Office shortcuts and the customer directory respect role.',()=>{
 for(const role of ['owner','administrator','admin','worker','reader']){
  for(const mobile of [true,false])for(const attendance of [true,false]){
   const p=navigationPolicy({user:{role}},{mobile,attendance});
   assert.equal(p.landing,'overview');
   assert.equal(p.attendanceFirst,false);
   assert.equal(p.showCustomers,['owner','administrator','admin'].includes(role));
   assert.deepEqual(p.primary,role==='reader'?['overview']:['overview','office']);
  }
 }
});
