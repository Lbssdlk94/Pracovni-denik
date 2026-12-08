CREATE TABLE work_inquiries(id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', description TEXT NOT NULL, discipline TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', job_id TEXT, version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, created_by TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE work_finances(id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('income','expense','purchase','advance')), amount_minor INTEGER NOT NULL CHECK(amount_minor>0), date TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL, discipline TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE INDEX work_finances_month_idx ON work_finances(discipline,date,user_id);
