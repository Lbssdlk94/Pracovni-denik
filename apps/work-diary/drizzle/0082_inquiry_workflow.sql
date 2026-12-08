ALTER TABLE inquiries ADD COLUMN source TEXT NOT NULL DEFAULT 'public_form';
--> statement-breakpoint
ALTER TABLE inquiries ADD COLUMN claimed_at INTEGER;
--> statement-breakpoint
ALTER TABLE inquiries ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE inquiries ADD COLUMN payload_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX inquiries_owner_received ON inquiries(assignee_id,created_at);
--> statement-breakpoint
CREATE TABLE inquiry_ingress_errors (id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL, status INTEGER NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX inquiry_ingress_errors_date ON inquiry_ingress_errors(created_at);
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN assignee_id TEXT;
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN claimed_at INTEGER;
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN internal_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN customer_id TEXT;
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN service_type TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE work_inquiry_events (id TEXT PRIMARY KEY NOT NULL,inquiry_id TEXT NOT NULL,kind TEXT NOT NULL,actor_id TEXT,summary TEXT NOT NULL,created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX work_inquiry_events_inquiry ON work_inquiry_events(inquiry_id,created_at);
--> statement-breakpoint
ALTER TABLE work_inquiries ADD COLUMN garden_id TEXT;
--> statement-breakpoint
CREATE VIEW inquiry_directory AS SELECT inquiries.*,'public' AS origin FROM inquiries UNION ALL SELECT id,'M-'||id AS public_number,CASE WHEN discipline IN ('irrigation','garden','both') THEN discipline ELSE 'unknown' END AS category,service_type,status,name AS first_name,'' AS last_name,'' AS company,phone,substr(replace(replace(replace(phone,' ',''),'+',''),'-',''),-9) AS phone_key,email,lower(email) AS email_key,address AS street,'' AS city,'' AS zip,address,NULL AS latitude,NULL AS longitude,description,'' AS preferred_date,'{}' AS extras,'' AS consent_text,assignee_id,internal_note,customer_id,garden_id,job_id,id AS client_token,'' AS upload_token_hash,0 AS upload_expires_at,0 AS photo_count,created_at,updated_at,version,source,claimed_at,rejection_reason,'' AS payload_hash,'manual' AS origin FROM work_inquiries;
