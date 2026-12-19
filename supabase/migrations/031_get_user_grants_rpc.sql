-- =============================================================================
-- 031_get_user_grants_rpc.sql
-- SECURITY DEFINER function so admins can read back permission_grants for any
-- user without needing direct SELECT on the table (which RLS blocks).
-- Only callable by super_admin (enforced inside function).
-- =============================================================================

CREATE OR REPLACE FUNCTION get_user_grants(p_user_id uuid)
RETURNS TABLE(permission_key text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only super_admin may read grants for other users
  IF NOT fn_is_super_admin() THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  RETURN QUERY
    SELECT pg.permission_key
    FROM permission_grants pg
    WHERE pg.user_id = p_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION get_user_grants(uuid) TO authenticated;
