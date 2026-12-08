CREATE TABLE dispatch_conversations (id TEXT PRIMARY KEY NOT NULL, discipline TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at INTEGER NOT NULL, CONSTRAINT dispatch_kind CHECK(kind IN ('direct','group','announcement','job')), CONSTRAINT dispatch_discipline CHECK(discipline IN ('local','irrigation','garden')));
--> statement-breakpoint
CREATE TABLE dispatch_members (conversation_id TEXT NOT NULL REFERENCES dispatch_conversations(id) ON DELETE CASCADE, user_id TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY(conversation_id,user_id));
--> statement-breakpoint
CREATE INDEX dispatch_members_user_idx ON dispatch_members(user_id,conversation_id);
--> statement-breakpoint
CREATE TABLE dispatch_messages (id TEXT PRIMARY KEY NOT NULL, conversation_id TEXT NOT NULL REFERENCES dispatch_conversations(id) ON DELETE CASCADE, author_id TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, CONSTRAINT dispatch_body CHECK(length(trim(body)) BETWEEN 1 AND 4000));
--> statement-breakpoint
CREATE INDEX dispatch_messages_history_idx ON dispatch_messages(conversation_id,created_at,id);
