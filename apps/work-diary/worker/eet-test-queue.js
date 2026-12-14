// Test transport adapter only. Intentionally excluded from deployed Worker.
// The caller supplies an isolated DB and a verified Playground receipt.
// No credentials, fiscal payloads, network access or production success state.
export async function claimEetTest(db, op, now){
 const messageId=crypto.randomUUID();
 const row=await db.prepare(`UPDATE eet_outbox
 SET state='testing', attempts=attempts+1, dispatch_at=?, message_id=?
 WHERE operation_id=? AND (state='held' OR (state IN ('retry','testing') AND dispatch_at<=?))
 RETURNING attempts`).bind(now+60000,messageId,op,now).first();
 return row?{op,messageId,first:row.attempts===1,attempts:row.attempts}:null;
}

export async function retryEetTest(db, claim, now){
 const delay=Math.min(300000,5000*2**Math.min(6,claim.attempts-1));
 const result=await db.prepare(`UPDATE eet_outbox SET state='retry',dispatch_at=?
 WHERE operation_id=? AND state='testing' AND message_id=?`)
 .bind(now+delay,claim.op,claim.messageId).run();
 return result.meta.changes===1;
}

export async function finishEetTest(db, claim, verified){
 if(verified?.test!==true||verified.uuid!==claim.messageId||
    typeof verified.pok!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}-ff$/i.test(verified.pok))return false;
 const result=await db.prepare(`UPDATE eet_outbox SET state='test_confirmed',dispatch_at=NULL,test_pok=?
 WHERE operation_id=? AND state='testing' AND message_id=?`)
 .bind(verified.pok,claim.op,claim.messageId).run();
 return result.meta.changes===1;
}
