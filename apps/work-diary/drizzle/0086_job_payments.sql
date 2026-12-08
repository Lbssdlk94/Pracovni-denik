CREATE TABLE `job_cash_handovers` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`discipline` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`confirmed_at` integer,
	`confirmed_by` text,
	CONSTRAINT "job_cash_amount" CHECK("job_cash_handovers"."amount_minor">0),
	CONSTRAINT "job_cash_discipline" CHECK("job_cash_handovers"."discipline" IN ('irrigation','garden')),
	CONSTRAINT "job_cash_status" CHECK("job_cash_handovers"."status" IN ('pending','confirmed'))
);
--> statement-breakpoint
CREATE INDEX `job_cash_handover_owner` ON `job_cash_handovers` (`owner_id`,`discipline`,`status`);--> statement-breakpoint
CREATE TABLE `job_payment_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text NOT NULL,
	`hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`valid` integer NOT NULL,
	CONSTRAINT "job_payment_action_valid" CHECK("job_payment_actions"."valid"=1)
);
--> statement-breakpoint
CREATE TABLE `job_terminal_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`discipline` text NOT NULL,
	`terminal_id` text NOT NULL,
	`date` text NOT NULL,
	`expected_minor` integer NOT NULL,
	`actual_minor` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`created_by` text NOT NULL,
	CONSTRAINT "job_terminal_expected" CHECK("job_terminal_closures"."expected_minor">=0),
	CONSTRAINT "job_terminal_actual" CHECK("job_terminal_closures"."actual_minor">=0),
	CONSTRAINT "job_terminal_discipline" CHECK("job_terminal_closures"."discipline" IN ('irrigation','garden'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_terminal_closure_day` ON `job_terminal_closures` (`owner_id`,`discipline`,`terminal_id`,`date`);--> statement-breakpoint
CREATE TRIGGER job_payment_ledger_immutable BEFORE UPDATE ON office_records
WHEN json_extract(OLD.data,'$.jobPayment')=1 AND (NEW.id<>OLD.id OR NEW.kind<>OLD.kind OR NEW.status<>OLD.status OR NEW.owner_id<>OLD.owner_id OR NEW.discipline IS NOT OLD.discipline OR NEW.job_id IS NOT OLD.job_id OR json_remove(NEW.data,'$.financeId')<>json_remove(OLD.data,'$.financeId') OR (json_extract(OLD.data,'$.financeId') IS NOT NULL AND json_extract(NEW.data,'$.financeId') IS NOT json_extract(OLD.data,'$.financeId')))
BEGIN SELECT RAISE(ABORT,'job payment ledger immutable'); END;
--> statement-breakpoint
CREATE TRIGGER job_payment_ledger_no_delete BEFORE DELETE ON office_records WHEN json_extract(OLD.data,'$.jobPayment')=1
BEGIN SELECT RAISE(ABORT,'job payment ledger immutable'); END;
--> statement-breakpoint
CREATE TRIGGER job_payment_terminal_closed BEFORE INSERT ON office_records WHEN json_extract(NEW.data,'$.jobPayment')=1 AND json_extract(NEW.data,'$.method')='card' AND EXISTS(SELECT 1 FROM job_terminal_closures WHERE owner_id=NEW.owner_id AND discipline=NEW.discipline AND terminal_id=json_extract(NEW.data,'$.terminalId') AND date=json_extract(NEW.data,'$.date'))
BEGIN SELECT RAISE(ABORT,'terminal day already confirmed'); END;
