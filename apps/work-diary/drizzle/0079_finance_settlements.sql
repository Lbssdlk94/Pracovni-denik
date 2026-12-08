CREATE TABLE finance_settlements(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, discipline TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('returned','reimbursed')), amount_minor INTEGER NOT NULL CHECK(amount_minor>0), date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, created_by TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX finance_settlements_user_idx ON finance_settlements(discipline,user_id,date);
