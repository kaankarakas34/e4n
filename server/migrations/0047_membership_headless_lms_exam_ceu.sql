ALTER TABLE membership_headless_lms_exams
  ADD COLUMN ceu_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE membership_headless_lms_exam_attempts
  ADD COLUMN ceu_status text CHECK (ceu_status IN ('earned','recorded','review'));

CREATE TABLE membership_headless_lms_ceu_grants (
  source_exam_id uuid NOT NULL,
  member_id uuid NOT NULL,
  education_id uuid NOT NULL UNIQUE,
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (source_exam_id, member_id)
);

ALTER TABLE membership_headless_lms_ceu_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_ceu_grants FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_ceu_grants FROM %I', client_role);
  END LOOP;
END
$permissions$;
