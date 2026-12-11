CREATE TABLE `customer_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`kind` text NOT NULL,
	`discipline` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`state` text NOT NULL,
	`subject` text NOT NULL,
	`content` text NOT NULL,
	`participants` text DEFAULT '' NOT NULL,
	`recipients` text DEFAULT '[]' NOT NULL,
	`cc` text DEFAULT '[]' NOT NULL,
	`contact_id` text,
	`garden_id` text,
	`inquiry_id` text,
	`job_id` text,
	`assignee_id` text,
	`next_due_at` integer,
	`owner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`operation_id` text NOT NULL,
	`payload_hash` text NOT NULL,
	CONSTRAINT "customer_activity_kind" CHECK("customer_activities"."kind" IN ('call','meeting','note','task','offer','email_draft')),
	CONSTRAINT "customer_activity_discipline" CHECK("customer_activities"."discipline" IN ('irrigation','garden','both')),
	CONSTRAINT "customer_activity_state" CHECK("customer_activities"."state" IN ('planned','completed','draft','recorded_sent','accepted','rejected'))
);
--> statement-breakpoint
CREATE INDEX `customer_activities_timeline` ON `customer_activities` (`customer_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `customer_activities_assignee` ON `customer_activities` (`assignee_id`,`state`,`next_due_at`);--> statement-breakpoint
CREATE TABLE `customer_activity_audit` (
	`operation_id` text PRIMARY KEY NOT NULL,
	`activity_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`at` integer NOT NULL,
	`version` integer NOT NULL,
	`before_links` text,
	`after_links` text NOT NULL,
	`payload_hash` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `customer_activity_audit_record` ON `customer_activity_audit` (`activity_id`,`version`);
