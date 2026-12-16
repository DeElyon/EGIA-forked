ALTER TABLE public.adult_education_classes
  ADD COLUMN IF NOT EXISTS school_id text REFERENCES public.school (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS stream_status text NOT NULL DEFAULT 'SCHEDULED';

CREATE INDEX IF NOT EXISTS adult_education_classes_school_status_scheduled_idx
  ON public.adult_education_classes (school_id, stream_status, scheduled_at DESC);

CREATE TABLE IF NOT EXISTS public.live_session_messages (
  id text PRIMARY KEY,
  live_session_id text NOT NULL REFERENCES public.adult_education_classes (id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.user (id) ON DELETE CASCADE,
  user_name text NOT NULL,
  user_role text NOT NULL,
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_session_messages_session_created_idx
  ON public.live_session_messages (live_session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS live_session_messages_user_id_idx
  ON public.live_session_messages (user_id);
ALTER TABLE public.live_session_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS live_session_messages_school_read ON public.live_session_messages;
CREATE POLICY live_session_messages_school_read ON public.live_session_messages
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.adult_education_classes AS c
      INNER JOIN public.user AS u ON u.id = auth.uid()::text
      INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE c.id = live_session_id AND c.school_id = u.schoolid AND (
        ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
        OR (ur.role = 'TEACHER' AND EXISTS (
          SELECT 1 FROM public.teacher AS t WHERE t.userid = u.id AND t.schoolid = c.school_id
            AND (c.teacher_id = t.id OR EXISTS (
              SELECT 1 FROM public.system_settings AS ss
              WHERE ss.key = 'adult_education_teacher_id_' || c.school_id AND ss.value = t.id
            ))
        ))
        OR (ur.role = 'PARENT' AND c.type = 'LIVE' AND EXISTS (
          SELECT 1 FROM public.parent AS p INNER JOIN public.adult_education_enrollments AS e ON e.parent_id = p.id
          WHERE p.userid = u.id AND p.schoolid = c.school_id AND e.school_id = c.school_id
            AND e.status = 'ACTIVE' AND e.registration_paid = true AND e.weekly_paid_until > now()
        ))
        OR (ur.role IN ('STUDENT', 'PUPIL') AND c.type = 'WEEKEND_LIVE' AND EXISTS (
          SELECT 1 FROM public.student AS s WHERE s.userid = u.id AND s.schoolid = c.school_id
            AND s.isactive = true AND s.registration_paid = true AND s.registrationstatus = 'ACTIVE'
            AND COALESCE(s.registration_due_date, s.createdat + interval '120 days') > now()
        ))
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.user_role AS ur WHERE ur.userid = auth.uid()::text AND ur.role = 'SUPER_ADMIN'
    )
  );
DROP POLICY IF EXISTS live_session_messages_author_insert ON public.live_session_messages;
CREATE POLICY live_session_messages_author_insert ON public.live_session_messages
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()::text AND EXISTS (
      SELECT 1 FROM public.adult_education_classes AS c
      INNER JOIN public.user AS u ON u.id = auth.uid()::text
      INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE c.id = live_session_id AND c.school_id = u.schoolid AND c.stream_status = 'LIVE'
        AND (
          ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
          OR (ur.role = 'TEACHER' AND EXISTS (
            SELECT 1 FROM public.teacher AS t WHERE t.userid = u.id AND t.schoolid = c.school_id
              AND (c.teacher_id = t.id OR EXISTS (
                SELECT 1 FROM public.system_settings AS ss
                WHERE ss.key = 'adult_education_teacher_id_' || c.school_id AND ss.value = t.id
              ))
          ))
          OR (ur.role = 'PARENT' AND c.type = 'LIVE' AND EXISTS (
            SELECT 1 FROM public.parent AS p INNER JOIN public.adult_education_enrollments AS e ON e.parent_id = p.id
            WHERE p.userid = u.id AND p.schoolid = c.school_id AND e.school_id = c.school_id
              AND e.status = 'ACTIVE' AND e.registration_paid = true AND e.weekly_paid_until > now()
          ))
          OR (ur.role IN ('STUDENT', 'PUPIL') AND c.type = 'WEEKEND_LIVE' AND EXISTS (
            SELECT 1 FROM public.student AS s WHERE s.userid = u.id AND s.schoolid = c.school_id
              AND s.isactive = true AND s.registration_paid = true AND s.registrationstatus = 'ACTIVE'
              AND COALESCE(s.registration_due_date, s.createdat + interval '120 days') > now()
          ))
        )
    )
  );

ALTER TABLE public.adult_education_classes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS adult_education_classes_read_scope ON public.adult_education_classes;
CREATE POLICY adult_education_classes_read_scope ON public.adult_education_classes
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.user_role AS ur WHERE ur.userid = auth.uid()::text AND ur.role = 'SUPER_ADMIN')
    OR (
      EXISTS (
        SELECT 1 FROM public.school AS active_school WHERE active_school.id = school_id
          AND active_school.paymentstatus = 'PAID'
          AND COALESCE(active_school.registration_due_date, COALESCE(active_school.registration_paid_at, active_school.createdat) + interval '60 days') > now()
      )
      AND (
      EXISTS (
      SELECT 1 FROM public.user AS u INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE u.id = auth.uid()::text AND u.schoolid = school_id AND ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
      )
    OR EXISTS (
      SELECT 1 FROM public.teacher AS t INNER JOIN public.user_role AS ur ON ur.userid = t.userid
      WHERE t.userid = auth.uid()::text AND t.schoolid = school_id AND ur.role = 'TEACHER'
        AND (teacher_id = t.id OR EXISTS (
          SELECT 1 FROM public.system_settings AS ss
          WHERE ss.key = 'adult_education_teacher_id_' || school_id AND ss.value = t.id
        ))
    )
    OR EXISTS (
      SELECT 1 FROM public.parent AS p
      INNER JOIN public.user_role AS ur ON ur.userid = p.userid
      INNER JOIN public.adult_education_enrollments AS e ON e.parent_id = p.id
      WHERE p.userid = auth.uid()::text AND p.schoolid = school_id AND ur.role = 'PARENT'
        AND type = 'LIVE' AND e.school_id = school_id AND e.status = 'ACTIVE'
        AND e.registration_paid = true AND e.weekly_paid_until > now()
    )
    OR EXISTS (
      SELECT 1 FROM public.student AS s
      INNER JOIN public.user_role AS ur ON ur.userid = s.userid
      WHERE s.userid = auth.uid()::text AND s.schoolid = school_id AND ur.role IN ('STUDENT', 'PUPIL')
        AND type = 'WEEKEND_LIVE' AND s.isactive = true AND s.registration_paid = true
        AND s.registrationstatus = 'ACTIVE'
        AND COALESCE(s.registration_due_date, s.createdat + interval '120 days') > now()
    )
      )
    )
  );
DROP POLICY IF EXISTS adult_education_classes_write_scope ON public.adult_education_classes;
CREATE POLICY adult_education_classes_write_scope ON public.adult_education_classes
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.user_role AS ur WHERE ur.userid = auth.uid()::text AND ur.role = 'SUPER_ADMIN')
    OR EXISTS (
      SELECT 1 FROM public.user AS u INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE u.id = auth.uid()::text AND u.schoolid = school_id AND ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
    )
    OR EXISTS (
      SELECT 1 FROM public.teacher AS t INNER JOIN public.user_role AS ur ON ur.userid = t.userid
      WHERE t.userid = auth.uid()::text AND t.schoolid = school_id AND ur.role = 'TEACHER'
        AND (teacher_id = t.id OR EXISTS (
          SELECT 1 FROM public.system_settings AS ss
          WHERE ss.key = 'adult_education_teacher_id_' || school_id AND ss.value = t.id
        ))
    )
  );
DROP POLICY IF EXISTS adult_education_classes_update_scope ON public.adult_education_classes;
CREATE POLICY adult_education_classes_update_scope ON public.adult_education_classes
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.user_role AS ur WHERE ur.userid = auth.uid()::text AND ur.role = 'SUPER_ADMIN')
    OR EXISTS (
      SELECT 1 FROM public.user AS u INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE u.id = auth.uid()::text AND u.schoolid = school_id AND ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
    )
    OR EXISTS (
      SELECT 1 FROM public.teacher AS t INNER JOIN public.user_role AS ur ON ur.userid = t.userid
      WHERE t.userid = auth.uid()::text AND t.schoolid = school_id AND ur.role = 'TEACHER'
        AND (teacher_id = t.id OR EXISTS (
          SELECT 1 FROM public.system_settings AS ss
          WHERE ss.key = 'adult_education_teacher_id_' || school_id AND ss.value = t.id
        ))
    )
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.user_role AS ur WHERE ur.userid = auth.uid()::text AND ur.role = 'SUPER_ADMIN')
    OR EXISTS (
      SELECT 1 FROM public.user AS u INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE u.id = auth.uid()::text AND u.schoolid = school_id AND ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
    )
    OR EXISTS (
      SELECT 1 FROM public.teacher AS t INNER JOIN public.user_role AS ur ON ur.userid = t.userid
      WHERE t.userid = auth.uid()::text AND t.schoolid = school_id AND ur.role = 'TEACHER'
        AND (teacher_id = t.id OR EXISTS (
          SELECT 1 FROM public.system_settings AS ss
          WHERE ss.key = 'adult_education_teacher_id_' || school_id AND ss.value = t.id
        ))
    )
  );

CREATE TABLE IF NOT EXISTS public.school_deletion_requests (
  id text PRIMARY KEY,
  school_id text,
  school_name text NOT NULL,
  requested_by text NOT NULL,
  requester_email text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 10 AND 2000),
  previous_payment_status text NOT NULL DEFAULT 'PAID',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'FAILED', 'COMPLETED', 'REJECTED')),
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS school_deletion_requests_one_active_per_school_idx
  ON public.school_deletion_requests (school_id) WHERE status IN ('PENDING', 'PROCESSING', 'FAILED');
CREATE INDEX IF NOT EXISTS school_deletion_requests_status_created_idx
  ON public.school_deletion_requests (status, created_at DESC);

ALTER TABLE public.school_deletion_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS school_deletion_requests_read_scope ON public.school_deletion_requests;
CREATE POLICY school_deletion_requests_read_scope ON public.school_deletion_requests
  FOR SELECT TO authenticated
  USING (
    requested_by = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.user_role AS ur WHERE ur.userid = auth.uid()::text
        AND ur.role = 'SUPER_ADMIN'
    )
    OR EXISTS (
      SELECT 1 FROM public.user AS u
      INNER JOIN public.user_role AS ur ON ur.userid = u.id
      WHERE u.id = auth.uid()::text AND u.schoolid = school_id
        AND ur.role IN ('ADMIN', 'SCHOOL_ADMIN')
    )
  );

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'adult_education_classes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.adult_education_classes;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_session_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_session_messages;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'school_deletion_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.school_deletion_requests;
  END IF;
END $$;
