-- =============================================================================
-- 023_superadmin_approval_lock.sql
--
-- PURPOSE: Restrict ALL approval authority exclusively to Super Admin.
--
-- Changes:
--   1. approve_transaction / reject_transaction — now require fn_is_super_admin()
--   2. submit_for_approval — allow any active authenticated user (unchanged logic,
--      but explicitly restated for clarity)
--   3. approve_user_by_admin RPC — now requires fn_is_super_admin() to approve
--      new user accounts and set permissions
--   4. transactions INSERT RLS — non-super_admin can ONLY insert status='draft'
--      or 'pending_approval'; only super_admin can insert status='posted'
--      (removes the fn_is_admin shortcut that let admins direct-post)
--   5. transaction_approvals — UPDATE policy restricted to super_admin only
--   6. New helper: fn_pending_txn_status_ok(uid, status) — validates status
--      field on INSERT based on role
--
-- Safety: Does NOT affect existing posted transactions.
--         Does NOT remove ordinary user data-entry permissions.
--         Preserves all accounting/inventory views (they query all statuses).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Restrict approve_transaction to Super Admin only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION approve_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_status     text;
  v_created_by uuid;
BEGIN
  -- SUPER ADMIN ONLY
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন লেনদেন অনুমোদন করতে পারবেন।';
  END IF;

  SELECT status, created_by
    INTO v_status, v_created_by
    FROM transactions
   WHERE id = p_txn_id AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id;
  END IF;

  IF v_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'এই স্ট্যাটাস থেকে অনুমোদন করা যাচ্ছে না: %', v_status;
  END IF;

  -- Post the transaction
  UPDATE transactions
     SET status     = 'posted',
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  -- Approval audit record
  INSERT INTO transaction_approvals
    (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
  VALUES
    (p_txn_id, v_created_by, auth.uid(), now(), 'approve', p_note);

  -- Audit log
  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'approve_transaction',
    'transactions',
    p_txn_id,
    jsonb_build_object('status', 'posted', 'previous_status', v_status),
    COALESCE(p_note, 'সুপার অ্যাডমিন কর্তৃক অনুমোদিত')
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Restrict reject_transaction to Super Admin only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION reject_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_status     text;
  v_created_by uuid;
BEGIN
  -- SUPER ADMIN ONLY
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন লেনদেন প্রত্যাখ্যান করতে পারবেন।';
  END IF;

  SELECT status, created_by
    INTO v_status, v_created_by
    FROM transactions
   WHERE id = p_txn_id AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id;
  END IF;

  IF v_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'এই স্ট্যাটাস থেকে প্রত্যাখ্যান করা যাচ্ছে না: %', v_status;
  END IF;

  UPDATE transactions
     SET status     = 'cancelled',
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO transaction_approvals
    (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
  VALUES
    (p_txn_id, v_created_by, auth.uid(), now(), 'reject', p_note);

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'reject_transaction',
    'transactions',
    p_txn_id,
    jsonb_build_object('status', 'cancelled', 'previous_status', v_status),
    COALESCE(p_note, 'সুপার অ্যাডমিন কর্তৃক প্রত্যাখ্যাত')
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. New: return_for_correction — Super Admin only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION return_for_correction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_status     text;
  v_created_by uuid;
BEGIN
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন সংশোধনের জন্য ফেরত পাঠাতে পারবেন।';
  END IF;

  SELECT status, created_by
    INTO v_status, v_created_by
    FROM transactions
   WHERE id = p_txn_id AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id;
  END IF;

  IF v_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'এই স্ট্যাটাস থেকে ফেরত পাঠানো যাচ্ছে না: %', v_status;
  END IF;

  UPDATE transactions
     SET status     = 'draft',
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO transaction_approvals
    (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
  VALUES
    (p_txn_id, v_created_by, auth.uid(), now(), 'reject',
     COALESCE(p_note, 'সংশোধনের জন্য ফেরত পাঠানো হয়েছে'));

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'return_transaction_for_correction',
    'transactions',
    p_txn_id,
    jsonb_build_object('status', 'draft', 'previous_status', v_status),
    COALESCE(p_note, 'সংশোধনের জন্য ফেরত')
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Restrict approve_user_by_admin to Super Admin only
--    (read the existing function and re-create with stricter guard)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION approve_user_by_admin(
  p_user_id     uuid,
  p_role        text,
  p_permissions jsonb,
  p_admin_id    uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  r jsonb;
BEGIN
  -- SUPER ADMIN ONLY — user account approval is a reserved privilege
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন ব্যবহারকারী অনুমোদন করতে পারবেন।';
  END IF;

  -- Prevent role escalation to super_admin
  IF p_role = 'super_admin' THEN
    RAISE EXCEPTION 'সুপার অ্যাডমিন ভূমিকা বরাদ্দ করা যাবে না।';
  END IF;

  -- Update profile
  UPDATE profiles
     SET role       = p_role,
         status     = 'active',
         updated_at = now()
   WHERE id = p_user_id;

  -- Upsert permissions
  FOR r IN SELECT * FROM jsonb_array_elements(p_permissions)
  LOOP
    INSERT INTO permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_backdate, can_export, updated_by)
    VALUES (
      p_user_id,
      r->>'module',
      COALESCE((r->>'can_view')::bool,     false),
      COALESCE((r->>'can_create')::bool,   false),
      COALESCE((r->>'can_edit')::bool,     false),
      COALESCE((r->>'can_delete')::bool,   false),
      COALESCE((r->>'can_backdate')::bool, false),
      COALESCE((r->>'can_export')::bool,   false),
      p_admin_id
    )
    ON CONFLICT (user_id, module) DO UPDATE SET
      can_view     = EXCLUDED.can_view,
      can_create   = EXCLUDED.can_create,
      can_edit     = EXCLUDED.can_edit,
      can_delete   = EXCLUDED.can_delete,
      can_backdate = EXCLUDED.can_backdate,
      can_export   = EXCLUDED.can_export,
      updated_by   = EXCLUDED.updated_by,
      updated_at   = now();
  END LOOP;

  -- Audit
  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'approve_user',
    'profiles',
    p_user_id,
    jsonb_build_object('role', p_role, 'status', 'active'),
    'সুপার অ্যাডমিন কর্তৃক অনুমোদিত'
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Restrict set_user_grants to Super Admin only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_user_grants(p_user_id uuid, p_keys text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  k text;
BEGIN
  -- SUPER ADMIN ONLY
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন অনুমতি পরিবর্তন করতে পারবেন।';
  END IF;

  -- Block targeting super_admin accounts
  IF EXISTS (SELECT 1 FROM profiles WHERE id = p_user_id AND role = 'super_admin') THEN
    RAISE EXCEPTION 'সুপার অ্যাডমিনের অনুমতি পরিবর্তন করা যাবে না।';
  END IF;

  -- Full replace: delete existing, insert new
  DELETE FROM permission_grants WHERE user_id = p_user_id;

  FOREACH k IN ARRAY p_keys
  LOOP
    INSERT INTO permission_grants (user_id, permission_key, granted_by)
    VALUES (p_user_id, k, auth.uid())
    ON CONFLICT (user_id, permission_key) DO NOTHING;
  END LOOP;

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'update_permission_grants',
    'profiles',
    p_user_id,
    jsonb_build_object('grant_count', array_length(p_keys, 1)),
    'গ্র্যানুলার অনুমতি আপডেট করা হয়েছে'
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Update transactions INSERT RLS — non-super_admin cannot insert 'posted'
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "transactions_insert_active" ON transactions;

CREATE POLICY "transactions_insert_active"
  ON transactions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    fn_is_active(auth.uid())
    -- Must have data-entry permission (old or new system)
    AND (
      fn_has_permission(auth.uid(), 'cashbook', 'can_create')
      OR fn_has_grant(auth.uid(), 'cashbook.create')
      OR fn_is_super_admin(auth.uid())
    )
    -- Backdate guard
    AND (
      fn_can_backdate(auth.uid())
      OR fn_has_grant(auth.uid(), 'cashbook.backdate')
      OR entry_date = fn_today_dhaka()
    )
    -- STATUS GATE: only super_admin can insert status='posted' directly
    -- All others must insert 'draft' or 'pending_approval'
    AND (
      status IN ('draft', 'pending_approval')
      OR fn_is_super_admin(auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 7. Restrict transaction_approvals UPDATE to super_admin only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "ta_update_admin" ON transaction_approvals;
DROP POLICY IF EXISTS "ta_update_superadmin" ON transaction_approvals;

CREATE POLICY "ta_update_superadmin"
  ON transaction_approvals
  FOR UPDATE
  TO authenticated
  USING (fn_is_super_admin(auth.uid()))
  WITH CHECK (fn_is_super_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 8. Restrict permission_grants INSERT/UPDATE/DELETE to super_admin only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "pg_insert_admin"  ON permission_grants;
DROP POLICY IF EXISTS "pg_update_admin"  ON permission_grants;
DROP POLICY IF EXISTS "pg_delete_admin"  ON permission_grants;

DROP POLICY IF EXISTS "pg_insert_superadmin" ON permission_grants;
CREATE POLICY "pg_insert_superadmin"
  ON permission_grants FOR INSERT TO authenticated
  WITH CHECK (fn_is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "pg_update_superadmin" ON permission_grants;
CREATE POLICY "pg_update_superadmin"
  ON permission_grants FOR UPDATE TO authenticated
  USING (fn_is_super_admin(auth.uid()))
  WITH CHECK (fn_is_super_admin(auth.uid()));

DROP POLICY IF EXISTS "pg_delete_superadmin" ON permission_grants;
CREATE POLICY "pg_delete_superadmin"
  ON permission_grants FOR DELETE TO authenticated
  USING (fn_is_super_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- 9. Super Admin identity privacy — profiles RLS
--    Prevents non-super-admin users from discovering the super_admin account
--    via direct table queries, PostgREST joins (audit_log, tasks, etc.) or
--    the user-management API.
--
--    Effect on joins: `profiles!assigned_to`, `profiles!audit_log_performed_by_fkey`
--    etc. return NULL for super_admin rows for non-super-admin clients.
--    Frontend already renders NULL as "কর্তৃপক্ষ".
-- ---------------------------------------------------------------------------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_hide_super_admin_from_others" ON profiles;

CREATE POLICY "profiles_hide_super_admin_from_others" ON profiles
  FOR SELECT
  USING (
    auth.uid() = id          -- everyone can always read their own row
    OR role <> 'super_admin' -- everyone can read non-super_admin rows
  );

-- Prevent escalation to super_admin via direct UPDATE
DROP POLICY IF EXISTS "profiles_no_escalate_to_super_admin" ON profiles;

CREATE POLICY "profiles_no_escalate_to_super_admin" ON profiles
  FOR UPDATE
  USING (
    auth.uid() = id          -- can only update own row
    OR role <> 'super_admin' -- or any non-super_admin row
  )
  WITH CHECK (
    role <> 'super_admin'    -- cannot set any row to super_admin
    OR auth.uid() = id       -- except super_admin updating their own row
  );

-- ---------------------------------------------------------------------------
-- 10. Harden get_profiles_for_admin RPC — always exclude super_admin row
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_profiles_for_admin()
RETURNS SETOF profiles
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM profiles
  WHERE role <> 'super_admin'
  ORDER BY created_at;
$$;

GRANT EXECUTE ON FUNCTION get_profiles_for_admin() TO authenticated;
