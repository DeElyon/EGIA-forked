ALTER TABLE public.wallet_bank_account
  ALTER COLUMN recipient_code DROP NOT NULL;

COMMENT ON COLUMN public.wallet_bank_account.recipient_code IS
  'Legacy Paystack transfer recipient. Korapay payouts use encrypted account details and bank code.';
