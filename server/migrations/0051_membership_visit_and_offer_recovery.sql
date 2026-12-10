ALTER TABLE visitors DROP CONSTRAINT IF EXISTS visitors_status_check;
ALTER TABLE visitors ADD CONSTRAINT visitors_status_check
  CHECK (status IN ('INVITED','PENDING','ATTENDED','JOINED','CONVERTED','NO_SHOW','REJECTED','CANCELLED'));

ALTER TABLE visitors
  ADD COLUMN membership_visit_right_id uuid REFERENCES membership_visit_rights(id) ON DELETE SET NULL,
  ADD COLUMN membership_visit_closed_at timestamptz,
  ADD COLUMN membership_visit_closed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN membership_visit_close_note text;

UPDATE visitors v SET membership_visit_right_id=r.id
FROM membership_visit_rights r WHERE r.booked_visit_id=v.id;

CREATE INDEX visitors_membership_visit_history_idx ON visitors(membership_visit_right_id, created_at)
  WHERE membership_visit_right_id IS NOT NULL;
CREATE UNIQUE INDEX visitors_one_open_membership_visit ON visitors(membership_visit_right_id)
  WHERE membership_visit_right_id IS NOT NULL AND status IN ('PENDING','INVITED','ATTENDED');

ALTER TABLE membership_offers
  ADD COLUMN renewed_from_offer_id uuid UNIQUE REFERENCES membership_offers(id),
  ADD COLUMN superseded_at timestamptz;

ALTER TABLE membership_offers DROP CONSTRAINT membership_offers_visit_id_key;
CREATE UNIQUE INDEX membership_offers_one_current_visit ON membership_offers(visit_id)
  WHERE superseded_at IS NULL;
CREATE INDEX membership_offers_visit_history_idx ON membership_offers(visit_id, issued_at);
