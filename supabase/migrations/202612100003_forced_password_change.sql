ALTER TABLE public."user"
  ADD COLUMN IF NOT EXISTS first_login_at timestamptz;
