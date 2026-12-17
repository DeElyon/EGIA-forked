ALTER TABLE public.student
  ADD COLUMN IF NOT EXISTS phonenumber text;

COMMENT ON COLUMN public.student.phonenumber IS
  'Student phone number supplied at registration and used for payment customer details.';
