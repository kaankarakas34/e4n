ALTER TABLE membership_offers
  ADD COLUMN issued_at timestamptz,
  ADD COLUMN activation_blocked_at timestamptz;

ALTER TABLE membership_offers ALTER COLUMN issued_at SET DEFAULT now();

CREATE INDEX tickets_open_user_idx ON tickets(user_id) WHERE status = 'OPEN';
