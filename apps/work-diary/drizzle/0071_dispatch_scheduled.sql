CREATE TABLE dispatch_scheduled (id TEXT PRIMARY KEY NOT NULL, conversation_id TEXT NOT NULL REFERENCES dispatch_conversations(id) ON DELETE CASCADE, author_id TEXT NOT NULL, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4000), send_at INTEGER NOT NULL, created_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sent','cancelled','blocked')));
--> statement-breakpoint
CREATE INDEX dispatch_scheduled_due_idx ON dispatch_scheduled(state,send_at);
