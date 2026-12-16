-- VTU bills must be funded by the signed-in user's wallet or Paystack.
-- Keep existing transaction rows intact while changing future defaults.
ALTER TABLE public.platform_bill_purchase
  ALTER COLUMN payment_method SET DEFAULT 'WALLET';

-- Super Admins use their own platform wallet; never expose the aggregate wallet
-- directory or transaction ledger from the personal wallet endpoint.
