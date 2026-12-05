-- 010_whatsapp_sharing.sql
-- Phase 1 WhatsApp Sharing: tracks whatsapp_shared_at on weekly_bulletins and special_notices,
-- extends audit_logs_action_check with 'WHATSAPP_SHARED', and provides a SECURITY DEFINER RPC
-- so active parish admins can record WhatsApp Community/Group shares in the immutable audit log.

ALTER TABLE public.weekly_bulletins
  ADD COLUMN IF NOT EXISTS whatsapp_shared_at timestamptz;

ALTER TABLE public.special_notices
  ADD COLUMN IF NOT EXISTS whatsapp_shared_at timestamptz;

-- Extend audit_logs_action_check to include WHATSAPP_SHARED
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  WHERE c.conrelid = 'public.audit_logs'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%action%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.audit_logs DROP CONSTRAINT %I', v_conname);
  END IF;
END $$;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_action_check
  CHECK (
    action IN (
      'CREATE',
      'UPDATE',
      'DELETE',
      'PUBLISH',
      'PUSH_DISPATCH',
      'WHATSAPP_SHARED',
      'USER_INVITE',
      'ROLE_CHANGE',
      'USER_DEACTIVATE',
      'USER_DELETE',
      'PASSWORD_RESET',
      'THEME_CHANGE',
      'REIMBURSEMENT_APPROVED',
      'REIMBURSEMENT_PAID',
      'REIMBURSEMENT_DECLINED'
    )
  );

-- Record a WhatsApp Community/Group share with RBAC + immutable audit entry
CREATE OR REPLACE FUNCTION public.mark_whatsapp_shared(
  p_target_type text,
  p_record_id uuid,
  p_channel_label text DEFAULT 'WhatsApp Community'
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_email text;
  v_actor_role text;
  v_shared_at timestamptz := now();
  v_channel text := COALESCE(NULLIF(trim(p_channel_label), ''), 'WhatsApp Community');
  v_table_name text;
  v_title text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Forbidden: Active parish admin required';
  END IF;

  IF p_record_id IS NULL THEN
    RAISE EXCEPTION 'Invalid record_id: cannot be null';
  END IF;

  IF p_target_type = 'weekly_bulletin' THEN
    v_table_name := 'weekly_bulletins';
    UPDATE public.weekly_bulletins
      SET whatsapp_shared_at = v_shared_at
      WHERE id = p_record_id
      RETURNING title INTO v_title;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Weekly bulletin not found';
    END IF;
  ELSIF p_target_type = 'special_notice' THEN
    IF NOT public.is_vicar_or_trustee() THEN
      RAISE EXCEPTION 'Forbidden: Only Vicar or Trustee roles may share special notices';
    END IF;
    v_table_name := 'special_notices';
    UPDATE public.special_notices
      SET whatsapp_shared_at = v_shared_at
      WHERE id = p_record_id
      RETURNING title INTO v_title;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Special notice not found';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid target_type: must be weekly_bulletin or special_notice';
  END IF;

  SELECT email, role
    INTO v_actor_email, v_actor_role
    FROM public.admin_users
    WHERE user_id = v_uid AND is_active = true
    LIMIT 1;

  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_email,
    actor_role,
    action,
    table_name,
    record_id,
    change_summary,
    new_data
  ) VALUES (
    v_uid,
    COALESCE(v_actor_email, 'admin@parish'),
    v_actor_role,
    'WHATSAPP_SHARED',
    v_table_name,
    p_record_id::text,
    format('Shared "%s" to %s', COALESCE(left(v_title, 120), p_record_id::text), left(v_channel, 80)),
    jsonb_build_object(
      'target_type', p_target_type,
      'channel', left(v_channel, 80),
      'whatsapp_shared_at', v_shared_at
    )
  );

  RETURN v_shared_at;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_whatsapp_shared(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_whatsapp_shared(text, uuid, text) TO authenticated;
