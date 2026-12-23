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

-- =============================================================================
-- Additional calculation fixes (merged from audit)
--
-- Fix 1: v_weekly_payroll  — duplicate rows when multiple payment dates in
--         same week (CTE grouped by party_id+entry_date, JOIN fanned out).
-- Fix 2: v_customer_summary — wrong balance for cash sales: sale debit
--         raised but no matching credit (unlike v_customer_ledger from 035).
-- Fix 3: v_supplier_summary — same issue for cash purchases.
-- Fix 4: v_dashboard        — cash_pos CTE missing new entry types; now
--         uses v_cash_position directly (correct after fixes above).
-- Fix 5: fn_net_position()  — cash calc missing new entry types + status
--         filter for draft/cancelled rows.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Fix 1: v_weekly_payroll
-- Pre-aggregate payments/advances to (worker_id, week_start) to avoid
-- duplicate attendance rows when a week has payments on multiple dates.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_weekly_payroll CASCADE;
CREATE OR REPLACE VIEW v_weekly_payroll AS
SELECT
    aw.id,
    aw.week_start,
    aw.week_end,
    aw.worker_id,
    w.party_id,
    pa.name                                             AS worker_name,
    w.designation,
    w.team,
    w.pay_type,
    sh.salary,
    sh.work_days_per_week,
    sh.paid_days_per_week,
    sh.salary / NULLIF(sh.work_days_per_week, 0)        AS daily_rate,
    aw.days_worked,
    aw.friday_extra_days,
    aw.bonus,
    (sh.salary / NULLIF(sh.work_days_per_week, 0))
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus                                      AS weekly_bill,
    COALESCE(paid.cash_paid,     0)                     AS cash_paid,
    COALESCE(adv.advance_given,  0)                     AS advance_given,
    (sh.salary / NULLIF(sh.work_days_per_week, 0))
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus
        - COALESCE(paid.cash_paid,    0)
        - COALESCE(adv.advance_given, 0)                AS balance
FROM attendance_weekly aw
JOIN workers w  ON w.id  = aw.worker_id
JOIN parties pa ON pa.id = w.party_id
JOIN salary_history sh ON sh.id = (
    SELECT s2.id FROM salary_history s2
     WHERE s2.worker_id      = aw.worker_id
       AND s2.effective_from <= aw.week_end
     ORDER BY s2.effective_from DESC
     LIMIT 1
)
LEFT JOIN (
    -- Sum wage payments at (worker_id, week_start) level — prevents fan-out
    SELECT w2.id AS worker_id, a.week_start,
        SUM(COALESCE(t.amount_input, 0)) AS cash_paid
    FROM transactions t
    JOIN workers w2 ON w2.party_id = t.party_id
    JOIN attendance_weekly a
        ON  a.worker_id  = w2.id
        AND t.entry_date BETWEEN a.week_start AND a.week_end
    WHERE t.entry_type = 'wage_payment' AND t.is_deleted = false
    GROUP BY w2.id, a.week_start
) paid ON paid.worker_id = aw.worker_id AND paid.week_start = aw.week_start
LEFT JOIN (
    -- Sum advances at (worker_id, week_start) level — prevents fan-out
    SELECT w2.id AS worker_id, a.week_start,
        SUM(COALESCE(t.amount_input, 0)) AS advance_given
    FROM transactions t
    JOIN workers w2 ON w2.party_id = t.party_id
    JOIN attendance_weekly a
        ON  a.worker_id  = w2.id
        AND t.entry_date BETWEEN a.week_start AND a.week_end
    WHERE t.entry_type = 'worker_advance' AND t.is_deleted = false
    GROUP BY w2.id, a.week_start
) adv ON adv.worker_id = aw.worker_id AND adv.week_start = aw.week_start
WHERE w.pay_type = 'weekly';

GRANT SELECT ON v_weekly_payroll TO authenticated;

-- -----------------------------------------------------------------------------
-- Fix 2: v_customer_summary — deduct cash sales as an implicit credit
-- (matches the cash_sale_collection logic in v_customer_ledger from 035)
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_customer_summary CASCADE;
CREATE OR REPLACE VIEW v_customer_summary AS
SELECT
    p.id        AS party_id,
    p.name      AS party_name,
    p.phone,
    p.address,
    p.credit_limit,
    p.status,
    p.opening_due
        + COALESCE(sal.total,      0)
        - COALESCE(cash_sal.total, 0)
        - COALESCE(rec.total,      0)
        - COALESCE(disc.total,     0)
        - COALESCE(ret.total,      0)   AS balance
FROM parties p
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
    FROM transactions
    WHERE entry_type = 'sale' AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) sal ON sal.party_id = p.id
LEFT JOIN (
    -- Cash sales: payment_account set → implicit same-day collection
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
    FROM transactions
    WHERE entry_type = 'sale' AND payment_account_id IS NOT NULL
      AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) cash_sal ON cash_sal.party_id = p.id
LEFT JOIN (
    SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) rec ON rec.party_id = p.id
LEFT JOIN (
    SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type = 'sales_discount' AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) disc ON disc.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
    FROM transactions
    WHERE entry_type = 'sales_return' AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) ret ON ret.party_id = p.id
WHERE p.type = 'customer';

GRANT SELECT ON v_customer_summary TO authenticated;

-- -----------------------------------------------------------------------------
-- Fix 3: v_supplier_summary — deduct cash purchases as an implicit credit
-- (matches the cash_purchase_payment logic in v_supplier_ledger from 035)
-- Also includes purchase_return in payments credit.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_supplier_summary CASCADE;
CREATE OR REPLACE VIEW v_supplier_summary AS
SELECT
    p.id        AS party_id,
    p.name      AS party_name,
    p.phone,
    p.address,
    p.status,
    p.opening_due + COALESCE(pur.total, 0)                        AS total_debit,
    COALESCE(cash_pur.total, 0)
        + COALESCE(pay.total,  0)
        + COALESCE(disc.total, 0)                                 AS total_credit,
    p.opening_due + COALESCE(pur.total,  0)
        - COALESCE(cash_pur.total, 0)
        - COALESCE(pay.total,  0)
        - COALESCE(disc.total, 0)                                 AS balance,
    COALESCE(pur.purchase_count, 0)                               AS purchase_count,
    pur.last_txn_date
FROM parties p
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total,
        COUNT(*)        AS purchase_count,
        MAX(entry_date) AS last_txn_date
    FROM transactions
    WHERE entry_type IN ('purchase','material_purchase') AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) pur ON pur.party_id = p.id
LEFT JOIN (
    -- Cash purchases: payment_account set → implicit same-day payment
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
    FROM transactions
    WHERE entry_type IN ('purchase','material_purchase')
      AND payment_account_id IS NOT NULL
      AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) cash_pur ON cash_pur.party_id = p.id
LEFT JOIN (
    SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type IN ('purchase_payment','supplier_advance','purchase_return')
      AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) pay ON pay.party_id = p.id
LEFT JOIN (
    SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type = 'purchase_discount' AND is_deleted = false
      AND COALESCE(status, 'posted') NOT IN ('draft','cancelled')
    GROUP BY party_id
) disc ON disc.party_id = p.id
WHERE p.type = 'supplier';

GRANT SELECT ON v_supplier_summary TO authenticated;

-- -----------------------------------------------------------------------------
-- Fix 4: v_dashboard — fix cash_pos (new entry types) + fix receivables/payables
-- (cash-sale/purchase deduction to match ledger views from 035).
-- Must DROP first because migration 024 added columns that CREATE OR REPLACE
-- cannot remove; we keep ALL 024 columns and fix the calculations.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS v_dashboard CASCADE;

CREATE OR REPLACE VIEW v_dashboard AS
WITH
-- Use v_cash_position (correct after the v_cashbook fix above) for cash totals
cash_pos AS (
    SELECT
        COALESCE(SUM(CASE WHEN type = 'cash' THEN balance ELSE 0 END), 0) AS cash_in_hand,
        COALESCE(SUM(CASE WHEN type = 'bank' THEN balance ELSE 0 END), 0) AS bank_balance
    FROM v_cash_position
    WHERE status = 'active'
),
today_sales AS (
    SELECT
        COALESCE(SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)), 0) AS amount,
        COALESCE(SUM(qty_out_kg), 0) AS kg
    FROM transactions
    WHERE entry_type = 'sale'
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
today_collections AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('customer_collection', 'customer_advance')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
today_expenses AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('expense', 'maintenance_expense', 'other_expense')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
today_prod_legacy AS (
    SELECT COALESCE(SUM(output_kg), 0) AS kg
    FROM production_log
    WHERE entry_date = fn_today_dhaka()
),
today_prod_batch AS (
    SELECT COALESCE(SUM(pi.output_kg), 0) AS kg
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.entry_date = fn_today_dhaka()
      AND pb.status = 'posted'
),
-- Receivables: net customer balance; deduct cash sales as implicit collection
receivables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(sal.total,      0)
        - COALESCE(cash_sal.total, 0)
        - COALESCE(rec.total,      0)
        - COALESCE(disc.total,     0)
        - COALESCE(ret.total,      0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false
          AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND payment_account_id IS NOT NULL
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) cash_sal ON cash_sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance')
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
-- Payables: net supplier balance; deduct cash purchases as implicit payment
payables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(pur.total,      0)
        - COALESCE(cash_pur.total, 0)
        - COALESCE(pay.total,      0)
        - COALESCE(dis.total,      0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type IN ('purchase','material_purchase')
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) pur ON pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type IN ('purchase','material_purchase')
          AND payment_account_id IS NOT NULL
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) cash_pur ON cash_pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('purchase_payment','supplier_advance','purchase_return')
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) pay ON pay.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'purchase_discount'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) dis ON dis.party_id = p.id
    WHERE p.type = 'supplier' AND p.status = 'active'
),
pending_rates AS (
    SELECT COUNT(*) AS cnt FROM transactions
    WHERE rate_status = 'pending' AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
pending_approvals AS (
    SELECT COUNT(*) AS cnt FROM transactions
    WHERE (status = 'pending_approval' OR status = 'draft') AND is_deleted = false
),
wire_stock AS (
    SELECT COALESCE(SUM(stock_value), 0) AS val,
           COALESCE(SUM(factory_stock + COALESCE(at_bhatti, 0)), 0) AS kg
    FROM v_product_stock
    WHERE type IN ('gi_wire','jhar_wire') AND status = 'active'
),
raw_stock AS (
    SELECT COALESCE(SUM(stock_value), 0) AS val
    FROM v_product_stock
    WHERE type IN ('black_wire','black_wire_pora','scrap') AND status = 'active'
),
zinc_stock AS (
    SELECT COALESCE(SUM(stock_value), 0) AS val
    FROM v_material_stock
    WHERE status = 'active'
),
bhatti_at AS (
    SELECT COALESCE(SUM(at_bhatti), 0) AS kg FROM v_product_stock WHERE status = 'active'
),
profit_mtd AS (
    SELECT
        COALESCE(SUM(CASE WHEN entry_type = 'sale'
            THEN COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)
            ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN entry_type IN ('purchase','material_purchase')
            THEN COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)
            ELSE 0 END), 0)
        - COALESCE(SUM(CASE WHEN entry_type IN ('expense','maintenance_expense','other_expense','wage_payment','outside_labour_payment')
            THEN COALESCE(amount_input, 0) ELSE 0 END), 0) AS net_profit
    FROM transactions
    WHERE entry_date >= date_trunc('month', fn_today_dhaka())::date
      AND entry_date <= fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
tod AS (SELECT fn_today_dhaka() AS d)
SELECT
    tod.d                                              AS today_date,
    cp.cash_in_hand,
    cp.bank_balance,
    cp.cash_in_hand + cp.bank_balance                  AS total_cash,
    ts.amount                                          AS today_sales_amount,
    ts.amount                                          AS today_sales,
    ts.kg                                              AS today_sales_kg,
    tc.amount                                          AS today_collections,
    te.amount                                          AS today_expenses,
    tpl.kg + tpb.kg                                    AS today_production_kg,
    r.total                                            AS receivables_total,
    p.total                                            AS payables_total,
    pr.cnt                                             AS pending_rate_count,
    pa.cnt                                             AS pending_approval_count,
    ws.val                                             AS wire_stock_value,
    ws.kg                                              AS total_wire_kg,
    rw.val                                             AS raw_stock_value,
    zs.val                                             AS zinc_stock_value,
    bt.kg                                              AS kg_at_bhatti,
    pm.net_profit                                      AS pl_net_profit_mtd,
    pm.net_profit                                      AS monthly_profit,
    r.total - p.total + cp.cash_in_hand + cp.bank_balance + ws.val + rw.val AS net_position,
    0                                                  AS integrity_issue_count
FROM tod
CROSS JOIN cash_pos        cp
CROSS JOIN today_sales     ts
CROSS JOIN today_collections tc
CROSS JOIN today_expenses  te
CROSS JOIN today_prod_legacy tpl
CROSS JOIN today_prod_batch  tpb
CROSS JOIN receivables     r
CROSS JOIN payables        p
CROSS JOIN pending_rates   pr
CROSS JOIN pending_approvals pa
CROSS JOIN wire_stock      ws
CROSS JOIN raw_stock       rw
CROSS JOIN zinc_stock      zs
CROSS JOIN bhatti_at       bt
CROSS JOIN profit_mtd      pm;

GRANT SELECT ON v_dashboard TO authenticated;

-- -----------------------------------------------------------------------------
-- Fix 5: fn_net_position() — missing entry types + status filter
-- Added: investor_capital_receipt, purchase_return to cash-in list
-- Added: material_purchase, investor_capital_refund, investor_return_payment
--        to cash-out list
-- Added: (status IS NULL OR status = 'posted') filter to skip draft/cancelled
-- Receivables/payables aligned with cash-sale/purchase deduction logic.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_net_position()
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
    v_cash_total        numeric := 0;
    v_stock_value       numeric := 0;
    v_receivables       numeric := 0;
    v_payables          numeric := 0;
    v_loans_outstanding numeric := 0;
BEGIN
    SELECT COALESCE(SUM(
        CASE
            WHEN t.entry_type IN (
                'sale','customer_collection','customer_advance','other_receipt',
                'other_income','opening_balance','loan_received',
                'investor_capital_receipt','purchase_return'
            ) AND t.payment_account_id IS NOT NULL
              AND (t.status IS NULL OR t.status = 'posted')
            THEN COALESCE(t.amount_input,
                 CASE
                     WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                     WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                     ELSE 0
                 END) - COALESCE(t.discount, 0)
            ELSE 0
        END
        -
        CASE
            WHEN t.entry_type IN (
                'purchase','purchase_payment','supplier_advance','wage_payment',
                'worker_advance','worker_bonus','worker_donation',
                'outside_labour_advance','outside_labour_payment','expense',
                'maintenance_expense','other_expense','loan_installment',
                'other_payment','job_work_payment','sales_return',
                'material_purchase','investor_capital_refund','investor_return_payment'
            ) AND t.payment_account_id IS NOT NULL
              AND (t.status IS NULL OR t.status = 'posted')
            THEN COALESCE(t.amount_input,
                 CASE
                     WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                     WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                     ELSE 0
                 END) - COALESCE(t.discount, 0)
            ELSE 0
        END
    ), 0)
    INTO v_cash_total
    FROM transactions t
    WHERE t.is_deleted = false;

    SELECT COALESCE(SUM(
        (
            p.opening_qty
            + COALESCE(pur.qty_in,  0)
            + COALESCE(po.kg,       0)
            + COALESCE(br.kg,       0)
            + COALESCE(sr.kg,       0)
            - COALESCE(sal.qty_out, 0)
            - COALESCE(bu.kg,       0)
            - COALESCE(bs.kg,       0)
        )
        * CASE
            WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
            THEN (p.opening_qty * p.opening_rate + COALESCE(apc.total_purchase_value, 0))
                 / (p.opening_qty + COALESCE(pur.qty_in, 0))
            ELSE p.opening_rate
          END
    ), 0)
    INTO v_stock_value
    FROM products p
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg) AS qty_in
        FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false GROUP BY product_id
    ) pur ON pur.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_out_kg) AS qty_out
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false GROUP BY product_id
    ) sal ON sal.product_id = p.id
    LEFT JOIN (
        SELECT pl.source_product_id AS product_id,
            SUM(CASE
                WHEN pr.type = 'gi_wire'  THEN pl.output_kg * (1.0 - COALESCE(pr.coating_kg_per_1000,0)/1000.0)
                WHEN pr.type = 'jhar_wire' THEN pl.output_kg - COALESCE(pl.lead_kg, 0)
                ELSE 0
            END) AS kg
        FROM production_log pl JOIN products pr ON pr.id = pl.product_id
        WHERE pl.source_product_id IS NOT NULL
        GROUP BY pl.source_product_id
    ) bu ON bu.product_id = p.id
    LEFT JOIN (SELECT product_id, SUM(output_kg) AS kg FROM production_log GROUP BY product_id)
        po ON po.product_id = p.id
    LEFT JOIN (SELECT product_id, SUM(sent_kg)     AS kg FROM bhatti_log GROUP BY product_id)
        bs ON bs.product_id = p.id
    LEFT JOIN (SELECT product_id, SUM(returned_kg) AS kg FROM bhatti_log GROUP BY product_id)
        br ON br.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg) AS kg
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false GROUP BY product_id
    ) sr ON sr.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg * COALESCE(rate,0)) AS total_purchase_value
        FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false AND qty_in_kg > 0
        GROUP BY product_id
    ) apc ON apc.product_id = p.id
    WHERE p.status = 'active';

    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(sal.total,      0)
        - COALESCE(cash_sal.total, 0)
        - COALESCE(rec.total,      0)
        - COALESCE(disc.total,     0)
        - COALESCE(ret.total,      0),
        0
    )), 0)
    INTO v_receivables
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate,0)) - COALESCE(discount,0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false
          AND COALESCE(status,'posted') NOT IN ('draft','cancelled') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate,0)) - COALESCE(discount,0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND payment_account_id IS NOT NULL
          AND is_deleted = false AND COALESCE(status,'posted') NOT IN ('draft','cancelled')
        GROUP BY party_id
    ) cash_sal ON cash_sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance')
          AND is_deleted = false AND COALESCE(status,'posted') NOT IN ('draft','cancelled')
        GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false
          AND COALESCE(status,'posted') NOT IN ('draft','cancelled') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0))) AS total
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false
          AND COALESCE(status,'posted') NOT IN ('draft','cancelled') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active';

    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(pur.total,      0)
        - COALESCE(cash_pur.total, 0)
        - COALESCE(pay.total,      0)
        - COALESCE(disc.total,     0),
        0
    )), 0)
    INTO v_payables
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0))) AS total
        FROM transactions WHERE entry_type IN ('purchase','material_purchase') AND is_deleted = false
          AND COALESCE(status,'posted') NOT IN ('draft','cancelled') GROUP BY party_id
    ) pur ON pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0)) - COALESCE(discount,0)) AS total
        FROM transactions WHERE entry_type IN ('purchase','material_purchase')
          AND payment_account_id IS NOT NULL AND is_deleted = false
          AND COALESCE(status,'posted') NOT IN ('draft','cancelled') GROUP BY party_id
    ) cash_pur ON cash_pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type IN ('purchase_payment','supplier_advance','purchase_return')
          AND is_deleted = false AND COALESCE(status,'posted') NOT IN ('draft','cancelled')
        GROUP BY party_id
    ) pay ON pay.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type = 'purchase_discount' AND is_deleted = false
          AND COALESCE(status,'posted') NOT IN ('draft','cancelled') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    WHERE p.type = 'supplier' AND p.status = 'active';

    SELECT COALESCE(SUM(l.principal - COALESCE(repaid.total_repaid, 0)), 0)
    INTO v_loans_outstanding
    FROM loans l
    LEFT JOIN (
        SELECT reference, SUM(COALESCE(amount_input,0)) AS total_repaid
        FROM transactions WHERE entry_type = 'loan_installment' AND is_deleted = false
        GROUP BY reference
    ) repaid ON repaid.reference = l.reference_id
    WHERE l.loan_type IN ('received','samity') AND l.status = 'active';

    RETURN v_cash_total + v_stock_value + v_receivables
           - v_payables - v_loans_outstanding;
END;
$$;
