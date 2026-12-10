CREATE TABLE membership_intro_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES membership_intro_tasks(offer_id),
  meeting_id uuid UNIQUE REFERENCES one_to_ones(id) ON DELETE SET NULL,
  scheduled_by uuid REFERENCES users(id) ON DELETE SET NULL,
  phone_confirmed_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  CHECK (completed_at IS NOT NULL OR completed_by IS NULL)
);

CREATE INDEX membership_intro_followups_offer_idx ON membership_intro_followups(offer_id);
ALTER TABLE membership_intro_followups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_intro_followups FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_intro_followups FROM %I', client_role);
  END LOOP;
END
$permissions$;
