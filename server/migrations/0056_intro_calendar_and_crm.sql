CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE public_visitors
  ADD COLUMN IF NOT EXISTS booking_token text UNIQUE,
  ADD COLUMN IF NOT EXISTS meta_lead_id text UNIQUE,
  ADD COLUMN IF NOT EXISTS area_override text CHECK (area_override IN ('IN','OUT')),
  ADD COLUMN IF NOT EXISTS whatsapp_state text
    CHECK (whatsapp_state IN ('SENDING','SENT','DELIVERED','READ','FAILED','UNKNOWN','NO_PHONE')),
  ADD COLUMN IF NOT EXISTS whatsapp_attempted_at timestamptz,
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS handled_at timestamptz,
  ADD COLUMN IF NOT EXISTS nudged_at timestamptz,
  ADD COLUMN IF NOT EXISTS legacy boolean NOT NULL DEFAULT true;
-- Yeni CRM'den önceki bütün kayıtlar eski lead sayılır; bundan sonra eklenenler yenidir.
ALTER TABLE public_visitors ALTER COLUMN legacy SET DEFAULT false;

ALTER TABLE web_job_runs DROP CONSTRAINT web_job_runs_job_check;
ALTER TABLE web_job_runs ADD CONSTRAINT web_job_runs_job_check
  CHECK (job IN ('event-completion','subscription-reminders','champion-calculation','crm-reminders'));

CREATE TABLE intro_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  meet_url text NOT NULL,
  closed_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT intro_slots_host_time EXCLUDE USING gist
    (host_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (closed_at IS NULL)
);
CREATE INDEX intro_slots_open_idx ON intro_slots (starts_at) WHERE closed_at IS NULL;

CREATE TABLE intro_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id uuid NOT NULL REFERENCES intro_slots(id) ON DELETE CASCADE,
  visitor_id uuid NOT NULL REFERENCES public_visitors(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'confirmed' CHECK (state IN ('confirmed','cancelled','completed','no_show')),
  email_state text NOT NULL DEFAULT 'PENDING' CHECK (email_state IN ('PENDING','SENT','FAILED','NO_EMAIL')),
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX intro_bookings_one_per_slot ON intro_bookings (slot_id) WHERE state <> 'cancelled';
CREATE UNIQUE INDEX intro_bookings_one_open_per_visitor ON intro_bookings (visitor_id) WHERE state = 'confirmed';
CREATE INDEX intro_bookings_visitor_idx ON intro_bookings (visitor_id, created_at DESC);

CREATE TABLE crm_events (
  id bigserial PRIMARY KEY,
  visitor_id uuid NOT NULL REFERENCES public_visitors(id) ON DELETE CASCADE,
  kind text NOT NULL,
  detail text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_events_visitor_idx ON crm_events (visitor_id, id DESC);

CREATE TABLE crm_messages (
  id bigserial PRIMARY KEY,
  visitor_id uuid NOT NULL REFERENCES public_visitors(id) ON DELETE CASCADE,
  wamid text UNIQUE,
  request_id uuid UNIQUE,
  direction text NOT NULL CHECK (direction IN ('IN','OUT')),
  kind text NOT NULL CHECK (kind IN ('REPLY','WELCOME','NUDGE','MEETING','TEXT')),
  body text NOT NULL DEFAULT '',
  state text NOT NULL CHECK (state IN ('RECEIVED','SENDING','SENT','DELIVERED','READ','FAILED','UNKNOWN')),
  error text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_messages_visitor_idx ON crm_messages (visitor_id, id DESC);

CREATE TABLE meta_lead_events (
  leadgen_id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  visitor_id uuid REFERENCES public_visitors(id) ON DELETE SET NULL,
  last_error text
);

ALTER TABLE intro_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE intro_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_lead_events ENABLE ROW LEVEL SECURITY;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON intro_slots,intro_bookings,crm_events,crm_messages,meta_lead_events FROM %I', client_role);
  END LOOP;
END
$permissions$;
