-- =============================================================================
-- 030_fix_ledger_id_column.sql
-- Restore `id` column alias (= txn_id) in v_supplier_ledger and v_customer_ledger
-- Migration 024 renamed it to txn_id but frontend queries expect `id`.
-- We keep txn_id and also expose id as an alias.
-- =============================================================================

-- ── v_supplier_ledger ────────────────────────────────────────────────────────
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
        'confirmed'::text AS rate_status, t.description, t.created_at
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
        'confirmed'::text AS rate_status, t.description, t.created_at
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
    r.id               AS id,       -- frontend queries `id`
    r.id               AS txn_id,   -- keep backward compat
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
JOIN all_rows r ON r.party_id = p.id
WHERE p.type = 'supplier';

-- ── v_customer_ledger ────────────────────────────────────────────────────────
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
      AND (t.status IS NULL OR t.status = 'posted')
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
      AND (t.status IS NULL OR t.status = 'posted')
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
      AND (t.status IS NULL OR t.status = 'posted')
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
    r.id               AS id,       -- frontend queries `id`
    r.id               AS txn_id,   -- keep backward compat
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
JOIN all_rows r ON r.party_id = p.id
WHERE p.type = 'customer';

-- Re-grant
GRANT SELECT ON v_supplier_ledger TO authenticated;
GRANT SELECT ON v_customer_ledger TO authenticated;
