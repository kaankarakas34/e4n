ALTER TABLE payment_transactions ADD COLUMN membership_review_at timestamptz;

ALTER TABLE payment_transactions ADD CONSTRAINT payment_legacy_membership_review_check
  CHECK (membership_review_at IS NULL OR (
    action_type IS NOT DISTINCT FROM 'membership'
    AND membership_offer_id IS NULL
    AND status IS NOT NULL AND status IN ('SUCCESS','PAID')
  ));
