CREATE TABLE `eet_submissions` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`op` text NOT NULL,
	`kind` text NOT NULL,
	`profile` text NOT NULL,
	`amount` integer NOT NULL,
	`occurred` text NOT NULL,
	`actor` text NOT NULL,
	`reason` text NOT NULL,
	`created` integer NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`due` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`uuid` text,
	`pok` text,
	`confirmed` integer,
	`notice` text,
	FOREIGN KEY (`op`) REFERENCES `eet_outbox`(`operation_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "eet_kind" CHECK(("eet_submissions"."kind" IN ('sale','replace') AND "eet_submissions"."amount">0) OR ("eet_submissions"."kind"='void' AND "eet_submissions"."amount"<0)),
	CONSTRAINT "eet_confirm" CHECK(("eet_submissions"."state" IN ('pending','sending','retry','blocked') AND "eet_submissions"."pok" IS NULL) OR ("eet_submissions"."state"='confirmed' AND "eet_submissions"."pok" IS NOT NULL AND "eet_submissions"."confirmed" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `eet_submissions_entry` ON `eet_submissions` (`op`,`kind`);--> statement-breakpoint
CREATE INDEX `eet_pending` ON `eet_submissions` (`state`,`due`);
