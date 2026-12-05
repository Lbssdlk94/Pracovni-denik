ALTER TABLE jobs ADD COLUMN due_end_date TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS jobs_due_end_date_idx ON jobs(deleted,due_end_date);
