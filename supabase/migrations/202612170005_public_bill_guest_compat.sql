ALTER TABLE public.platform_bill_purchase
  ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.platform_bill_purchase
  ADD COLUMN IF NOT EXISTS payer_email text;

ALTER TABLE public.platform_bill_purchase
  DROP CONSTRAINT IF EXISTS platform_bill_purchase_guest_email_check;

ALTER TABLE public.platform_bill_purchase
  ADD CONSTRAINT platform_bill_purchase_guest_email_check
  CHECK (created_by IS NOT NULL OR payer_email IS NOT NULL);
