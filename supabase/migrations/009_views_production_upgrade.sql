-- =============================================================================
-- 009_views_production_upgrade.sql
-- Update stock/production views to include new production_batches/items/inputs
-- Run AFTER 008_production_upgrade.sql
-- =============================================================================

-- Drop in reverse dependency order
DROP VIEW IF EXISTS v_dashboard             CASCADE;
DROP VIEW IF EXISTS v_production_monthly    CASCADE;
DROP VIEW IF EXISTS v_production_daily      CASCADE;
DROP VIEW IF EXISTS v_product_stock         CASCADE;
DROP VIEW IF EXISTS v_material_stock        CASCADE;
DROP VIEW IF EXISTS v_production_derived    CASCADE;

-- =============================================================================
-- v_production_derived (legacy production_log rows)
-- Unchanged — still computes bw_used_kg from formula for old entries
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
-- v_product_stock — now includes NEW production_batches/items/inputs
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
    -- Combined: legacy formula-based + new actual inputs
    SELECT product_id, SUM(kg) AS kg FROM (
        -- Legacy: BW consumed via production_log (formula: output × (1 − coating/1000))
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
-- v_material_stock — now includes zinc consumed from production_items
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
    -- Existing manual material_issue transactions
    SELECT material_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type  = 'material_issue'
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
),
prod_zinc AS (
    -- Zinc/lead consumed during production (from production_items)
    SELECT
        pi.zinc_material_id AS material_id,
        SUM(pi.zinc_kg)     AS qty_out
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.status = 'posted'
      AND pi.zinc_material_id IS NOT NULL
      AND pi.zinc_kg > 0
    GROUP BY pi.zinc_material_id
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
        - COALESCE(mi.qty_out, 0)
        - COALESCE(pz.qty_out, 0)                               AS stock_qty,
    CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
    END                                                         AS weighted_avg_cost,
    (
        m.opening_qty
            + COALESCE(mp.qty_in,  0)
            - COALESCE(mi.qty_out, 0)
            - COALESCE(pz.qty_out, 0)
    )
    * CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
      END                                                       AS stock_value,
    (m.opening_qty + COALESCE(mp.qty_in, 0)
     - COALESCE(mi.qty_out, 0) - COALESCE(pz.qty_out, 0)) < 0  AS is_negative
FROM materials m
LEFT JOIN mat_purchases mp ON mp.material_id = m.id
LEFT JOIN mat_issues    mi ON mi.material_id = m.id
LEFT JOIN prod_zinc     pz ON pz.material_id = m.id;

-- =============================================================================
-- v_production_daily — combined legacy + new batch data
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

-- New rows from production_batches/items
SELECT
    pb.entry_date,
    pi.id                   AS log_id,
    pb.id                   AS batch_id,
    pb.batch_no,
    pb.section,
    pi.product_id,
    p.name                  AS product_name,
    p.type                  AS product_type,
    NULL::uuid              AS source_product_id,
    NULL::text              AS source_product_name,
    pi.output_kg,
    pi.zinc_kg,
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
JOIN production_batches pb ON pb.id = pi.batch_id
JOIN products p            ON p.id  = pi.product_id
WHERE pb.status = 'posted';

-- =============================================================================
-- v_production_monthly
-- =============================================================================
CREATE OR REPLACE VIEW v_production_monthly AS
SELECT
    date_trunc('month', entry_date)::date   AS month,
    product_id,
    product_name,
    product_type,
    SUM(output_kg)                          AS total_output_kg,
    SUM(bw_used_kg)                         AS total_bw_used_kg,
    SUM(zinc_kg)                            AS total_zinc_kg,
    SUM(bundle_count)                       AS total_bundles,
    SUM(scrap_kg)                           AS total_scrap_kg
FROM v_production_daily
GROUP BY
    date_trunc('month', entry_date)::date,
    product_id, product_name, product_type
ORDER BY month DESC, product_name;

-- =============================================================================
-- v_dashboard — updated wire_stock CTE to reference v_product_stock
-- (avoids duplicating the new bw_used / prod_out logic)
-- =============================================================================
CREATE OR REPLACE VIEW v_dashboard AS
WITH
-- Cash position
cash_pos AS (
    SELECT
        COALESCE(SUM(CASE WHEN pa.type = 'cash' THEN
            COALESCE(c.cash_in,0) - COALESCE(c.cash_out,0) ELSE 0 END), 0) AS cash_in_hand,
        COALESCE(SUM(CASE WHEN pa.type = 'bank' THEN
            COALESCE(c.cash_in,0) - COALESCE(c.cash_out,0) ELSE 0 END), 0) AS bank_balance
    FROM payment_accounts pa
    LEFT JOIN (
        SELECT
            payment_account_id,
            SUM(CASE WHEN entry_type IN (
                'sale','customer_collection','customer_advance','other_receipt',
                'other_income','opening_balance','loan_received'
            ) THEN COALESCE(amount_input, qty_in_kg * COALESCE(rate,0)) ELSE 0 END) AS cash_in,
            SUM(CASE WHEN entry_type IN (
                'purchase','purchase_payment','supplier_advance','wage_payment',
                'worker_advance','worker_bonus','worker_donation',
                'outside_labour_advance','outside_labour_payment','expense',
                'maintenance_expense','other_expense','loan_installment',
                'other_payment','job_work_payment','sales_return'
            ) THEN COALESCE(amount_input, qty_out_kg * COALESCE(rate,0)) ELSE 0 END) AS cash_out
        FROM transactions
        WHERE payment_account_id IS NOT NULL AND is_deleted = false
        GROUP BY payment_account_id
    ) c ON c.payment_account_id = pa.id
    WHERE pa.status = 'active'
),
-- Today's sales
today_sales AS (
    SELECT
        COALESCE(SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate,0))), 0) AS amount,
        COALESCE(SUM(qty_out_kg), 0)  AS kg
    FROM transactions
    WHERE entry_type = 'sale'
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
),
-- Today's production (legacy + new)
today_prod AS (
    SELECT COALESCE(SUM(output_kg), 0) AS kg
    FROM v_production_daily
    WHERE entry_date = fn_today_dhaka()
),
-- Receivables
receivables AS (
    SELECT COALESCE(SUM(
        p.opening_due
        + COALESCE(sal.qty_out, 0)
        - COALESCE(disc.total,  0)
        - COALESCE(ret.qty_in,  0)
        - COALESCE(col.total,   0)
    ), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate,0))) AS qty_out
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0))) AS qty_in
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false GROUP BY party_id
    ) ret ON ret.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance')
          AND is_deleted = false GROUP BY party_id
    ) col ON col.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
-- Payables
payables AS (
    SELECT COALESCE(SUM(
        p.opening_due
        + COALESCE(pur.total, 0)
        - COALESCE(disc.total, 0)
        - COALESCE(pay.total,  0)
    ), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0))) AS total
        FROM transactions WHERE entry_type = 'purchase' AND is_deleted = false GROUP BY party_id
    ) pur ON pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type = 'purchase_discount' AND is_deleted = false GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input,0)) AS total
        FROM transactions WHERE entry_type IN ('purchase_payment','supplier_advance')
          AND is_deleted = false GROUP BY party_id
    ) pay ON pay.party_id = p.id
    WHERE p.type = 'supplier' AND p.status = 'active'
),
-- Wire stock — now reads from v_product_stock (includes new production_items)
wire_stock AS (
    SELECT
        COALESCE(SUM(factory_stock), 0)  AS wire_stock_kg,
        COALESCE(SUM(stock_value),   0)  AS wire_stock_value
    FROM v_product_stock
    WHERE type IN ('gi_wire','jhar_wire') AND status = 'active'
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
    cp.bank_balance                      AS bank_total,
    cp.cash_in_hand + cp.bank_balance    AS total_cash,
    ts.amount                            AS today_sales_amount,
    ts.amount                            AS today_sales,
    ts.kg                                AS today_sales_kg,
    tp.kg                                AS today_production_kg,
    rec.total                            AS receivables_total,
    pay.total                            AS payables_total,
    ws.wire_stock_kg,
    ws.wire_stock_value,
    p.cnt                                AS pending_rate_count,
    mpl.monthly_profit,
    mpl.monthly_profit                   AS pl_net_profit_mtd,
    fn_today_dhaka()::text               AS today_date,
    0::numeric                           AS raw_stock_value,
    0::numeric                           AS net_position,
    0::bigint                            AS integrity_issue_count
FROM cash_pos cp,
     today_sales ts,
     today_prod tp,
     receivables rec,
     payables pay,
     wire_stock ws,
     pending p,
     monthly_pl mpl;

-- =============================================================================
-- Grants (re-apply after DROP/CREATE)
-- =============================================================================
GRANT SELECT ON v_production_derived    TO authenticated;
GRANT SELECT ON v_product_stock         TO authenticated;
GRANT SELECT ON v_material_stock        TO authenticated;
GRANT SELECT ON v_production_daily      TO authenticated;
GRANT SELECT ON v_production_monthly    TO authenticated;
GRANT SELECT ON v_dashboard             TO authenticated;
