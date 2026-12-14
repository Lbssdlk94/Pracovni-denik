import test from 'node:test';
import assert from 'node:assert/strict';
import {cashierSummary,receiptLines} from '../web/job-payments-ui.js';
test('Cash change is not posted as extra revenue; partial payments keep a balance',()=>{
 const lines=[{method:'cash',amountMinor:4000,tenderedMinor:10000},{method:'qr',amountMinor:1999}];
 assert.deepEqual(cashierSummary(lines,8000),{total:5999,cash:4000,change:6000,remaining:2001,over:0});
 assert.equal(cashierSummary(lines,5000).over,999);
 assert.throws(()=>cashierSummary([{method:'cash',amountMinor:1000,tenderedMinor:900}]));
});
test('Receipt includes only current job and operation, no terminal or technician details',()=>{
 const row={operationId:'op',id:'id',jobId:'job',method:'cash',amountMinor:1000,ownerName:'PRIVATE'};
 const lines=receiptLines({items:[row,{...row,method:'qr',amountMinor:101},{...row,jobId:'other'},{...row,operationId:'other'}]},row,'Firm');
 assert.match(lines.join(' '),/11,01/);
 assert.doesNotMatch(lines.join(' '),/PRIVATE|other/);
});
