CREATE TABLE `eet_outbox` (
	`operation_id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`discipline` text NOT NULL,
	`created_at` integer NOT NULL,
	`state` text NOT NULL,
	`draft` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`dispatch_at` integer,
	`message_id` text,
	`test_pok` text,
	FOREIGN KEY (`operation_id`) REFERENCES `job_payment_actions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "eet_draft_json" CHECK(json_valid("eet_outbox"."draft")),
	CONSTRAINT "eet_attempt_count" CHECK("eet_outbox"."attempts">=0),
	CONSTRAINT "eet_dispatch_guard" CHECK((
   ("eet_outbox"."state" IN ('held','review') AND "eet_outbox"."attempts"=0 AND "eet_outbox"."dispatch_at" IS NULL AND "eet_outbox"."message_id" IS NULL AND "eet_outbox"."test_pok" IS NULL)
   OR ("eet_outbox"."state" IN ('testing','retry') AND "eet_outbox"."attempts">0 AND "eet_outbox"."dispatch_at" IS NOT NULL AND "eet_outbox"."message_id" IS NOT NULL AND "eet_outbox"."test_pok" IS NULL)
   OR ("eet_outbox"."state"='test_confirmed' AND "eet_outbox"."attempts">0 AND "eet_outbox"."dispatch_at" IS NULL AND "eet_outbox"."message_id" IS NOT NULL AND "eet_outbox"."test_pok" IS NOT NULL AND "eet_outbox"."test_pok" LIKE '%-ff')
 ))
);
--> statement-breakpoint
CREATE INDEX `eet_job` ON `eet_outbox` (`job_id`,`discipline`,`created_at`);--> statement-breakpoint
CREATE INDEX `eet_dispatch` ON `eet_outbox` (`state`,`dispatch_at`);