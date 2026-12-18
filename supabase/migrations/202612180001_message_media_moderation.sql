-- Private message media is reviewed before other participants can open it and
-- removed automatically after six days by the authorized cleanup endpoint.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'message-media',
  'message-media',
  false,
  52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.message_media_review (
  id text PRIMARY KEY,
  message_id text NOT NULL REFERENCES public.message(id) ON DELETE CASCADE,
  conversation_id text NOT NULL REFERENCES public.conversation(id) ON DELETE CASCADE,
  school_id text,
  uploader_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL,
  file_size integer NOT NULL CHECK (file_size > 0 AND file_size <= 52428800),
  status text NOT NULL DEFAULT 'PENDING_REVIEW'
    CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED')),
  reviewed_by text REFERENCES public."user"(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS message_media_review_scope_status_idx
  ON public.message_media_review (school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS message_media_review_conversation_idx
  ON public.message_media_review (conversation_id, created_at DESC);

ALTER TABLE public.message_media_review ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.message_media_review FROM anon;
GRANT SELECT ON public.message_media_review TO authenticated;

DROP POLICY IF EXISTS message_media_review_read_scope ON public.message_media_review;
CREATE POLICY message_media_review_read_scope ON public.message_media_review
  FOR SELECT TO authenticated
  USING (
    uploader_id = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.conversation_participant AS participant
      WHERE participant."conversationId" = message_media_review.conversation_id
        AND participant."userId" = auth.uid()::text
    )
    OR EXISTS (
      SELECT 1 FROM public.user_role AS actor_role
      JOIN public."user" AS actor ON actor.id = actor_role.userid
      WHERE actor_role.userid = auth.uid()::text
        AND actor_role.role IN ('ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN')
        AND (
          actor_role.role = 'SUPER_ADMIN'
          OR actor.schoolid = message_media_review.school_id
        )
    )
  );

ALTER TABLE public.disciplinary_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.disciplinary_records FROM anon;
GRANT SELECT ON public.disciplinary_records TO authenticated;

DROP POLICY IF EXISTS disciplinary_records_admin_scope ON public.disciplinary_records;
CREATE POLICY disciplinary_records_admin_scope ON public.disciplinary_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.student AS learner
      JOIN public.user_role AS actor_role ON actor_role.userid = auth.uid()::text
      JOIN public."user" AS actor ON actor.id = actor_role.userid
      WHERE learner.id::text = disciplinary_records.student_id::text
        AND actor_role.role IN ('ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN')
        AND (actor_role.role = 'SUPER_ADMIN' OR actor.schoolid = learner.schoolid)
    )
  );

CREATE OR REPLACE FUNCTION public.is_conversation_participant(target_conversation text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_participant AS participant
    WHERE participant."conversationId" = target_conversation
      AND participant."userId" = auth.uid()::text
  );
$$;

REVOKE ALL ON FUNCTION public.is_conversation_participant(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_conversation_participant(text) TO authenticated;

-- Realtime conversation, roster, and message events are visible only to
-- conversation participants. All writes continue through server actions.
ALTER TABLE public.conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participant ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversation, public.conversation_participant, public.message FROM anon;
GRANT SELECT ON public.conversation, public.conversation_participant, public.message TO authenticated;

DROP POLICY IF EXISTS conversation_participant_read ON public.conversation;
CREATE POLICY conversation_participant_read ON public.conversation
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(id));

DROP POLICY IF EXISTS conversation_roster_participant_read ON public.conversation_participant;
CREATE POLICY conversation_roster_participant_read ON public.conversation_participant
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant("conversationId"));

REVOKE ALL ON public.message FROM anon;
DROP POLICY IF EXISTS message_participant_read ON public.message;
CREATE POLICY message_participant_read ON public.message
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant("conversationId"));

DO $$
DECLARE realtime_table text;
BEGIN
  FOREACH realtime_table IN ARRAY ARRAY[
    'conversation', 'conversation_participant', 'message',
    'message_media_review', 'disciplinary_records'
  ] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', realtime_table);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;
