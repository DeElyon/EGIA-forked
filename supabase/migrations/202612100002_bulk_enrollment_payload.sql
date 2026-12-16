ALTER TABLE public.school_registration_batches
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.school_registration_batches.payload IS
  'Validated student account provisioning data retained until successful Paystack verification.';
