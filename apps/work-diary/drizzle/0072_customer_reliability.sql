ALTER TABLE customers ADD COLUMN reliability_status TEXT NOT NULL DEFAULT 'unverified';
--> statement-breakpoint
ALTER TABLE customers ADD COLUMN reliability_reason TEXT;
--> statement-breakpoint
ALTER TABLE customers ADD COLUMN reliability_note TEXT;
