-- =============================================================================
-- 010_supplier_pending_rates.sql
-- Adds pending_qty and pending_count columns to v_supplier_summary
-- Run in Supabase SQL Editor
-- =============================================================================

-- Must DROP first (can't add columns to existing view)
DROP VIEW IF EXISTS v_supplier_summary CASCADE;

CREATE VIEW v_supplier_summary AS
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
    pur.last_txn_date,
    COALESCE(pend.pending_qty,   0)                                 AS pending_qty,
    COALESCE(pend.pending_count, 0)                                 AS pending_count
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
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(qty_in_kg, 0)) AS pending_qty,
        COUNT(*)                    AS pending_count
    FROM transactions
    WHERE entry_type   = 'purchase'
      AND rate_status  = 'pending'
      AND is_deleted   = false
    GROUP BY party_id
) pend ON pend.party_id = p.id
WHERE p.type = 'supplier';

GRANT SELECT ON v_supplier_summary TO authenticated;
