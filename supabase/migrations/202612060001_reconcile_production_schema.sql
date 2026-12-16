BEGIN;

ALTER TABLE public.school
  ADD COLUMN IF NOT EXISTS registration_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS registration_due_date timestamptz,
  ADD COLUMN IF NOT EXISTS salary_payment_date text;

ALTER TABLE public.school_admin_roles
  ADD COLUMN IF NOT EXISTS approved_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

ALTER TABLE public.notification_history
  ADD COLUMN IF NOT EXISTS event_key text,
  ADD COLUMN IF NOT EXISTS school_id text,
  ADD COLUMN IF NOT EXISTS user_id text;

CREATE UNIQUE INDEX IF NOT EXISTS notification_history_user_event_key_unique
  ON public.notification_history (user_id, event_key)
  WHERE event_key IS NOT NULL;

COMMIT;