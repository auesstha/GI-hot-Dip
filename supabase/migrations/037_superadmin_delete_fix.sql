-- =============================================================================
-- 037_superadmin_delete_fix.sql
-- Fix: Super Admin cannot soft-delete transactions
--
-- Root cause: transactions_update_admin RLS policy may be missing or
-- silently blocked. This migration:
--   1. Explicitly recreates the UPDATE policy with super_admin override
--   2. Creates soft_delete_transaction() as SECURITY DEFINER RPC — the only
--      reliable way to bypass RLS UPDATE restrictions for super_admin
--   3. Enforces super_admin-only delete authority at the DB level
-- =============================================================================

-- ── 1. Recreate transactions UPDATE policy (drop + recreate to ensure fresh) ──
DROP POLICY IF EXISTS "transactions_update_admin"  ON transactions;
DROP POLICY IF EXISTS "transactions_update_staff"  ON transactions;

-- Super admin and admin: unrestricted update (soft-delete, rate edits, etc.)
CREATE POLICY "transactions_update_superadmin"
  ON transactions FOR UPDATE
  TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- Staff with can_edit: may update own rows that are NOT yet posted
CREATE POLICY "transactions_update_staff"
  ON transactions FOR UPDATE
  TO authenticated
  USING (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'cashbook', 'edit')
    AND created_by = auth.uid()
    AND COALESCE(status, 'posted') NOT IN ('posted', 'cancelled')
  )
  WITH CHECK (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'cashbook', 'edit')
    AND is_deleted = false
    AND COALESCE(status, 'posted') NOT IN ('posted', 'cancelled')
  );

-- ── 2. soft_delete_transaction — SECURITY DEFINER RPC ────────────────────────
-- Exclusively for super_admin. Bypasses RLS UPDATE restrictions.
-- Atomically soft-deletes the transaction and writes to audit_log.
CREATE OR REPLACE FUNCTION soft_delete_transaction(p_txn_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn_no    text;
  v_is_deleted bool;
BEGIN
  -- Exclusively super_admin
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন এন্ট্রি মুছতে পারবেন।';
  END IF;

  -- Fetch transaction
  SELECT txn_no, is_deleted
    INTO v_txn_no, v_is_deleted
    FROM transactions
   WHERE id = p_txn_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'এন্ট্রি পাওয়া যায়নি: %', p_txn_id;
  END IF;

  -- Idempotency: already deleted → no-op
  IF v_is_deleted THEN
    RETURN;
  END IF;

  -- Soft delete
  UPDATE transactions
     SET is_deleted = true,
         deleted_by = auth.uid(),
         deleted_at = now(),
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  -- Immutable audit record
  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'soft_delete_txn',
    'transactions',
    p_txn_id,
    jsonb_build_object('is_deleted', true, 'txn_no', v_txn_no),
    v_txn_no || ' সুপার অ্যাডমিন কর্তৃক মুছে ফেলা হয়েছে'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION soft_delete_transaction(uuid) TO authenticated;
