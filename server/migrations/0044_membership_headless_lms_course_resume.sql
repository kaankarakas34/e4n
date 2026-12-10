CREATE TABLE membership_headless_lms_course_resume (
  member_id uuid NOT NULL,
  course_id text NOT NULL CHECK (course_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  lesson_id text NOT NULL CHECK (lesson_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  opened_at timestamptz NOT NULL,
  PRIMARY KEY (member_id,course_id)
);

ALTER TABLE membership_headless_lms_course_resume ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_course_resume FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_course_resume FROM %I', client_role);
  END LOOP;
END
$permissions$;
