-- =============================================================================
-- 035_returns.sql
-- Sales Return, Purchase Return, and Stock Recovery System
-- Builds on existing transactions / ledger / stock engine — no duplication
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE)
-- =============================================================================

-- ── 1. Add purchase_return to entry_type CHECK ────────────────────────────────
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_entry_type_check;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_entry_type_check CHECK (entry_type IN (
    -- Receipt
    'sale','customer_collection','customer_advance',
    'other_receipt','other_income','opening_balance','loan_received',
    'investor_capital_receipt',
    -- Payment / outflow
    'purchase','purchase_payment','supplier_advance',
    'wage_payment','worker_advance','worker_bonus','worker_donation',
    'outside_labour_advance','outside_labour_payment',
    'expense','maintenance_expense','other_expense',
    'loan_installment','other_payment','job_work_payment',
    'investor_capital_refund','investor_return_payment',
    'material_purchase',
    -- Returns
    'sales_return','purchase_return',
    -- Non-cash
    'purchase_discount','sales_discount','worker_advance_adjustment',
    'material_issue','job_work_issue','job_work_return'
  ));

-- ── 2. sales_returns (master header) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sales_returns (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_no         text UNIQUE NOT NULL,          -- CRN-YYYYMMDD-NNNN
  return_date       date NOT NULL DEFAULT CURRENT_DATE,
  customer_id       uuid NOT NULL REFERENCES parties(id),
  original_txn_id   uuid REFERENCES transactions(id),
  original_txn_no   text,
  return_reason     text NOT NULL
                      CHECK (return_reason IN (
                        'unable_to_sell','quality_problem','zinc_coating',
                        'wrong_size','weight_discrepancy','wrong_product',
                        'excess_supply','transport_damage','replacement',
                        'warranty','other'
                      )),
  remarks           text,
  total_qty_kg      numeric NOT NULL DEFAULT 0,
  total_value       numeric NOT NULL DEFAULT 0,
  settlement_method text NOT NULL DEFAULT 'reduce_receivable'
                      CHECK (settlement_method IN (
                        'reduce_receivable','cash_refund','bank_refund',
                        'credit_note','mixed','pending'
                      )),
  cashbook_txn_id   uuid REFERENCES transactions(id),
  status            text NOT NULL DEFAULT 'completed'
                      CHECK (status IN (
                        'draft','goods_received','inspected','approved',
                        'financially_adjusted','completed','rejected','cancelled'
                      )),
  created_by        uuid REFERENCES profiles(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid REFERENCES profiles(id),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sr_customer   ON sales_returns(customer_id);
CREATE INDEX IF NOT EXISTS idx_sr_orig_txn   ON sales_returns(original_txn_id);
CREATE INDEX IF NOT EXISTS idx_sr_date       ON sales_returns(return_date DESC);
CREATE INDEX IF NOT EXISTS idx_sr_status     ON sales_returns(status);

-- ── 3. sales_return_items (line-items + condition split) ──────────────────────
CREATE TABLE IF NOT EXISTS sales_return_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id         uuid NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
  product_id        uuid NOT NULL REFERENCES products(id),
  return_qty_kg     numeric NOT NULL CHECK (return_qty_kg > 0),
  hontor_count      integer NOT NULL DEFAULT 0,
  hontor_weight_kg  numeric NOT NULL DEFAULT 50,
  loose_kg          numeric NOT NULL DEFAULT 0,
  original_rate     numeric,
  return_value      numeric,
  -- Condition split (must sum to return_qty_kg)
  good_qty_kg       numeric NOT NULL DEFAULT 0,
  rework_qty_kg     numeric NOT NULL DEFAULT 0,
  damaged_qty_kg    numeric NOT NULL DEFAULT 0,
  scrap_qty_kg      numeric NOT NULL DEFAULT 0,
  inspection_qty_kg numeric NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_sri_condition_sum CHECK (
    ABS((good_qty_kg + rework_qty_kg + damaged_qty_kg + scrap_qty_kg + inspection_qty_kg)
        - return_qty_kg) < 0.01
  )
);

CREATE INDEX IF NOT EXISTS idx_sri_return_id ON sales_return_items(return_id);
CREATE INDEX IF NOT EXISTS idx_sri_product   ON sales_return_items(product_id);

-- ── 4. purchase_returns (master header) ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchase_returns (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_no         text UNIQUE NOT NULL,          -- DNO-YYYYMMDD-NNNN
  return_date       date NOT NULL DEFAULT CURRENT_DATE,
  supplier_id       uuid NOT NULL REFERENCES parties(id),
  original_txn_id   uuid REFERENCES transactions(id),
  original_txn_no   text,
  return_reason     text NOT NULL
                      CHECK (return_reason IN (
                        'quality_problem','wrong_product','excess_supply',
                        'weight_discrepancy','damaged_goods','specification_mismatch',
                        'price_dispute','other'
                      )),
  remarks           text,
  total_qty_kg      numeric NOT NULL DEFAULT 0,
  total_value       numeric NOT NULL DEFAULT 0,
  settlement_method text NOT NULL DEFAULT 'reduce_payable'
                      CHECK (settlement_method IN (
                        'reduce_payable','cash_refund','bank_refund',
                        'debit_note','mixed','pending'
                      )),
  cashbook_txn_id   uuid REFERENCES transactions(id),
  status            text NOT NULL DEFAULT 'completed'
                      CHECK (status IN (
                        'draft','pending_shipment','shipped','received',
                        'completed','rejected','cancelled'
                      )),
  created_by        uuid REFERENCES profiles(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid REFERENCES profiles(id),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pr_supplier  ON purchase_returns(supplier_id);
CREATE INDEX IF NOT EXISTS idx_pr_orig_txn  ON purchase_returns(original_txn_id);
CREATE INDEX IF NOT EXISTS idx_pr_date      ON purchase_returns(return_date DESC);

-- ── 5. purchase_return_items ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchase_return_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id       uuid NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
  product_id      uuid REFERENCES products(id),
  material_id     uuid REFERENCES materials(id),
  return_qty_kg   numeric NOT NULL CHECK (return_qty_kg > 0),
  original_rate   numeric,
  return_value    numeric,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_pri_product_or_material CHECK (
    (product_id IS NOT NULL) OR (material_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_pri_return_id ON purchase_return_items(return_id);

-- ── 6. Updated_at triggers ────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_sr_updated_at ON sales_returns;
CREATE TRIGGER trg_sr_updated_at
  BEFORE UPDATE ON sales_returns
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

DROP TRIGGER IF EXISTS trg_pr_updated_at ON purchase_returns;
CREATE TRIGGER trg_pr_updated_at
  BEFORE UPDATE ON purchase_returns
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 7. Update v_product_stock — add purchase_return deduction ─────────────────
-- purchase_return uses qty_out_kg on the transactions table
-- (product goes back to supplier → deducted from our stock)
CREATE OR REPLACE VIEW v_product_stock AS
WITH
purchases AS (
    SELECT product_id, SUM(qty_in_kg) AS qty_in
    FROM transactions
    WHERE entry_type = 'purchase' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
sales AS (
    SELECT product_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type = 'sale' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
sales_returns AS (
    -- Good-condition returns restore stock (qty_in_kg set by SalesReturnForm)
    SELECT product_id, SUM(qty_in_kg) AS qty_in
    FROM transactions
    WHERE entry_type = 'sales_return' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
purchase_returns AS (
    -- Purchase returns remove stock (qty_out_kg set by PurchaseReturnForm)
    SELECT product_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type = 'purchase_return' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
job_work_issues AS (
    SELECT product_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type = 'job_work_issue' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
job_work_returns AS (
    SELECT product_id, SUM(qty_in_kg) AS qty_in
    FROM transactions
    WHERE entry_type = 'job_work_return' AND is_deleted = false AND product_id IS NOT NULL
    GROUP BY product_id
),
bw_used AS (
    SELECT product_id, SUM(kg) AS kg FROM (
        SELECT source_product_id AS product_id, SUM(bw_used_kg) AS kg
        FROM v_production_derived
        WHERE source_product_id IS NOT NULL
        GROUP BY source_product_id
        UNION ALL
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
    SELECT product_id, SUM(sent_kg) AS kg FROM bhatti_log GROUP BY product_id
),
bhatti_returned AS (
    SELECT product_id, SUM(returned_kg) AS kg FROM bhatti_log GROUP BY product_id
),
bhatti_at AS (
    SELECT product_id, SUM(sent_kg - COALESCE(returned_kg, 0)) AS at_bhatti_kg
    FROM bhatti_log GROUP BY product_id
),
purchase_value AS (
    SELECT product_id,
        SUM(qty_in_kg * COALESCE(rate, 0)) AS total_value
    FROM transactions
    WHERE entry_type = 'purchase' AND is_deleted = false AND qty_in_kg > 0
    GROUP BY product_id
)
SELECT
    p.id                                                            AS id,
    p.id                                                            AS product_id,
    p.code, p.name, p.type, p.size, p.unit, p.status,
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
        - COALESCE(pret.qty_out,0)                                 AS factory_stock,
    COALESCE(ba.at_bhatti_kg, 0)                                   AS at_bhatti,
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
        - COALESCE(pret.qty_out,0)
        + COALESCE(ba.at_bhatti_kg, 0)                            AS total_stock,
    CASE
        WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
        THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
             / (p.opening_qty + COALESCE(pur.qty_in, 0))
        ELSE p.opening_rate
    END                                                             AS avg_cost,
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
            - COALESCE(pret.qty_out,0)
    )
    * CASE
        WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
        THEN (p.opening_qty * p.opening_rate + COALESCE(pv.total_value, 0))
             / (p.opening_qty + COALESCE(pur.qty_in, 0))
        ELSE p.opening_rate
      END                                                           AS stock_value
FROM products p
LEFT JOIN purchases        pur  ON pur.product_id  = p.id
LEFT JOIN sales            sal  ON sal.product_id  = p.id
LEFT JOIN sales_returns    sr   ON sr.product_id   = p.id
LEFT JOIN purchase_returns pret ON pret.product_id = p.id
LEFT JOIN job_work_issues  jwi  ON jwi.product_id  = p.id
LEFT JOIN job_work_returns jwr  ON jwr.product_id  = p.id
LEFT JOIN bw_used          bu   ON bu.product_id   = p.id
LEFT JOIN prod_out         po   ON po.product_id   = p.id
LEFT JOIN bhatti_sent      bs   ON bs.product_id   = p.id
LEFT JOIN bhatti_returned  br   ON br.product_id   = p.id
LEFT JOIN bhatti_at        ba   ON ba.product_id   = p.id
LEFT JOIN purchase_value   pv   ON pv.product_id   = p.id;

-- ── 8. Update v_material_stock — add purchase_return deduction ────────────────
CREATE OR REPLACE VIEW v_material_stock AS
WITH
mat_purchases AS (
    SELECT
        material_id,
        SUM(qty_in_kg)                       AS qty_in,
        SUM(qty_in_kg * COALESCE(rate, 0))   AS value_in
    FROM transactions
    WHERE entry_type  IN ('purchase', 'material_purchase')
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
),
mat_issues AS (
    SELECT material_id, SUM(qty_out_kg) AS qty_out
    FROM transactions
    WHERE entry_type  IN ('material_issue', 'purchase_return')
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
),
prod_zinc AS (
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
prod_lead AS (
    SELECT
        pi.lead_material_id AS material_id,
        SUM(pi.lead_kg)     AS qty_out
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.status = 'posted'
      AND pi.lead_material_id IS NOT NULL
      AND pi.lead_kg > 0
    GROUP BY pi.lead_material_id
)
SELECT
    m.id, m.name, m.unit, m.category, m.status,
    m.opening_qty, m.opening_rate,
    m.opening_qty
        + COALESCE(mp.qty_in,  0)
        - COALESCE(mi.qty_out, 0)
        - COALESCE(pz.qty_out, 0)
        - COALESCE(pl.qty_out, 0)                                AS stock_qty,
    CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
    END                                                          AS weighted_avg_cost,
    (
        m.opening_qty
            + COALESCE(mp.qty_in,  0)
            - COALESCE(mi.qty_out, 0)
            - COALESCE(pz.qty_out, 0)
            - COALESCE(pl.qty_out, 0)
    )
    * CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
      END                                                        AS stock_value,
    (m.opening_qty + COALESCE(mp.qty_in, 0)
     - COALESCE(mi.qty_out, 0) - COALESCE(pz.qty_out, 0)
     - COALESCE(pl.qty_out, 0)) < 0                             AS is_negative
FROM materials m
LEFT JOIN mat_purchases mp ON mp.material_id = m.id
LEFT JOIN mat_issues    mi ON mi.material_id = m.id
LEFT JOIN prod_zinc     pz ON pz.material_id = m.id
LEFT JOIN prod_lead     pl ON pl.material_id = m.id;

-- ── 9. Update v_supplier_ledger — add purchase_return as credit ───────────────
-- (purchase_return reduces what we owe the supplier)
DROP VIEW IF EXISTS v_supplier_ledger CASCADE;
CREATE OR REPLACE VIEW v_supplier_ledger AS
WITH
purchases AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type, t.product_id, pr.name AS product_name,
        t.qty_in_kg, t.rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'debit' AS side,
        t.rate_status, t.description, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type IN ('purchase', 'material_purchase')
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
payments AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('purchase_payment','supplier_advance','purchase_return')
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
-- Implicit cash credit: when a purchase was paid at entry time (payment_account_id set),
-- generate a matching credit so the supplier balance reflects the actual payment.
-- This covers both 'purchase' and 'material_purchase' paid on the spot.
cash_purchase_payments AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date,
        'cash_purchase_payment'::text AS entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status,
        t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('purchase', 'material_purchase')
      AND t.payment_account_id IS NOT NULL
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
discounts AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'purchase_discount'
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
all_rows AS (
    SELECT * FROM purchases
    UNION ALL SELECT * FROM cash_purchase_payments
    UNION ALL SELECT * FROM payments
    UNION ALL SELECT * FROM discounts
)
SELECT
    p.id               AS party_id,
    p.name             AS party_name,
    p.phone,
    p.opening_due,
    r.id               AS id,
    r.id               AS txn_id,
    r.txn_no,
    r.entry_date,
    r.entry_type,
    r.product_id,
    r.product_name,
    r.qty_in_kg,
    r.rate,
    r.rate_status,
    r.description,
    r.amount,
    r.side,
    CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END AS debit,
    CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END AS credit,
    r.created_at,
    p.opening_due
    + SUM(CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    - SUM(CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    AS running_balance
FROM parties p
JOIN all_rows r ON r.party_id = p.id;

-- ── 10. Update v_customer_ledger — add id alias (mirror 030 fix) ──────────────
-- (sales_return is already included; just ensure id column is present)
DROP VIEW IF EXISTS v_customer_ledger CASCADE;
CREATE OR REPLACE VIEW v_customer_ledger AS
WITH
sales AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type, t.product_id, pr.name AS product_name,
        t.qty_out_kg AS qty_kg, t.rate,
        COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'debit' AS side, t.rate_status, t.description, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'sale'
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
collections AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('customer_collection','customer_advance')
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
discounts AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'sales_discount'
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
returns AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        t.product_id, pr.name AS product_name,
        t.qty_in_kg AS qty_kg, t.rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'sales_return'
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
-- Implicit cash credit: when a sale was collected at entry time (payment_account_id set),
-- generate a matching credit so the customer balance reflects the actual collection.
cash_sale_collections AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date,
        'cash_sale_collection'::text AS entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status,
        t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'sale'
      AND t.payment_account_id IS NOT NULL
      AND t.is_deleted = false
      AND t.status NOT IN ('draft', 'cancelled')
),
all_rows AS (
    SELECT * FROM sales
    UNION ALL SELECT * FROM cash_sale_collections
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
    r.id               AS id,
    r.id               AS txn_id,
    r.txn_no,
    r.entry_date,
    r.entry_type,
    r.product_id,
    r.product_name,
    r.qty_kg,
    r.rate,
    r.rate_status,
    r.description,
    r.amount,
    r.side,
    CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END AS debit,
    CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END AS credit,
    r.created_at,
    p.opening_due
    + SUM(CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    - SUM(CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    AS running_balance
FROM parties p
JOIN all_rows r ON r.party_id = p.id;

-- ── 11. RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE sales_returns         ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_return_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_returns      ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_return_items ENABLE ROW LEVEL SECURITY;

-- Sales returns
DROP POLICY IF EXISTS "sr_select"  ON sales_returns;
CREATE POLICY "sr_select" ON sales_returns FOR SELECT USING (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "sr_insert"  ON sales_returns;
CREATE POLICY "sr_insert" ON sales_returns FOR INSERT WITH CHECK (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "sr_update"  ON sales_returns;
CREATE POLICY "sr_update" ON sales_returns FOR UPDATE
  USING (fn_is_active(auth.uid()) AND
         (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));
DROP POLICY IF EXISTS "sr_delete"  ON sales_returns;
CREATE POLICY "sr_delete" ON sales_returns FOR DELETE
  USING ((SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin'
         AND status = 'draft');

-- Sales return items
DROP POLICY IF EXISTS "sri_select" ON sales_return_items;
CREATE POLICY "sri_select" ON sales_return_items FOR SELECT USING (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "sri_insert" ON sales_return_items;
CREATE POLICY "sri_insert" ON sales_return_items FOR INSERT WITH CHECK (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "sri_update" ON sales_return_items;
CREATE POLICY "sri_update" ON sales_return_items FOR UPDATE
  USING (fn_is_active(auth.uid()) AND
         (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

-- Purchase returns
DROP POLICY IF EXISTS "pr_select"  ON purchase_returns;
CREATE POLICY "pr_select" ON purchase_returns FOR SELECT USING (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "pr_insert"  ON purchase_returns;
CREATE POLICY "pr_insert" ON purchase_returns FOR INSERT WITH CHECK (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "pr_update"  ON purchase_returns;
CREATE POLICY "pr_update" ON purchase_returns FOR UPDATE
  USING (fn_is_active(auth.uid()) AND
         (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

-- Purchase return items
DROP POLICY IF EXISTS "pri_select" ON purchase_return_items;
CREATE POLICY "pri_select" ON purchase_return_items FOR SELECT USING (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS "pri_insert" ON purchase_return_items;
CREATE POLICY "pri_insert" ON purchase_return_items FOR INSERT WITH CHECK (fn_is_active(auth.uid()));

-- ── 12. Grants ────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON sales_returns         TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON sales_return_items    TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON purchase_returns      TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON purchase_return_items TO authenticated;
GRANT SELECT ON v_product_stock   TO authenticated;
GRANT SELECT ON v_material_stock  TO authenticated;
GRANT SELECT ON v_supplier_ledger TO authenticated;
GRANT SELECT ON v_customer_ledger TO authenticated;
