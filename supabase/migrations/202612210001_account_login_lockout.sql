CREATE TABLE IF NOT EXISTS public.account_login_lockout (
  account_key text PRIMARY KEY,
  failures_since_lock integer NOT NULL DEFAULT 0 CHECK (failures_since_lock >= 0),
  lock_level integer NOT NULL DEFAULT 0 CHECK (lock_level >= 0),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.account_login_lockout ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_login_lockout FROM anon, authenticated;
