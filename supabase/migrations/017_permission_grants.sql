-- 017_permission_grants.sql
-- Granular permission grants table + helper functions

-- Helper: fn_is_super_admin
CREATE OR REPLACE FUNCTION fn_is_super_admin(uid uuid)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = uid AND role = 'super_admin'
  );
$$;

-- Helper: fn_is_admin
CREATE OR REPLACE FUNCTION fn_is_admin(uid uuid)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = uid
      AND role IN ('super_admin', 'admin')
      AND status = 'active'
  );
$$;

-- Grants table
CREATE TABLE IF NOT EXISTS permission_grants (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  permission_key text NOT NULL CHECK (char_length(permission_key) <= 100),
  granted_by     uuid REFERENCES profiles(id),
  granted_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_permission_grants_user_id ON permission_grants(user_id);

-- Grant table-level access so RLS policies can evaluate
GRANT SELECT, INSERT, UPDATE, DELETE ON permission_grants TO authenticated;

ALTER TABLE permission_grants ENABLE ROW LEVEL SECURITY;

-- SELECT: own row or admin
DROP POLICY IF EXISTS "permission_grants_select" ON permission_grants;
CREATE POLICY "permission_grants_select"
  ON permission_grants
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR fn_is_admin(auth.uid())
  );

-- INSERT: admin only
DROP POLICY IF EXISTS "permission_grants_insert" ON permission_grants;
CREATE POLICY "permission_grants_insert"
  ON permission_grants
  FOR INSERT
  TO authenticated
  WITH CHECK (fn_is_admin(auth.uid()));

-- UPDATE: admin only
DROP POLICY IF EXISTS "permission_grants_update" ON permission_grants;
CREATE POLICY "permission_grants_update"
  ON permission_grants
  FOR UPDATE
  TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- DELETE: admin only
DROP POLICY IF EXISTS "permission_grants_delete" ON permission_grants;
CREATE POLICY "permission_grants_delete"
  ON permission_grants
  FOR DELETE
  TO authenticated
  USING (fn_is_admin(auth.uid()));

-- Helper: fn_has_grant
CREATE OR REPLACE FUNCTION fn_has_grant(uid uuid, p_key text)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT
    fn_is_super_admin(uid)
    OR EXISTS (
      SELECT 1 FROM permission_grants
      WHERE user_id = uid AND permission_key = p_key
    );
$$;
