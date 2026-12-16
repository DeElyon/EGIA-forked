-- Wallet realtime is limited to the signed-in owner's personal wallet and
-- an active school administrator's school wallet.
ALTER TABLE public.wallet_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transaction ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.wallet_account, public.wallet_transaction FROM anon;
GRANT SELECT ON public.wallet_account, public.wallet_transaction TO authenticated;

DROP POLICY IF EXISTS wallet_account_owner_select ON public.wallet_account;
CREATE POLICY wallet_account_owner_select ON public.wallet_account
  FOR SELECT TO authenticated
  USING (
    (account_type = 'USER' AND user_id = auth.uid()::text)
    OR (
      account_type = 'SCHOOL'
      AND EXISTS (
        SELECT 1 FROM public.school_admin_roles AS school_role
        WHERE school_role.userid = auth.uid()::text
          AND school_role.schoolid = wallet_account.school_id
          AND school_role.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS wallet_transaction_owner_select ON public.wallet_transaction;
CREATE POLICY wallet_transaction_owner_select ON public.wallet_transaction
  FOR SELECT TO authenticated
  USING (
    (
      EXISTS (
      SELECT 1 FROM public.wallet_account AS account
      WHERE account.id = wallet_transaction.wallet_id
        AND (
          (account.account_type = 'USER' AND account.user_id = auth.uid()::text)
          OR (
            account.account_type = 'SCHOOL'
            AND EXISTS (
              SELECT 1 FROM public.school_admin_roles AS school_role
              WHERE school_role.userid = auth.uid()::text
                AND school_role.schoolid = account.school_id
                AND school_role.is_active = true
            )
          )
        )
      )
    )
    OR (
      type = 'SCHOLARSHIP_GRANT'
      AND EXISTS (
        SELECT 1 FROM public.student AS learner
        WHERE learner.userid = auth.uid()::text
          AND learner.id = wallet_transaction.beneficiary_student_id
      )
    )
  );

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.wallet_account;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.wallet_transaction;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
