CREATE INDEX membership_intro_tasks_training_contributor_idx
  ON membership_intro_tasks(training_contributor_id, completed_at DESC)
  WHERE training_contributor_id IS NOT NULL AND completed_at IS NOT NULL;
