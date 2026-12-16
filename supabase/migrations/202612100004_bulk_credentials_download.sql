ALTER TABLE public.school_registration_batches
  ADD COLUMN IF NOT EXISTS credentials_downloaded_at timestamptz;
