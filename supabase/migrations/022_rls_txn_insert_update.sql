-- 022_rls_txn_insert_update.sql
-- Update transactions INSERT RLS to allow draft inserts and integrate fn_has_grant

DROP POLICY IF EXISTS "transactions_insert_active" ON transactions;

CREATE POLICY "transactions_insert_active"
  ON transactions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    fn_is_active(auth.uid())
    AND (
      fn_has_permission(auth.uid(), 'cashbook', 'can_create')
      OR fn_has_grant(auth.uid(), 'cashbook.create')
      OR fn_is_admin(auth.uid())
    )
    AND (
      fn_can_backdate(auth.uid())
      OR fn_has_grant(auth.uid(), 'cashbook.backdate')
      OR entry_date = fn_today_dhaka()
    )
    AND (
      status IN ('draft', 'pending_approval')
      OR fn_has_grant(auth.uid(), 'cashbook.direct_post')
      OR fn_is_admin(auth.uid())
    )
  );
