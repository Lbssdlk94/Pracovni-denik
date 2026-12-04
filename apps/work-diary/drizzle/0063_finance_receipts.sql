CREATE TABLE finance_receipts(id TEXT PRIMARY KEY, finance_id TEXT NOT NULL REFERENCES work_finances(id), object_key TEXT NOT NULL UNIQUE, type TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL, created_by TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX finance_receipts_entry_idx ON finance_receipts(finance_id);
