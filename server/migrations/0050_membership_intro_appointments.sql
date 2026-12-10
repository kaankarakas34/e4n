CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE membership_intro_requests
  ADD COLUMN IF NOT EXISTS appointment_group_id uuid REFERENCES groups(id);

CREATE TABLE IF NOT EXISTS membership_intro_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES membership_intro_requests(id),
  host_id uuid NOT NULL REFERENCES users(id),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'HELD'
    CHECK (state IN ('HELD','SCHEDULED','CANCELLED','COMPLETED','NO_SHOW')),
  provider_event_id text UNIQUE,
  meet_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (isfinite(starts_at) AND isfinite(ends_at) AND ends_at > starts_at),
  CHECK (state <> 'SCHEDULED' OR provider_event_id IS NOT NULL),
  CHECK (meet_url IS NULL OR provider_event_id IS NOT NULL),
  CONSTRAINT membership_intro_host_time_exclusion EXCLUDE USING gist
    (host_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (state IN ('HELD','SCHEDULED'))
);

ALTER TABLE membership_intro_appointments
  ADD COLUMN IF NOT EXISTS email_delivery text NOT NULL DEFAULT 'PENDING'
    CHECK (email_delivery IN ('PENDING','SENDING','RETRY','SENT','UNKNOWN')),
  ADD COLUMN IF NOT EXISTS email_attempted_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancellation_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS cancellation_email_delivery text NOT NULL DEFAULT 'PENDING'
    CHECK (cancellation_email_delivery IN ('PENDING','SENDING','RETRY','SENT','UNKNOWN')),
  ADD COLUMN IF NOT EXISTS cancellation_email_attempted_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancellation_email_sent_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS membership_intro_one_open_per_request
  ON membership_intro_appointments(request_id) WHERE state IN ('HELD','SCHEDULED');

ALTER TABLE membership_intro_appointments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_intro_appointments FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_intro_appointments FROM %I', client_role);
  END LOOP;
END
$permissions$;
