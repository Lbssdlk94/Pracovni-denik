CREATE TABLE IF NOT EXISTS field_crew_visits (
 job_id TEXT NOT NULL REFERENCES jobs(id), day TEXT NOT NULL,
 version INTEGER NOT NULL CONSTRAINT field_crew_visit_version CHECK(version>0), payload TEXT NOT NULL CONSTRAINT field_crew_visit_json CHECK(json_valid(payload)),
 PRIMARY KEY (job_id,day)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS field_crew_events (
 id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), day TEXT NOT NULL,
 actor_id TEXT NOT NULL, action TEXT NOT NULL, fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL,
 valid INTEGER NOT NULL CONSTRAINT field_crew_event_valid CHECK(valid=1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS field_crew_shift_links (
 shift_id TEXT NOT NULL, job_id TEXT NOT NULL, day TEXT NOT NULL,
 PRIMARY KEY(shift_id,job_id,day)
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS field_crew_member_shift_ended
AFTER UPDATE OF end_at ON attendance_shifts
WHEN OLD.end_at IS NULL AND NEW.end_at IS NOT NULL AND NEW.end_mutation_id IS NOT NULL
BEGIN
 UPDATE field_crew_visits SET
  payload=(
    SELECT json_group_array(json(CASE WHEN json_extract(c.value,'$.phase') IN ('travel','onsite') AND EXISTS(
      SELECT 1 FROM json_each(c.value,'$.members') p WHERE json_extract(p.value,'$.shiftId')=NEW.id AND json_extract(p.value,'$.left')=0
    ) THEN json_set(c.value,'$.members',json((
      SELECT json_group_array(json(CASE WHEN json_extract(p.value,'$.shiftId')=NEW.id THEN json_set(p.value,'$.left',1,'$.material',json('false')) ELSE p.value END))
       FROM json_each(c.value,'$.members') p
    )),'$.phase',CASE WHEN EXISTS(
      SELECT 1 FROM json_each(c.value,'$.members') p WHERE json_extract(p.value,'$.shiftId')<>NEW.id AND json_extract(p.value,'$.left')=0
    ) THEN json_extract(c.value,'$.phase') ELSE 'left' END) ELSE c.value END))
    FROM json_each(field_crew_visits.payload) c
  ),version=version+1
 WHERE (job_id,day) IN (SELECT job_id,day FROM field_crew_shift_links WHERE shift_id=NEW.id)
 AND EXISTS(SELECT 1 FROM json_each(field_crew_visits.payload) c,json_each(c.value,'$.members') p
   WHERE json_extract(c.value,'$.phase') IN ('travel','onsite') AND json_extract(p.value,'$.shiftId')=NEW.id AND json_extract(p.value,'$.left')=0);
END;
