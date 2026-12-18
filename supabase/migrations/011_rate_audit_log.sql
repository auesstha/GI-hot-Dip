-- =============================================================================
-- 011_rate_audit_log.sql
-- Rate audit history + RLS policy to lock finalized purchase rates
-- Run in Supabase SQL Editor
-- =============================================================================

-- ── Rate audit log ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rate_audit_log (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    txn_id          uuid NOT NULL REFERENCES transactions(id),
    party_id        uuid REFERENCES parties(id),
    action          text NOT NULL CHECK (action IN ('finalized','corrected')),
    prev_rate       numeric,
    new_rate        numeric NOT NULL,
    prev_amount     numeric,
    new_amount      numeric NOT NULL,
    qty_kg          numeric,
    diff_amount     numeric GENERATED ALWAYS AS (new_amount - COALESCE(prev_amount, 0)) STORED,
    reason          text,
    performed_by    uuid NOT NULL REFERENCES profiles(id),
    performed_at    timestamptz DEFAULT now()
);

-- Index for quick per-transaction history lookup
CREATE INDEX IF NOT EXISTS idx_rate_audit_log_txn ON rate_audit_log(txn_id);
CREATE INDEX IF NOT EXISTS idx_rate_audit_log_party ON rate_audit_log(party_id);

-- RLS on rate_audit_log
ALTER TABLE rate_audit_log ENABLE ROW LEVEL SECURITY;

-- Only authenticated active users can read
CREATE POLICY "rate_audit_log_select" ON rate_audit_log
    FOR SELECT USING (fn_is_active(auth.uid()));

-- Only super_admin can insert (rate finalization/correction always goes through backend functions)
CREATE POLICY "rate_audit_log_insert" ON rate_audit_log
    FOR INSERT WITH CHECK (
        EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'super_admin')
    );

-- No update/delete allowed on audit log (immutable history)
-- (no INSERT/UPDATE/DELETE policies = blocked)

GRANT SELECT ON rate_audit_log TO authenticated;
GRANT INSERT ON rate_audit_log TO authenticated;

-- ── RLS policy: prevent non-super-admins from modifying finalized rates ────────
-- Drop existing permissive policy on transactions if it allows updates too broadly
-- Add a restrictive policy: if rate_status = 'confirmed', only super_admin can update rate/rate_status

-- We use a ROW SECURITY policy (USING + WITH CHECK on UPDATE)
-- Existing update policies may already allow this - add an EXPLICIT DENY via check

-- Policy: When updating a transaction that is 'confirmed', require super_admin role
CREATE POLICY "transactions_rate_lock" ON transactions
    AS RESTRICTIVE
    FOR UPDATE
    USING (
        -- If this row currently has rate_status='confirmed',
        -- only allow if user is super_admin
        CASE
            WHEN rate_status = 'confirmed'
            THEN EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'super_admin')
            ELSE true
        END
    )
    WITH CHECK (
        -- After update, if becoming confirmed, only super_admin
        CASE
            WHEN rate_status = 'confirmed'
            THEN EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'super_admin')
            ELSE true
        END
    );

-- ── Helper view: pending rates with full details ───────────────────────────────
CREATE OR REPLACE VIEW v_pending_rates_detail AS
SELECT
    t.id,
    t.txn_no,
    t.entry_date,
    t.party_id,
    p.name          AS party_name,
    p.phone         AS party_phone,
    t.product_id,
    pr.name         AS product_name,
    pr.code         AS product_code,
    pr.size         AS product_size,
    t.qty_in_kg,
    t.description,
    t.reference,
    t.bundle_count,
    t.created_at,
    t.created_by,
    cf.full_name    AS created_by_name
FROM transactions t
JOIN parties p  ON p.id = t.party_id
LEFT JOIN products pr ON pr.id = t.product_id
LEFT JOIN profiles cf ON cf.id = t.created_by
WHERE t.entry_type  = 'purchase'
  AND t.rate_status = 'pending'
  AND t.is_deleted  = false
ORDER BY t.entry_date, t.txn_no;

GRANT SELECT ON v_pending_rates_detail TO authenticated;
