-- Üyelik başladıktan sonra parça parça doldurulan şirket formları.
CREATE TABLE member_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text NOT NULL DEFAULT '',
  questions jsonb NOT NULL CHECK (jsonb_typeof(questions) = 'array'),
  open_after_days integer NOT NULL DEFAULT 0 CHECK (open_after_days BETWEEN 0 AND 730),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE member_form_responses (
  form_id uuid NOT NULL REFERENCES member_forms(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (form_id, user_id)
);

CREATE INDEX member_form_responses_user_idx ON member_form_responses (user_id);

ALTER TABLE member_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_form_responses ENABLE ROW LEVEL SECURITY;
