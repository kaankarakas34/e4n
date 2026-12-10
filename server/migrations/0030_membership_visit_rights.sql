CREATE TABLE membership_visit_rights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  group_id uuid REFERENCES groups(id) ON DELETE SET NULL,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  booked_visit_id uuid UNIQUE REFERENCES visitors(id) ON DELETE SET NULL,
  booked_date date,
  CHECK (booked_visit_id IS NULL OR booked_date IS NOT NULL)
);

ALTER TABLE membership_visit_rights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_visit_rights FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_visit_rights FROM %I', client_role);
  END LOOP;
END
$permissions$;
