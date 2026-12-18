-- =============================================================================
-- 004_views.sql
-- AMA Metal GI Wire Factory — All Views
-- Run AFTER 001_tables.sql, 002_functions.sql, 003_rls.sql
--
-- Dependency order (most dependent LAST):
--   v_production_derived
--   v_product_avg_cost
--   v_product_stock         (depends on v_production_derived)
--   v_material_stock
--   v_supplier_ledger
--   v_customer_ledger
--   v_supplier_summary
--   v_customer_summary
--   v_worker_ledger
--   v_outside_labour_ledger
--   v_driver_ledger
--   v_bhatti_owner_ledger
--   v_loan_outstanding
--   v_investor_ledger
--   v_weekly_payroll
--   v_monthly_payroll
--   v_weekly_wage_bill      (depends on v_weekly_payroll)
--   v_production_daily      (depends on v_production_derived, v_product_avg_cost)
--   v_production_monthly    (depends on v_production_derived)
--   v_cashbook
--   v_cash_position         (depends on v_cashbook)
--   v_pending_rates
--   v_dashboard             (LAST — subqueries only, no view references in CTEs
--                            except those already defined above)
-- =============================================================================

-- Drop all in reverse dependency order first
DROP VIEW IF EXISTS v_dashboard               CASCADE;
DROP VIEW IF EXISTS v_pending_rates           CASCADE;
DROP VIEW IF EXISTS v_cash_position           CASCADE;
DROP VIEW IF EXISTS v_cashbook                CASCADE;
DROP VIEW IF EXISTS v_weekly_wage_bill        CASCADE;
DROP VIEW IF EXISTS v_monthly_payroll         CASCADE;
DROP VIEW IF EXISTS v_weekly_payroll          CASCADE;
DROP VIEW IF EXISTS v_production_monthly      CASCADE;
DROP VIEW IF EXISTS v_production_daily        CASCADE;
DROP VIEW IF EXISTS v_loan_outstanding        CASCADE;
DROP VIEW IF EXISTS v_investor_ledger         CASCADE;
DROP VIEW IF EXISTS v_bhatti_owner_ledger     CASCADE;
DROP VIEW IF EXISTS v_driver_ledger           CASCADE;
DROP VIEW IF EXISTS v_outside_labour_ledger   CASCADE;
DROP VIEW IF EXISTS v_worker_ledger           CASCADE;
DROP VIEW IF EXISTS v_customer_summary        CASCADE;
DROP VIEW IF EXISTS v_supplier_summary        CASCADE;
DROP VIEW IF EXISTS v_customer_ledger         CASCADE;
DROP VIEW IF EXISTS v_supplier_ledger         CASCADE;
DROP VIEW IF EXISTS v_material_stock          CASCADE;
DROP VIEW IF EXISTS v_product_stock           CASCADE;
DROP VIEW IF EXISTS v_product_avg_cost        CASCADE;
DROP VIEW IF EXISTS v_production_derived      CASCADE;

-- =============================================================================
-- v_production_derived
-- Per production_log row: computes bw_used_kg based on product type
-- =============================================================================
CREATE OR REPLACE VIEW v_production_derived AS
SELECT
    pl.id,
    pl.entry_date,
    pl.product_id,
    pl.source_product_id,
    pl.output_kg,
    pl.lead_kg,
    pl.note,
    pl.created_by,
    p.type                AS product_type,
    p.name                AS product_name,
    p.coating_kg_per_1000,
    CASE
        WHEN p.type = 'gi_wire'
            THEN pl.output_kg * (1.0 - COALESCE(p.coating_kg_per_1000, 0) / 1000.0)
        WHEN p.type = 'jhar_wire'
            THEN pl.output_kg - COALESCE(pl.lead_kg, 0)
        ELSE 0
    END                   AS bw_used_kg,
    CASE
        WHEN p.type = 'gi_wire'
            THEN pl.output_kg * COALESCE(p.coating_kg_per_1000, 0) / 1000.0
        ELSE 0
    END                   AS coating_used_kg,
    sp.name               AS source_product_name,
    sp.type               AS source_product_type
FROM production_log pl
JOIN products p   ON p.id  = pl.product_id
LEFT JOIN products sp ON sp.id = pl.source_product_id;

-- =============================================================================
-- v_product_avg_cost
-- Weighted average purchase price per product (opening + purchases)
-- =============================================================================
CREATE OR REPLACE VIEW v_product_avg_cost AS
SELECT
    p.id                AS product_id,
    p.code,
    p.name,
    p.type,
    p.opening_qty,
    p.opening_rate,
    COALESCE(SUM(t.qty_in_kg), 0)                             AS total_purchased_kg,
    COALESCE(SUM(t.qty_in_kg * COALESCE(t.rate, 0)), 0)       AS total_purchase_value,
    CASE
        WHEN (p.opening_qty + COALESCE(SUM(t.qty_in_kg), 0)) > 0
        THEN (
            (p.opening_qty * p.opening_rate)
            + COALESCE(SUM(t.qty_in_kg * COALESCE(t.rate, 0)), 0)
        ) / (p.opening_qty + COALESCE(SUM(t.qty_in_kg), 0))
        ELSE p.opening_rate
    END                 AS avg_purchase_rate
FROM products p
LEFT JOIN transactions t ON t.product_id = p.id
    AND t.entry_type = 'purchase'
    AND t.is_deleted = false
    AND t.qty_in_kg  > 0
GROUP BY
    p.id, p.code, p.name, p.type,
    p.opening_qty, p.opening_rate;

-- =============================================================================
-- v_product_stock
-- Per product: factory_stock, at_bhatti, total, avg_purchase_rate, stock_value
-- =============================================================================
CREATE OR REPLACE VIEW v_product_stock AS
WITH
purchases AS (
    SELECT product_id, SUM(qty_in_kg) AS qty_in
    FROM transactions
    WHERE entry_type = 'purchase' AND is_deleted = false
    GROUP BY product_id
),
sales AS (
    SELECT product_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type = 'sale' AND is_deleted = false
    GROUP BY product_id
),
sales_returns AS (
    SELECT product_id, SUM(qty_in_kg) AS qty_in
    FROM transactions
    WHERE entry_type = 'sales_return' AND is_deleted = false
    GROUP BY product_id
),
bw_used AS (
    -- Black wire consumed in production (reduces BW stock)
    SELECT
        source_product_id AS product_id,
        SUM(bw_used_kg)   AS kg
    FROM v_production_derived
    WHERE source_product_id IS NOT NULL
    GROUP BY source_product_id
),
prod_out AS (
    -- GI/Jhar wire produced = increases that product's stock
    SELECT product_id, SUM(output_kg) AS kg
    FROM production_log
    GROUP BY product_id
),
bhatti_sent AS (
    SELECT product_id, SUM(sent_kg) AS kg
    FROM bhatti_log
    GROUP BY product_id
),
bhatti_returned AS (
    SELECT product_id, SUM(returned_kg) AS kg
    FROM bhatti_log
    GROUP BY product_id
),
bhatti_at AS (
    SELECT product_id,
        SUM(sent_kg - COALESCE(returned_kg, 0)) AS at_bhatti_kg
    FROM bhatti_log
    GROUP BY product_id
),
purchase_value AS (
    SELECT product_id,
        SUM(qty_in_kg * COALESCE(rate, 0)) AS total_value
    FROM transactions
    WHERE entry_type = 'purchase' AND is_deleted = false AND qty_in_kg > 0
    GROUP BY product_id
)
SELECT
    p.id                                        AS id,
    p.id                                        AS product_id,
    p.code,
    p.name,
    p.type,
    p.size,
    p.unit,
    p.status,
    -- Factory stock = opening + purchased + produced_out + bhatti_returned + sales_returned
    --                - sold - bw_used_in_production - sent_to_bhatti
    p.opening_qty
        + COALESCE(pur.qty_in,  0)
        + COALESCE(po.kg,       0)
        + COALESCE(br.kg,       0)
        + COALESCE(sr.qty_in,   0)
        - COALESCE(sal.qty_out, 0)
        - COALESCE(bu.kg,       0)
        - COALESCE(bs.kg,       0)
                                                AS factory_stock,
    COALESCE(ba.at_bhatti_kg, 0)               AS at_bhatti,
    -- Total (factory + at bhatti)
    p.opening_qty
        + COALESCE(pur.qty_in,  0)
        + COALESCE(po.kg,       0)
        + COALESCE(br.kg,       0)
        + COALESCE(sr.qty_in,   0)
        - COALESCE(sal.qty_out, 0)
        - COALESCE(bu.kg,       0)
        - COALESCE(bs.kg,       0)
        + COALESCE(ba.at_bhatti_kg, 0)
                                                AS total_stock,
    -- Weighted avg purchase rate
    CASE
        WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
        THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
             / (p.opening_qty + COALESCE(pur.qty_in, 0))
        ELSE p.opening_rate
    END                                         AS avg_cost,
    -- Stock value (factory stock × avg rate)
    (
        p.opening_qty
            + COALESCE(pur.qty_in,  0)
            + COALESCE(po.kg,       0)
            + COALESCE(br.kg,       0)
            + COALESCE(sr.qty_in,   0)
            - COALESCE(sal.qty_out, 0)
            - COALESCE(bu.kg,       0)
            - COALESCE(bs.kg,       0)
    )
    * CASE
        WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
        THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
             / (p.opening_qty + COALESCE(pur.qty_in, 0))
        ELSE p.opening_rate
      END                                       AS stock_value
FROM products p
LEFT JOIN purchases       pur ON pur.product_id = p.id
LEFT JOIN sales           sal ON sal.product_id = p.id
LEFT JOIN sales_returns   sr  ON sr.product_id  = p.id
LEFT JOIN bw_used         bu  ON bu.product_id  = p.id
LEFT JOIN prod_out        po  ON po.product_id  = p.id
LEFT JOIN bhatti_sent     bs  ON bs.product_id  = p.id
LEFT JOIN bhatti_returned br  ON br.product_id  = p.id
LEFT JOIN bhatti_at       ba  ON ba.product_id  = p.id
LEFT JOIN purchase_value  pv  ON pv.product_id  = p.id;

-- =============================================================================
-- v_material_stock
-- Per material: stock_qty, weighted_avg_cost, stock_value, is_negative
-- =============================================================================
CREATE OR REPLACE VIEW v_material_stock AS
WITH
mat_purchases AS (
    SELECT
        material_id,
        SUM(qty_in_kg)                       AS qty_in,
        SUM(qty_in_kg * COALESCE(rate, 0))   AS value_in
    FROM transactions
    WHERE entry_type  = 'purchase'
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
),
mat_issues AS (
    SELECT
        material_id,
        SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type  = 'material_issue'
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
)
SELECT
    m.id,
    m.name,
    m.unit,
    m.category,
    m.status,
    m.opening_qty,
    m.opening_rate,
    m.opening_qty
        + COALESCE(mp.qty_in,  0)
        - COALESCE(mi.qty_out, 0)                       AS stock_qty,
    CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
    END                                                 AS weighted_avg_cost,
    (
        m.opening_qty
            + COALESCE(mp.qty_in,  0)
            - COALESCE(mi.qty_out, 0)
    )
    * CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
      END                                               AS stock_value,
    (m.opening_qty + COALESCE(mp.qty_in, 0) - COALESCE(mi.qty_out, 0)) < 0
                                                        AS is_negative
FROM materials m
LEFT JOIN mat_purchases mp ON mp.material_id = m.id
LEFT JOIN mat_issues    mi ON mi.material_id = m.id;

-- =============================================================================
-- v_supplier_ledger
-- Per supplier: running balance of purchases, payments, discounts
-- Balance positive = we owe them; negative = we have an advance/overpayment
-- =============================================================================
CREATE OR REPLACE VIEW v_supplier_ledger AS
WITH ledger_rows AS (
    -- Opening due row
    SELECT
        p.id            AS party_id,
        p.name          AS party_name,
        p.phone,
        p.type          AS party_type,
        NULL::uuid      AS txn_id,
        NULL::text      AS txn_no,
        NULL::date      AS entry_date,
        'opening_due'   AS entry_type,
        NULL::text      AS description,
        NULL::text      AS rate_status,
        p.opening_due   AS debit,
        0::numeric      AS credit,
        0               AS sort_order
    FROM parties p
    WHERE p.type = 'supplier'

    UNION ALL

    -- Purchase: increases what we owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.type,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        t.rate_status,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) AS debit,
        0::numeric,
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type = 'purchase'
      AND t.is_deleted = false
      AND p.type       = 'supplier'

    UNION ALL

    -- Payment / advance: decreases what we owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.type,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        t.rate_status,
        0::numeric,
        COALESCE(t.amount_input, 0),
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type IN ('purchase_payment','supplier_advance')
      AND t.is_deleted = false
      AND p.type       = 'supplier'

    UNION ALL

    -- Purchase discount: decreases what we owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.type,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        t.rate_status,
        0::numeric,
        COALESCE(t.amount_input, 0),
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type = 'purchase_discount'
      AND t.is_deleted = false
      AND p.type       = 'supplier'
)
SELECT
    party_id,
    party_name,
    phone,
    txn_id,
    txn_id  AS id,
    txn_no,
    entry_date,
    entry_type,
    description,
    rate_status,
    debit,
    credit,
    SUM(debit - credit) OVER (
        PARTITION BY party_id
        ORDER BY sort_order, entry_date, txn_no
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS running_balance
FROM ledger_rows;

-- =============================================================================
-- v_customer_ledger
-- Per customer: opening + sales − receipts − discounts − returns
-- Balance positive = they owe us
-- =============================================================================
CREATE OR REPLACE VIEW v_customer_ledger AS
WITH ledger_rows AS (
    -- Opening due
    SELECT
        p.id            AS party_id,
        p.name          AS party_name,
        p.phone,
        p.credit_limit,
        NULL::uuid      AS txn_id,
        NULL::text      AS txn_no,
        NULL::date      AS entry_date,
        'opening_due'   AS entry_type,
        NULL::text      AS description,
        p.opening_due   AS debit,
        0::numeric      AS credit,
        0               AS sort_order
    FROM parties p
    WHERE p.type = 'customer'

    UNION ALL

    -- Sale: increases what they owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.credit_limit,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0))
            - COALESCE(t.discount, 0),
        0::numeric,
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type = 'sale'
      AND t.is_deleted = false
      AND p.type       = 'customer'

    UNION ALL

    -- Customer collection / advance: decreases what they owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.credit_limit,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        0::numeric,
        COALESCE(t.amount_input, 0),
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type IN ('customer_collection','customer_advance')
      AND t.is_deleted = false
      AND p.type       = 'customer'

    UNION ALL

    -- Sales discount: decreases what they owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.credit_limit,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        0::numeric,
        COALESCE(t.amount_input, 0),
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type = 'sales_discount'
      AND t.is_deleted = false
      AND p.type       = 'customer'

    UNION ALL

    -- Sales return: decreases what they owe
    SELECT
        t.party_id,
        p.name,
        p.phone,
        p.credit_limit,
        t.id,
        t.txn_no,
        t.entry_date,
        t.entry_type,
        t.description,
        0::numeric,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)),
        1
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type = 'sales_return'
      AND t.is_deleted = false
      AND p.type       = 'customer'
)
SELECT
    party_id,
    party_name,
    phone,
    credit_limit,
    txn_id,
    txn_id  AS id,
    txn_no,
    entry_date,
    entry_type,
    description,
    debit,
    credit,
    SUM(debit - credit) OVER (
        PARTITION BY party_id
        ORDER BY sort_order, entry_date, txn_no
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS running_balance
FROM ledger_rows;

-- =============================================================================
-- v_supplier_summary
-- One row per supplier with current balance
-- =============================================================================
CREATE OR REPLACE VIEW v_supplier_summary AS
SELECT
    p.id        AS party_id,
    p.name      AS party_name,
    p.phone,
    p.address,
    p.status,
    p.opening_due + COALESCE(pur.total, 0)                         AS total_debit,
    COALESCE(pay.total, 0) + COALESCE(disc.total, 0)               AS total_credit,
    p.opening_due + COALESCE(pur.total, 0)
        - COALESCE(pay.total, 0) - COALESCE(disc.total, 0)         AS balance,
    COALESCE(pur.purchase_count, 0)                                 AS purchase_count,
    pur.last_txn_date
FROM parties p
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total,
        COUNT(*)                                                    AS purchase_count,
        MAX(entry_date)                                             AS last_txn_date
    FROM transactions
    WHERE entry_type = 'purchase' AND is_deleted = false
    GROUP BY party_id
) pur ON pur.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type IN ('purchase_payment','supplier_advance') AND is_deleted = false
    GROUP BY party_id
) pay ON pay.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type = 'purchase_discount' AND is_deleted = false
    GROUP BY party_id
) disc ON disc.party_id = p.id
WHERE p.type = 'supplier';

-- =============================================================================
-- v_customer_summary
-- One row per customer with current balance (positive = they owe us)
-- =============================================================================
CREATE OR REPLACE VIEW v_customer_summary AS
SELECT
    p.id        AS party_id,
    p.name      AS party_name,
    p.phone,
    p.address,
    p.credit_limit,
    p.status,
    p.opening_due
        + COALESCE(sal.total,  0)
        - COALESCE(rec.total,  0)
        - COALESCE(disc.total, 0)
        - COALESCE(ret.total,  0)   AS balance
FROM parties p
LEFT JOIN (
    SELECT party_id,
        SUM(
            COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0))
            - COALESCE(discount, 0)
        ) AS total
    FROM transactions
    WHERE entry_type = 'sale' AND is_deleted = false
    GROUP BY party_id
) sal ON sal.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false
    GROUP BY party_id
) rec ON rec.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type = 'sales_discount' AND is_deleted = false
    GROUP BY party_id
) disc ON disc.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
    FROM transactions
    WHERE entry_type = 'sales_return' AND is_deleted = false
    GROUP BY party_id
) ret ON ret.party_id = p.id
WHERE p.type = 'customer';

-- =============================================================================
-- v_worker_ledger
-- Per worker: total_bill, cash_paid, advance, balance
-- =============================================================================
CREATE OR REPLACE VIEW v_worker_ledger AS
WITH
weekly_bills AS (
    SELECT
        aw.worker_id,
        SUM(
            (sh.salary / NULLIF(sh.work_days_per_week, 0))
            * (aw.days_worked + aw.friday_extra_days)
            + aw.bonus
        ) AS total_bill
    FROM attendance_weekly aw
    JOIN workers w ON w.id = aw.worker_id
    JOIN salary_history sh ON sh.id = (
        SELECT s2.id FROM salary_history s2
         WHERE s2.worker_id      = aw.worker_id
           AND s2.effective_from <= aw.week_end
         ORDER BY s2.effective_from DESC
         LIMIT 1
    )
    WHERE w.pay_type = 'weekly'
    GROUP BY aw.worker_id
),
monthly_bills AS (
    SELECT
        am.worker_id,
        SUM(
            sh.salary
            - (am.absent_days * sh.salary / 30.0)
            + am.bonus
        ) AS total_bill
    FROM attendance_monthly am
    JOIN workers w ON w.id = am.worker_id
    JOIN salary_history sh ON sh.id = (
        SELECT s2.id FROM salary_history s2
         WHERE s2.worker_id      = am.worker_id
           AND s2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
         ORDER BY s2.effective_from DESC
         LIMIT 1
    )
    WHERE w.pay_type = 'monthly'
    GROUP BY am.worker_id
),
all_bills AS (
    SELECT worker_id, total_bill FROM weekly_bills
    UNION ALL
    SELECT worker_id, total_bill FROM monthly_bills
),
payments AS (
    SELECT
        t.party_id,
        SUM(CASE WHEN t.entry_type = 'wage_payment'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)                   AS cash_paid,
        SUM(CASE WHEN t.entry_type = 'worker_advance'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)                   AS advance_given,
        SUM(CASE WHEN t.entry_type = 'worker_bonus'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)                   AS bonus_paid,
        SUM(CASE WHEN t.entry_type = 'worker_advance_adjustment'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)                   AS advance_adjusted
    FROM transactions t
    WHERE t.entry_type IN (
        'wage_payment','worker_advance','worker_bonus','worker_advance_adjustment'
    )
      AND t.is_deleted = false
    GROUP BY t.party_id
)
SELECT
    w.id                                AS worker_id,
    pa.id                               AS party_id,
    pa.name                             AS worker_name,
    pa.phone,
    w.designation,
    w.pay_type,
    w.team,
    w.status,
    COALESCE(ab.total_bill,       0)    AS total_bill,
    COALESCE(py.cash_paid,        0)    AS cash_paid,
    COALESCE(py.advance_given,    0)    AS advance_given,
    COALESCE(py.bonus_paid,       0)    AS bonus_paid,
    COALESCE(py.advance_adjusted, 0)    AS advance_adjusted,
    COALESCE(ab.total_bill,       0)
        - COALESCE(py.cash_paid,     0)
        - COALESCE(py.advance_given, 0)
        + COALESCE(py.advance_adjusted, 0) AS balance
FROM workers w
JOIN parties pa ON pa.id = w.party_id
LEFT JOIN (
    SELECT worker_id, SUM(total_bill) AS total_bill
    FROM all_bills
    GROUP BY worker_id
) ab ON ab.worker_id = w.id
LEFT JOIN payments py ON py.party_id = pa.id;

-- =============================================================================
-- v_outside_labour_ledger
-- Bills vs payments per outside_labour party
-- =============================================================================
CREATE OR REPLACE VIEW v_outside_labour_ledger AS
SELECT
    p.id            AS party_id,
    p.name          AS party_name,
    p.phone,
    p.status,
    COALESCE(bills.total_bill,       0) AS total_bill,
    COALESCE(payments.total_paid,    0) AS total_paid,
    COALESCE(advances.total_advance, 0) AS total_advance,
    COALESCE(bills.total_bill,       0)
        - COALESCE(payments.total_paid,    0)
        - COALESCE(advances.total_advance, 0) AS balance
FROM parties p
LEFT JOIN (
    SELECT party_id,
        SUM(
            CASE WHEN lump_sum > 0 THEN lump_sum ELSE days * rate END
        ) AS total_bill
    FROM outside_labour_bills
    GROUP BY party_id
) bills ON bills.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total_paid
    FROM transactions
    WHERE entry_type = 'outside_labour_payment' AND is_deleted = false
    GROUP BY party_id
) payments ON payments.party_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total_advance
    FROM transactions
    WHERE entry_type = 'outside_labour_advance' AND is_deleted = false
    GROUP BY party_id
) advances ON advances.party_id = p.id
WHERE p.type = 'outside_labour';

-- =============================================================================
-- v_driver_ledger
-- Trip fares vs payments per driver
-- =============================================================================
CREATE OR REPLACE VIEW v_driver_ledger AS
SELECT
    p.id            AS party_id,
    p.name          AS party_name,
    p.phone,
    p.status,
    COALESCE(fares.total_fare,    0) AS total_fare,
    COALESCE(payments.total_paid, 0) AS total_paid,
    COALESCE(fares.total_fare,    0)
        - COALESCE(payments.total_paid, 0) AS balance
FROM parties p
LEFT JOIN (
    SELECT driver_id,
        SUM(trip_count * fare_per_trip) AS total_fare
    FROM trips
    GROUP BY driver_id
) fares ON fares.driver_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total_paid
    FROM transactions
    WHERE entry_type = 'other_payment' AND is_deleted = false
    GROUP BY party_id
) payments ON payments.party_id = p.id
WHERE p.type = 'driver';

-- =============================================================================
-- v_bhatti_owner_ledger
-- Bhatti bills vs payments per bhatti_owner
-- =============================================================================
CREATE OR REPLACE VIEW v_bhatti_owner_ledger AS
SELECT
    p.id            AS party_id,
    p.name          AS party_name,
    p.phone,
    p.status,
    COALESCE(bills.total_sent_kg,     0) AS total_sent_kg,
    COALESCE(bills.total_returned_kg, 0) AS total_returned_kg,
    COALESCE(bills.total_at_bhatti,   0) AS total_at_bhatti_kg,
    COALESCE(bills.total_bill,        0) AS total_bill,
    COALESCE(payments.total_paid,     0) AS total_paid,
    COALESCE(bills.total_bill,        0)
        - COALESCE(payments.total_paid, 0) AS balance
FROM parties p
LEFT JOIN (
    SELECT
        bhatti_owner_id,
        SUM(sent_kg)                                            AS total_sent_kg,
        SUM(COALESCE(returned_kg, 0))                           AS total_returned_kg,
        SUM(sent_kg - COALESCE(returned_kg, 0))                 AS total_at_bhatti,
        SUM(COALESCE(rate_per_kg, 0) * COALESCE(returned_kg, 0)) AS total_bill
    FROM bhatti_log
    GROUP BY bhatti_owner_id
) bills ON bills.bhatti_owner_id = p.id
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, 0)) AS total_paid
    FROM transactions
    WHERE entry_type = 'job_work_payment' AND is_deleted = false
    GROUP BY party_id
) payments ON payments.party_id = p.id
WHERE p.type = 'bhatti_owner';

-- =============================================================================
-- v_loan_outstanding
-- Per loan: principal, total_repaid, outstanding
-- =============================================================================
CREATE OR REPLACE VIEW v_loan_outstanding AS
SELECT
    l.id,
    l.reference_id,
    l.loan_type,
    l.party_id,
    p.name          AS party_name,
    l.principal,
    l.interest_rate,
    l.start_date,
    l.status,
    l.notes,
    COALESCE(repaid.total_repaid, 0)               AS total_repaid,
    l.principal - COALESCE(repaid.total_repaid, 0) AS outstanding
FROM loans l
LEFT JOIN parties p ON p.id = l.party_id
LEFT JOIN (
    SELECT reference,
        SUM(COALESCE(amount_input, 0)) AS total_repaid
    FROM transactions
    WHERE entry_type = 'loan_installment' AND is_deleted = false
    GROUP BY reference
) repaid ON repaid.reference = l.reference_id;

-- =============================================================================
-- v_investor_ledger
-- Per investor: capital, monthly returns due, paid, capital outstanding
-- =============================================================================
CREATE OR REPLACE VIEW v_investor_ledger AS
SELECT
    p.id            AS party_id,
    p.name          AS party_name,
    p.phone,
    l.id            AS loan_id,
    l.reference_id,
    l.principal     AS capital,
    l.interest_rate,
    l.start_date,
    l.status,
    COALESCE(repaid.total_paid,          0) AS total_returns_paid,
    COALESCE(capital_returned.total,     0) AS capital_returned,
    l.principal - COALESCE(capital_returned.total, 0) AS capital_outstanding
FROM loans l
JOIN parties p ON p.id = l.party_id
LEFT JOIN (
    SELECT reference,
        SUM(COALESCE(amount_input, 0)) AS total_paid
    FROM transactions
    WHERE entry_type = 'loan_installment' AND is_deleted = false
    GROUP BY reference
) repaid ON repaid.reference = l.reference_id
LEFT JOIN (
    SELECT reference,
        SUM(COALESCE(amount_input, 0)) AS total
    FROM transactions
    WHERE entry_type = 'other_payment' AND is_deleted = false
    GROUP BY reference
) capital_returned ON capital_returned.reference = l.reference_id
WHERE l.loan_type = 'investor';

-- =============================================================================
-- v_weekly_payroll
-- Week × worker: daily_rate, days_worked, friday_extra, bonus, bill, paid, balance
-- =============================================================================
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
    -- Weekly bill
    (sh.salary / NULLIF(sh.work_days_per_week, 0))
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus                                      AS weekly_bill,
    -- Cash paid during this week window
    COALESCE(paid.cash_paid,     0)                     AS cash_paid,
    -- Advance given during this week window
    COALESCE(adv.advance_given,  0)                     AS advance_given,
    -- Balance = bill - paid - advance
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
    SELECT
        t.party_id,
        t.entry_date,
        SUM(COALESCE(t.amount_input, 0)) AS cash_paid
    FROM transactions t
    WHERE t.entry_type = 'wage_payment' AND t.is_deleted = false
    GROUP BY t.party_id, t.entry_date
) paid ON paid.party_id = w.party_id
       AND paid.entry_date BETWEEN aw.week_start AND aw.week_end
LEFT JOIN (
    SELECT
        t.party_id,
        t.entry_date,
        SUM(COALESCE(t.amount_input, 0)) AS advance_given
    FROM transactions t
    WHERE t.entry_type = 'worker_advance' AND t.is_deleted = false
    GROUP BY t.party_id, t.entry_date
) adv ON adv.party_id = w.party_id
      AND adv.entry_date BETWEEN aw.week_start AND aw.week_end
WHERE w.pay_type = 'weekly';

-- =============================================================================
-- v_monthly_payroll
-- Month × staff: monthly_bill, paid, balance
-- =============================================================================
CREATE OR REPLACE VIEW v_monthly_payroll AS
SELECT
    am.id,
    am.month,
    am.worker_id,
    w.party_id,
    pa.name                                     AS worker_name,
    w.designation,
    w.team,
    w.pay_type,
    sh.salary,
    am.absent_days,
    am.bonus,
    -- Monthly bill
    sh.salary
        - (am.absent_days * sh.salary / 30.0)
        + am.bonus                              AS monthly_bill,
    -- Cash paid this month
    COALESCE(paid.cash_paid, 0)                 AS cash_paid,
    -- Balance
    sh.salary
        - (am.absent_days * sh.salary / 30.0)
        + am.bonus
        - COALESCE(paid.cash_paid, 0)           AS balance
FROM attendance_monthly am
JOIN workers w  ON w.id  = am.worker_id
JOIN parties pa ON pa.id = w.party_id
JOIN salary_history sh ON sh.id = (
    SELECT s2.id FROM salary_history s2
     WHERE s2.worker_id      = am.worker_id
       AND s2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
     ORDER BY s2.effective_from DESC
     LIMIT 1
)
LEFT JOIN (
    SELECT
        t.party_id,
        date_trunc('month', t.entry_date)::date AS month,
        SUM(COALESCE(t.amount_input, 0))        AS cash_paid
    FROM transactions t
    WHERE t.entry_type = 'wage_payment' AND t.is_deleted = false
    GROUP BY t.party_id, date_trunc('month', t.entry_date)::date
) paid ON paid.party_id = w.party_id
       AND paid.month    = am.month
WHERE w.pay_type = 'monthly';

-- =============================================================================
-- v_weekly_wage_bill
-- Summary of weekly payroll grouped by week_start (all workers)
-- =============================================================================
CREATE OR REPLACE VIEW v_weekly_wage_bill AS
SELECT
    week_start,
    week_end,
    COUNT(DISTINCT worker_id)   AS worker_count,
    SUM(weekly_bill)            AS total_bill,
    SUM(cash_paid)              AS total_paid,
    SUM(advance_given)          AS total_advance,
    SUM(balance)                AS total_balance
FROM v_weekly_payroll
GROUP BY week_start, week_end
ORDER BY week_start DESC;

-- =============================================================================
-- v_production_daily
-- Date, product, source_bw, output_kg, bw_used, coating_cost, bw_cost, total_cost
-- =============================================================================
CREATE OR REPLACE VIEW v_production_daily AS
SELECT
    pd.entry_date,
    pd.product_id,
    pd.product_name,
    pd.product_type,
    pd.source_product_id,
    pd.source_product_name,
    pd.output_kg,
    pd.lead_kg,
    pd.bw_used_kg,
    pd.coating_used_kg,
    -- BW cost = bw_used × avg purchase rate of source BW
    pd.bw_used_kg * COALESCE(bw_avg.avg_purchase_rate, 0)      AS bw_cost,
    -- Lead cost = lead_kg × avg purchase rate for Lead material
    pd.lead_kg    * COALESCE(lead_avg.avg_rate, 0)              AS lead_cost,
    -- Zinc coating cost (for GI wire)
    pd.coating_used_kg * COALESCE(zinc_avg.avg_rate, 0)         AS zinc_cost,
    -- Total production cost per row
    pd.bw_used_kg     * COALESCE(bw_avg.avg_purchase_rate, 0)
    + pd.lead_kg      * COALESCE(lead_avg.avg_rate, 0)
    + pd.coating_used_kg * COALESCE(zinc_avg.avg_rate, 0)       AS total_production_cost
FROM v_production_derived pd
LEFT JOIN v_product_avg_cost bw_avg ON bw_avg.product_id = pd.source_product_id
LEFT JOIN (
    -- Avg purchase rate for Lead-Shisha material (all time)
    SELECT
        CASE WHEN SUM(qty_in_kg) > 0
             THEN SUM(qty_in_kg * COALESCE(rate, 0)) / SUM(qty_in_kg)
             ELSE 0
        END AS avg_rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type = 'purchase'
      AND lower(m.name) LIKE '%lead%'
      AND t.is_deleted = false
) lead_avg ON true
LEFT JOIN (
    -- Avg purchase rate for Zinc material (all time)
    SELECT
        CASE WHEN SUM(qty_in_kg) > 0
             THEN SUM(qty_in_kg * COALESCE(rate, 0)) / SUM(qty_in_kg)
             ELSE 0
        END AS avg_rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type = 'purchase'
      AND lower(m.name) LIKE '%zinc%'
      AND t.is_deleted = false
) zinc_avg ON true;

-- =============================================================================
-- v_production_monthly
-- Month × product: total_output, total_bw, total_lead, total_coating
-- =============================================================================
CREATE OR REPLACE VIEW v_production_monthly AS
SELECT
    date_trunc('month', pd.entry_date)::date    AS month,
    pd.product_id,
    pd.product_name,
    pd.product_type,
    pd.source_product_id,
    pd.source_product_name,
    SUM(pd.output_kg)                           AS total_output_kg,
    SUM(pd.bw_used_kg)                          AS total_bw_used_kg,
    SUM(pd.lead_kg)                             AS total_lead_kg,
    SUM(pd.coating_used_kg)                     AS total_coating_used_kg
FROM v_production_derived pd
GROUP BY
    date_trunc('month', pd.entry_date)::date,
    pd.product_id,
    pd.product_name,
    pd.product_type,
    pd.source_product_id,
    pd.source_product_name
ORDER BY month DESC, pd.product_name;

-- =============================================================================
-- v_cashbook
-- Full transaction list with computed gross, net, cash_in, cash_out
-- =============================================================================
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
    -- Cash in (receipts with a payment account)
    CASE
        WHEN t.entry_type IN (
            'sale','customer_collection','customer_advance','other_receipt',
            'other_income','opening_balance','loan_received'
        ) AND t.payment_account_id IS NOT NULL
        THEN
            COALESCE(
                t.amount_input,
                CASE
                    WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                    WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                    ELSE 0
                END
            ) - COALESCE(t.discount, 0)
        ELSE 0
    END                 AS cash_in,
    -- Cash out (payments with a payment account)
    CASE
        WHEN t.entry_type IN (
            'purchase','purchase_payment','supplier_advance','wage_payment',
            'worker_advance','worker_bonus','worker_donation',
            'outside_labour_advance','outside_labour_payment','expense',
            'maintenance_expense','other_expense','loan_installment',
            'other_payment','job_work_payment','sales_return'
        ) AND t.payment_account_id IS NOT NULL
        THEN
            COALESCE(
                t.amount_input,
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

-- =============================================================================
-- v_cash_position
-- Balance per payment account (uses v_cashbook)
-- =============================================================================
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
-- v_pending_rates
-- Transactions where rate_status = 'pending'
-- =============================================================================
CREATE OR REPLACE VIEW v_pending_rates AS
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
    t.qty_out_kg,
    t.qty_in_kg,
    t.rate,
    t.rate_status,
    t.description,
    fn_today_dhaka() - t.entry_date AS days_pending,
    t.created_by,
    cb.full_name        AS created_by_name,
    t.created_at
FROM transactions t
LEFT JOIN parties  pa ON pa.id = t.party_id
LEFT JOIN products pr ON pr.id = t.product_id
LEFT JOIN profiles cb ON cb.id = t.created_by
WHERE t.rate_status = 'pending'
  AND t.is_deleted  = false
ORDER BY t.entry_date ASC;

-- =============================================================================
-- v_dashboard
-- Single-row snapshot of key business metrics.
-- Uses ONLY subqueries against base tables to avoid circular view dependencies.
-- Exception: fn_pl_summary is a function (safe), and simple subqueries to
-- already-defined views are OK since they are created above.
-- =============================================================================
CREATE OR REPLACE VIEW v_dashboard AS
WITH
-- Cash position per account type (inline, no view reference)
cash_pos AS (
    SELECT
        COALESCE(SUM(
            CASE WHEN acc.type = 'cash'
            THEN
                COALESCE(net_in.amount, 0) - COALESCE(net_out.amount, 0)
            ELSE 0 END
        ), 0) AS cash_in_hand,
        COALESCE(SUM(
            CASE WHEN acc.type = 'bank'
            THEN
                COALESCE(net_in.amount, 0) - COALESCE(net_out.amount, 0)
            ELSE 0 END
        ), 0) AS bank_balance
    FROM payment_accounts acc
    LEFT JOIN (
        SELECT
            payment_account_id,
            SUM(
                COALESCE(amount_input,
                    CASE
                        WHEN qty_in_kg  > 0 THEN qty_in_kg  * COALESCE(rate, 0)
                        WHEN qty_out_kg > 0 THEN qty_out_kg * COALESCE(rate, 0)
                        ELSE 0
                    END
                ) - COALESCE(discount, 0)
            ) AS amount
        FROM transactions
        WHERE entry_type IN (
            'sale','customer_collection','customer_advance','other_receipt',
            'other_income','opening_balance','loan_received'
        )
          AND payment_account_id IS NOT NULL
          AND is_deleted = false
        GROUP BY payment_account_id
    ) net_in ON net_in.payment_account_id = acc.id
    LEFT JOIN (
        SELECT
            payment_account_id,
            SUM(
                COALESCE(amount_input,
                    CASE
                        WHEN qty_in_kg  > 0 THEN qty_in_kg  * COALESCE(rate, 0)
                        WHEN qty_out_kg > 0 THEN qty_out_kg * COALESCE(rate, 0)
                        ELSE 0
                    END
                ) - COALESCE(discount, 0)
            ) AS amount
        FROM transactions
        WHERE entry_type IN (
            'purchase','purchase_payment','supplier_advance','wage_payment',
            'worker_advance','worker_bonus','worker_donation',
            'outside_labour_advance','outside_labour_payment','expense',
            'maintenance_expense','other_expense','loan_installment',
            'other_payment','job_work_payment','sales_return'
        )
          AND payment_account_id IS NOT NULL
          AND is_deleted = false
        GROUP BY payment_account_id
    ) net_out ON net_out.payment_account_id = acc.id
    WHERE acc.status = 'active'
),
-- Today's sales
today_sales AS (
    SELECT
        COALESCE(SUM(
            COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0))
            - COALESCE(discount, 0)
        ), 0) AS amount,
        COALESCE(SUM(qty_out_kg), 0) AS kg
    FROM transactions
    WHERE entry_type = 'sale'
      AND entry_date  = fn_today_dhaka()
      AND is_deleted  = false
),
-- Today's production
today_prod AS (
    SELECT COALESCE(SUM(output_kg), 0) AS kg
    FROM production_log
    WHERE entry_date = fn_today_dhaka()
),
-- Total receivables (customers owe us, positive balances only)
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
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false
        GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
-- Total payables (we owe suppliers, positive balances only)
payables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(pur.total,  0)
        - COALESCE(pay.total,  0)
        - COALESCE(disc.total, 0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false GROUP BY party_id
    ) pur ON pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type IN ('purchase_payment','supplier_advance') AND is_deleted = false
        GROUP BY party_id
    ) pay ON pay.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'purchase_discount' AND is_deleted = false GROUP BY party_id
    ) disc ON disc.party_id = p.id
    WHERE p.type = 'supplier' AND p.status = 'active'
),
-- Wire stock kg and value (GI + Jhar only)
wire_stock AS (
    SELECT
        COALESCE(SUM(
            p.opening_qty
            + COALESCE(pur.qty_in,  0)
            + COALESCE(po.kg,       0)
            + COALESCE(br.kg,       0)
            + COALESCE(sr.qty_in,   0)
            - COALESCE(sal.qty_out, 0)
            - COALESCE(bu.kg,       0)
            - COALESCE(bs.kg,       0)
        ), 0) AS wire_stock_kg,
        COALESCE(SUM(
            (
                p.opening_qty
                + COALESCE(pur.qty_in,  0)
                + COALESCE(po.kg,       0)
                + COALESCE(br.kg,       0)
                + COALESCE(sr.qty_in,   0)
                - COALESCE(sal.qty_out, 0)
                - COALESCE(bu.kg,       0)
                - COALESCE(bs.kg,       0)
            )
            * CASE
                WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
                THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
                     / (p.opening_qty + COALESCE(pur.qty_in, 0))
                ELSE p.opening_rate
              END
        ), 0) AS wire_stock_value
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
            SUM(
                CASE
                    WHEN pr2.type = 'gi_wire'
                    THEN pl.output_kg * (1.0 - COALESCE(pr2.coating_kg_per_1000, 0) / 1000.0)
                    WHEN pr2.type = 'jhar_wire'
                    THEN pl.output_kg - COALESCE(pl.lead_kg, 0)
                    ELSE 0
                END
            ) AS kg
        FROM production_log pl
        JOIN products pr2 ON pr2.id = pl.product_id
        WHERE pl.source_product_id IS NOT NULL
        GROUP BY pl.source_product_id
    ) bu ON bu.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(output_kg) AS kg
        FROM production_log GROUP BY product_id
    ) po ON po.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(sent_kg) AS kg
        FROM bhatti_log GROUP BY product_id
    ) bs ON bs.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(returned_kg) AS kg
        FROM bhatti_log GROUP BY product_id
    ) br ON br.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg) AS qty_in
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false GROUP BY product_id
    ) sr ON sr.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg * COALESCE(rate, 0)) AS total_value
        FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false AND qty_in_kg > 0
        GROUP BY product_id
    ) pv ON pv.product_id = p.id
    WHERE p.type IN ('gi_wire','jhar_wire')
      AND p.status = 'active'
),
-- Pending rate count
pending AS (
    SELECT COUNT(*) AS cnt
    FROM transactions
    WHERE rate_status = 'pending' AND is_deleted = false
),
-- Month-to-date P&L
monthly_pl AS (
    SELECT COALESCE(net_profit, 0) AS monthly_profit
    FROM fn_pl_summary(
        date_trunc('month', fn_today_dhaka())::date,
        fn_today_dhaka()
    )
)
SELECT
    cp.cash_in_hand,
    cp.bank_balance,
    cp.bank_balance                      AS bank_total,          -- alias for frontend
    cp.cash_in_hand + cp.bank_balance    AS total_cash,
    ts.amount                            AS today_sales_amount,
    ts.amount                            AS today_sales,         -- alias for frontend
    ts.kg                                AS today_sales_kg,
    tp.kg                                AS today_production_kg,
    rec.total                            AS receivables_total,
    pay.total                            AS payables_total,
    ws.wire_stock_kg,
    ws.wire_stock_value,
    p.cnt                                AS pending_rate_count,
    mpl.monthly_profit,
    mpl.monthly_profit                   AS pl_net_profit_mtd,   -- alias for frontend
    fn_today_dhaka()::text               AS today_date,
    0::numeric                           AS raw_stock_value,     -- placeholder (use v_material_stock)
    0::numeric                           AS net_position,        -- placeholder (use fn_net_position)
    0::bigint                            AS integrity_issue_count -- placeholder (use v_integrity_checks)
FROM cash_pos cp,
     today_sales ts,
     today_prod tp,
     receivables rec,
     payables pay,
     wire_stock ws,
     pending p,
     monthly_pl mpl;
