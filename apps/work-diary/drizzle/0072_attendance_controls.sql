ALTER TABLE attendance_shifts ADD COLUMN suspended_at INTEGER;
--> statement-breakpoint
ALTER TABLE attendance_shifts ADD COLUMN review_state TEXT NOT NULL DEFAULT 'approved';
--> statement-breakpoint
ALTER TABLE attendance_shifts ADD COLUMN review_reasons TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE attendance_shifts ADD COLUMN reviewed_by TEXT;
--> statement-breakpoint
ALTER TABLE attendance_shifts ADD COLUMN reviewed_at INTEGER;
--> statement-breakpoint
ALTER TABLE attendance_shifts ADD COLUMN review_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE job_time_intervals ADD COLUMN suspended_at INTEGER;
--> statement-breakpoint
DROP INDEX IF EXISTS attendance_one_open_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS attendance_one_active_open_idx;
--> statement-breakpoint
CREATE UNIQUE INDEX attendance_one_active_open_idx ON attendance_shifts(user_id) WHERE end_at IS NULL AND deleted_at IS NULL AND suspended_at IS NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS job_time_one_active;
--> statement-breakpoint
CREATE UNIQUE INDEX job_time_one_active ON job_time_intervals(user_id) WHERE end_at IS NULL AND suspended_at IS NULL;
--> statement-breakpoint
CREATE TABLE attendance_review_events(id TEXT PRIMARY KEY,shift_id TEXT NOT NULL,actor_id TEXT NOT NULL,at INTEGER NOT NULL,decision TEXT NOT NULL,reason TEXT NOT NULL,before_value TEXT NOT NULL,after_value TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX attendance_review_events_shift ON attendance_review_events(shift_id,at);
--> statement-breakpoint
CREATE TRIGGER attendance_gps_start_review AFTER INSERT ON attendance_shifts WHEN NEW.start_gps_status<>'captured' AND NEW.last_correction_id IS NULL BEGIN UPDATE attendance_shifts SET review_state='pending',review_reasons=json_array('gps_start_'||NEW.start_gps_status) WHERE id=NEW.id; END;
--> statement-breakpoint
CREATE TRIGGER attendance_gps_end_review AFTER UPDATE OF end_gps_status ON attendance_shifts WHEN NEW.end_at IS NOT NULL AND NEW.end_gps_status<>'captured' AND OLD.end_gps_status IS NOT NEW.end_gps_status BEGIN UPDATE attendance_shifts SET review_state='pending',review_reasons=json_insert(review_reasons,'$[#]','gps_end_'||NEW.end_gps_status) WHERE id=NEW.id; END;
--> statement-breakpoint
DROP TRIGGER job_time_no_overlap_insert;
--> statement-breakpoint
CREATE TRIGGER job_time_no_overlap_insert BEFORE INSERT ON job_time_intervals
WHEN EXISTS(SELECT 1 FROM job_time_intervals x WHERE x.user_id=NEW.user_id AND (COALESCE(x.end_at,x.suspended_at) IS NULL OR COALESCE(x.end_at,x.suspended_at)>NEW.start_at) AND (COALESCE(NEW.end_at,NEW.suspended_at) IS NULL OR x.start_at<COALESCE(NEW.end_at,NEW.suspended_at)))
BEGIN SELECT RAISE(ABORT,'job_time_overlap'); END;
--> statement-breakpoint
DROP TRIGGER job_time_no_overlap_update;
--> statement-breakpoint
CREATE TRIGGER job_time_no_overlap_update BEFORE UPDATE OF start_at,end_at,user_id ON job_time_intervals
WHEN EXISTS(SELECT 1 FROM job_time_intervals x WHERE x.user_id=NEW.user_id AND x.id<>NEW.id AND (COALESCE(x.end_at,x.suspended_at) IS NULL OR COALESCE(x.end_at,x.suspended_at)>NEW.start_at) AND (COALESCE(NEW.end_at,NEW.suspended_at) IS NULL OR x.start_at<COALESCE(NEW.end_at,NEW.suspended_at)))
BEGIN SELECT RAISE(ABORT,'job_time_overlap'); END;
