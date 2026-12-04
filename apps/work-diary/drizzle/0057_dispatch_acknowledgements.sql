CREATE TABLE dispatch_acknowledgements (message_id TEXT NOT NULL REFERENCES dispatch_messages(id) ON DELETE CASCADE, user_id TEXT NOT NULL, acknowledged_at INTEGER NOT NULL, PRIMARY KEY(message_id,user_id));
--> statement-breakpoint
CREATE INDEX dispatch_acknowledgements_user_idx ON dispatch_acknowledgements(user_id,message_id);
