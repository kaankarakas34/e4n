ALTER TABLE membership_headless_lms_exams
  ADD COLUMN duration_minutes integer CHECK (duration_minutes > 0);

UPDATE membership_headless_lms_exams snapshot
SET duration_minutes = source.duration_minutes
FROM exams source
WHERE source.id = snapshot.source_exam_id AND source.duration_minutes > 0;

CREATE TABLE membership_headless_lms_exam_sessions (
  exam_id uuid NOT NULL REFERENCES membership_headless_lms_exams(id),
  member_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  started_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > started_at),
  submitted_at timestamptz,
  PRIMARY KEY (exam_id, member_id)
);

ALTER TABLE membership_headless_lms_exam_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_exam_sessions FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_exam_sessions FROM %I', client_role);
  END LOOP;
END
$permissions$;
