CREATE TABLE kabumi_bookings (
  kabumi_booking_id bigint PRIMARY KEY CHECK (kabumi_booking_id > 0),
  status text NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  timezone text NOT NULL,
  guest_name text NOT NULL,
  guest_email text NOT NULL,
  guest_phone text NOT NULL,
  guest_note text NOT NULL,
  meeting_type_id bigint NOT NULL,
  meeting_type text NOT NULL,
  hosts jsonb NOT NULL,
  meet_url text,
  marketing_consent boolean NOT NULL DEFAULT false,
  is_intro boolean NOT NULL DEFAULT false,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  crm_id uuid REFERENCES public_visitors(id) ON DELETE SET NULL,
  source_sent_at timestamptz NOT NULL,
  source_event_id text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX kabumi_bookings_intro_email_idx
  ON kabumi_bookings (guest_email, source_sent_at DESC, kabumi_booking_id DESC)
  WHERE is_intro;

CREATE TABLE kabumi_webhook_deliveries (
  delivery_id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE kabumi_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE kabumi_webhook_deliveries ENABLE ROW LEVEL SECURITY;
