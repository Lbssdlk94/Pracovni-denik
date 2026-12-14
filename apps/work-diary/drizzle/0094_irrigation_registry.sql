CREATE TABLE irrigation_units (
 id TEXT PRIMARY KEY NOT NULL,
 discipline TEXT NOT NULL DEFAULT 'irrigation' CONSTRAINT irrigation_unit_discipline CHECK (discipline='irrigation'),
 customer_id TEXT REFERENCES customers(id),
 name TEXT NOT NULL,
 model TEXT NOT NULL DEFAULT '',
 serial TEXT NOT NULL DEFAULT '',
 external_id TEXT NOT NULL DEFAULT '',
 wifi TEXT NOT NULL DEFAULT '',
 address TEXT NOT NULL DEFAULT '',
 latitude REAL,
 longitude REAL,
 sections TEXT NOT NULL DEFAULT '[]',
 installed TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1,
 updated_at INTEGER NOT NULL,
 updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX irrigation_units_serial ON irrigation_units(serial COLLATE NOCASE) WHERE serial<>'';
--> statement-breakpoint
CREATE UNIQUE INDEX irrigation_units_external ON irrigation_units(external_id COLLATE NOCASE) WHERE external_id<>'';
--> statement-breakpoint
CREATE INDEX irrigation_units_customer ON irrigation_units(customer_id);
--> statement-breakpoint
CREATE TABLE irrigation_unit_jobs (
 unit_id TEXT NOT NULL REFERENCES irrigation_units(id),
 job_id TEXT NOT NULL REFERENCES jobs(id),
 linked_at INTEGER NOT NULL,
 linked_by TEXT NOT NULL,
 PRIMARY KEY(unit_id,job_id)
);
--> statement-breakpoint
CREATE INDEX irrigation_unit_jobs_lookup ON irrigation_unit_jobs(job_id);
