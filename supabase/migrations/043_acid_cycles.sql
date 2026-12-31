-- =============================================================================
-- 043_acid_cycles.sql
-- Acid Purchase-Cycle Costing + Size-Specific Allocation Ratios
-- + Bhushi fuel costing config
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE)
-- =============================================================================

-- ── 1. costing_acid_cycles ───────────────────────────────────────────────────
-- Tracks purchase-to-purchase acid consumption cycles.
-- When a new acid purchase is brought into use, the previous cycle is treated
-- as completed under the purchase-cycle costing assumption.
CREATE TABLE IF NOT EXISTS costing_acid_cycles (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id            uuid NOT NULL REFERENCES materials(id),  -- the acid material row
  cycle_no               integer NOT NULL DEFAULT 1,
  -- Opening purchase that starts this cycle
  start_txn_id           uuid REFERENCES transactions(id),
  cycle_start            date NOT NULL,
  total_purchase_kg      numeric NOT NULL DEFAULT 0,
  total_purchase_value   numeric NOT NULL DEFAULT 0,
  -- Closing purchase that ends this cycle (null = still open/active)
  end_txn_id             uuid REFERENCES transactions(id),
  cycle_end              date,
  actual_depletion_date  date,   -- actual date acid ran out (if known and different)
  -- Computed after closure
  eligible_production_kg numeric,              -- sum of eligible production KG during cycle
  total_weighted_prod_kg numeric,              -- sum of (prod_kg × acid_ratio) for allocation
  cost_per_kg            numeric,              -- total_purchase_value / eligible_production_kg
  cost_per_weighted_kg   numeric,              -- total_purchase_value / total_weighted_prod_kg
  -- Remaining acid carried forward (if next purchase before depletion)
  remaining_kg           numeric DEFAULT 0,
  remaining_value        numeric DEFAULT 0,
  -- Override / correction
  override_reason        text,
  override_by            uuid REFERENCES profiles(id),
  override_at            timestamptz,
  -- Status
  status                 text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','closed','estimated','revised')),
  notes                  text,
  created_by             uuid REFERENCES profiles(id),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_acid_cycle_dates CHECK (cycle_end IS NULL OR cycle_end >= cycle_start)
);

CREATE INDEX IF NOT EXISTS idx_cac2_material ON costing_acid_cycles(material_id);
CREATE INDEX IF NOT EXISTS idx_cac2_status   ON costing_acid_cycles(status);
CREATE INDEX IF NOT EXISTS idx_cac2_dates    ON costing_acid_cycles(cycle_start, cycle_end);

-- ── 2. acid_size_ratios ───────────────────────────────────────────────────────
-- Size-specific relative acid consumption factors.
-- Larger wire diameters expose more surface area and require proportionally
-- more acid treatment.  These are management allocation ratios, NOT measured values.
CREATE TABLE IF NOT EXISTS acid_size_ratios (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wire_size       text NOT NULL,         -- '10','12','14','16', etc.
  product_id      uuid REFERENCES products(id),  -- NULL = applies to all products of this size
  ratio_factor    numeric NOT NULL DEFAULT 1.0,  -- relative factor (e.g. 1.6 for size 16)
  acid_applicable boolean NOT NULL DEFAULT true, -- false = acid not used for this product
  effective_from  date NOT NULL DEFAULT CURRENT_DATE,
  effective_to    date,
  version         integer NOT NULL DEFAULT 1,
  status          text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','approved','superseded','archived')),
  change_reason   text,
  created_by      uuid REFERENCES profiles(id),
  approved_by     uuid REFERENCES profiles(id),
  approved_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_acid_ratio_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX IF NOT EXISTS idx_asr_wire_size ON acid_size_ratios(wire_size);
CREATE INDEX IF NOT EXISTS idx_asr_status    ON acid_size_ratios(status);
CREATE INDEX IF NOT EXISTS idx_asr_dates     ON acid_size_ratios(effective_from, effective_to);

-- ── 3. acid_cycle_allocations ─────────────────────────────────────────────────
-- Per-production-item acid cost allocation record (computed when cycle closes)
CREATE TABLE IF NOT EXISTS acid_cycle_allocations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id            uuid NOT NULL REFERENCES costing_acid_cycles(id) ON DELETE CASCADE,
  -- References either a production_items row (new batch) or production_log row (legacy)
  production_item_id  uuid REFERENCES production_items(id),
  production_log_id   uuid REFERENCES production_log(id),
  production_date     date NOT NULL,
  wire_size           text,
  production_kg       numeric NOT NULL DEFAULT 0,
  ratio_factor        numeric NOT NULL DEFAULT 1.0,
  weighted_prod_kg    numeric NOT NULL DEFAULT 0,  -- production_kg × ratio_factor
  allocated_acid_kg   numeric,                     -- estimated acid KG consumed
  allocated_cost      numeric NOT NULL DEFAULT 0,  -- BDT allocated to this item
  cost_per_kg         numeric,                     -- allocated_cost / production_kg
  allocation_type     text NOT NULL DEFAULT 'weighted'
    CHECK (allocation_type IN ('weighted','direct','provisional','estimated')),
  is_provisional      boolean NOT NULL DEFAULT true,
  finalized_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aca_cycle      ON acid_cycle_allocations(cycle_id);
CREATE INDEX IF NOT EXISTS idx_aca_item       ON acid_cycle_allocations(production_item_id);
CREATE INDEX IF NOT EXISTS idx_aca_date       ON acid_cycle_allocations(production_date);

-- ── 4. Bhushi (fuel) costing config ──────────────────────────────────────────
INSERT INTO costing_overhead_config (config_key, config_value, description)
VALUES
  ('bhushi_costing_method',   'stock_based',    'ভুষি খরচ পদ্ধতি: stock_based / purchase_cycle / actual'),
  ('bhushi_allocation_driver','production_kg',  'ভুষি বরাদ্দ চালক: production_kg / furnace_hours / stage_ratio'),
  ('bhushi_furnace_gi_ratio', '70:30',          'ভুষি ভাগ — ভাট্টি:জিআই (% যদি আলাদা মাপ না থাকে)'),
  ('acid_costing_method',     'purchase_cycle', 'এসিড খরচ পদ্ধতি: purchase_cycle / standard_rate'),
  ('acid_material_name_hint', 'acid',           'এসিড মালামালের নাম (অনুসন্ধান পরামর্শ)'),
  ('aluminium_material_name_hint', 'aluminium', 'অ্যালুমিনিয়াম মালামালের নাম (অনুসন্ধান পরামর্শ)')
ON CONFLICT (config_key) DO NOTHING;

-- ── 5. Seed proposed default acid ratios (status=draft, needs Super Admin approval) ──
-- Based on spec §44: Size 10=1.00, Size 12=1.20, Size 14=1.40, Size 16=1.60
-- These are PROPOSED — Super Admin must review and approve.
INSERT INTO acid_size_ratios (wire_size, ratio_factor, acid_applicable, status, change_reason, effective_from)
VALUES
  ('10', 1.00, true, 'draft', 'প্রস্তাবিত প্রাথমিক মান — সুপার অ্যাডমিন অনুমোদন প্রয়োজন', CURRENT_DATE),
  ('12', 1.20, true, 'draft', 'প্রস্তাবিত প্রাথমিক মান — সুপার অ্যাডমিন অনুমোদন প্রয়োজন', CURRENT_DATE),
  ('14', 1.40, true, 'draft', 'প্রস্তাবিত প্রাথমিক মান — সুপার অ্যাডমিন অনুমোদন প্রয়োজন', CURRENT_DATE),
  ('16', 1.60, true, 'draft', 'প্রস্তাবিত প্রাথমিক মান — সুপার অ্যাডমিন অনুমোদন প্রয়োজন', CURRENT_DATE)
ON CONFLICT DO NOTHING;

-- ── 6. Updated_at triggers ────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_acid_cycle_updated_at ON costing_acid_cycles;
CREATE TRIGGER trg_acid_cycle_updated_at
  BEFORE UPDATE ON costing_acid_cycles
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

DROP TRIGGER IF EXISTS trg_acid_ratio_updated_at ON acid_size_ratios;
CREATE TRIGGER trg_acid_ratio_updated_at
  BEFORE UPDATE ON acid_size_ratios
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 7. RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE costing_acid_cycles     ENABLE ROW LEVEL SECURITY;
ALTER TABLE acid_size_ratios        ENABLE ROW LEVEL SECURITY;
ALTER TABLE acid_cycle_allocations  ENABLE ROW LEVEL SECURITY;

-- costing_acid_cycles
DROP POLICY IF EXISTS "acid_cycle_select" ON costing_acid_cycles;
CREATE POLICY "acid_cycle_select" ON costing_acid_cycles FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "acid_cycle_insert" ON costing_acid_cycles;
CREATE POLICY "acid_cycle_insert" ON costing_acid_cycles FOR INSERT
  WITH CHECK (fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

DROP POLICY IF EXISTS "acid_cycle_update" ON costing_acid_cycles;
CREATE POLICY "acid_cycle_update" ON costing_acid_cycles FOR UPDATE
  USING (fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

-- acid_size_ratios
DROP POLICY IF EXISTS "acid_ratio_select" ON acid_size_ratios;
CREATE POLICY "acid_ratio_select" ON acid_size_ratios FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "acid_ratio_insert" ON acid_size_ratios;
CREATE POLICY "acid_ratio_insert" ON acid_size_ratios FOR INSERT
  WITH CHECK (fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

DROP POLICY IF EXISTS "acid_ratio_update" ON acid_size_ratios;
CREATE POLICY "acid_ratio_update" ON acid_size_ratios FOR UPDATE
  USING (fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

-- acid_cycle_allocations
DROP POLICY IF EXISTS "acid_alloc_select" ON acid_cycle_allocations;
CREATE POLICY "acid_alloc_select" ON acid_cycle_allocations FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "acid_alloc_insert" ON acid_cycle_allocations;
CREATE POLICY "acid_alloc_insert" ON acid_cycle_allocations FOR INSERT
  WITH CHECK (fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

-- ── 8. Grants ────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE ON costing_acid_cycles    TO authenticated;
GRANT SELECT, INSERT, UPDATE ON acid_size_ratios       TO authenticated;
GRANT SELECT, INSERT, UPDATE ON acid_cycle_allocations TO authenticated;

-- ── 9. Helper: get approved acid ratio for a wire size on a given date ────────
CREATE OR REPLACE FUNCTION fn_get_acid_ratio(
  p_wire_size  text,
  p_as_of_date date DEFAULT CURRENT_DATE
) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT COALESCE(
    (SELECT ratio_factor
     FROM acid_size_ratios
     WHERE wire_size = p_wire_size
       AND status = 'approved'
       AND effective_from <= p_as_of_date
       AND (effective_to IS NULL OR effective_to >= p_as_of_date)
     ORDER BY effective_from DESC
     LIMIT 1),
    1.0  -- default ratio = 1.0 if no approved ratio found
  );
$$;

GRANT EXECUTE ON FUNCTION fn_get_acid_ratio(text, date) TO authenticated;

-- ── 10. RPC: compute acid cycle allocation for a given cycle ──────────────────
CREATE OR REPLACE FUNCTION rpc_acid_cycle_allocation(p_cycle_id uuid)
RETURNS TABLE (
  production_date     date,
  wire_size           text,
  production_kg       numeric,
  ratio_factor        numeric,
  weighted_prod_kg    numeric,
  allocated_acid_kg   numeric,
  allocated_cost      numeric,
  cost_per_kg         numeric
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
WITH cycle AS (
  SELECT * FROM costing_acid_cycles WHERE id = p_cycle_id
),
cycle_production AS (
  -- New batch production during cycle window
  SELECT
    pb.entry_date,
    p.size                             AS wire_size,
    SUM(pi.output_kg)                  AS prod_kg
  FROM production_items pi
  JOIN production_batches pb ON pb.id = pi.batch_id
  JOIN products p ON p.id = pi.product_id
  JOIN cycle c ON TRUE
  WHERE pb.status = 'posted'
    AND pb.entry_date >= c.cycle_start
    AND (c.cycle_end IS NULL OR pb.entry_date < c.cycle_end)
    AND p.type IN ('gi_wire','jhar_wire')
  GROUP BY pb.entry_date, p.size
),
with_ratios AS (
  SELECT
    cp.entry_date,
    cp.wire_size,
    cp.prod_kg,
    fn_get_acid_ratio(cp.wire_size, cp.entry_date) AS ratio,
    cp.prod_kg * fn_get_acid_ratio(cp.wire_size, cp.entry_date) AS weighted_kg
  FROM cycle_production cp
),
totals AS (
  SELECT SUM(weighted_kg) AS total_weighted FROM with_ratios
),
cycle_data AS (
  SELECT total_purchase_value, total_purchase_kg FROM cycle
)
SELECT
  wr.entry_date,
  wr.wire_size,
  wr.prod_kg,
  wr.ratio,
  wr.weighted_kg,
  CASE WHEN t.total_weighted > 0
    THEN cd.total_purchase_kg * wr.weighted_kg / t.total_weighted
    ELSE 0
  END AS alloc_acid_kg,
  CASE WHEN t.total_weighted > 0
    THEN cd.total_purchase_value * wr.weighted_kg / t.total_weighted
    ELSE 0
  END AS alloc_cost,
  CASE WHEN wr.prod_kg > 0 AND t.total_weighted > 0
    THEN (cd.total_purchase_value * wr.weighted_kg / t.total_weighted) / wr.prod_kg
    ELSE 0
  END AS cost_per_kg
FROM with_ratios wr
CROSS JOIN totals t
CROSS JOIN cycle_data cd
ORDER BY wr.entry_date, wr.wire_size;
$$;

GRANT EXECUTE ON FUNCTION rpc_acid_cycle_allocation(uuid) TO authenticated;
