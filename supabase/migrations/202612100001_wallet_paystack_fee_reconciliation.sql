ALTER TABLE public.wallet_transaction
  ADD COLUMN IF NOT EXISTS paystack_fees numeric(12, 2),
  ADD COLUMN IF NOT EXISTS amount_charged numeric(12, 2),
  ADD COLUMN IF NOT EXISTS amount_requested numeric(12, 2);

-- Existing wallet funding amounts are the requested wallet credit.
UPDATE public.wallet_transaction
SET amount_requested = amount
WHERE type = 'WALLET_FUNDING' AND amount_requested IS NULL;
