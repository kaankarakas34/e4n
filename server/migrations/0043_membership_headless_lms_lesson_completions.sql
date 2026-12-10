CREATE TABLE membership_headless_lms_lesson_completions (
  member_id uuid NOT NULL,
  course_id text NOT NULL CHECK (course_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  lesson_id text NOT NULL CHECK (lesson_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (member_id,course_id,lesson_id)
);

ALTER TABLE membership_headless_lms_lesson_completions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_lesson_completions FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_lesson_completions FROM %I', client_role);
  END LOOP;
END
$permissions$;
