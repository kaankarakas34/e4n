CREATE TABLE membership_intro_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  requested_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX membership_intro_requests_queue_idx
  ON membership_intro_requests(requested_at, id) WHERE user_id IS NOT NULL;

ALTER TABLE membership_intro_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_intro_requests FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_intro_requests FROM %I', client_role);
  END LOOP;
END
$permissions$;
