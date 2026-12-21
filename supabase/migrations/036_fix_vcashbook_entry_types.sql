-- =============================================================================
-- 036_fix_vcashbook_entry_types.sql
-- Fix v_cashbook cash_in / cash_out missing entry types
--
-- Missing from cash_out: material_purchase, investor_capital_refund,
--                        investor_return_payment
-- Missing from cash_in:  investor_capital_receipt, purchase_return
--
-- Root cause: these entry types were added after migration 024 which last
-- rebuilt v_cashbook, so the CASE lists were never updated.
--
-- Full entry type reference (matches 035 CHECK constraint):
--   cash_in:  sale, customer_collection, customer_advance, other_receipt,
--             other_income, opening_balance, loan_received,
--             investor_capital_receipt, purchase_return
--   cash_out: purchase, purchase_payment, supplier_advance, wage_payment,
--             worker_advance, worker_bonus, worker_donation,
--             outside_labour_advance, outside_labour_payment, expense,
--             maintenance_expense, other_expense, loan_installment,
--             other_payment, job_work_payment, sales_return,
--             material_purchase, investor_capital_refund,
--             investor_return_payment
--   non-cash (excluded): purchase_discount, sales_discount,
--             worker_advance_adjustment, material_issue,
--             job_work_issue, job_work_return
-- =============================================================================

DROP VIEW IF EXISTS v_cashbook CASCADE;

CREATE OR REPLACE VIEW v_cashbook AS
SELECT
    t.id,
    t.txn_no,
    t.entry_date,
    t.entry_type,
    t.party_id,
    pa.name             AS party_name,
    pa.type             AS party_type,
    t.product_id,
    pr.name             AS product_name,
    pr.code             AS product_code,
    t.material_id,
    ma.name             AS material_name,
    t.expense_item_id,
    ei.name             AS expense_item_name,
    ei.pl_group,
    t.qty_in_kg,
    t.qty_out_kg,
    t.rate,
    t.rate_status,
    t.amount_input,
    t.discount,
    -- status (NULL for rows pre-016, treat as 'posted')
    COALESCE(t.status, 'posted')  AS status,
    -- Gross amount
    COALESCE(
        t.amount_input,
        CASE
            WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
            WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
            ELSE 0
        END
    )                   AS gross_amount,
    -- Net amount (after discount)
    COALESCE(
        t.amount_input,
        CASE
            WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
            WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
            ELSE 0
        END
    ) - COALESCE(t.discount, 0) AS net_amount,
    -- Cash in: ONLY for posted transactions
    CASE
        WHEN (t.status IS NULL OR t.status = 'posted')
         AND t.entry_type IN (
            'sale','customer_collection','customer_advance',
            'other_receipt','other_income','opening_balance',
            'loan_received','investor_capital_receipt',
            'purchase_return'
        ) AND t.payment_account_id IS NOT NULL
        THEN
            COALESCE(t.amount_input,
                CASE
                    WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                    WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                    ELSE 0
                END
            ) - COALESCE(t.discount, 0)
        ELSE 0
    END                 AS cash_in,
    -- Cash out: ONLY for posted transactions
    CASE
        WHEN (t.status IS NULL OR t.status = 'posted')
         AND t.entry_type IN (
            'purchase','purchase_payment','supplier_advance',
            'wage_payment','worker_advance','worker_bonus','worker_donation',
            'outside_labour_advance','outside_labour_payment',
            'expense','maintenance_expense','other_expense',
            'loan_installment','other_payment','job_work_payment',
            'sales_return','material_purchase',
            'investor_capital_refund','investor_return_payment'
        ) AND t.payment_account_id IS NOT NULL
        THEN
            COALESCE(t.amount_input,
                CASE
                    WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                    WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                    ELSE 0
                END
            ) - COALESCE(t.discount, 0)
        ELSE 0
    END                 AS cash_out,
    t.payment_account_id,
    acc.name            AS account_name,
    acc.type            AS account_type,
    t.cost_center_id,
    cc.name             AS cost_center_name,
    t.reference,
    t.description,
    t.photo_url,
    t.bundle_count,
    t.is_deleted,
    t.deleted_by,
    t.deleted_at,
    t.created_by,
    t.created_at,
    t.updated_by,
    t.updated_at,
    cb.full_name        AS created_by_name
FROM transactions t
LEFT JOIN parties          pa  ON pa.id  = t.party_id
LEFT JOIN products         pr  ON pr.id  = t.product_id
LEFT JOIN materials        ma  ON ma.id  = t.material_id
LEFT JOIN expense_items    ei  ON ei.id  = t.expense_item_id
LEFT JOIN payment_accounts acc ON acc.id = t.payment_account_id
LEFT JOIN cost_centers     cc  ON cc.id  = t.cost_center_id
LEFT JOIN profiles         cb  ON cb.id  = t.created_by;

-- Rebuild v_cash_position which depends on v_cashbook
CREATE OR REPLACE VIEW v_cash_position AS
SELECT
    acc.id,
    acc.name,
    acc.type,
    acc.status,
    COALESCE(SUM(cb.cash_in), 0) - COALESCE(SUM(cb.cash_out), 0) AS balance
FROM payment_accounts acc
LEFT JOIN v_cashbook cb ON cb.payment_account_id = acc.id
    AND cb.is_deleted = false
GROUP BY acc.id, acc.name, acc.type, acc.status;

GRANT SELECT ON v_cashbook       TO authenticated;
GRANT SELECT ON v_cash_position  TO authenticated;

-- =============================================================================
-- transactions UPDATE RLS — fix super_admin soft-delete
-- Root cause: transactions_update_admin policy may be missing (never applied
-- via CLI due to IPv6 restriction). Recreate explicitly + add staff policy.
-- =============================================================================

DROP POLICY IF EXISTS "transactions_update_admin"     ON transactions;
DROP POLICY IF EXISTS "transactions_update_staff"     ON transactions;
DROP POLICY IF EXISTS "transactions_update_superadmin" ON transactions;

-- Admin + super_admin: unrestricted update (soft-delete, rate edits, etc.)
CREATE POLICY "transactions_update_superadmin"
  ON transactions FOR UPDATE
  TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- Staff with can_edit: may update own unposted rows only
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

-- =============================================================================
-- soft_delete_transaction RPC
-- SECURITY DEFINER — bypasses RLS UPDATE restrictions entirely.
-- Exclusively super_admin. Idempotent. Writes immutable audit record.
-- =============================================================================

CREATE OR REPLACE FUNCTION soft_delete_transaction(p_txn_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn_no     text;
  v_is_deleted bool;
BEGIN
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন এন্ট্রি মুছতে পারবেন।';
  END IF;

  SELECT txn_no, is_deleted INTO v_txn_no, v_is_deleted
    FROM transactions WHERE id = p_txn_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'এন্ট্রি পাওয়া যায়নি: %', p_txn_id;
  END IF;

  -- Idempotency: already deleted → no-op
  IF v_is_deleted THEN RETURN; END IF;

  UPDATE transactions
     SET is_deleted = true,
         deleted_by = auth.uid(),
         deleted_at = now(),
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (auth.uid(), 'soft_delete_txn', 'transactions', p_txn_id,
    jsonb_build_object('is_deleted', true, 'txn_no', v_txn_no),
    v_txn_no || ' সুপার অ্যাডমিন কর্তৃক মুছে ফেলা হয়েছে');
END;
$$;

GRANT EXECUTE ON FUNCTION soft_delete_transaction(uuid) TO authenticated;
