import test from 'node:test';import assert from 'node:assert/strict';
import {paymentAmountMinor,jobPaymentsMarkup,cashPaymentsMarkup,terminalPaymentsMarkup,mountJobPayments,mountCashAndTerminals} from '../web/job-payments-ui.js';
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
test('Amounts are passed as integer haléře without silently rounding or accepting negative payment',()=>{
 assert.equal(paymentAmountMinor('120,09'),12009);
 assert.equal(paymentAmountMinor('100'),10000);
 assert.equal(paymentAmountMinor('0',{allowZero:true}),0);
 for(const v of ['0','-1','2.005','1e3','10.0.0',''])assert.throws(()=>paymentAmountMinor(v));
});
test('Job payments distinguish actual receipt from invoice balance, with existing invoice links only for management',()=>{
 const data={summary:{priceMinor:90000,paidMinor:30000,remainingMinor:60000,unbilledMinor:10000,invoiceOutstandingMinor:50000},items:[{id:'pay',amountMinor:30000,date:'2026-12-08',method:'cash',ownerName:'Technik <X>'}],invoices:[{id:'invoice',title:'FV <123>',amountMinor:50000,paidMinor:0,remainingMinor:50000}]};
 const worker=jobPaymentsMarkup(data,esc,{canWrite:true});
 assert.match(worker,/Skutečně přijato/);assert.doesNotMatch(worker,/Očekávané úhrady faktur/);assert.doesNotMatch(worker,/Čeká na fakturaci/);assert.match(worker,/Technik &lt;X&gt;/);assert.doesNotMatch(worker,/FV &lt;123&gt;/);assert.doesNotMatch(worker,/data-job-payment-link/);
 const manager=jobPaymentsMarkup(data,esc,{canWrite:true,canManage:true});
 assert.match(manager,/data-job-payment-link="0"/);assert.match(manager,/FV &lt;123&gt;/);
 data.items[0].financeId='invoice';assert.doesNotMatch(jobPaymentsMarkup(data,esc,{canManage:true}),/data-job-payment-link/);
});
test('Cash handover is identified as internal, with pending and confirmed amounts separate',()=>{
 const data={balances:[{ownerId:'worker',ownerName:'Petr',discipline:'garden',receivedMinor:500000,confirmedMinor:100000,pendingMinor:200000,balanceMinor:400000,availableMinor:200000}],handover:[{id:'h',ownerName:'Petr',discipline:'garden',amountMinor:200000,status:'pending',createdAt:Date.now(),confirmationParty:'management',createdByName:'Petr',canConfirm:false}]};
 const worker=cashPaymentsMarkup(data,esc);
 assert.match(worker,/interní přesun/);assert.match(worker,/Čeká na převzetí/);assert.match(worker,/data-cash-handover="0"/);assert.doesNotMatch(worker,/data-cash-confirm/);
 data.handover[0].canConfirm=true;assert.match(cashPaymentsMarkup(data,esc),/data-cash-confirm="0"/);
 data.handover[0].confirmationParty='technician';assert.match(cashPaymentsMarkup(data,esc),/Předání k potvrzení/);assert.match(cashPaymentsMarkup(data,esc),/Potvrdit předání/);
 assert.match(cashPaymentsMarkup(data,esc),/Čeká na potvrzení technika/);
 assert.doesNotMatch(cashPaymentsMarkup(data,esc,{canWrite:false}),/data-cash-confirm/);
 data.handover[0].status='confirmed';assert.doesNotMatch(cashPaymentsMarkup(data,esc),/data-cash-confirm/);
});
test('Terminal day shows expected, actual and differences with confirmation reserved for managers',()=>{
 const data={groups:[{ownerName:'Petr',discipline:'garden',terminalId:'T-1',expectedMinor:50000,actualMinor:null,differenceMinor:null,status:'open'}],history:[{date:'2026-12-07',terminalId:'T-2',discipline:'irrigation',expectedMinor:10000,actualMinor:9900,differenceMinor:-100,note:'Rozdíl'}]};
 assert.match(terminalPaymentsMarkup(data,esc,{canManage:true}),/data-terminal-confirm="0"/);assert.match(terminalPaymentsMarkup(data,esc),/Historie uzávěrek/);assert.doesNotMatch(terminalPaymentsMarkup(data,esc),/data-terminal-confirm/);
});
test('Reader and preview do not fetch private financial records',()=>{
 for(const session of [{permissions:{write:false},user:{id:'r'}},{permissions:{manage:true},rolePreview:{active:true}}]){
  let count=0;const root={isConnected:true,replaceChildren(){count++;}},config={job:{id:'job'},db:{request(){throw Error('Must not fetch');}},getSession:()=>session,esc};
  mountJobPayments(root,config);mountCashAndTerminals(root,config);assert.equal(count,2);
 }
});
test('Switching accounts prevents a late job payment response from appearing',async()=>{
 let session={permissions:{write:true},user:{id:'worker'}},complete;
 const root={isConnected:true,innerHTML:'',replaceChildren(){this.innerHTML='';},querySelector(){return null;},querySelectorAll(){return [];}};
 mountJobPayments(root,{job:{id:'j'},db:{request:()=>new Promise(resolve=>{complete=resolve;})},getSession:()=>session,esc});
 session={permissions:{write:true},user:{id:'another'}};complete({items:[{ownerName:'PRIVATE'}]});await new Promise(resolve=>setImmediate(resolve));assert.equal(root.innerHTML,'');
});

test('Ambiguous approved reports display a manager-only review warning instead of a guessed amount',()=>{
 const data={summary:{priceMinor:null,remainingMinor:null,unbilledMinor:null,paidMinor:1000,reviewReason:'multipleWorkingReports'}};
 const manager=jobPaymentsMarkup(data,esc,{canManage:true});
 assert.match(manager,/Více schválených pracovních výkazů. Cenu musí potvrdit vedení před vyúčtováním./);
 assert.doesNotMatch(manager,/Čeká na fakturaci/);
 assert.doesNotMatch(jobPaymentsMarkup(data,esc,{canWrite:true}),/Více schválených pracovních výkazů/);
});

test('EET preview shows missing data without treating write time as receipt time',()=>{
 const data={items:[{method:'cash',amountMinor:123,receivedAt:123456,date:'2026-01-01',eet:{contact:'cash',time:null}}]};
 assert.doesNotMatch(jobPaymentsMarkup(data,esc,{canWrite:true}),/data-eet-preview/);
 const view=jobPaymentsMarkup(data,esc,{canManage:true});
 assert.match(view,/Čas nezadán/);
 assert.match(view,/Stav odeslání/);
});
