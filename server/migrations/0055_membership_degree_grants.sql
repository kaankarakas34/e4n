-- Admin tarafından elle verilen üyelik dereceleri. Üyenin güncel derecesi son kayıttır.
CREATE TABLE membership_degree_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  degree text NOT NULL CHECK (degree IN ('I','II','III','IV','V')),
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX membership_degree_grants_user_idx ON membership_degree_grants (user_id, created_at DESC, id DESC);

ALTER TABLE membership_degree_grants ENABLE ROW LEVEL SECURITY;
