CREATE TABLE attendance_month_locks (
 month TEXT PRIMARY KEY NOT NULL,start_at INTEGER NOT NULL,end_at INTEGER NOT NULL,state TEXT NOT NULL,
 version INTEGER NOT NULL,changed_by TEXT NOT NULL,changed_at INTEGER NOT NULL,reason TEXT NOT NULL,operation_id TEXT NOT NULL,
 CONSTRAINT attendance_month_state CHECK(state IN ('open','closed')),
 CONSTRAINT attendance_month_range CHECK(end_at>start_at),
 CONSTRAINT attendance_month_version CHECK(version>0)
);
--> statement-breakpoint
CREATE TABLE attendance_month_events (
 id TEXT PRIMARY KEY NOT NULL,month TEXT NOT NULL,state TEXT NOT NULL,version INTEGER NOT NULL,
 actor_id TEXT NOT NULL,at INTEGER NOT NULL,reason TEXT NOT NULL,
 CONSTRAINT attendance_month_event_state CHECK(state IN ('open','closed'))
);
--> statement-breakpoint
CREATE INDEX attendance_month_events_month ON attendance_month_events(month,version);
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_attendance_shifts_insert BEFORE INSERT ON attendance_shifts
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((NEW.start_at IS NOT NULL AND NEW.start_at<l.end_at AND COALESCE(NEW.end_at,NEW.suspended_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_attendance_shifts_update BEFORE UPDATE ON attendance_shifts
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((OLD.start_at IS NOT NULL AND OLD.start_at<l.end_at AND COALESCE(OLD.end_at,OLD.suspended_at,9223372036854775807)>l.start_at) OR (NEW.start_at IS NOT NULL AND NEW.start_at<l.end_at AND COALESCE(NEW.end_at,NEW.suspended_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_attendance_shifts_delete BEFORE DELETE ON attendance_shifts
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((OLD.start_at IS NOT NULL AND OLD.start_at<l.end_at AND COALESCE(OLD.end_at,OLD.suspended_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_attendance_corrections_insert BEFORE INSERT ON attendance_corrections
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((NEW.old_start_at IS NOT NULL AND NEW.old_start_at<l.end_at AND COALESCE(NEW.old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=NEW.shift_id),9223372036854775807)>l.start_at) OR (NEW.proposed_start_at IS NOT NULL AND NEW.proposed_start_at<l.end_at AND COALESCE(NEW.proposed_end_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_attendance_corrections_update BEFORE UPDATE ON attendance_corrections
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((OLD.old_start_at IS NOT NULL AND OLD.old_start_at<l.end_at AND COALESCE(OLD.old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=OLD.shift_id),9223372036854775807)>l.start_at) OR (OLD.proposed_start_at IS NOT NULL AND OLD.proposed_start_at<l.end_at AND COALESCE(OLD.proposed_end_at,9223372036854775807)>l.start_at) OR (NEW.old_start_at IS NOT NULL AND NEW.old_start_at<l.end_at AND COALESCE(NEW.old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=NEW.shift_id),9223372036854775807)>l.start_at) OR (NEW.proposed_start_at IS NOT NULL AND NEW.proposed_start_at<l.end_at AND COALESCE(NEW.proposed_end_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_attendance_corrections_delete BEFORE DELETE ON attendance_corrections
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((OLD.old_start_at IS NOT NULL AND OLD.old_start_at<l.end_at AND COALESCE(OLD.old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=OLD.shift_id),9223372036854775807)>l.start_at) OR (OLD.proposed_start_at IS NOT NULL AND OLD.proposed_start_at<l.end_at AND COALESCE(OLD.proposed_end_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_job_time_intervals_insert BEFORE INSERT ON job_time_intervals
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((NEW.start_at IS NOT NULL AND NEW.start_at<l.end_at AND COALESCE(NEW.end_at,NEW.suspended_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_job_time_intervals_update BEFORE UPDATE ON job_time_intervals
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((OLD.start_at IS NOT NULL AND OLD.start_at<l.end_at AND COALESCE(OLD.end_at,OLD.suspended_at,9223372036854775807)>l.start_at) OR (NEW.start_at IS NOT NULL AND NEW.start_at<l.end_at AND COALESCE(NEW.end_at,NEW.suspended_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_job_time_intervals_delete BEFORE DELETE ON job_time_intervals
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((OLD.start_at IS NOT NULL AND OLD.start_at<l.end_at AND COALESCE(OLD.end_at,OLD.suspended_at,9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_job_time_reviews_insert BEFORE INSERT ON job_time_reviews
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((json_extract(NEW.old_value,'$.startAt') IS NOT NULL AND json_extract(NEW.old_value,'$.startAt')<l.end_at AND COALESCE(json_extract(NEW.old_value,'$.endAt'),json_extract(NEW.old_value,'$.suspendedAt'),9223372036854775807)>l.start_at) OR (json_extract(NEW.proposed,'$.startAt') IS NOT NULL AND json_extract(NEW.proposed,'$.startAt')<l.end_at AND COALESCE(json_extract(NEW.proposed,'$.endAt'),9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_job_time_reviews_update BEFORE UPDATE ON job_time_reviews
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((json_extract(OLD.old_value,'$.startAt') IS NOT NULL AND json_extract(OLD.old_value,'$.startAt')<l.end_at AND COALESCE(json_extract(OLD.old_value,'$.endAt'),json_extract(OLD.old_value,'$.suspendedAt'),9223372036854775807)>l.start_at) OR (json_extract(OLD.proposed,'$.startAt') IS NOT NULL AND json_extract(OLD.proposed,'$.startAt')<l.end_at AND COALESCE(json_extract(OLD.proposed,'$.endAt'),9223372036854775807)>l.start_at) OR (json_extract(NEW.old_value,'$.startAt') IS NOT NULL AND json_extract(NEW.old_value,'$.startAt')<l.end_at AND COALESCE(json_extract(NEW.old_value,'$.endAt'),json_extract(NEW.old_value,'$.suspendedAt'),9223372036854775807)>l.start_at) OR (json_extract(NEW.proposed,'$.startAt') IS NOT NULL AND json_extract(NEW.proposed,'$.startAt')<l.end_at AND COALESCE(json_extract(NEW.proposed,'$.endAt'),9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_job_time_reviews_delete BEFORE DELETE ON job_time_reviews
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND ((json_extract(OLD.old_value,'$.startAt') IS NOT NULL AND json_extract(OLD.old_value,'$.startAt')<l.end_at AND COALESCE(json_extract(OLD.old_value,'$.endAt'),json_extract(OLD.old_value,'$.suspendedAt'),9223372036854775807)>l.start_at) OR (json_extract(OLD.proposed,'$.startAt') IS NOT NULL AND json_extract(OLD.proposed,'$.startAt')<l.end_at AND COALESCE(json_extract(OLD.proposed,'$.endAt'),9223372036854775807)>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_close_guard_insert BEFORE INSERT ON attendance_month_locks
WHEN NEW.state='closed' AND (
 EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.deleted_at IS NULL AND (s.start_at IS NOT NULL AND s.start_at<NEW.end_at AND COALESCE(s.end_at,s.suspended_at,9223372036854775807)>NEW.start_at) AND (s.end_at IS NULL OR s.review_state='pending' OR s.end_at<=s.start_at))
 OR EXISTS(SELECT 1 FROM attendance_shifts s JOIN attendance_shifts t ON t.user_id=s.user_id AND t.id>s.id
 WHERE s.deleted_at IS NULL AND t.deleted_at IS NULL AND (s.start_at IS NOT NULL AND s.start_at<NEW.end_at AND COALESCE(s.end_at,s.suspended_at,9223372036854775807)>NEW.start_at) AND (t.start_at IS NOT NULL AND t.start_at<NEW.end_at AND COALESCE(t.end_at,t.suspended_at,9223372036854775807)>NEW.start_at)
 AND s.start_at<COALESCE(t.end_at,t.suspended_at,9223372036854775807) AND t.start_at<COALESCE(s.end_at,s.suspended_at,9223372036854775807))
 OR EXISTS(SELECT 1 FROM attendance_corrections c WHERE c.status='pending' AND ((c.old_start_at IS NOT NULL AND c.old_start_at<NEW.end_at AND COALESCE(c.old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=c.shift_id),9223372036854775807)>NEW.start_at) OR (c.proposed_start_at IS NOT NULL AND c.proposed_start_at<NEW.end_at AND COALESCE(c.proposed_end_at,9223372036854775807)>NEW.start_at)))
 OR EXISTS(SELECT 1 FROM job_time_intervals i WHERE (i.start_at IS NOT NULL AND i.start_at<NEW.end_at AND COALESCE(i.end_at,i.suspended_at,9223372036854775807)>NEW.start_at) AND (i.end_at IS NULL OR i.end_at<=i.start_at OR NOT EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.id=i.shift_id AND s.user_id=i.user_id AND s.deleted_at IS NULL AND s.start_at<=i.start_at AND (s.end_at IS NULL OR i.end_at<=s.end_at))))
 OR EXISTS(SELECT 1 FROM job_time_intervals i JOIN job_time_intervals x ON x.user_id=i.user_id AND x.id>i.id
 WHERE i.start_at<NEW.end_at AND COALESCE(i.end_at,i.suspended_at,9223372036854775807)>NEW.start_at
 AND x.start_at<NEW.end_at AND COALESCE(x.end_at,x.suspended_at,9223372036854775807)>NEW.start_at
 AND i.start_at<COALESCE(x.end_at,x.suspended_at,9223372036854775807) AND x.start_at<COALESCE(i.end_at,i.suspended_at,9223372036854775807))
 OR EXISTS(SELECT 1 FROM job_time_reviews r WHERE r.status='pending' AND ((json_extract(r.old_value,'$.startAt') IS NOT NULL AND json_extract(r.old_value,'$.startAt')<NEW.end_at AND COALESCE(json_extract(r.old_value,'$.endAt'),json_extract(r.old_value,'$.suspendedAt'),9223372036854775807)>NEW.start_at) OR (json_extract(r.proposed,'$.startAt') IS NOT NULL AND json_extract(r.proposed,'$.startAt')<NEW.end_at AND COALESCE(json_extract(r.proposed,'$.endAt'),9223372036854775807)>NEW.start_at)))
)
BEGIN SELECT RAISE(ABORT,'attendance_month_unresolved'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_audit_insert AFTER INSERT ON attendance_month_locks
BEGIN
 INSERT INTO attendance_month_events(id,month,state,version,actor_id,at,reason)
 VALUES(NEW.operation_id,NEW.month,NEW.state,NEW.version,NEW.changed_by,NEW.changed_at,NEW.reason);
END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_close_guard_update BEFORE UPDATE ON attendance_month_locks
WHEN NEW.state='closed' AND (
 EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.deleted_at IS NULL AND (s.start_at IS NOT NULL AND s.start_at<NEW.end_at AND COALESCE(s.end_at,s.suspended_at,9223372036854775807)>NEW.start_at) AND (s.end_at IS NULL OR s.review_state='pending' OR s.end_at<=s.start_at))
 OR EXISTS(SELECT 1 FROM attendance_shifts s JOIN attendance_shifts t ON t.user_id=s.user_id AND t.id>s.id
 WHERE s.deleted_at IS NULL AND t.deleted_at IS NULL AND (s.start_at IS NOT NULL AND s.start_at<NEW.end_at AND COALESCE(s.end_at,s.suspended_at,9223372036854775807)>NEW.start_at) AND (t.start_at IS NOT NULL AND t.start_at<NEW.end_at AND COALESCE(t.end_at,t.suspended_at,9223372036854775807)>NEW.start_at)
 AND s.start_at<COALESCE(t.end_at,t.suspended_at,9223372036854775807) AND t.start_at<COALESCE(s.end_at,s.suspended_at,9223372036854775807))
 OR EXISTS(SELECT 1 FROM attendance_corrections c WHERE c.status='pending' AND ((c.old_start_at IS NOT NULL AND c.old_start_at<NEW.end_at AND COALESCE(c.old_end_at,(SELECT suspended_at FROM attendance_shifts WHERE id=c.shift_id),9223372036854775807)>NEW.start_at) OR (c.proposed_start_at IS NOT NULL AND c.proposed_start_at<NEW.end_at AND COALESCE(c.proposed_end_at,9223372036854775807)>NEW.start_at)))
 OR EXISTS(SELECT 1 FROM job_time_intervals i WHERE (i.start_at IS NOT NULL AND i.start_at<NEW.end_at AND COALESCE(i.end_at,i.suspended_at,9223372036854775807)>NEW.start_at) AND (i.end_at IS NULL OR i.end_at<=i.start_at OR NOT EXISTS(SELECT 1 FROM attendance_shifts s WHERE s.id=i.shift_id AND s.user_id=i.user_id AND s.deleted_at IS NULL AND s.start_at<=i.start_at AND (s.end_at IS NULL OR i.end_at<=s.end_at))))
 OR EXISTS(SELECT 1 FROM job_time_intervals i JOIN job_time_intervals x ON x.user_id=i.user_id AND x.id>i.id
 WHERE i.start_at<NEW.end_at AND COALESCE(i.end_at,i.suspended_at,9223372036854775807)>NEW.start_at
 AND x.start_at<NEW.end_at AND COALESCE(x.end_at,x.suspended_at,9223372036854775807)>NEW.start_at
 AND i.start_at<COALESCE(x.end_at,x.suspended_at,9223372036854775807) AND x.start_at<COALESCE(i.end_at,i.suspended_at,9223372036854775807))
 OR EXISTS(SELECT 1 FROM job_time_reviews r WHERE r.status='pending' AND ((json_extract(r.old_value,'$.startAt') IS NOT NULL AND json_extract(r.old_value,'$.startAt')<NEW.end_at AND COALESCE(json_extract(r.old_value,'$.endAt'),json_extract(r.old_value,'$.suspendedAt'),9223372036854775807)>NEW.start_at) OR (json_extract(r.proposed,'$.startAt') IS NOT NULL AND json_extract(r.proposed,'$.startAt')<NEW.end_at AND COALESCE(json_extract(r.proposed,'$.endAt'),9223372036854775807)>NEW.start_at)))
)
BEGIN SELECT RAISE(ABORT,'attendance_month_unresolved'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_audit_update AFTER UPDATE ON attendance_month_locks
BEGIN
 INSERT INTO attendance_month_events(id,month,state,version,actor_id,at,reason)
 VALUES(NEW.operation_id,NEW.month,NEW.state,NEW.version,NEW.changed_by,NEW.changed_at,NEW.reason);
END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_approved_leave_insert BEFORE INSERT ON office_records
WHEN NEW.kind='leave' AND NEW.status='approved' AND EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND json_extract(NEW.data,'$.startAt')<l.end_at AND json_extract(NEW.data,'$.endAt')>l.start_at)
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_approved_leave_update BEFORE UPDATE ON office_records
WHEN EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND
 ((OLD.kind='leave' AND OLD.status='approved' AND json_extract(OLD.data,'$.startAt')<l.end_at AND json_extract(OLD.data,'$.endAt')>l.start_at)
 OR (NEW.kind='leave' AND NEW.status='approved' AND json_extract(NEW.data,'$.startAt')<l.end_at AND json_extract(NEW.data,'$.endAt')>l.start_at)))
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_lock_approved_leave_delete BEFORE DELETE ON office_records
WHEN OLD.kind='leave' AND OLD.status='approved' AND EXISTS(SELECT 1 FROM attendance_month_locks l WHERE l.state='closed' AND json_extract(OLD.data,'$.startAt')<l.end_at AND json_extract(OLD.data,'$.endAt')>l.start_at)
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;

--> statement-breakpoint
CREATE TRIGGER attendance_month_audit_no_update BEFORE UPDATE ON attendance_month_events
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_audit_no_delete BEFORE DELETE ON attendance_month_events
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_month_state_no_delete BEFORE DELETE ON attendance_month_locks
BEGIN SELECT RAISE(ABORT,'attendance_month_locked'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_attendance_month_locks_insert BEFORE INSERT ON "attendance_month_locks"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_attendance_month_locks_insert AFTER INSERT ON "attendance_month_locks"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_attendance_month_locks_update BEFORE UPDATE ON "attendance_month_locks"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_attendance_month_locks_update AFTER UPDATE ON "attendance_month_locks"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_attendance_month_locks_delete BEFORE DELETE ON "attendance_month_locks"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_attendance_month_locks_delete AFTER DELETE ON "attendance_month_locks"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_attendance_month_events_insert BEFORE INSERT ON "attendance_month_events"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_attendance_month_events_insert AFTER INSERT ON "attendance_month_events"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_attendance_month_events_update BEFORE UPDATE ON "attendance_month_events"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_attendance_month_events_update AFTER UPDATE ON "attendance_month_events"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_attendance_month_events_delete BEFORE DELETE ON "attendance_month_events"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_attendance_month_events_delete AFTER DELETE ON "attendance_month_events"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_cash_handovers_insert BEFORE INSERT ON "job_cash_handovers"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_cash_handovers_insert AFTER INSERT ON "job_cash_handovers"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_cash_handovers_update BEFORE UPDATE ON "job_cash_handovers"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_cash_handovers_update AFTER UPDATE ON "job_cash_handovers"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_cash_handovers_delete BEFORE DELETE ON "job_cash_handovers"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_cash_handovers_delete AFTER DELETE ON "job_cash_handovers"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_payment_actions_insert BEFORE INSERT ON "job_payment_actions"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_payment_actions_insert AFTER INSERT ON "job_payment_actions"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_payment_actions_update BEFORE UPDATE ON "job_payment_actions"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_payment_actions_update AFTER UPDATE ON "job_payment_actions"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_payment_actions_delete BEFORE DELETE ON "job_payment_actions"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_payment_actions_delete AFTER DELETE ON "job_payment_actions"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_terminal_closures_insert BEFORE INSERT ON "job_terminal_closures"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_terminal_closures_insert AFTER INSERT ON "job_terminal_closures"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_terminal_closures_update BEFORE UPDATE ON "job_terminal_closures"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_terminal_closures_update AFTER UPDATE ON "job_terminal_closures"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_freeze_job_terminal_closures_delete BEFORE DELETE ON "job_terminal_closures"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND freeze_id IS NOT NULL AND bypass=0)
BEGIN SELECT RAISE(ABORT,'workspace_transfer_frozen'); END;
--> statement-breakpoint
CREATE TRIGGER workspace_transfer_revision_job_terminal_closures_delete AFTER DELETE ON "job_terminal_closures"
WHEN EXISTS(SELECT 1 FROM workspace_transfer_control WHERE singleton='primary' AND bypass=0)
BEGIN UPDATE workspace_transfer_control SET generation=generation+1 WHERE singleton='primary'; END;
