-- Allow Super Admin personal wallets (school_id nullable for platform-level accounts)
ALTER TABLE public.wallet_account
  ALTER COLUMN school_id DROP NOT NULL;

ALTER TABLE public.wallet_transaction
  ALTER COLUMN school_id DROP NOT NULL;

-- Super Admin personal wallet: USER account type with user_id set, school_id can be null
-- Existing CHECK already allows (USER AND user_id IS NOT NULL) — school_id is now nullable for platform wallets

CREATE INDEX IF NOT EXISTS wallet_account_super_admin_idx
  ON public.wallet_account (user_id) WHERE account_type = 'USER' AND school_id IS NULL;

-- RLS: Super Admin can read/write their own platform wallet
-- PostgreSQL does not support CREATE POLICY IF NOT EXISTS, so we guard with pg_policies.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'wallet_account'
      AND policyname = 'wallet_account_super_admin_own'
  ) THEN
    CREATE POLICY wallet_account_super_admin_own
      ON public.wallet_account
      FOR ALL
      TO authenticated
      USING (account_type = 'USER' AND user_id = auth.uid()::text)
      WITH CHECK (account_type = 'USER' AND user_id = auth.uid()::text);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'wallet_transaction'
      AND policyname = 'wallet_transaction_super_admin_own'
  ) THEN
    CREATE POLICY wallet_transaction_super_admin_own
      ON public.wallet_transaction
      FOR ALL
      TO authenticated
      USING (user_id = auth.uid()::text)
      WITH CHECK (user_id = auth.uid()::text);
  END IF;
END $$;

-- Realtime: publish wallet tables so super-admin dashboard reflects live balances & ledger.
DO $$
DECLARE
  realtime_table text;
BEGIN
  foreach realtime_table in array array['wallet_account', 'wallet_transaction'] loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = realtime_table
    ) then
      begin
        execute format('alter publication supabase_realtime add table public.%I', realtime_table);
      exception when duplicate_object then
        null;
      end;
    end if;
  end loop;
END $$;
