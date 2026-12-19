-- 021_grant_admin_rpcs.sql
-- Grant management RPCs (SECURITY DEFINER)

-- 1. get_grants_for_user
CREATE OR REPLACE FUNCTION get_grants_for_user(p_user_id uuid)
RETURNS TABLE (permission_key text)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NOT fn_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only admins can view grants for other users';
  END IF;

  RETURN QUERY
    SELECT pg.permission_key
      FROM permission_grants pg
     WHERE pg.user_id = p_user_id
     ORDER BY pg.permission_key;
END;
$$;

-- 2. set_user_grants
CREATE OR REPLACE FUNCTION set_user_grants(p_user_id uuid, p_keys text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_old_keys text[];
  v_key      text;
BEGIN
  IF NOT fn_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only admins can modify grants';
  END IF;

  IF fn_is_super_admin(p_user_id) THEN
    RAISE EXCEPTION 'Cannot modify grants for super_admin';
  END IF;

  -- Snapshot existing keys for audit
  SELECT array_agg(permission_key ORDER BY permission_key)
    INTO v_old_keys
    FROM permission_grants
   WHERE user_id = p_user_id;

  -- Replace all grants atomically
  DELETE FROM permission_grants WHERE user_id = p_user_id;

  IF p_keys IS NOT NULL AND array_length(p_keys, 1) > 0 THEN
    FOREACH v_key IN ARRAY p_keys LOOP
      INSERT INTO permission_grants (user_id, permission_key, granted_by)
      VALUES (p_user_id, v_key, auth.uid())
      ON CONFLICT (user_id, permission_key) DO NOTHING;
    END LOOP;
  END IF;

  -- Audit log
  INSERT INTO audit_log (
    performed_by,
    action,
    target_table,
    target_id,
    old_value,
    new_value,
    note
  ) VALUES (
    auth.uid(),
    'set_user_grants',
    'permission_grants',
    p_user_id,
    jsonb_build_object('keys', v_old_keys),
    jsonb_build_object('keys', p_keys),
    'Grants replaced via set_user_grants RPC'
  );
END;
$$;
