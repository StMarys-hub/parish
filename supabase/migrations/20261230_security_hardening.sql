-- ============================================================================
-- Migration: 20261230_security_hardening.sql
-- Phase 1 & Phase 2 Security, Privacy, Performance & Vicar No-Code Corrections
--
-- 1. Tightens RBAC on reimbursements, private receipts, reimbursement_submitters,
--    and parish_info writes from is_active_admin() -> is_vicar_or_trustee().
-- 2. Removes all client RLS policies on reimbursement_security_config (pin_hash
--    is strictly service_role only).
-- 3. Adds server-side PIN lockout columns (pin_failed_attempts, pin_locked_until).
-- 4. Adds DB-level audit trigger on reimbursements (redacting claim_secret_hash),
--    reimbursement_submitters, and site_content_overrides.
-- 5. Retires legacy special_announcements writes & anon reads.
-- 6. Adds least-privilege public_website_bulletins view (omits collection_summary
--    and updated_by UUIDs).
-- 7. Hardens upsert_push_subscription with official Web Push host allowlist
--    (stops SSRF amplification) and bounds toggle_announcement_reaction.
-- 8. Adds whitelisted plain-text site_content_overrides table + 1-click
--    revert_site_content_override() RPC for Vicar / Trustee no-code corrections.
-- 9. Adds single-call get_website_bootstrap() RPC collapsing homepage fetches.
-- ============================================================================

-- 1. EXPAND AUDIT LOG ACTIONS (PIN_LOCKOUT + SITE_CONTENT_REVERT)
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
      'REIMBURSEMENT_DECLINED',
      'PIN_LOCKOUT',
      'SITE_CONTENT_REVERT'
    )
  );

-- 2. TIGHTEN REIMBURSEMENT, RECEIPTS, SUBMITTERS & PARISH_INFO RLS
DROP POLICY IF EXISTS "Admins read reimbursements" ON public.reimbursements;
CREATE POLICY "Trustees and Vicar read reimbursements"
  ON public.reimbursements FOR SELECT
  TO authenticated
  USING (public.is_vicar_or_trustee());

DROP POLICY IF EXISTS "Submitters read own reimbursements" ON public.reimbursements;
CREATE POLICY "Submitters read own reimbursements"
  ON public.reimbursements FOR SELECT
  TO authenticated
  USING (submitter_user_id = auth.uid() OR public.is_vicar_or_trustee());

DROP POLICY IF EXISTS "Admins update reimbursements" ON public.reimbursements;
CREATE POLICY "Trustees and Vicar update reimbursements"
  ON public.reimbursements FOR UPDATE
  TO authenticated
  USING (public.is_vicar_or_trustee())
  WITH CHECK (public.is_vicar_or_trustee());

DROP POLICY IF EXISTS "Admins read private receipts" ON storage.objects;
CREATE POLICY "Trustees and Vicar read private receipts"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'receipts' AND public.is_vicar_or_trustee());

-- Zero client SELECT/WRITE policies on reimbursement_security_config (service_role only)
DROP POLICY IF EXISTS "Admins read reimbursement_security_config" ON public.reimbursement_security_config;

DROP POLICY IF EXISTS "Admins manage reimbursement_submitters" ON public.reimbursement_submitters;
CREATE POLICY "Trustees and Vicar manage reimbursement_submitters"
  ON public.reimbursement_submitters FOR ALL
  TO authenticated
  USING (public.is_vicar_or_trustee())
  WITH CHECK (public.is_vicar_or_trustee());

-- Lock parish_info writes to Vicar / Trustee (keep public read)
DROP POLICY IF EXISTS "Admins manage parish_info" ON public.parish_info;
CREATE POLICY "Trustees and Vicar manage parish_info"
  ON public.parish_info FOR ALL
  TO authenticated
  USING (public.is_vicar_or_trustee())
  WITH CHECK (public.is_vicar_or_trustee());

-- 3. SERVER-SIDE PIN BRUTE-FORCE LOCKOUT COLUMNS
ALTER TABLE public.reimbursement_submitters
  ADD COLUMN IF NOT EXISTS pin_failed_attempts SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_locked_until TIMESTAMPTZ;

-- 4. REDACT SENSITIVE FIELDS IN SHARED AUDIT TRIGGER + ATTACH TO REIMBURSEMENTS
CREATE OR REPLACE FUNCTION public.log_admin_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_role TEXT;
  v_action TEXT := TG_OP;
  v_record_id TEXT;
  v_summary TEXT;
  v_old_data JSONB;
  v_new_data JSONB;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_data := to_jsonb(OLD);
    IF TG_TABLE_NAME = 'reimbursements' THEN
      v_old_data := v_old_data - 'claim_secret_hash';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_data := to_jsonb(NEW);
    IF TG_TABLE_NAME = 'reimbursements' THEN
      v_new_data := v_new_data - 'claim_secret_hash';
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'app_settings'
     AND TG_OP = 'UPDATE'
     AND (v_old_data ->> 'theme_mode') IS NOT DISTINCT FROM (v_new_data ->> 'theme_mode') THEN
    RETURN NEW;
  END IF;

  SELECT email, role INTO v_email, v_role
  FROM public.admin_users
  WHERE user_id = v_uid;

  IF v_email IS NULL THEN
    v_email := COALESCE(auth.jwt() ->> 'email', 'system_seed_or_service');
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_action := 'CREATE';
    v_record_id := COALESCE(v_new_data ->> 'id', v_new_data ->> 'slot_key', v_new_data ->> 'email', v_new_data ->> 'user_id', '');
    v_summary := format('CREATE on %s (%s)', TG_TABLE_NAME, v_record_id);
  ELSIF TG_OP = 'UPDATE' THEN
    v_record_id := COALESCE(v_new_data ->> 'id', v_new_data ->> 'slot_key', v_new_data ->> 'email', v_new_data ->> 'user_id', '');
    IF TG_TABLE_NAME = 'weekly_bulletins'
       AND (v_old_data ->> 'status') IS DISTINCT FROM 'published'
       AND (v_new_data ->> 'status') = 'published' THEN
      v_action := 'PUBLISH';
      v_summary := format('Published bulletin %s', COALESCE(v_new_data ->> 'title', v_record_id));
    ELSIF TG_TABLE_NAME = 'app_settings' THEN
      v_action := 'THEME_CHANGE';
      v_summary := format('Theme changed from %s to %s', COALESCE(v_old_data ->> 'theme_mode', 'auto'), COALESCE(v_new_data ->> 'theme_mode', 'auto'));
    ELSE
      v_action := 'UPDATE';
      v_summary := format('UPDATE on %s (%s)', TG_TABLE_NAME, v_record_id);
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'DELETE';
    v_record_id := COALESCE(v_old_data ->> 'id', v_old_data ->> 'slot_key', v_old_data ->> 'email', v_old_data ->> 'user_id', '');
    v_summary := format('DELETE on %s (%s)', TG_TABLE_NAME, v_record_id);
  END IF;

  INSERT INTO public.audit_logs (
    actor_user_id, actor_email, actor_role, action, table_name, record_id, change_summary, old_data, new_data
  ) VALUES (
    v_uid, v_email, v_role, v_action, TG_TABLE_NAME, v_record_id, v_summary, v_old_data, v_new_data
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_reimbursements ON public.reimbursements;
CREATE TRIGGER trg_audit_reimbursements
  AFTER INSERT OR UPDATE OR DELETE ON public.reimbursements
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_mutation();

DROP TRIGGER IF EXISTS trg_audit_reimbursement_submitters ON public.reimbursement_submitters;
CREATE TRIGGER trg_audit_reimbursement_submitters
  AFTER INSERT OR UPDATE OR DELETE ON public.reimbursement_submitters
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_mutation();

-- 5. RETIRE LEGACY special_announcements TABLE FROM PUBLIC / WRITES
DROP POLICY IF EXISTS "Public read published special_announcements" ON public.special_announcements;
DROP POLICY IF EXISTS "Admins insert special_announcements" ON public.special_announcements;
DROP POLICY IF EXISTS "Admins update special_announcements" ON public.special_announcements;
DROP POLICY IF EXISTS "Admins delete special_announcements" ON public.special_announcements;

CREATE POLICY "Super admins archive-read legacy special_announcements"
  ON public.special_announcements FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

-- 6. LEAST-PRIVILEGE public_website_bulletins VIEW (NO collection_summary OR updated_by)
CREATE OR REPLACE VIEW public.public_website_bulletins
WITH (security_invoker = true) AS
SELECT
  id,
  week_start,
  week_end,
  title,
  subtitle,
  greeting,
  intro_text,
  daily_schedule,
  announcements,
  sign_off,
  status,
  published_at,
  scheduled_publish_at,
  updated_at
FROM public.weekly_bulletins
WHERE status = 'published'
  AND (scheduled_publish_at IS NULL OR scheduled_publish_at <= now())
ORDER BY week_start DESC;

GRANT SELECT ON public.public_website_bulletins TO anon, authenticated;

-- 7. HARDEN PUSH SUBSCRIPTION HOST ALLOWLIST (BLOCKS SSRF AMPLIFICATION) & BOUND REACTIONS
CREATE OR REPLACE FUNCTION public.is_allowed_push_endpoint(p_endpoint TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_endpoint IS NOT NULL
    AND length(trim(p_endpoint)) BETWEEN 20 AND 1000
    AND trim(p_endpoint) ~* '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)(:[0-9]+)?/';
$$;

DROP POLICY IF EXISTS "Anyone can subscribe push" ON public.push_subscriptions;
CREATE POLICY "Anyone can subscribe push"
  ON public.push_subscriptions FOR INSERT
  TO anon, authenticated
  WITH CHECK (public.is_allowed_push_endpoint(endpoint));

CREATE OR REPLACE FUNCTION public.upsert_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_platform TEXT DEFAULT 'other'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_platform TEXT;
BEGIN
  IF NOT public.is_allowed_push_endpoint(p_endpoint) THEN
    RAISE EXCEPTION 'Invalid or unsupported push subscription endpoint';
  END IF;
  IF p_p256dh IS NULL OR length(trim(p_p256dh)) NOT BETWEEN 10 AND 300 THEN
    RAISE EXCEPTION 'Invalid p256dh key';
  END IF;
  IF p_auth IS NULL OR length(trim(p_auth)) NOT BETWEEN 8 AND 120 THEN
    RAISE EXCEPTION 'Invalid auth secret';
  END IF;

  v_platform := CASE
    WHEN p_platform IN ('ios_pwa', 'android', 'desktop', 'other') THEN p_platform
    ELSE 'other'
  END;

  INSERT INTO public.push_subscriptions (endpoint, p256dh, auth, platform, is_active)
  VALUES (trim(p_endpoint), trim(p_p256dh), trim(p_auth), v_platform, true)
  ON CONFLICT (endpoint) DO UPDATE
  SET
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    platform = EXCLUDED.platform,
    is_active = true;
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_announcement_reaction(
  p_target_type TEXT,
  p_target_id TEXT,
  p_device_token TEXT,
  p_reaction_type TEXT DEFAULT 'pray'
)
RETURNS TABLE (
  reaction_count BIGINT,
  reacted_by_me BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INT := 0;
  v_now_reacted BOOLEAN := false;
  v_device_count INT := 0;
BEGIN
  IF p_target_type NOT IN ('bulletin', 'special', 'ministry') THEN
    RAISE EXCEPTION 'Invalid target_type';
  END IF;
  IF p_target_id IS NULL OR length(trim(p_target_id)) = 0 OR length(p_target_id) > 120 THEN
    RAISE EXCEPTION 'Invalid target_id';
  END IF;
  IF p_device_token IS NULL OR length(trim(p_device_token)) < 8 OR length(p_device_token) > 128 THEN
    RAISE EXCEPTION 'Invalid device_token';
  END IF;
  IF p_reaction_type NOT IN ('pray', 'heart', 'like') THEN
    RAISE EXCEPTION 'Invalid reaction_type';
  END IF;

  DELETE FROM public.announcement_reactions
  WHERE target_type = p_target_type
    AND target_id = p_target_id
    AND device_token = p_device_token;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted = 0 THEN
    SELECT COUNT(*)::INT INTO v_device_count
    FROM public.announcement_reactions
    WHERE device_token = p_device_token;

    IF v_device_count >= 200 THEN
      RAISE EXCEPTION 'Device reaction limit reached';
    END IF;

    INSERT INTO public.announcement_reactions (target_type, target_id, device_token, reaction_type)
    VALUES (p_target_type, p_target_id, p_device_token, p_reaction_type)
    ON CONFLICT (target_type, target_id, device_token) DO NOTHING;
    v_now_reacted := true;
  ELSE
    v_now_reacted := false;
  END IF;

  RETURN QUERY
  SELECT
    COUNT(*)::BIGINT AS reaction_count,
    v_now_reacted AS reacted_by_me
  FROM public.announcement_reactions
  WHERE target_type = p_target_type
    AND target_id = p_target_id;
END;
$$;

-- 8. VICAR / TRUSTEE NO-CODE WEBSITE CORRECTIONS (WHITELISTED PLAIN TEXT + 1-CLICK UNDO)
-- Note: Giving / payment destinations are intentionally excluded (Git-pinned per security policy).
CREATE TABLE IF NOT EXISTS public.site_content_overrides (
  slot_key TEXT PRIMARY KEY CHECK (slot_key IN (
    'hero.welcome_line',
    'hero.sunday_note',
    'hero.weekday_note',
    'contact.office_hours',
    'contact.pastoral_note',
    'about.vicar_message',
    'worship.visiting_priest_note'
  )),
  value_text TEXT NOT NULL CHECK (char_length(value_text) <= 600 AND value_text !~ '[<>]'),
  previous_value TEXT,
  version INT NOT NULL DEFAULT 1,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.site_content_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read site_content_overrides" ON public.site_content_overrides;
CREATE POLICY "Public read site_content_overrides"
  ON public.site_content_overrides FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Vicar and Trustees write site_content_overrides" ON public.site_content_overrides;
CREATE POLICY "Vicar and Trustees write site_content_overrides"
  ON public.site_content_overrides FOR ALL
  TO authenticated
  USING (public.is_vicar_or_trustee())
  WITH CHECK (public.is_vicar_or_trustee());

CREATE OR REPLACE FUNCTION public.track_site_override_history()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.value_text IS DISTINCT FROM NEW.value_text THEN
    NEW.previous_value := OLD.value_text;
    NEW.version := OLD.version + 1;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_site_override_history ON public.site_content_overrides;
CREATE TRIGGER trg_site_override_history
  BEFORE UPDATE ON public.site_content_overrides
  FOR EACH ROW EXECUTE FUNCTION public.track_site_override_history();

DROP TRIGGER IF EXISTS trg_audit_site_content_overrides ON public.site_content_overrides;
CREATE TRIGGER trg_audit_site_content_overrides
  AFTER INSERT OR UPDATE OR DELETE ON public.site_content_overrides
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_mutation();

CREATE OR REPLACE FUNCTION public.revert_site_content_override(p_slot_key TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.site_content_overrides%ROWTYPE;
  v_actor_email TEXT;
  v_actor_role TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.is_vicar_or_trustee() THEN
    RAISE EXCEPTION 'Forbidden: Only Vicar or Trustee may revert website text';
  END IF;

  SELECT * INTO v_row
  FROM public.site_content_overrides
  WHERE slot_key = p_slot_key;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Override slot not found';
  END IF;

  SELECT email, role INTO v_actor_email, v_actor_role
  FROM public.admin_users
  WHERE user_id = v_uid AND is_active = true
  LIMIT 1;

  IF v_row.previous_value IS NULL OR length(trim(v_row.previous_value)) = 0 THEN
    DELETE FROM public.site_content_overrides WHERE slot_key = p_slot_key;
    INSERT INTO public.audit_logs (
      actor_user_id, actor_email, actor_role, action, table_name, record_id, change_summary, old_data
    ) VALUES (
      v_uid, COALESCE(v_actor_email, 'admin@parish'), v_actor_role, 'SITE_CONTENT_REVERT',
      'site_content_overrides', p_slot_key,
      format('Reset website slot "%s" to built-in default', p_slot_key),
      to_jsonb(v_row)
    );
    RETURN NULL;
  END IF;

  UPDATE public.site_content_overrides
  SET value_text = v_row.previous_value,
      updated_by = v_uid,
      updated_at = now()
  WHERE slot_key = p_slot_key;

  INSERT INTO public.audit_logs (
    actor_user_id, actor_email, actor_role, action, table_name, record_id, change_summary, old_data, new_data
  ) VALUES (
    v_uid, COALESCE(v_actor_email, 'admin@parish'), v_actor_role, 'SITE_CONTENT_REVERT',
    'site_content_overrides', p_slot_key,
    format('Reverted website slot "%s" to previous version', p_slot_key),
    jsonb_build_object('value_text', v_row.value_text),
    jsonb_build_object('value_text', v_row.previous_value)
  );

  RETURN v_row.previous_value;
END;
$$;

REVOKE ALL ON FUNCTION public.revert_site_content_override(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revert_site_content_override(TEXT) TO authenticated;

-- 9. SINGLE-CALL WEBSITE BOOTSTRAP RPC (COLLAPSES 5-9 HOMEPAGE CALLS INTO 1)
CREATE OR REPLACE FUNCTION public.get_website_bootstrap()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'spotlights', COALESCE((
      SELECT jsonb_agg(to_jsonb(s))
      FROM (SELECT * FROM public.public_website_notices LIMIT 6) s
    ), '[]'::jsonb),
    'bulletins', COALESCE((
      SELECT jsonb_agg(to_jsonb(b))
      FROM (SELECT * FROM public.public_website_bulletins LIMIT 4) b
    ), '[]'::jsonb),
    'schedules', COALESCE((
      SELECT jsonb_agg(to_jsonb(r))
      FROM (
        SELECT id, sort_order, group_name, day_label, time_label, title, location, notes, is_active
        FROM public.regular_schedules
        WHERE is_active = true
        ORDER BY sort_order ASC
      ) r
    ), '[]'::jsonb),
    'parish_info', (
      SELECT jsonb_build_object(
        'parish_name', p.parish_name,
        'diocese_name', p.diocese_name,
        'address_line', p.address_line,
        'maps_url', p.maps_url,
        'email', p.email,
        'website_url', p.website_url,
        'vicar_name', p.vicar_name,
        'vicar_title', p.vicar_title,
        'trustees', p.trustees,
        'office_hours', p.office_hours,
        'general_notes', p.general_notes
      )
      FROM public.parish_info p
      WHERE p.id = 1
      LIMIT 1
    ),
    'site_overrides', COALESCE((
      SELECT jsonb_object_agg(o.slot_key, o.value_text)
      FROM public.site_content_overrides o
    ), '{}'::jsonb)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_website_bootstrap() TO anon, authenticated;
