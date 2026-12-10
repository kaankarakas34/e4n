ALTER TABLE membership_intro_tasks
  ADD COLUMN completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN training_contributor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD CONSTRAINT membership_intro_completion_credit_check
    CHECK (completed_at IS NOT NULL OR (completed_by IS NULL AND training_contributor_id IS NULL));
