# Dispečink 0.1.0 – rozpracováno

Staged SQL is deliberately outside the automatic Drizzle migration directory until workspace policy, schema snapshots, backup/restore and transfer support are reviewed. Do not apply to production yet.

All authenticated roles including readers can send ordinary messages in authorized conversations; this does not change any other write permissions. Official announcements and job state changes are manager-only. No audio or calls. Reuse existing identity, native push and per-company D1. Shared workspaces require discipline-aware authorization; never treat membership in a physical database as sufficient access. Recheck active membership and conversation scope on every read and write, including inside mutation SQL; deny preview/read-only workspace writes. Do not expose messages via generic exports without equivalent authorization.

Next: integrate workspace scope and lifecycle, register migration with Drizzle and snapshots, add authenticated API with cursor pagination and idempotent client message IDs, add isolated Miniflare tests covering reader, outsider, cross-discipline, revoked membership, retries and migration. Then add web and SwiftUI interface. No deployment until tests pass. Existing job handoffs should be reused for explicit acknowledgments rather than duplicated.
