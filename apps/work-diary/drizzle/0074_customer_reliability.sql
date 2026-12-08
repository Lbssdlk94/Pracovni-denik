ALTER TABLE customers ADD COLUMN reliability_status TEXT NOT NULL DEFAULT 'unverified' CHECK(reliability_status IN ('reliable','unverified','problematic','unreliable'));
--> statement-breakpoint
ALTER TABLE customers ADD COLUMN reliability_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE customers ADD COLUMN reliability_note TEXT NOT NULL DEFAULT '';
