-- Preserve completion time independently from later edits to a finished job.
INSERT OR IGNORE INTO settings(key,value,version)
 SELECT 'job-map-completed:'||id,CAST(updated_at AS TEXT),1 FROM jobs WHERE status='done';
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS job_map_completed_insert AFTER INSERT ON jobs WHEN NEW.status='done'
BEGIN
 INSERT INTO settings(key,value,version) VALUES('job-map-completed:'||NEW.id,CAST(NEW.updated_at AS TEXT),1)
 ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS job_map_completed_update AFTER UPDATE OF status ON jobs WHEN NEW.status='done' AND OLD.status<>'done'
BEGIN
 INSERT INTO settings(key,value,version) VALUES('job-map-completed:'||NEW.id,CAST(NEW.updated_at AS TEXT),1)
 ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS job_map_reopened AFTER UPDATE OF status ON jobs WHEN NEW.status<>'done' AND OLD.status='done'
BEGIN
 DELETE FROM settings WHERE key='job-map-completed:'||NEW.id;
END;
