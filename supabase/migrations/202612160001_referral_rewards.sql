CREATE TABLE IF NOT EXISTS public.referral_code (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  owner_type text NOT NULL CHECK (owner_type IN ('SCHOOL', 'MEMBER')),
  school_id text REFERENCES public.school(id) ON DELETE CASCADE,
  user_id text REFERENCES public."user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (owner_type = 'SCHOOL' AND school_id IS NOT NULL AND user_id IS NULL)
    OR (owner_type = 'MEMBER' AND user_id IS NOT NULL AND school_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS referral_code_school_owner_unique
  ON public.referral_code (school_id) WHERE owner_type = 'SCHOOL';
CREATE UNIQUE INDEX IF NOT EXISTS referral_code_member_owner_unique
  ON public.referral_code (user_id, school_id) WHERE owner_type = 'MEMBER';

CREATE TABLE IF NOT EXISTS public.referral_reward (
  id text PRIMARY KEY,
  referral_code_id text NOT NULL REFERENCES public.referral_code(id) ON DELETE CASCADE,
  reward_type text NOT NULL CHECK (reward_type IN ('SCHOOL_REGISTRATION', 'MEMBER_REGISTRATION')),
  referred_school_id text REFERENCES public.school(id) ON DELETE CASCADE,
  referred_user_id text REFERENCES public."user"(id) ON DELETE CASCADE,
  referred_email text NOT NULL,
  school_id text REFERENCES public.school(id) ON DELETE CASCADE,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (reward_type = 'SCHOOL_REGISTRATION' AND referred_school_id IS NOT NULL AND referred_user_id IS NULL)
    OR (reward_type = 'MEMBER_REGISTRATION' AND referred_user_id IS NOT NULL AND school_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS referral_reward_school_registration_unique
  ON public.referral_reward (referred_school_id) WHERE referred_school_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS referral_reward_member_registration_unique
  ON public.referral_reward (referred_user_id) WHERE referred_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS referral_reward_code_created_idx
  ON public.referral_reward (referral_code_id, created_at DESC);

ALTER TABLE public.referral_code ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_reward ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_code, public.referral_reward FROM anon, authenticated;
GRANT ALL ON public.referral_code, public.referral_reward TO service_role;
