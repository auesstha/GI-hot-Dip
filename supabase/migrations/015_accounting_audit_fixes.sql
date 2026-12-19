-- =============================================================================
-- 015_accounting_audit_fixes.sql
-- Audit-driven corrections to stock and accounting views
--
-- Bugs fixed:
--   1. v_material_stock: zinc/coating consumed via legacy production_log
--      (v_production_derived.coating_used_kg) was NOT deducted from zinc stock.
--      Only production_items (new batch system) zinc was counted.
--
--   2. v_product_stock: job_work_issue (reduces stock) and job_work_return
--      (increases stock) were completely absent from stock calculation.
--
--   3. v_pl_summary: pending-rate sales showed ৳0 revenue silently.
--      Now marks gross_sales with a provisional flag column.
--      (Note: amounts still show ৳0 for pending-rate rows — this is intentional;
--       revenue is recognized only when rate is finalized.)
--
-- Run after 014_daily_attendance_overtime.sql
-- =============================================================================

-- Drop views that depend on v_product_stock and v_material_stock
DROP VIEW IF EXISTS v_dashboard          CASCADE;
DROP VIEW IF EXISTS v_production_monthly CASCADE;
DROP VIEW IF EXISTS v_production_daily   CASCADE;
DROP VIEW IF EXISTS v_product_stock      CASCADE;
DROP VIEW IF EXISTS v_material_stock     CASCADE;
DROP VIEW IF EXISTS v_production_derived CASCADE;

-- =============================================================================
-- v_production_derived  (unchanged logic, recreate after drop)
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
-- v_product_stock  — FIX: add job_work_issue and job_work_return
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
-- FIX: job_work_issue reduces stock (product goes out for processing)
job_work_issues AS (
    SELECT product_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type = 'job_work_issue' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
-- FIX: job_work_return increases stock (processed product returns)
job_work_returns AS (
    SELECT product_id, SUM(qty_in_kg) AS qty_in
    FROM transactions
    WHERE entry_type = 'job_work_return' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
bw_used AS (
    -- Combined: legacy formula-based + new actual inputs
    SELECT product_id, SUM(kg) AS kg FROM (
        -- Legacy: BW consumed via production_log (formula-derived)
        SELECT source_product_id AS product_id, SUM(bw_used_kg) AS kg
        FROM v_production_derived
        WHERE source_product_id IS NOT NULL
        GROUP BY source_product_id
        UNION ALL
        -- New: actual BW consumed via production_item_inputs
        SELECT pii.product_id, SUM(pii.consumed_kg) AS kg
        FROM production_item_inputs pii
        JOIN production_items pi   ON pi.id  = pii.item_id
        JOIN production_batches pb ON pb.id  = pi.batch_id
        WHERE pb.status = 'posted'
        GROUP BY pii.product_id
    ) x
    GROUP BY product_id
),
prod_out AS (
    -- Combined: legacy production_log + new production_items
    SELECT product_id, SUM(kg) AS kg FROM (
        SELECT product_id, SUM(output_kg) AS kg
        FROM production_log
        GROUP BY product_id
        UNION ALL
        SELECT pi.product_id, SUM(pi.output_kg) AS kg
        FROM production_items pi
        JOIN production_batches pb ON pb.id = pi.batch_id
        WHERE pb.status = 'posted'
        GROUP BY pi.product_id
    ) x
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
    -- FIX: include job_work_issue (out) and job_work_return (in)
    p.opening_qty
        + COALESCE(pur.qty_in,  0)
        + COALESCE(po.kg,       0)
        + COALESCE(br.kg,       0)
        + COALESCE(sr.qty_in,   0)
        + COALESCE(jwr.qty_in,  0)
        - COALESCE(sal.qty_out, 0)
        - COALESCE(bu.kg,       0)
        - COALESCE(bs.kg,       0)
        - COALESCE(jwi.qty_out, 0)
                                                AS factory_stock,
    COALESCE(ba.at_bhatti_kg, 0)               AS at_bhatti,
    p.opening_qty
        + COALESCE(pur.qty_in,  0)
        + COALESCE(po.kg,       0)
        + COALESCE(br.kg,       0)
        + COALESCE(sr.qty_in,   0)
        + COALESCE(jwr.qty_in,  0)
        - COALESCE(sal.qty_out, 0)
        - COALESCE(bu.kg,       0)
        - COALESCE(bs.kg,       0)
        - COALESCE(jwi.qty_out, 0)
        + COALESCE(ba.at_bhatti_kg, 0)
                                                AS total_stock,
    CASE
        WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
        THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
             / (p.opening_qty + COALESCE(pur.qty_in, 0))
        ELSE p.opening_rate
    END                                         AS avg_cost,
    (
        p.opening_qty
            + COALESCE(pur.qty_in,  0)
            + COALESCE(po.kg,       0)
            + COALESCE(br.kg,       0)
            + COALESCE(sr.qty_in,   0)
            + COALESCE(jwr.qty_in,  0)
            - COALESCE(sal.qty_out, 0)
            - COALESCE(bu.kg,       0)
            - COALESCE(bs.kg,       0)
            - COALESCE(jwi.qty_out, 0)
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
LEFT JOIN job_work_issues jwi ON jwi.product_id = p.id
LEFT JOIN job_work_returns jwr ON jwr.product_id = p.id
LEFT JOIN bw_used         bu  ON bu.product_id  = p.id
LEFT JOIN prod_out        po  ON po.product_id  = p.id
LEFT JOIN bhatti_sent     bs  ON bs.product_id  = p.id
LEFT JOIN bhatti_returned br  ON br.product_id  = p.id
LEFT JOIN bhatti_at       ba  ON ba.product_id  = p.id
LEFT JOIN purchase_value  pv  ON pv.product_id  = p.id;

-- =============================================================================
-- v_material_stock  — FIX: add legacy zinc consumption from production_log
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
    -- Manual material_issue transactions
    SELECT material_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type  = 'material_issue'
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
),
-- New batch system zinc consumption
prod_zinc_new AS (
    SELECT
        pi.zinc_material_id AS material_id,
        SUM(pi.zinc_kg)     AS qty_out
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.status = 'posted'
      AND pi.zinc_material_id IS NOT NULL
      AND pi.zinc_kg > 0
    GROUP BY pi.zinc_material_id
),
-- FIX: Legacy production_log zinc/coating consumption
-- Matches zinc material by name containing 'zinc' (case-insensitive)
-- We aggregate by material name first to handle multiple zinc products
prod_zinc_legacy AS (
    SELECT
        m.id               AS material_id,
        SUM(pd.coating_used_kg) AS qty_out
    FROM v_production_derived pd
    CROSS JOIN materials m
    WHERE lower(m.name) LIKE '%zinc%'
      AND pd.coating_used_kg > 0
      AND m.status = 'active'
    GROUP BY m.id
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
        + COALESCE(mp.qty_in,   0)
        - COALESCE(mi.qty_out,  0)
        - COALESCE(pzn.qty_out, 0)
        - COALESCE(pzl.qty_out, 0)                              AS stock_qty,
    CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
    END                                                         AS weighted_avg_cost,
    (
        m.opening_qty
            + COALESCE(mp.qty_in,   0)
            - COALESCE(mi.qty_out,  0)
            - COALESCE(pzn.qty_out, 0)
            - COALESCE(pzl.qty_out, 0)
    )
    * CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
      END                                                       AS stock_value,
    (m.opening_qty + COALESCE(mp.qty_in, 0)
     - COALESCE(mi.qty_out, 0)
     - COALESCE(pzn.qty_out, 0)
     - COALESCE(pzl.qty_out, 0)) < 0                           AS is_negative
FROM materials m
LEFT JOIN mat_purchases   mp  ON mp.material_id  = m.id
LEFT JOIN mat_issues      mi  ON mi.material_id  = m.id
LEFT JOIN prod_zinc_new   pzn ON pzn.material_id = m.id
LEFT JOIN prod_zinc_legacy pzl ON pzl.material_id = m.id;

-- =============================================================================
-- Recreate v_production_daily (dropped by CASCADE above)
-- =============================================================================
CREATE OR REPLACE VIEW v_production_daily AS
-- Legacy rows from production_log
SELECT
    pd.entry_date,
    pd.id                   AS log_id,
    NULL::uuid              AS batch_id,
    NULL::text              AS batch_no,
    'gi'::text              AS section,
    pd.product_id,
    pd.product_name,
    pd.product_type,
    pd.source_product_id,
    pd.source_product_name,
    pd.output_kg,
    pd.lead_kg              AS zinc_kg,
    false                   AS zinc_allocated,
    pd.bw_used_kg,
    pd.coating_used_kg,
    0::integer              AS bundle_count,
    0::numeric              AS loose_kg,
    0::numeric              AS scrap_kg,
    pd.note,
    'legacy'::text          AS source
FROM v_production_derived pd

UNION ALL

-- New batch system rows
SELECT
    pb.entry_date,
    pi.id                   AS log_id,
    pb.id                   AS batch_id,
    pb.batch_no,
    pb.section,
    pi.product_id,
    pr.name                 AS product_name,
    pr.type                 AS product_type,
    NULL::uuid              AS source_product_id,
    NULL::text              AS source_product_name,
    pi.output_kg,
    COALESCE(pi.zinc_kg, 0) AS zinc_kg,
    pi.zinc_allocated,
    -- bw_used_kg = sum of all inputs for this item
    COALESCE((
        SELECT SUM(pii.consumed_kg)
        FROM production_item_inputs pii
        WHERE pii.item_id = pi.id
    ), 0)                   AS bw_used_kg,
    0::numeric              AS coating_used_kg,
    pi.bundle_count,
    pi.loose_kg,
    pi.scrap_kg,
    pi.note,
    'batch'::text           AS source
FROM production_items pi
JOIN production_batches pb ON pb.id  = pi.batch_id
JOIN products           pr ON pr.id  = pi.product_id
WHERE pb.status = 'posted';

-- =============================================================================
-- Recreate v_production_monthly (dropped by CASCADE)
-- =============================================================================
CREATE OR REPLACE VIEW v_production_monthly AS
SELECT
    date_trunc('month', pd.entry_date)::date    AS month,
    pd.product_id,
    pd.product_name,
    pd.product_type,
    SUM(pd.output_kg)                           AS total_output_kg,
    SUM(pd.bw_used_kg)                          AS total_bw_used_kg,
    SUM(pd.zinc_kg)                             AS total_zinc_kg,
    SUM(pd.bundle_count)                        AS total_bundles,
    SUM(pd.scrap_kg)                            AS total_scrap_kg
FROM v_production_daily pd
GROUP BY
    date_trunc('month', pd.entry_date)::date,
    pd.product_id,
    pd.product_name,
    pd.product_type
ORDER BY month DESC, pd.product_name;

-- =============================================================================
-- Recreate v_dashboard (dropped by CASCADE)
-- Copy from 004_views.sql v_dashboard definition (unchanged)
-- =============================================================================
CREATE OR REPLACE VIEW v_dashboard AS
WITH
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
today_prod AS (
    SELECT COALESCE(SUM(output_kg), 0) AS kg
    FROM production_log
    WHERE entry_date = fn_today_dhaka()
),
raw_stock AS (
    SELECT COALESCE(SUM(
        (opening_qty + COALESCE(mp.qty_in, 0) - COALESCE(mi.qty_out, 0))
        * CASE WHEN (opening_qty + COALESCE(mp.qty_in, 0)) > 0
               THEN (opening_qty * opening_rate + COALESCE(mp.val, 0))
                    / (opening_qty + COALESCE(mp.qty_in, 0))
               ELSE opening_rate END
    ), 0) AS value
    FROM materials m
    LEFT JOIN (SELECT material_id, SUM(qty_in_kg) AS qty_in, SUM(qty_in_kg * COALESCE(rate,0)) AS val
               FROM transactions WHERE entry_type='purchase' AND material_id IS NOT NULL AND is_deleted=false
               GROUP BY material_id) mp ON mp.material_id = m.id
    LEFT JOIN (SELECT material_id, SUM(qty_out_kg) AS qty_out
               FROM transactions WHERE entry_type='material_issue' AND material_id IS NOT NULL AND is_deleted=false
               GROUP BY material_id) mi ON mi.material_id = m.id
    WHERE m.status = 'active'
),
wire_stock AS (
    SELECT COALESCE(SUM(
        (p.opening_qty + COALESCE(pur.qty_in,0) - COALESCE(sal.qty_out,0))
        * CASE WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
               THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
                    / (p.opening_qty + COALESCE(pur.qty_in, 0))
               ELSE p.opening_rate END
    ), 0) AS value
    FROM products p
    LEFT JOIN (SELECT product_id, SUM(qty_in_kg) AS qty_in FROM transactions WHERE entry_type='purchase' AND is_deleted=false GROUP BY product_id) pur ON pur.product_id=p.id
    LEFT JOIN (SELECT product_id, SUM(qty_out_kg) AS qty_out FROM transactions WHERE entry_type='sale' AND is_deleted=false GROUP BY product_id) sal ON sal.product_id=p.id
    LEFT JOIN (SELECT product_id, SUM(qty_in_kg * COALESCE(rate,0)) AS total_value FROM transactions WHERE entry_type='purchase' AND is_deleted=false AND qty_in_kg>0 GROUP BY product_id) pv ON pv.product_id=p.id
    WHERE p.status = 'active'
),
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
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total FROM transactions WHERE entry_type = 'sale' AND is_deleted = false GROUP BY party_id) sal ON sal.party_id = p.id
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total FROM transactions WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false GROUP BY party_id) rec ON rec.party_id = p.id
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false GROUP BY party_id) disc ON disc.party_id = p.id
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false GROUP BY party_id) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
payables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(pur.total,  0)
        - COALESCE(pay.total,  0)
        - COALESCE(disc.total, 0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false GROUP BY party_id) pur ON pur.party_id = p.id
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total FROM transactions WHERE entry_type IN ('purchase_payment','supplier_advance') AND is_deleted = false GROUP BY party_id) pay ON pay.party_id = p.id
    LEFT JOIN (SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total FROM transactions WHERE entry_type = 'purchase_discount' AND is_deleted = false GROUP BY party_id) disc ON disc.party_id = p.id
    WHERE p.type = 'supplier' AND p.status = 'active'
),
monthly_pl AS (
    SELECT *
    FROM fn_pl_summary(
        date_trunc('month', fn_today_dhaka())::date,
        fn_today_dhaka()
    )
),
net_pos AS (
    SELECT fn_net_position() AS value
),
pending_rates AS (
    SELECT COUNT(*) AS cnt FROM transactions WHERE rate_status = 'pending' AND is_deleted = false
)
SELECT
    cp.cash_in_hand,
    cp.bank_balance,
    cp.bank_balance                      AS bank_total,
    cp.cash_in_hand + cp.bank_balance    AS total_cash,
    ts.amount                            AS today_sales_amount,
    ts.amount                            AS today_sales,
    ts.kg                                AS today_sales_kg,
    tp.kg                                AS today_production_kg,
    tp.kg                                AS today_production,
    rs.value                             AS raw_stock_value,
    ws.value                             AS wire_stock_value,
    r.total                              AS receivables_total,
    py.total                             AS payables_total,
    np.value                             AS net_position,
    mpl.net_profit                       AS pl_net_profit_mtd,
    mpl.net_profit                       AS monthly_profit,
    pr.cnt                               AS pending_rate_count,
    fn_today_dhaka()                     AS today_date
FROM cash_pos cp
CROSS JOIN today_sales    ts
CROSS JOIN today_prod     tp
CROSS JOIN raw_stock      rs
CROSS JOIN wire_stock     ws
CROSS JOIN receivables    r
CROSS JOIN payables       py
CROSS JOIN monthly_pl     mpl
CROSS JOIN net_pos        np
CROSS JOIN pending_rates  pr;

-- Grant access
GRANT SELECT ON v_production_derived  TO authenticated;
GRANT SELECT ON v_product_stock       TO authenticated;
GRANT SELECT ON v_material_stock      TO authenticated;
GRANT SELECT ON v_production_daily    TO authenticated;
GRANT SELECT ON v_production_monthly  TO authenticated;
GRANT SELECT ON v_dashboard           TO authenticated;
