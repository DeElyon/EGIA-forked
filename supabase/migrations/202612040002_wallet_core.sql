CREATE TABLE IF NOT EXISTS public.wallet_account (
  id text PRIMARY KEY,
  account_type text NOT NULL CHECK (account_type IN ('USER', 'SCHOOL')),
  user_id text REFERENCES public."user"(id) ON DELETE CASCADE,
  school_id text NOT NULL REFERENCES public.school(id) ON DELETE CASCADE,
  balance numeric(12, 2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  held_balance numeric(12, 2) NOT NULL DEFAULT 0 CHECK (held_balance >= 0),
  currency text NOT NULL DEFAULT 'NGN',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((account_type = 'USER' AND user_id IS NOT NULL) OR (account_type = 'SCHOOL' AND user_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS wallet_account_user_unique
  ON public.wallet_account (user_id) WHERE account_type = 'USER';
CREATE UNIQUE INDEX IF NOT EXISTS wallet_account_school_unique
  ON public.wallet_account (school_id) WHERE account_type = 'SCHOOL';

CREATE TABLE IF NOT EXISTS public.wallet_security (
  user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
  pin_hash text,
  pin_attempts integer NOT NULL DEFAULT 0 CHECK (pin_attempts >= 0),
  pin_locked_until timestamptz,
  is_wallet_locked boolean NOT NULL DEFAULT false,
  email_alerts boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_bank_account (
  user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
  bank_code text NOT NULL,
  bank_name text NOT NULL,
  encrypted_account_number text NOT NULL,
  account_number_last4 text NOT NULL,
  account_name text NOT NULL,
  recipient_code text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_transaction (
  id text PRIMARY KEY,
  reference text NOT NULL UNIQUE,
  wallet_id text NOT NULL REFERENCES public.wallet_account(id) ON DELETE CASCADE,
  school_id text NOT NULL REFERENCES public.school(id) ON DELETE CASCADE,
  user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  type text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED', 'REVERSED')),
  amount numeric(12, 2) NOT NULL CHECK (amount <> 0),
  platform_fee numeric(12, 2) NOT NULL DEFAULT 0,
  payout_amount numeric(12, 2) NOT NULL DEFAULT 0,
  counterparty_user_id text REFERENCES public."user"(id) ON DELETE SET NULL,
  beneficiary_student_id text REFERENCES public.student(id) ON DELETE SET NULL,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_transaction_owner_created_idx
  ON public.wallet_transaction (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wallet_transaction_school_created_idx
  ON public.wallet_transaction (school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wallet_transaction_wallet_created_idx
  ON public.wallet_transaction (wallet_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.wallet_reset_grant (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_lock_token (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.wallet_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_security ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_bank_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transaction ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_reset_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_lock_token ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.wallet_account, public.wallet_security, public.wallet_bank_account,
  public.wallet_transaction, public.wallet_reset_grant, public.wallet_lock_token
  FROM anon, authenticated;
