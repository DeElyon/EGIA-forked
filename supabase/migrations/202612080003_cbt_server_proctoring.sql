ALTER TABLE public.cbt_sessions
  ADD COLUMN IF NOT EXISTS proctor_logs jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS cbt_sessions_student_status_idx
  ON public.cbt_sessions (student_id, status);

