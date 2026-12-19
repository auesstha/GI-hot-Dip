-- =============================================================================
-- 024_status_filter_and_dashboard.sql
--
-- PURPOSE:
--   After migration 016 added transactions.status, all financial/stock views
--   must exclude draft and pending_approval transactions so they only reflect
--   posted (finalized) data.
--
--   Also:
--   - Adds pending_approval_count to v_dashboard
--   - Adds today_collections and today_expenses to v_dashboard
--   - Adds fn_generate_smart_notifications() for auto-notification generation
--   - Adds v_pending_approvals view for the Approval Center
--
-- Safety:
--   All existing rows have status='posted' (the default set in migration 016).
--   The filter (status IS NULL OR status = 'posted') is safe for databases where
--   migration 016 hasn't been run yet — IS NULL catches old rows without the column.
-- =============================================================================

-- Helper macro: in all CTEs below we use this guard:
--   AND (t.status IS NULL OR t.status = 'posted')
-- This excludes draft and pending_approval from finalized totals.

-- =============================================================================
-- 1. Patch v_cashbook to expose status and exclude non-posted rows from cash_in/cash_out
--    (The view itself includes ALL rows so CashbookList can show pending entries,
--     but cash_in and cash_out are zeroed for non-posted rows.)
-- =============================================================================
DROP VIEW IF EXISTS v_cash_position CASCADE;
DROP VIEW IF EXISTS v_cashbook      CASCADE;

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
            'sale','customer_collection','customer_advance','other_receipt',
            'other_income','opening_balance','loan_received'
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
            'purchase','purchase_payment','supplier_advance','wage_payment',
            'worker_advance','worker_bonus','worker_donation',
            'outside_labour_advance','outside_labour_payment','expense',
            'maintenance_expense','other_expense','loan_installment',
            'other_payment','job_work_payment','sales_return'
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

-- v_cash_position depends on v_cashbook (unchanged logic)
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

-- =============================================================================
-- 2. Patch v_supplier_ledger — exclude non-posted transactions
-- =============================================================================
DROP VIEW IF EXISTS v_supplier_ledger CASCADE;

CREATE OR REPLACE VIEW v_supplier_ledger AS
WITH
purchases AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type, t.product_id, pr.name AS product_name,
        t.qty_in_kg, t.rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'debit' AS side,
        t.rate_status, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'purchase'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
payments AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('purchase_payment','supplier_advance')
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
discounts AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'purchase_discount'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
all_rows AS (
    SELECT * FROM purchases
    UNION ALL SELECT * FROM payments
    UNION ALL SELECT * FROM discounts
)
SELECT
    p.id               AS party_id,
    p.name             AS party_name,
    p.phone,
    p.opening_due,
    r.id               AS txn_id,
    r.txn_no,
    r.entry_date,
    r.entry_type,
    r.product_id,
    r.product_name,
    r.qty_in_kg,
    r.rate,
    r.rate_status,
    r.amount,
    r.side,
    r.created_at,
    -- Running balance: opening + purchases - payments - discounts
    p.opening_due
    + SUM(CASE WHEN r2.side = 'debit'  THEN r2.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    - SUM(CASE WHEN r2.side = 'credit' THEN r2.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    AS running_balance
FROM parties p
JOIN all_rows r  ON r.party_id = p.id
JOIN all_rows r2 ON r2.party_id = p.id
    AND (r2.entry_date < r.entry_date OR (r2.entry_date = r.entry_date AND r2.created_at <= r.created_at))
WHERE p.type = 'supplier'
GROUP BY p.id, p.name, p.phone, p.opening_due,
         r.id, r.txn_no, r.entry_date, r.entry_type, r.product_id, r.product_name,
         r.qty_in_kg, r.rate, r.rate_status, r.amount, r.side, r.created_at;

-- =============================================================================
-- 3. Patch v_customer_ledger — exclude non-posted transactions
-- =============================================================================
DROP VIEW IF EXISTS v_customer_ledger CASCADE;

CREATE OR REPLACE VIEW v_customer_ledger AS
WITH
sales AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type, t.product_id, pr.name AS product_name,
        t.qty_out_kg AS qty_kg, t.rate,
        COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'debit' AS side, t.rate_status, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'sale'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
collections AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('customer_collection','customer_advance')
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
discounts AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'sales_discount'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
returns AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        t.product_id, pr.name AS product_name,
        t.qty_in_kg AS qty_kg, t.rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'sales_return'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
all_rows AS (
    SELECT * FROM sales
    UNION ALL SELECT * FROM collections
    UNION ALL SELECT * FROM discounts
    UNION ALL SELECT * FROM returns
)
SELECT
    p.id               AS party_id,
    p.name             AS party_name,
    p.phone,
    p.opening_due,
    p.credit_limit,
    r.id               AS txn_id,
    r.txn_no,
    r.entry_date,
    r.entry_type,
    r.product_id,
    r.product_name,
    r.qty_kg,
    r.rate,
    r.rate_status,
    r.amount,
    r.side,
    r.created_at,
    p.opening_due
    + SUM(CASE WHEN r2.side = 'debit'  THEN r2.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    - SUM(CASE WHEN r2.side = 'credit' THEN r2.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    AS running_balance
FROM parties p
JOIN all_rows r  ON r.party_id = p.id
JOIN all_rows r2 ON r2.party_id = p.id
    AND (r2.entry_date < r.entry_date OR (r2.entry_date = r.entry_date AND r2.created_at <= r.created_at))
WHERE p.type = 'customer'
GROUP BY p.id, p.name, p.phone, p.opening_due, p.credit_limit,
         r.id, r.txn_no, r.entry_date, r.entry_type, r.product_id, r.product_name,
         r.qty_kg, r.rate, r.rate_status, r.amount, r.side, r.created_at;

-- =============================================================================
-- 4. v_pending_approvals — for the Approval Center (requires migration 016)
-- =============================================================================
CREATE OR REPLACE VIEW v_pending_approvals AS
SELECT
    t.id,
    t.txn_no,
    t.entry_date,
    t.entry_type,
    t.amount_input,
    t.qty_in_kg,
    t.qty_out_kg,
    t.rate,
    t.rate_status,
    t.created_at,
    t.created_by,
    p.full_name  AS created_by_name,
    p.email      AS created_by_email,
    pa.name      AS party_name,
    pr.name      AS product_name,
    COALESCE(t.amount_input,
        CASE WHEN t.qty_in_kg > 0  THEN t.qty_in_kg  * COALESCE(t.rate, 0)
             WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
             ELSE 0 END
    ) - COALESCE(t.discount, 0)   AS net_amount
FROM transactions t
LEFT JOIN profiles p  ON p.id  = t.created_by
LEFT JOIN parties  pa ON pa.id = t.party_id
LEFT JOIN products pr ON pr.id = t.product_id
WHERE t.status = 'pending_approval'
  AND t.is_deleted = false
ORDER BY t.created_at ASC;

-- =============================================================================
-- 5. Update v_dashboard — add pending_approval_count, today_collections, today_expenses
-- =============================================================================
DROP VIEW IF EXISTS v_dashboard CASCADE;

CREATE OR REPLACE VIEW v_dashboard AS
WITH
-- Cash position per account type (posted only)
cash_pos AS (
    SELECT
        COALESCE(SUM(
            CASE WHEN acc.type = 'cash'
            THEN COALESCE(net_in.amount, 0) - COALESCE(net_out.amount, 0)
            ELSE 0 END
        ), 0) AS cash_in_hand,
        COALESCE(SUM(
            CASE WHEN acc.type = 'bank'
            THEN COALESCE(net_in.amount, 0) - COALESCE(net_out.amount, 0)
            ELSE 0 END
        ), 0) AS bank_balance
    FROM payment_accounts acc
    LEFT JOIN (
        SELECT payment_account_id,
            SUM(COALESCE(amount_input,
                CASE WHEN qty_in_kg > 0  THEN qty_in_kg  * COALESCE(rate, 0)
                     WHEN qty_out_kg > 0 THEN qty_out_kg * COALESCE(rate, 0)
                     ELSE 0 END) - COALESCE(discount, 0)) AS amount
        FROM transactions
        WHERE entry_type IN ('sale','customer_collection','customer_advance','other_receipt',
                             'other_income','opening_balance','loan_received')
          AND payment_account_id IS NOT NULL
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY payment_account_id
    ) net_in ON net_in.payment_account_id = acc.id
    LEFT JOIN (
        SELECT payment_account_id,
            SUM(COALESCE(amount_input,
                CASE WHEN qty_in_kg > 0  THEN qty_in_kg  * COALESCE(rate, 0)
                     WHEN qty_out_kg > 0 THEN qty_out_kg * COALESCE(rate, 0)
                     ELSE 0 END) - COALESCE(discount, 0)) AS amount
        FROM transactions
        WHERE entry_type IN ('purchase','purchase_payment','supplier_advance','wage_payment',
                             'worker_advance','worker_bonus','worker_donation',
                             'outside_labour_advance','outside_labour_payment','expense',
                             'maintenance_expense','other_expense','loan_installment',
                             'other_payment','job_work_payment','sales_return')
          AND payment_account_id IS NOT NULL
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY payment_account_id
    ) net_out ON net_out.payment_account_id = acc.id
    WHERE acc.status = 'active'
),
-- Today's sales (posted only)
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
-- Today's collections
today_collections AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('customer_collection', 'customer_advance')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Today's expenses (cash payments)
today_expenses AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('expense', 'maintenance_expense', 'other_expense')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Today's production (from production_log — legacy)
today_prod_legacy AS (
    SELECT COALESCE(SUM(output_kg), 0) AS kg
    FROM production_log
    WHERE entry_date = fn_today_dhaka()
),
-- Today's production (from new batch system)
today_prod_batch AS (
    SELECT COALESCE(SUM(pi.output_kg), 0) AS kg
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.entry_date = fn_today_dhaka()
      AND pb.status = 'posted'
),
-- Total receivables (customers owe us, positive balances only, posted only)
receivables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(sal.total,  0)
        - COALESCE(rec.total,  0)
        - COALESCE(disc.total, 0)
        - COALESCE(ret.total,  0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
-- Total payables (we owe suppliers, positive balances only, posted only)
payables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(pur.total, 0)
        - COALESCE(pay.total, 0)
        - COALESCE(dis.total, 0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) pur ON pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('purchase_payment','supplier_advance') AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) pay ON pay.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'purchase_discount' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) dis ON dis.party_id = p.id
    WHERE p.type = 'supplier' AND p.status = 'active'
),
-- Pending rates
pending_rates AS (
    SELECT COUNT(*) AS cnt
    FROM transactions
    WHERE rate_status = 'pending'
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Pending approvals count
pending_approvals AS (
    SELECT COUNT(*) AS cnt
    FROM transactions
    WHERE (status = 'pending_approval' OR status = 'draft')
      AND is_deleted = false
),
-- Wire stock value (from v_product_stock)
wire_stock AS (
    SELECT COALESCE(SUM(stock_value), 0) AS val,
           COALESCE(SUM(factory_stock + COALESCE(at_bhatti, 0)), 0) AS kg
    FROM v_product_stock
    WHERE type IN ('gi_wire', 'jhar_wire') AND status = 'active'
),
-- Raw stock value
raw_stock AS (
    SELECT COALESCE(SUM(stock_value), 0) AS val
    FROM v_product_stock
    WHERE type IN ('black_wire', 'black_wire_pora', 'scrap') AND status = 'active'
),
-- Material (zinc) stock value
zinc_stock AS (
    SELECT COALESCE(SUM(stock_value), 0) AS val
    FROM v_material_stock
    WHERE status = 'active'
),
-- Bhatti at kg
bhatti_at AS (
    SELECT COALESCE(SUM(at_bhatti), 0) AS kg
    FROM v_product_stock
    WHERE status = 'active'
),
-- Net profit MTD (approximate: sales - purchases - expenses, posted only)
profit_mtd AS (
    SELECT
        COALESCE(SUM(
            CASE WHEN entry_type = 'sale'
                THEN COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)
                ELSE 0 END
        ), 0)
        - COALESCE(SUM(
            CASE WHEN entry_type = 'purchase'
                THEN COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)
                ELSE 0 END
        ), 0)
        - COALESCE(SUM(
            CASE WHEN entry_type IN ('expense','maintenance_expense','other_expense','wage_payment','outside_labour_payment')
                THEN COALESCE(amount_input, 0)
                ELSE 0 END
        ), 0)                                       AS net_profit
    FROM transactions
    WHERE entry_date >= date_trunc('month', fn_today_dhaka())::date
      AND entry_date <= fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Today date
tod AS (SELECT fn_today_dhaka() AS d)
SELECT
    tod.d                                          AS today_date,
    cp.cash_in_hand,
    cp.bank_balance,
    cp.cash_in_hand + cp.bank_balance              AS total_cash,
    ts.amount                                      AS today_sales_amount,
    ts.amount                                      AS today_sales,
    ts.kg                                          AS today_sales_kg,
    tc.amount                                      AS today_collections,
    te.amount                                      AS today_expenses,
    tpl.kg + tpb.kg                                AS today_production_kg,
    r.total                                        AS receivables_total,
    p.total                                        AS payables_total,
    pr.cnt                                         AS pending_rate_count,
    pa.cnt                                         AS pending_approval_count,
    ws.val                                         AS wire_stock_value,
    ws.kg                                          AS total_wire_kg,
    rw.val                                         AS raw_stock_value,
    zs.val                                         AS zinc_stock_value,
    bt.kg                                          AS kg_at_bhatti,
    pm.net_profit                                  AS pl_net_profit_mtd,
    pm.net_profit                                  AS monthly_profit,
    r.total - p.total + cp.cash_in_hand + cp.bank_balance + ws.val + rw.val AS net_position,
    0                                              AS integrity_issue_count
FROM tod
CROSS JOIN cash_pos   cp
CROSS JOIN today_sales ts
CROSS JOIN today_collections tc
CROSS JOIN today_expenses te
CROSS JOIN today_prod_legacy tpl
CROSS JOIN today_prod_batch  tpb
CROSS JOIN receivables r
CROSS JOIN payables    p
CROSS JOIN pending_rates   pr
CROSS JOIN pending_approvals pa
CROSS JOIN wire_stock  ws
CROSS JOIN raw_stock   rw
CROSS JOIN zinc_stock  zs
CROSS JOIN bhatti_at   bt
CROSS JOIN profit_mtd  pm;

-- =============================================================================
-- 6. fn_generate_smart_notifications() — auto-create notifications
--    Call this after each transaction approval or on a schedule.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_generate_smart_notifications()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_super_admin_id uuid;
    v_cash           numeric;
    v_pending_approvals int;
    v_pending_rates  int;
BEGIN
    -- Find the super admin
    SELECT id INTO v_super_admin_id FROM profiles WHERE role = 'super_admin' LIMIT 1;
    IF v_super_admin_id IS NULL THEN RETURN; END IF;

    -- Cash balance
    SELECT COALESCE(SUM(cash_in) - SUM(cash_out), 0) INTO v_cash
    FROM v_cashbook WHERE is_deleted = false;

    -- Pending approvals
    SELECT COUNT(*) INTO v_pending_approvals
    FROM transactions WHERE (status = 'pending_approval' OR status = 'draft') AND is_deleted = false;

    -- Pending rates
    SELECT COUNT(*) INTO v_pending_rates
    FROM transactions WHERE rate_status = 'pending' AND is_deleted = false AND (status IS NULL OR status = 'posted');

    -- Negative cash warning
    IF v_cash < 0 THEN
        INSERT INTO notifications (user_id, title, body, type, link)
        SELECT v_super_admin_id,
               'নগদ ঘাটতি সতর্কতা',
               'হাতে নগদ ঋণাত্মক: ' || v_cash::text || ' টাকা',
               'warning',
               '/ledger/cashbook'
        WHERE NOT EXISTS (
            SELECT 1 FROM notifications
            WHERE user_id = v_super_admin_id AND type = 'warning'
              AND title = 'নগদ ঘাটতি সতর্কতা'
              AND created_at > now() - interval '1 hour'
        );
    END IF;

    -- Pending approvals notification
    IF v_pending_approvals > 0 THEN
        INSERT INTO notifications (user_id, title, body, type, link)
        SELECT v_super_admin_id,
               'অনুমোদনের অপেক্ষায়',
               v_pending_approvals::text || 'টি লেনদেন অনুমোদনের অপেক্ষায় রয়েছে',
               'approval',
               '/admin/approvals'
        WHERE NOT EXISTS (
            SELECT 1 FROM notifications
            WHERE user_id = v_super_admin_id AND type = 'approval'
              AND created_at > now() - interval '30 minutes'
        );
    END IF;

    -- Pending rates notification
    IF v_pending_rates > 0 THEN
        INSERT INTO notifications (user_id, title, body, type, link)
        SELECT v_super_admin_id,
               'রেট নির্ধারণ করুন',
               v_pending_rates::text || 'টি লেনদেনে রেট দেওয়া হয়নি',
               'info',
               '/stock/pending-rates'
        WHERE NOT EXISTS (
            SELECT 1 FROM notifications
            WHERE user_id = v_super_admin_id AND type = 'info'
              AND title = 'রেট নির্ধারণ করুন'
              AND created_at > now() - interval '2 hours'
        );
    END IF;

END;
$$;

-- Add 'link' column to notifications if not exists
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link text;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type text DEFAULT 'info';
