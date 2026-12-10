ALTER TABLE membership_intro_tasks
  ADD COLUMN meeting_id uuid UNIQUE REFERENCES one_to_ones(id) ON DELETE SET NULL,
  ADD COLUMN scheduled_by uuid REFERENCES users(id) ON DELETE SET NULL;
