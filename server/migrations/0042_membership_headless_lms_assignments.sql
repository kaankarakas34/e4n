CREATE TABLE membership_headless_lms_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('group','member')),
  target_id uuid NOT NULL,
  target_label text NOT NULL,
  course_id text NOT NULL CHECK (course_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  course_title text NOT NULL,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz
);

CREATE UNIQUE INDEX membership_headless_lms_active_assignment
  ON membership_headless_lms_assignments(scope,target_id,course_id) WHERE revoked_at IS NULL;
CREATE INDEX membership_headless_lms_active_assignments_by_date
  ON membership_headless_lms_assignments(assigned_at DESC,id DESC) WHERE revoked_at IS NULL;

ALTER TABLE membership_headless_lms_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_assignments FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_assignments FROM %I', client_role);
  END LOOP;
END
$permissions$;
