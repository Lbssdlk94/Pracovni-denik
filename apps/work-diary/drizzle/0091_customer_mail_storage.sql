CREATE TABLE `customer_mail_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`message_record_id` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `crm_mail_attachment_msg` ON `customer_mail_attachments` (`message_record_id`);--> statement-breakpoint
CREATE TABLE `customer_mail_links_audit` (
	`operation_id` text PRIMARY KEY NOT NULL,
	`message_record_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`at` integer NOT NULL,
	`version` integer NOT NULL,
	`from_link` text,
	`to_link` text NOT NULL,
	`payload_hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `customer_mail_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`mailbox_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`message_id` text,
	`references_json` text NOT NULL,
	`direction` text NOT NULL,
	`from_address` text NOT NULL,
	`recipients` text NOT NULL,
	`cc` text NOT NULL,
	`subject` text NOT NULL,
	`text_body` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`customer_id` text,
	`discipline` text,
	`reason` text NOT NULL,
	`link_version` integer DEFAULT 1 NOT NULL,
	`last_operation` text,
	CONSTRAINT "crm_mail_direction" CHECK("customer_mail_messages"."direction" IN ('incoming','outgoing')),
	CONSTRAINT "crm_mail_link" CHECK(("customer_mail_messages"."customer_id" IS NULL AND "customer_mail_messages"."discipline" IS NULL) OR ("customer_mail_messages"."customer_id" IS NOT NULL AND "customer_mail_messages"."discipline" IN ('irrigation','garden')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `crm_mail_fingerprint` ON `customer_mail_messages` (`mailbox_id`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `crm_mail_message_id` ON `customer_mail_messages` (`mailbox_id`,`message_id`);--> statement-breakpoint
CREATE INDEX `crm_mail_inbox` ON `customer_mail_messages` (`mailbox_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE INDEX `crm_mail_customer` ON `customer_mail_messages` (`customer_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE TABLE `customer_mail_observations` (
	`mailbox_id` text NOT NULL,
	`folder` text NOT NULL,
	`uid_validity` integer NOT NULL,
	`uid` integer NOT NULL,
	`message_record_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	PRIMARY KEY(`mailbox_id`, `folder`, `uid_validity`, `uid`)
);
--> statement-breakpoint
CREATE TABLE `customer_mailbox_grants` (
	`mailbox_id` text NOT NULL,
	`user_id` text NOT NULL,
	`can_read` integer NOT NULL,
	`can_draft` integer NOT NULL,
	`can_manage` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`mailbox_id`, `user_id`),
	CONSTRAINT "crm_mail_grant_flags" CHECK("customer_mailbox_grants"."can_read" IN (0,1) AND "customer_mailbox_grants"."can_draft" IN (0,1) AND "customer_mailbox_grants"."can_manage" IN (0,1))
);
--> statement-breakpoint
CREATE TABLE `customer_mailboxes` (
	`id` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`label` text NOT NULL,
	`discipline` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_mailboxes_address_unique` ON `customer_mailboxes` (`address`);