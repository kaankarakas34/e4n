-- Tanışma görüşmesini yapan kişiler. E4N hesabı olması gerekmez; takvimini maildeki bağlantıdan bağlar.
CREATE TABLE intro_hosts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  meet_url text NOT NULL,
  invite_hash text UNIQUE,
  invite_expires_at timestamptz,
  invite_state text NOT NULL DEFAULT 'PENDING' CHECK (invite_state IN ('PENDING','SENT','FAILED')),
  provider text CHECK (provider IN ('google','outlook','link')),
  calendar_secret text,
  connected_at timestamptz,
  broken_at timestamptz,
  busy tstzmultirange NOT NULL DEFAULT '{}',
  busy_at timestamptz,
  checked_at timestamptz,
  removed_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((connected_at IS NULL) = (calendar_secret IS NULL) AND (connected_at IS NULL) = (provider IS NULL))
);
CREATE UNIQUE INDEX intro_hosts_email ON intro_hosts (lower(email)) WHERE removed_at IS NULL;

INSERT INTO intro_hosts(id,name,email,phone,meet_url)
  SELECT u.id,coalesce(u.name,u.email),u.email,coalesce(u.phone,''),
    (SELECT s.meet_url FROM intro_slots s WHERE s.host_id=u.id ORDER BY s.created_at DESC LIMIT 1)
  FROM users u WHERE EXISTS(SELECT 1 FROM intro_slots s WHERE s.host_id=u.id);
ALTER TABLE intro_slots DROP CONSTRAINT intro_slots_host_id_fkey;
ALTER TABLE intro_slots ADD CONSTRAINT intro_slots_host_id_fkey FOREIGN KEY (host_id) REFERENCES intro_hosts(id);

ALTER TABLE intro_bookings ADD COLUMN host_reminded_at timestamptz;
ALTER TABLE crm_messages DROP CONSTRAINT crm_messages_kind_check;
ALTER TABLE crm_messages ADD CONSTRAINT crm_messages_kind_check
  CHECK (kind IN ('REPLY','WELCOME','NUDGE','MEETING','TEXT','BOOKED','HOST'));

ALTER TABLE intro_hosts ENABLE ROW LEVEL SECURITY;
DO $permissions$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON intro_hosts FROM %I', client_role);
  END LOOP;
END
$permissions$;
