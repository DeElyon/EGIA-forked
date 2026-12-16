ALTER TABLE public.otp_records
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'GENERAL';

ALTER TABLE public.otp_records
  DROP CONSTRAINT IF EXISTS otp_records_email_key;

CREATE UNIQUE INDEX IF NOT EXISTS otp_records_email_purpose_unique
  ON public.otp_records (email, purpose);

CREATE TABLE IF NOT EXISTS public.password_reset_grants (
  id text PRIMARY KEY,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.otp_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.otp_records FROM anon, authenticated;
REVOKE ALL ON public.password_reset_grants FROM anon, authenticated;
