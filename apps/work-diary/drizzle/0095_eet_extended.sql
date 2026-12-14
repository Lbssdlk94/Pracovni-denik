ALTER TABLE eet_submissions ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE eet_submissions SET revision=1 WHERE kind IN ('void','replace');
--> statement-breakpoint
DROP INDEX eet_submissions_entry;
--> statement-breakpoint
CREATE UNIQUE INDEX eet_submissions_entry ON eet_submissions(op,kind,revision);
--> statement-breakpoint
CREATE TABLE eet_advances (
 op TEXT PRIMARY KEY NOT NULL REFERENCES job_payment_actions(id), job_id TEXT NOT NULL REFERENCES jobs(id), discipline TEXT NOT NULL,
 delta INTEGER NOT NULL CONSTRAINT eet_advance_delta CHECK(delta<>0), created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX eet_advance_balance ON eet_advances(job_id,discipline);
--> statement-breakpoint
CREATE TRIGGER eet_advance_limit BEFORE INSERT ON eet_advances
WHEN NEW.delta < 0 AND (SELECT COALESCE(SUM(delta),0) FROM eet_advances WHERE job_id=NEW.job_id AND discipline=NEW.discipline)+NEW.delta < 0
BEGIN SELECT RAISE(ABORT,'constraint: insufficient job advance'); END;
--> statement-breakpoint
CREATE TABLE eet_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT, seq INTEGER NOT NULL REFERENCES eet_submissions(seq), at INTEGER NOT NULL,
 state TEXT NOT NULL, actor TEXT NOT NULL, uuid TEXT, notice TEXT, pok TEXT, reason TEXT
);
--> statement-breakpoint
CREATE INDEX eet_history_seq ON eet_history(seq,id);
--> statement-breakpoint
INSERT INTO eet_history(seq,at,state,actor,uuid,notice,pok,reason)
 SELECT seq,COALESCE(confirmed,created),state,actor,uuid,notice,pok,reason FROM eet_submissions;
--> statement-breakpoint
CREATE TRIGGER eet_history_created AFTER INSERT ON eet_submissions
BEGIN INSERT INTO eet_history(seq,at,state,actor,reason) VALUES(NEW.seq,NEW.created,NEW.state,NEW.actor,NEW.reason); END;
--> statement-breakpoint
CREATE TRIGGER eet_history_state AFTER UPDATE OF state,uuid ON eet_submissions
BEGIN INSERT INTO eet_history(seq,at,state,actor,uuid,notice,pok)
VALUES(NEW.seq,COALESCE(NEW.confirmed,CAST(strftime('%s','now') AS INTEGER)*1000),NEW.state,'system',NEW.uuid,NEW.notice,NEW.pok); END;
--> statement-breakpoint
CREATE TABLE eet_closures (
 id INTEGER PRIMARY KEY AUTOINCREMENT, period TEXT NOT NULL, discipline TEXT NOT NULL,
 fingerprint TEXT NOT NULL, snapshot TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX eet_close_once ON eet_closures(period,discipline,fingerprint);
--> statement-breakpoint
CREATE TABLE eet_register_plans (
 discipline text PRIMARY KEY NOT NULL,version integer NOT NULL,
 assignments text NOT NULL,actor text NOT NULL,updated integer NOT NULL,
 CONSTRAINT eet_register_valid CHECK(json_valid(assignments) AND version>0)
);
--> statement-breakpoint
CREATE TABLE eet_register_snapshots (
 operation_id text PRIMARY KEY NOT NULL REFERENCES eet_outbox(operation_id),
 register text,version integer
);
--> statement-breakpoint
CREATE TRIGGER eet_register_freeze AFTER INSERT ON eet_submissions
WHEN NEW.kind='sale'
BEGIN
 INSERT INTO eet_register_snapshots(operation_id,register,version)
 SELECT NEW.op,(SELECT json_extract(entry.value,'$.register') FROM json_each(plan.assignments) entry
                WHERE json_extract(entry.value,'$.member')=a.actor_id LIMIT 1),plan.version
 FROM eet_outbox o JOIN job_payment_actions a ON a.id=o.operation_id
 LEFT JOIN eet_register_plans plan ON plan.discipline=o.discipline
 WHERE o.operation_id=NEW.op;
END;
--> statement-breakpoint
CREATE TABLE comgate_payments (
 id TEXT PRIMARY KEY NOT NULL,job_id TEXT NOT NULL REFERENCES jobs(id),owner_id TEXT NOT NULL,
 discipline TEXT NOT NULL,merchant TEXT NOT NULL,mode TEXT NOT NULL,amount_minor INTEGER NOT NULL,
 contact_mode TEXT NOT NULL,state TEXT NOT NULL,trans_id TEXT,redirect TEXT,created_at INTEGER NOT NULL,checked_at INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX comgate_transaction ON comgate_payments(trans_id);
--> statement-breakpoint
CREATE UNIQUE INDEX comgate_one_pending ON comgate_payments(job_id,mode) WHERE state IN ('creating','pending');
