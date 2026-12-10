CREATE TABLE membership_headless_lms_exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id text NOT NULL CHECK (course_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  course_title text NOT NULL,
  source_exam_id uuid NOT NULL,
  title text NOT NULL,
  pass_score integer NOT NULL CHECK (pass_score BETWEEN 1 AND 100),
  questions jsonb NOT NULL CHECK (jsonb_typeof(questions) = 'array' AND jsonb_array_length(questions) > 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (course_id, source_exam_id)
);

CREATE TABLE membership_headless_lms_exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES membership_headless_lms_exams(id),
  member_id uuid NOT NULL,
  request_id uuid NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  passed boolean NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (exam_id, member_id, request_id)
);

CREATE INDEX membership_headless_exam_attempts_member
  ON membership_headless_lms_exam_attempts (member_id, exam_id, submitted_at DESC, id DESC);

ALTER TABLE membership_headless_lms_exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_headless_lms_exam_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_headless_lms_exams, membership_headless_lms_exam_attempts FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_headless_lms_exams, membership_headless_lms_exam_attempts FROM %I', client_role);
  END LOOP;
END
$permissions$;
