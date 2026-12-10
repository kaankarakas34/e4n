CREATE TABLE membership_headless_lms_course (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  course_id text NOT NULL CHECK (course_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  selected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  selected_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE membership_headless_lms_course ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_course FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_course FROM %I', client_role);
  END LOOP;
END
$permissions$;
