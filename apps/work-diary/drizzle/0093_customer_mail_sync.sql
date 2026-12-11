CREATE TABLE `customer_mail_sync_state` (
	`mailbox_id` text NOT NULL,
	`direction` text NOT NULL,
	`folder` text NOT NULL,
	`uid_validity` integer NOT NULL,
	`last_uid` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	PRIMARY KEY(`mailbox_id`, `direction`),
	CONSTRAINT "crm_mail_sync_direction" CHECK("customer_mail_sync_state"."direction" IN ('incoming','outgoing'))
);
