CREATE TABLE `gateway_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`payment` text NOT NULL,
	`actor` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`state` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `refund_payment` ON `gateway_refunds` (`payment`);--> statement-breakpoint
CREATE TABLE `receipt_deliveries` (
	`op` text PRIMARY KEY NOT NULL,
	`job` text NOT NULL,
	`discipline` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created` integer NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`due` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `receipts_due` ON `receipt_deliveries` (`state`,`discipline`,`due`);--> statement-breakpoint
ALTER TABLE comgate_payments ADD COLUMN receipt_hash TEXT;
--> statement-breakpoint
ALTER TABLE comgate_payments ADD COLUMN match_bill INTEGER;
