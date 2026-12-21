-- =============================================================================
-- 037_soft_delete_rpc.sql
-- Dedicated SECURITY DEFINER RPC for soft-deleting transactions.
-- Bypasses RLS row-level update restrictions while enforcing role check
-- and writing to audit_log — solves super_admin delete permission issue.
-- =============================================================================

CREATE OR REPLACE FUNCTION soft_delete_transaction(p_txn_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn_no text;
BEGIN
  -- Only super_admin or admin may soft-delete
  IF NOT fn_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন এন্ট্রি মুছতে পারবেন।';
  END IF;

  -- Fetch txn_no for audit
  SELECT txn_no INTO v_txn_no FROM transactions WHERE id = p_txn_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'এন্ট্রি পাওয়া যায়নি: %', p_txn_id;
  END IF;

  -- Soft delete
  UPDATE transactions
     SET is_deleted = true,
         deleted_by = auth.uid(),
         deleted_at = now(),
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  -- Audit log
  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'soft_delete_txn',
    'transactions',
    p_txn_id,
    jsonb_build_object('is_deleted', true),
    v_txn_no || ' মুছে ফেলা হয়েছে'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION soft_delete_transaction(uuid) TO authenticated;
