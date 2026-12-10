CREATE TABLE membership_orientation_approvals (
  offer_id uuid PRIMARY KEY REFERENCES membership_orientation_records(offer_id),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='object')
);

ALTER TABLE membership_orientation_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_orientation_approvals FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_orientation_approvals FROM %I', client_role);
  END LOOP;
END
$permissions$;
