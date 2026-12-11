CREATE TABLE `customer_mail_pilot_sends` (
	`id` text PRIMARY KEY NOT NULL,
	`mailbox_id` text NOT NULL,
	`message_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`state` text NOT NULL,
	CONSTRAINT "crm_mail_pilot_state" CHECK("customer_mail_pilot_sends"."state" IN ('uncertain','accepted','archive_pending'))
);
