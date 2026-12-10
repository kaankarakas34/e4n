CREATE TABLE membership_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  group_id uuid REFERENCES groups(id) ON DELETE SET NULL,
  visit_id uuid UNIQUE REFERENCES visitors(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  profession text NOT NULL CHECK (btrim(profession) <> ''),
  prices jsonb NOT NULL CHECK (
    jsonb_typeof(prices) = 'object' AND prices ?& ARRAY['4_MONTHS','8_MONTHS','12_MONTHS']
  ),
  terms_version text NOT NULL CHECK (btrim(terms_version) <> ''),
  terms_text text NOT NULL CHECK (btrim(terms_text) <> ''),
  accepted_terms_version text CHECK (accepted_terms_version = terms_version),
  accepted_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  activation_status text CHECK (activation_status IN ('NEW_MEMBER','BLOCKED')),
  activation_issue text,
  activated_at timestamptz,
  CHECK ((accepted_at IS NULL) = (accepted_terms_version IS NULL)),
  CHECK ((activated_at IS NOT NULL) = (activation_status IS NOT DISTINCT FROM 'NEW_MEMBER'))
);

ALTER TABLE payment_transactions ADD COLUMN membership_offer_id uuid REFERENCES membership_offers(id);
CREATE UNIQUE INDEX payment_one_open_attempt_per_offer
  ON payment_transactions(membership_offer_id)
  WHERE membership_offer_id IS NOT NULL AND status IN ('PENDING','SUCCESS','PAID');
CREATE INDEX membership_offers_group_idx ON membership_offers(group_id);

CREATE TABLE membership_intro_tasks (
  offer_id uuid PRIMARY KEY REFERENCES membership_offers(id),
  assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE membership_visit_checks (
  visit_id uuid PRIMARY KEY REFERENCES visitors(id) ON DELETE CASCADE,
  confirmed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE membership_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_intro_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_visit_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_offers, membership_intro_tasks, membership_visit_checks FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_offers, membership_intro_tasks, membership_visit_checks FROM %I', client_role);
  END LOOP;
END
$permissions$;
