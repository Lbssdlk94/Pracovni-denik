CREATE TABLE dispatch_reads (message_id TEXT NOT NULL REFERENCES dispatch_messages(id) ON DELETE CASCADE, user_id TEXT NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY(message_id,user_id));
--> statement-breakpoint
CREATE INDEX dispatch_reads_user_idx ON dispatch_reads(user_id,message_id);
