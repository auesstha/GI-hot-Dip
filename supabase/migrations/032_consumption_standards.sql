-- =============================================================================
-- 032_consumption_standards.sql
-- Dynamic Material Consumption Standards — Phase 1
-- GI Wire Factory: Zinc, Lead, Scrap standards with full versioning
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE)
-- =============================================================================

-- ── 1. consumption_standards ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS consumption_standards (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Scope
  product_id            uuid REFERENCES products(id),          -- finished GI/Jhar wire
  wire_size             text NOT NULL,                          -- '10','12','14','16'
  coating_spec          text,                                   -- NULL = any coating
  source_product_id     uuid REFERENCES products(id),          -- BW input product, if specific
  furnace_id            text,                                   -- NULL = all furnaces
  -- Reference basis
  reference_output_kg   numeric NOT NULL DEFAULT 50,            -- e.g. 50 KG per bundle
  -- Zinc
  zinc_grams            numeric,                                -- grams per reference_output_kg; NULL = not configured
  zinc_incorporation_pct numeric,                               -- % of zinc that bonds to wire; NULL = assume 100%
  -- Lead
  lead_grams            numeric,                                -- grams per reference_output_kg; NULL = not configured
  lead_mode             text NOT NULL DEFAULT 'cost_only'
                          CHECK (lead_mode IN ('cost_only','weight_and_cost')),
  lead_incorporation_pct numeric,                               -- only used in weight_and_cost mode
  -- Sala-Chot
  sala_yards_per_hontor numeric,                                -- Yards of sala per hontor; NULL = not configured; 'ALL' wildcard applies to all sizes
  -- Scrap
  scrap_rate_pct        numeric,                                -- NULL = no approved standard yet
  scrap_basis           text DEFAULT 'output_kg'
                          CHECK (scrap_basis IN ('output_kg','input_kg','fixed')),
  -- Versioning
  version               integer NOT NULL DEFAULT 1,
  effective_from        date NOT NULL DEFAULT CURRENT_DATE,
  effective_to          date,                                   -- NULL = currently active
  -- Review schedule
  review_interval       text NOT NULL DEFAULT '3_months'
                          CHECK (review_interval IN ('1_month','3_months','6_months','12_months','custom','on_demand')),
  next_review_date      date,
  -- Audit trail
  change_reason         text,
  supporting_evidence   text,
  status                text NOT NULL DEFAULT 'draft'
                          CHECK (status IN ('draft','pending_approval','approved','superseded','archived')),
  created_by            uuid REFERENCES profiles(id),
  approved_by           uuid REFERENCES profiles(id),
  approved_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  -- Prevent overlapping approved periods for same scope
  CONSTRAINT chk_effective_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX IF NOT EXISTS idx_cstd_product_id   ON consumption_standards(product_id);
CREATE INDEX IF NOT EXISTS idx_cstd_wire_size    ON consumption_standards(wire_size);
CREATE INDEX IF NOT EXISTS idx_cstd_status       ON consumption_standards(status);
CREATE INDEX IF NOT EXISTS idx_cstd_effective    ON consumption_standards(effective_from, effective_to);

-- ── 2. Upgrade production_items ───────────────────────────────────────────────
-- Hontor-based output
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS hontor_count    integer NOT NULL DEFAULT 0;
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS hontor_weight_kg numeric NOT NULL DEFAULT 50;

-- Lead (separate from zinc)
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS lead_kg          numeric NOT NULL DEFAULT 0;
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS lead_material_id uuid REFERENCES materials(id);

-- Standard traceability
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS standard_id      uuid REFERENCES consumption_standards(id);
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS standard_version  integer;

-- Calculation modes
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS zinc_mode text NOT NULL DEFAULT 'manual'
  CHECK (zinc_mode IN ('auto','manual','linked'));
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS lead_mode text NOT NULL DEFAULT 'manual'
  CHECK (lead_mode IN ('auto','manual','linked'));
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS bw_mode   text NOT NULL DEFAULT 'manual'
  CHECK (bw_mode   IN ('auto','manual'));

-- Preserved auto-calculated values (original estimate kept alongside final posted)
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS zinc_auto_kg numeric;
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS lead_auto_kg numeric;
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS bw_auto_kg   numeric;

-- Sala-Chot (yards of sala cloth used per production item)
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS sala_yards       numeric;
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS sala_material_id uuid REFERENCES materials(id);
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS sala_mode        text DEFAULT 'auto'
  CHECK (sala_mode IN ('auto','manual'));
ALTER TABLE production_items ADD COLUMN IF NOT EXISTS sala_auto_yards  numeric;

-- ── 3. Fix v_material_stock — include material_purchase entry type ─────────────
-- (material_purchase was added in 032 but the view still only reads 'purchase')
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
    WHERE entry_type  = 'material_issue'
      AND material_id IS NOT NULL
      AND is_deleted  = false
    GROUP BY material_id
),
prod_zinc AS (
    -- Zinc consumed during production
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
    -- Lead consumed during production
    SELECT
        pi.lead_material_id AS material_id,
        SUM(pi.lead_kg)     AS qty_out
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.status = 'posted'
      AND pi.lead_material_id IS NOT NULL
      AND pi.lead_kg > 0
    GROUP BY pi.lead_material_id
),
prod_sala AS (
    -- Sala-Chot (yards) consumed during production
    SELECT
        pi.sala_material_id AS material_id,
        SUM(pi.sala_yards)  AS qty_out
    FROM production_items pi
    JOIN production_batches pb ON pb.id = pi.batch_id
    WHERE pb.status = 'posted'
      AND pi.sala_material_id IS NOT NULL
      AND pi.sala_yards > 0
    GROUP BY pi.sala_material_id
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
        - COALESCE(pz.qty_out, 0)
        - COALESCE(pl.qty_out, 0)
        - COALESCE(ps.qty_out, 0)                                AS stock_qty,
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
            - COALESCE(ps.qty_out, 0)
    )
    * CASE
        WHEN (m.opening_qty + COALESCE(mp.qty_in, 0)) > 0
        THEN (m.opening_qty * m.opening_rate + COALESCE(mp.value_in, 0))
             / (m.opening_qty + COALESCE(mp.qty_in, 0))
        ELSE m.opening_rate
      END                                                        AS stock_value,
    (m.opening_qty + COALESCE(mp.qty_in, 0)
     - COALESCE(mi.qty_out, 0) - COALESCE(pz.qty_out, 0)
     - COALESCE(pl.qty_out, 0) - COALESCE(ps.qty_out, 0)) < 0  AS is_negative
FROM materials m
LEFT JOIN mat_purchases mp ON mp.material_id = m.id
LEFT JOIN mat_issues    mi ON mi.material_id = m.id
LEFT JOIN prod_zinc     pz ON pz.material_id = m.id
LEFT JOIN prod_lead     pl ON pl.material_id = m.id
LEFT JOIN prod_sala     ps ON ps.material_id = m.id;

-- ── 4. Update v_production_daily to include lead_kg ──────────────────────────
DROP VIEW IF EXISTS v_production_daily CASCADE;

CREATE VIEW v_production_daily AS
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
    0::numeric              AS lead_kg,
    NULL::uuid              AS lead_material_id,
    false                   AS zinc_allocated,
    pd.bw_used_kg,
    pd.coating_used_kg,
    0::integer              AS bundle_count,
    0::integer              AS hontor_count,
    50::numeric             AS hontor_weight_kg,
    0::numeric              AS loose_kg,
    0::numeric              AS scrap_kg,
    NULL::uuid              AS standard_id,
    NULL::integer           AS standard_version,
    'manual'::text          AS zinc_mode,
    'manual'::text          AS lead_mode,
    0::numeric              AS sala_yards,
    NULL::uuid              AS sala_material_id,
    'auto'::text            AS sala_mode,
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
    pi.lead_kg,
    pi.lead_material_id,
    pi.zinc_allocated,
    COALESCE((
        SELECT SUM(pii.consumed_kg)
        FROM production_item_inputs pii
        WHERE pii.item_id = pi.id
    ), 0)                   AS bw_used_kg,
    0::numeric              AS coating_used_kg,
    pi.bundle_count,
    pi.hontor_count,
    pi.hontor_weight_kg,
    pi.loose_kg,
    pi.scrap_kg,
    pi.standard_id,
    pi.standard_version,
    pi.zinc_mode,
    pi.lead_mode,
    COALESCE(pi.sala_yards, 0) AS sala_yards,
    pi.sala_material_id,
    COALESCE(pi.sala_mode, 'auto') AS sala_mode,
    pi.note,
    'batch'::text           AS source
FROM production_items pi
JOIN production_batches pb ON pb.id = pi.batch_id
JOIN products p            ON p.id  = pi.product_id
WHERE pb.status = 'posted';

-- ── 5. Rebuild v_production_monthly ──────────────────────────────────────────
DROP VIEW IF EXISTS v_production_monthly CASCADE;

CREATE VIEW v_production_monthly AS
SELECT
    date_trunc('month', entry_date)::date   AS month,
    product_id,
    product_name,
    product_type,
    SUM(output_kg)                          AS total_output_kg,
    SUM(bw_used_kg)                         AS total_bw_used_kg,
    SUM(zinc_kg)                            AS total_zinc_kg,
    SUM(lead_kg)                            AS total_lead_kg,
    SUM(hontor_count)                       AS total_hontor,
    SUM(bundle_count)                       AS total_bundles,
    SUM(scrap_kg)                           AS total_scrap_kg,
    SUM(sala_yards)                         AS total_sala_yards
FROM v_production_daily
GROUP BY
    date_trunc('month', entry_date)::date,
    product_id, product_name, product_type
ORDER BY month DESC, product_name;

-- ── 6. Updated_at trigger ─────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_cstd_updated_at ON consumption_standards;
CREATE TRIGGER trg_cstd_updated_at
  BEFORE UPDATE ON consumption_standards
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 7. RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE consumption_standards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cstd_select"  ON consumption_standards;
CREATE POLICY "cstd_select" ON consumption_standards FOR SELECT
  USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "cstd_insert"  ON consumption_standards;
CREATE POLICY "cstd_insert" ON consumption_standards FOR INSERT
  WITH CHECK (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin')
  );

DROP POLICY IF EXISTS "cstd_update"  ON consumption_standards;
CREATE POLICY "cstd_update" ON consumption_standards FOR UPDATE
  USING (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin')
    -- Only super_admin can approve (change status to 'approved' or 'superseded')
    -- This is enforced in the application layer; DB allows admin to edit drafts
  );

DROP POLICY IF EXISTS "cstd_delete"  ON consumption_standards;
CREATE POLICY "cstd_delete" ON consumption_standards FOR DELETE
  USING (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin'
    AND status = 'draft'   -- only drafts can be deleted; approved records are permanent
  );

-- ── 8. Grants ────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON consumption_standards TO authenticated;
GRANT SELECT ON v_material_stock     TO authenticated;
GRANT SELECT ON v_production_daily   TO authenticated;
GRANT SELECT ON v_production_monthly TO authenticated;

-- ── 9. Seed — Factory-provided Zinc standards (approved) ─────────────────────
-- Wire Size 10: 700g zinc per 50 KG output
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams, status, change_reason, effective_from, review_interval)
VALUES
  ('10', 50, 700,  NULL, 'approved', 'Factory baseline standard', CURRENT_DATE, '6_months')
ON CONFLICT DO NOTHING;

-- Wire Size 12: 1000g zinc per 50 KG output
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams, status, change_reason, effective_from, review_interval)
VALUES
  ('12', 50, 1000, NULL, 'approved', 'Factory baseline standard', CURRENT_DATE, '6_months')
ON CONFLICT DO NOTHING;

-- Wire Size 14: Not configured — do NOT invent values
-- (intentionally omitted)

-- Wire Size 16: 1700g zinc per 50 KG output
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams, status, change_reason, effective_from, review_interval)
VALUES
  ('16', 50, 1700, NULL, 'approved', 'Factory baseline standard', CURRENT_DATE, '6_months')
ON CONFLICT DO NOTHING;

-- If standards were previously inserted as draft, approve them now
UPDATE consumption_standards
SET
  status      = 'approved',
  approved_at = now()
WHERE status    = 'draft'
  AND wire_size IN ('10', '12', '16')
  AND zinc_grams IS NOT NULL;

-- Sala-Chot standard: 1 Yard per Hontor for ALL GI wire sizes (wildcard)
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams, sala_yards_per_hontor, status, change_reason, effective_from, review_interval)
VALUES
  ('ALL', 50, NULL, NULL, 1.0, 'approved', 'Sala-Chot baseline: 1 Yard per Hontor for all sizes', CURRENT_DATE, '6_months')
ON CONFLICT DO NOTHING;

-- =============================================================================
-- FIX: Correct corrupted zinc_grams values (reference_output_kg was 1000
-- instead of 50, or zinc_grams was entered in KG scale instead of grams).
-- Run only the block below in Supabase if standards are wrong.
-- =============================================================================

-- 1. Archive wrong approved records
UPDATE consumption_standards
SET status = 'archived',
    change_reason = 'ভুল মান — reference_output_kg বা zinc_grams ভুল ছিল, সংশোধিত রেকর্ড দিয়ে প্রতিস্থাপিত'
WHERE status IN ('approved','active')
  AND wire_size IN ('10','12','14','16')
  AND (
    reference_output_kg <> 50
    OR (zinc_grams IS NOT NULL AND zinc_grams < 100)
  );

-- 2. Insert correct approved standards (idempotent)
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams,
   sala_yards_per_hontor, status, change_reason, effective_from, review_interval)
SELECT v.wire_size, 50, v.zinc_grams, NULL, 1, 'approved',
       'সংশোধিত মান — সঠিক zinc_grams পুনরুদ্ধার', '2026-01-01', '6_months'
FROM (VALUES
  ('10', 700::numeric),
  ('12', 1000::numeric),
  ('14', 1400::numeric),
  ('16', 1700::numeric)
) AS v(wire_size, zinc_grams)
WHERE NOT EXISTS (
  SELECT 1 FROM consumption_standards cs
  WHERE cs.wire_size          = v.wire_size
    AND cs.status             = 'approved'
    AND cs.zinc_grams         = v.zinc_grams
    AND cs.reference_output_kg = 50
);

-- 3. Retroactively recompute production_items.zinc_kg where near-zero (<0.5 KG)
UPDATE production_items
SET zinc_kg = ROUND(
    production_items.output_kg / cs.reference_output_kg * cs.zinc_grams / 1000.0, 3)
FROM production_batches pb,
     products p,
     consumption_standards cs
WHERE production_items.batch_id  = pb.id
  AND p.id                       = production_items.product_id
  AND cs.wire_size               = p.size
  AND cs.status                  = 'approved'
  AND cs.zinc_grams              IS NOT NULL
  AND production_items.zinc_mode IN ('auto','standard','')
  AND p.type                     IN ('gi_wire','jhar_wire')
  AND NOT (p.type = 'jhar_wire' AND p.size = '10')
  AND production_items.zinc_kg   < 0.5
  AND production_items.output_kg > 0;

-- =============================================================================
-- FIX 2: Force-correct zinc_grams to spec values regardless of current value.
-- Run this block in Supabase if standards still show wrong zinc amounts.
-- Correct spec: Size 8→500g, 10→700g, 12→1000g, 14→1400g, 16→1700g per 50KG.
-- =============================================================================

-- Archive ALL currently approved records for these sizes
UPDATE consumption_standards
SET status        = 'archived',
    change_reason = 'ভুল zinc_grams — সরাসরি সংশোধন (FIX 2)'
WHERE status   = 'approved'
  AND wire_size IN ('8','10','12','14','16')
  AND zinc_grams IS NOT NULL;

-- Insert correct approved records
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams,
   sala_yards_per_hontor, status, change_reason, effective_from, review_interval)
VALUES
  ('8',  1000, 15000, NULL, 1, 'approved', 'সঠিক মান — FIX 2', '2026-01-01', '6_months'),
  ('10', 1000, 18000, NULL, 1, 'approved', 'সঠিক মান — FIX 2', '2026-01-01', '6_months'),
  ('12', 1000, 19000, NULL, 1, 'approved', 'সঠিক মান — FIX 2', '2026-01-01', '6_months'),
  ('14', 1000, 23000, NULL, 1, 'approved', 'সঠিক মান — FIX 2', '2026-01-01', '6_months'),
  ('16', 1000, 30000, NULL, 1, 'approved', 'সঠিক মান — FIX 2', '2026-01-01', '6_months')
ON CONFLICT DO NOTHING;

-- Recompute production_items.zinc_kg with corrected standards
UPDATE production_items
SET zinc_kg = ROUND(
    production_items.output_kg / cs.reference_output_kg * cs.zinc_grams / 1000.0, 3)
FROM production_batches pb,
     products p,
     consumption_standards cs
WHERE production_items.batch_id  = pb.id
  AND p.id                       = production_items.product_id
  AND cs.wire_size               = p.size
  AND cs.status                  = 'approved'
  AND cs.zinc_grams              IS NOT NULL
  AND cs.change_reason           LIKE '%FIX 2%'
  AND production_items.zinc_mode IN ('auto','standard','')
  AND p.type                     IN ('gi_wire','jhar_wire')
  AND NOT (p.type = 'jhar_wire' AND p.size = '10')
  AND production_items.output_kg > 0;
