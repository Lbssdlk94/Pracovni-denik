ALTER TABLE customer_mail_messages ADD COLUMN business_discipline TEXT CONSTRAINT crm_mail_business CHECK(business_discipline IS NULL OR (customer_id IS NOT NULL AND business_discipline IN ('irrigation','garden','both')));
--> statement-breakpoint
ALTER TABLE customer_mail_messages ADD COLUMN job_id TEXT CONSTRAINT crm_mail_job CHECK(job_id IS NULL OR (customer_id IS NOT NULL AND business_discipline IS NOT NULL));
