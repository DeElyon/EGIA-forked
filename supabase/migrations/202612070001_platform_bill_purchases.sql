CREATE TABLE IF NOT EXISTS public.platform_bill_purchase (
  id text PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  created_by text NOT NULL REFERENCES public."user"(id),
  school_id text REFERENCES public.school(id),
  service text NOT NULL,
  status text NOT NULL DEFAULT 'PROCESSING',
  payment_method text NOT NULL DEFAULT 'PROVIDER_BALANCE',
  payment_reference text UNIQUE,
  encrypted_provider_payload text,
  encrypted_provider_result text,
  amount numeric(12, 2),
  provider_reference text,
  recipient_masked text,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_bill_purchase ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_bill_purchase FROM anon, authenticated;
GRANT ALL ON public.platform_bill_purchase TO service_role;

CREATE INDEX IF NOT EXISTS platform_bill_purchase_created_at_idx
  ON public.platform_bill_purchase (created_at DESC);

CREATE INDEX IF NOT EXISTS platform_bill_purchase_owner_created_idx
  ON public.platform_bill_purchase (created_by, created_at DESC);

ALTER TABLE public.platform_bill_purchase ENABLE ROW LEVEL SECURITY;
