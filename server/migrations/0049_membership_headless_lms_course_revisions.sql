CREATE TABLE membership_headless_lms_course_revisions (
  draft_id text PRIMARY KEY CHECK (draft_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  source_id text NOT NULL CHECK (source_id ~ '^[A-Za-z0-9_-]{1,128}$' AND source_id <> draft_id),
  source_title text NOT NULL,
  snapshot jsonb,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  CHECK ((snapshot IS NULL) = (completed_at IS NOT NULL))
);

ALTER TABLE membership_headless_lms_course_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_course_revisions FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_course_revisions FROM %I', client_role);
  END LOOP;
END
$permissions$;
