CREATE OR REPLACE FUNCTION public.can_access_live_stream_topic(target_topic text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, realtime, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.adult_education_classes AS live_class
    WHERE target_topic = 'live-stream:' || live_class.id
      AND live_class.stream_status = 'LIVE'
      AND (
        EXISTS (
          SELECT 1 FROM public.user_role AS platform_role
          WHERE platform_role.userid = auth.uid()::text
            AND platform_role.role = 'SUPER_ADMIN'
        )
        OR (
        EXISTS (
          SELECT 1 FROM public.school AS active_school
          WHERE active_school.id = live_class.school_id
            AND active_school.paymentstatus = 'PAID'
            AND COALESCE(active_school.registration_due_date, COALESCE(active_school.registration_paid_at, active_school.createdat) + interval '60 days') > now()
        )
        AND (
        EXISTS (
          SELECT 1 FROM public.teacher AS appointed_teacher
          WHERE appointed_teacher.userid = auth.uid()::text
            AND appointed_teacher.schoolid = live_class.school_id
            AND (
              appointed_teacher.id = live_class.teacher_id
              OR EXISTS (
                SELECT 1 FROM public.system_settings AS setting
                WHERE setting.key = 'adult_education_teacher_id_' || live_class.school_id
                  AND setting.value = appointed_teacher.id
              )
            )
        )
        OR EXISTS (
          SELECT 1
          FROM public."user" AS actor
          JOIN public.user_role AS actor_role ON actor_role.userid = actor.id
          WHERE actor.id = auth.uid()::text
            AND actor.schoolid = live_class.school_id
            AND actor_role.role IN ('ADMIN', 'SCHOOL_ADMIN')
        )
        OR EXISTS (
          SELECT 1 FROM public.school_admin_roles AS admin_role
          WHERE admin_role.userid = auth.uid()::text
            AND admin_role.schoolid = live_class.school_id
            AND admin_role.is_active = true
        )
        OR (
          live_class.type = 'WEEKEND_LIVE'
          AND EXISTS (
            SELECT 1 FROM public.student AS learner
            WHERE learner.userid = auth.uid()::text
              AND learner.schoolid = live_class.school_id
              AND learner.isactive = true
              AND learner.registration_paid = true
              AND learner.registrationstatus = 'ACTIVE'
              AND COALESCE(learner.registration_due_date, learner.createdat + interval '120 days') > now()
          )
        )
        OR (
          live_class.type = 'LIVE'
          AND EXISTS (
            SELECT 1
            FROM public.parent AS guardian
            JOIN public.adult_education_enrollments AS enrollment
              ON enrollment.parent_id = guardian.id
            WHERE guardian.userid = auth.uid()::text
              AND guardian.schoolid = live_class.school_id
              AND enrollment.school_id = live_class.school_id
              AND enrollment.status = 'ACTIVE'
              AND enrollment.registration_paid = true
              AND enrollment.weekly_paid_until > now()
          )
        )
        )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_access_live_stream_topic(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_live_stream_topic(text) TO authenticated;

DROP POLICY IF EXISTS live_stream_channel_read ON realtime.messages;
CREATE POLICY live_stream_channel_read ON realtime.messages
  FOR SELECT TO authenticated
  USING (public.can_access_live_stream_topic(realtime.topic()));

DROP POLICY IF EXISTS live_stream_channel_send ON realtime.messages;
CREATE POLICY live_stream_channel_send ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (public.can_access_live_stream_topic(realtime.topic()));
