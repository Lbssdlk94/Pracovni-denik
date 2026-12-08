CREATE TABLE dispatch_reactions (message_id TEXT NOT NULL REFERENCES dispatch_messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL,emoji TEXT NOT NULL CHECK(emoji IN ('👍','❤️','✅','😂','😮','🙏')), PRIMARY KEY(message_id,user_id));
--> statement-breakpoint
CREATE TABLE dispatch_pins (message_id TEXT PRIMARY KEY NOT NULL REFERENCES dispatch_messages(id) ON DELETE CASCADE,pinned_by TEXT NOT NULL,pinned_at INTEGER NOT NULL);
--> statement-breakpoint
ALTER TABLE dispatch_messages ADD COLUMN reply_to TEXT REFERENCES dispatch_messages(id) ON DELETE SET NULL;
