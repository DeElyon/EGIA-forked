ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS customer_phone text;

COMMENT ON COLUMN public.transactions.customer_phone IS
  'Payer phone number supplied to Paystack checkout metadata.';
