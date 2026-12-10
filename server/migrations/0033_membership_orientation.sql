CREATE TABLE membership_orientation_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE CHECK (btrim(version)<>''),
  rules_text text NOT NULL CHECK (btrim(rules_text)<>''),
  minimum_birebirs integer NOT NULL CHECK (minimum_birebirs BETWEEN 1 AND 100),
  videos jsonb NOT NULL CHECK (jsonb_typeof(videos)='array' AND jsonb_array_length(videos) BETWEEN 1 AND 100),
  published_by uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE membership_orientation_records (
  offer_id uuid PRIMARY KEY REFERENCES membership_offers(id),
  program_id uuid NOT NULL REFERENCES membership_orientation_programs(id),
  rules_accepted_at timestamptz
);

CREATE TABLE membership_orientation_video_completions (
  offer_id uuid NOT NULL REFERENCES membership_orientation_records(offer_id),
  video_id uuid NOT NULL,
  declared_watched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id, video_id)
);

ALTER TABLE membership_orientation_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_orientation_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_orientation_video_completions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON membership_orientation_programs, membership_orientation_records, membership_orientation_video_completions FROM PUBLIC;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON membership_orientation_programs, membership_orientation_records, membership_orientation_video_completions FROM %I', client_role);
  END LOOP;
END
$permissions$;
