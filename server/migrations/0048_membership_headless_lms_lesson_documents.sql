CREATE TABLE membership_headless_lms_lesson_documents (
  course_id text NOT NULL CHECK (course_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  lesson_id text NOT NULL CHECK (lesson_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  document_id uuid NOT NULL REFERENCES document_library(id),
  attached_by uuid NOT NULL,
  attached_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  removed_at timestamptz,
  PRIMARY KEY (course_id, lesson_id, document_id)
);

ALTER TABLE membership_headless_lms_lesson_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_lesson_documents FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_lesson_documents FROM %I', client_role);
  END LOOP;
END
$permissions$;
