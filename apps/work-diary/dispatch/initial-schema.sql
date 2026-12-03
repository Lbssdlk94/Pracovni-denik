CREATE TABLE dispatch_conversations (
 id TEXT PRIMARY KEY NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('direct','group','announcement','job')),
 title TEXT NOT NULL DEFAULT '',
 created_by TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE dispatch_members (
 conversation_id TEXT NOT NULL REFERENCES dispatch_conversations(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL,
 joined_at INTEGER NOT NULL,
 PRIMARY KEY(conversation_id,user_id)
);
--> statement-breakpoint
CREATE INDEX dispatch_members_user_idx ON dispatch_members(user_id,conversation_id);
--> statement-breakpoint
CREATE TABLE dispatch_messages (
 id TEXT PRIMARY KEY NOT NULL,
 conversation_id TEXT NOT NULL REFERENCES dispatch_conversations(id) ON DELETE CASCADE,
 author_id TEXT NOT NULL,
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 4000),
 created_at INTEGER NOT NULL,
 FOREIGN KEY(conversation_id,author_id) REFERENCES dispatch_members(conversation_id,user_id)
);
--> statement-breakpoint
CREATE INDEX dispatch_messages_history_idx ON dispatch_messages(conversation_id,created_at,id);
