-- =============================================================================
-- 039_costing_module.sql
-- AI Production Cost & Factory Intelligence Module
-- সাপ্তাহিক উৎপাদন খরচ ও স্মার্ট কারখানা বিশ্লেষণ
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE)
-- =============================================================================

-- ── 1. costing_overhead_config ───────────────────────────────────────────────
-- Stores configurable overhead settings: monthly rent, electricity defaults, etc.
CREATE TABLE IF NOT EXISTS costing_overhead_config (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_key     text NOT NULL UNIQUE,  -- 'monthly_rent', 'electricity_method', etc.
  config_value   text NOT NULL,
  description    text,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  updated_by     uuid REFERENCES profiles(id),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coh_key ON costing_overhead_config(config_key);

-- Seed defaults
INSERT INTO costing_overhead_config (config_key, config_value, description)
VALUES
  ('monthly_rent',               '30000',          'মাসিক কারখানা ভাড়া (BDT)'),
  ('rent_allocation_method',     'production_kg',  'ভাড়া বরাদ্দ পদ্ধতি'),
  ('electricity_allocation_method', 'production_kg', 'বিদ্যুৎ খরচ বরাদ্দ পদ্ধতি'),
  ('stale_rate_days_warning',    '14',             'পুরোনো ক্রয়দর সতর্কতা (দিন)'),
  ('stale_rate_days_critical',   '30',             'অতি পুরোনো ক্রয়দর সতর্কতা (দিন)'),
  ('zinc_variance_pct_warning',  '10',             'জিংক ভ্যারিয়েন্স সতর্কতা (%)'),
  ('aluminium_cycle_rule',       'purchase_to_purchase', 'এলুমিনিয়াম চক্র নিয়ম')
ON CONFLICT (config_key) DO NOTHING;

-- ── 2. costing_expense_classification ────────────────────────────────────────
-- Maps expense_items to costing categories
CREATE TABLE IF NOT EXISTS costing_expense_classification (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_item_id  uuid UNIQUE REFERENCES expense_items(id) ON DELETE CASCADE,
  costing_category text NOT NULL DEFAULT 'admin'
    CHECK (costing_category IN ('manufacturing','admin','selling','finance','excluded')),
  is_overhead      boolean NOT NULL DEFAULT false,
  allocation_driver text NOT NULL DEFAULT 'production_kg'
    CHECK (allocation_driver IN ('production_kg','direct','manual','excluded')),
  notes            text,
  updated_by       uuid REFERENCES profiles(id),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cec_expense ON costing_expense_classification(expense_item_id);
CREATE INDEX IF NOT EXISTS idx_cec_category ON costing_expense_classification(costing_category);

-- ── 3. costing_aluminium_cycles ───────────────────────────────────────────────
-- Tracks purchase-to-purchase aluminium consumption cycles
CREATE TABLE IF NOT EXISTS costing_aluminium_cycles (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id           uuid NOT NULL REFERENCES materials(id),
  cycle_no              integer NOT NULL DEFAULT 1,
  -- Opening purchase that starts this cycle
  start_txn_id          uuid REFERENCES transactions(id),
  cycle_start           date NOT NULL,
  total_purchase_kg     numeric NOT NULL DEFAULT 0,
  total_purchase_value  numeric NOT NULL DEFAULT 0,
  -- Closing purchase that ends this cycle (null = still active)
  end_txn_id            uuid REFERENCES transactions(id),
  cycle_end             date,
  -- Production during this cycle (computed when closed)
  eligible_production_kg numeric,
  cost_per_kg           numeric,  -- total_purchase_value / eligible_production_kg
  -- Status
  status                text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','closed','estimated','revised')),
  -- Exceptions / overrides
  override_reason       text,
  override_by           uuid REFERENCES profiles(id),
  override_at           timestamptz,
  notes                 text,
  created_by            uuid REFERENCES profiles(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_cycle_dates CHECK (cycle_end IS NULL OR cycle_end >= cycle_start)
);

CREATE INDEX IF NOT EXISTS idx_cac_material ON costing_aluminium_cycles(material_id);
CREATE INDEX IF NOT EXISTS idx_cac_status ON costing_aluminium_cycles(status);
CREATE INDEX IF NOT EXISTS idx_cac_dates ON costing_aluminium_cycles(cycle_start, cycle_end);

-- ── 4. costing_weekly_snapshots ───────────────────────────────────────────────
-- Provisional and finalized weekly cost snapshots
CREATE TABLE IF NOT EXISTS costing_weekly_snapshots (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start              date NOT NULL,
  week_end                date NOT NULL,
  -- Production
  total_production_kg     numeric NOT NULL DEFAULT 0,
  -- Primary material cost (purchase-based)
  bw_purchase_cost        numeric NOT NULL DEFAULT 0,
  -- Zinc
  zinc_cost_actual        numeric NOT NULL DEFAULT 0,
  zinc_cost_standard      numeric NOT NULL DEFAULT 0,
  -- Lead
  lead_cost               numeric NOT NULL DEFAULT 0,
  -- Aluminium
  aluminium_cost          numeric NOT NULL DEFAULT 0,
  -- Sala / Bran
  sala_cost               numeric NOT NULL DEFAULT 0,
  -- Labour
  labour_cost             numeric NOT NULL DEFAULT 0,
  overtime_cost           numeric NOT NULL DEFAULT 0,
  -- Overhead
  electricity_cost        numeric NOT NULL DEFAULT 0,
  electricity_estimated   boolean NOT NULL DEFAULT true,
  rent_cost               numeric NOT NULL DEFAULT 0,
  -- Transport
  transport_cost          numeric NOT NULL DEFAULT 0,
  -- Admin
  admin_cost              numeric NOT NULL DEFAULT 0,
  -- Other manufacturing
  maintenance_cost        numeric NOT NULL DEFAULT 0,
  other_mfg_cost          numeric NOT NULL DEFAULT 0,
  -- Totals
  manufacturing_cost      numeric NOT NULL DEFAULT 0,
  fully_loaded_cost       numeric NOT NULL DEFAULT 0,
  cost_per_kg             numeric,
  fully_loaded_per_kg     numeric,
  -- Status
  snapshot_status         text NOT NULL DEFAULT 'provisional'
    CHECK (snapshot_status IN ('provisional','ready','finalized','revised')),
  -- Flags
  missing_components      jsonb,  -- list of missing cost items
  estimated_components    jsonb,  -- list of estimated items
  -- Finalization
  finalized_by            uuid REFERENCES profiles(id),
  finalized_at            timestamptz,
  revision_no             integer NOT NULL DEFAULT 1,
  revision_reason         text,
  created_by              uuid REFERENCES profiles(id),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_snapshot_dates CHECK (week_end >= week_start),
  CONSTRAINT uq_snapshot_week UNIQUE (week_start, revision_no)
);

CREATE INDEX IF NOT EXISTS idx_cws_week ON costing_weekly_snapshots(week_start DESC);
CREATE INDEX IF NOT EXISTS idx_cws_status ON costing_weekly_snapshots(snapshot_status);

-- ── 5. costing_rate_fallback_log ─────────────────────────────────────────────
-- Records when and why a fallback rate was used
CREATE TABLE IF NOT EXISTS costing_rate_fallback_log (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start      date NOT NULL,
  product_id      uuid REFERENCES products(id),
  material_id     uuid REFERENCES materials(id),
  fallback_type   text NOT NULL
    CHECK (fallback_type IN ('prev_week','historical','manual_ref','missing')),
  fallback_rate   numeric,
  fallback_source_week date,
  fallback_ref    text,  -- reference record
  age_days        integer,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crfl_week ON costing_rate_fallback_log(week_start DESC);

-- ── 6. costing_temp_reference_rates ─────────────────────────────────────────
-- Super Admin approved temporary reference rates when no purchase exists
CREATE TABLE IF NOT EXISTS costing_temp_reference_rates (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid REFERENCES products(id),
  material_id     uuid REFERENCES materials(id),
  reference_rate  numeric NOT NULL,
  valid_from      date NOT NULL,
  valid_to        date,
  reason          text NOT NULL,
  approved_by     uuid NOT NULL REFERENCES profiles(id),
  approved_at     timestamptz NOT NULL DEFAULT now(),
  status          text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','expired','cancelled')),
  CONSTRAINT chk_ref_rate CHECK (product_id IS NOT NULL OR material_id IS NOT NULL)
);

-- ── 7. RPC: rpc_weekly_purchase_rates ────────────────────────────────────────
-- Returns weighted purchase rates for all products/materials in a date range
-- with fallback logic
CREATE OR REPLACE FUNCTION rpc_weekly_purchase_rates(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  item_type         text,     -- 'product' or 'material'
  item_id           uuid,
  item_name         text,
  item_size         text,
  purchase_count    bigint,
  total_qty_kg      numeric,
  total_value       numeric,
  weighted_rate     numeric,
  min_rate          numeric,
  max_rate          numeric,
  latest_rate       numeric,
  rate_source       text,     -- 'current_week', 'prev_week', 'historical', 'manual_ref', 'missing'
  rate_source_week  date,
  age_days          integer
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$

  -- Current week product purchases
  WITH curr_product AS (
    SELECT
      'product'::text                       AS item_type,
      t.product_id                          AS item_id,
      p.name                                AS item_name,
      COALESCE(p.size, '')                  AS item_size,
      COUNT(*)                              AS purchase_count,
      SUM(t.qty_in_kg)                      AS total_qty_kg,
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) AS total_value,
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS weighted_rate,
      MIN(t.rate)                           AS min_rate,
      MAX(t.rate)                           AS max_rate,
      (ARRAY_AGG(t.rate ORDER BY t.entry_date DESC, t.created_at DESC))[1] AS latest_rate
    FROM transactions t
    JOIN products p ON p.id = t.product_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false
      AND t.product_id IS NOT NULL
      AND t.qty_in_kg > 0
      AND t.rate IS NOT NULL
      AND t.rate > 0
      AND t.entry_date >= p_week_start
      AND t.entry_date <= p_week_end
    GROUP BY t.product_id, p.name, p.size
  ),
  -- Current week material purchases
  curr_material AS (
    SELECT
      'material'::text                      AS item_type,
      t.material_id                         AS item_id,
      m.name                                AS item_name,
      ''::text                              AS item_size,
      COUNT(*)                              AS purchase_count,
      SUM(t.qty_in_kg)                      AS total_qty_kg,
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) AS total_value,
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS weighted_rate,
      MIN(t.rate)                           AS min_rate,
      MAX(t.rate)                           AS max_rate,
      (ARRAY_AGG(t.rate ORDER BY t.entry_date DESC, t.created_at DESC))[1] AS latest_rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false
      AND t.material_id IS NOT NULL
      AND t.qty_in_kg > 0
      AND t.rate IS NOT NULL
      AND t.rate > 0
      AND t.entry_date >= p_week_start
      AND t.entry_date <= p_week_end
    GROUP BY t.material_id, m.name
  )
  SELECT
    item_type, item_id, item_name, item_size,
    purchase_count, total_qty_kg, total_value, weighted_rate,
    min_rate, max_rate, latest_rate,
    'current_week'::text AS rate_source,
    p_week_start         AS rate_source_week,
    0                    AS age_days
  FROM (
    SELECT * FROM curr_product
    UNION ALL
    SELECT * FROM curr_material
  ) combined
  ORDER BY item_type, item_name;
$$;

-- ── 8. RPC: rpc_rate_with_fallback ───────────────────────────────────────────
-- Returns the best available rate for a product/material with fallback
CREATE OR REPLACE FUNCTION rpc_rate_with_fallback(
  p_product_id  uuid,
  p_material_id uuid,
  p_week_start  date,
  p_week_end    date
)
RETURNS TABLE (
  weighted_rate    numeric,
  total_qty_kg     numeric,
  purchase_count   bigint,
  rate_source      text,
  rate_source_week date,
  age_days         integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
  v_rate numeric;
  v_qty  numeric;
  v_cnt  bigint;
  v_week date;
BEGIN
  -- Try current week
  IF p_product_id IS NOT NULL THEN
    SELECT
      SUM(qty_in_kg * COALESCE(rate,0)) / NULLIF(SUM(qty_in_kg),0),
      SUM(qty_in_kg),
      COUNT(*)
    INTO v_rate, v_qty, v_cnt
    FROM transactions
    WHERE product_id = p_product_id
      AND entry_type IN ('purchase','material_purchase')
      AND is_deleted = false AND qty_in_kg > 0 AND rate > 0
      AND entry_date BETWEEN p_week_start AND p_week_end;
  ELSE
    SELECT
      SUM(qty_in_kg * COALESCE(rate,0)) / NULLIF(SUM(qty_in_kg),0),
      SUM(qty_in_kg),
      COUNT(*)
    INTO v_rate, v_qty, v_cnt
    FROM transactions
    WHERE material_id = p_material_id
      AND entry_type IN ('purchase','material_purchase')
      AND is_deleted = false AND qty_in_kg > 0 AND rate > 0
      AND entry_date BETWEEN p_week_start AND p_week_end;
  END IF;

  IF v_rate IS NOT NULL AND v_rate > 0 THEN
    RETURN QUERY SELECT v_rate, v_qty, v_cnt, 'current_week'::text, p_week_start, 0;
    RETURN;
  END IF;

  -- Fallback: scan backwards up to 90 days
  FOR v_week IN
    SELECT gs::date
    FROM generate_series(p_week_start - 7, p_week_start - 84, -7) gs
    ORDER BY gs DESC
  LOOP
    IF p_product_id IS NOT NULL THEN
      SELECT
        SUM(qty_in_kg * COALESCE(rate,0)) / NULLIF(SUM(qty_in_kg),0),
        SUM(qty_in_kg),
        COUNT(*)
      INTO v_rate, v_qty, v_cnt
      FROM transactions
      WHERE product_id = p_product_id
        AND entry_type IN ('purchase','material_purchase')
        AND is_deleted = false AND qty_in_kg > 0 AND rate > 0
        AND entry_date BETWEEN v_week AND v_week + 6;
    ELSE
      SELECT
        SUM(qty_in_kg * COALESCE(rate,0)) / NULLIF(SUM(qty_in_kg),0),
        SUM(qty_in_kg),
        COUNT(*)
      INTO v_rate, v_qty, v_cnt
      FROM transactions
      WHERE material_id = p_material_id
        AND entry_type IN ('purchase','material_purchase')
        AND is_deleted = false AND qty_in_kg > 0 AND rate > 0
        AND entry_date BETWEEN v_week AND v_week + 6;
    END IF;

    IF v_rate IS NOT NULL AND v_rate > 0 THEN
      RETURN QUERY SELECT
        v_rate, v_qty, v_cnt,
        CASE WHEN v_week = p_week_start - 7 THEN 'prev_week' ELSE 'historical' END::text,
        v_week,
        (p_week_start - v_week)::integer;
      RETURN;
    END IF;
  END LOOP;

  -- Check temp reference rates
  SELECT reference_rate INTO v_rate
  FROM costing_temp_reference_rates
  WHERE (p_product_id IS NOT NULL AND product_id = p_product_id
         OR p_material_id IS NOT NULL AND material_id = p_material_id)
    AND status = 'active'
    AND valid_from <= p_week_start
    AND (valid_to IS NULL OR valid_to >= p_week_end)
  ORDER BY approved_at DESC
  LIMIT 1;

  IF v_rate IS NOT NULL THEN
    RETURN QUERY SELECT v_rate, 0::numeric, 0::bigint, 'manual_ref'::text, p_week_start, 0;
    RETURN;
  END IF;

  -- No rate found
  RETURN QUERY SELECT NULL::numeric, 0::numeric, 0::bigint, 'missing'::text, NULL::date, NULL::integer;
END;
$$;

-- ── 9. RPC: rpc_size_wise_production_cost ────────────────────────────────────
-- Returns comprehensive size-wise production cost for a given week
CREATE OR REPLACE FUNCTION rpc_size_wise_production_cost(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  wire_size             text,
  product_id            uuid,
  product_name          text,
  output_kg             numeric,
  bw_consumed_kg        numeric,
  bw_purchase_rate      numeric,
  bw_rate_source        text,
  bw_cost               numeric,
  zinc_kg               numeric,
  zinc_purchase_rate    numeric,
  zinc_rate_source      text,
  zinc_cost             numeric,
  zinc_standard_grams   numeric,
  zinc_standard_cost    numeric,
  lead_kg               numeric,
  lead_cost             numeric,
  sala_yards            numeric,
  sala_cost             numeric,
  scrap_kg              numeric,
  bundle_count          integer
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  WITH
  -- Production by product for the week
  prod AS (
    SELECT
      p.size                              AS wire_size,
      pd.product_id,
      pd.product_name,
      SUM(pd.output_kg)                   AS output_kg,
      SUM(pd.bw_used_kg)                  AS bw_consumed_kg,
      SUM(pd.zinc_kg)                     AS zinc_kg,
      SUM(pd.lead_kg)                     AS lead_kg,
      0::numeric                          AS sala_yards,
      SUM(pd.scrap_kg)                    AS scrap_kg,
      SUM(pd.bundle_count)::integer       AS bundle_count
    FROM v_production_daily pd
    JOIN products p ON p.id = pd.product_id
    WHERE pd.entry_date BETWEEN p_week_start AND p_week_end
    GROUP BY p.size, pd.product_id, pd.product_name
  ),
  -- BW purchase rates this week (all BW products aggregated by size)
  bw_rates AS (
    SELECT
      p.size,
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate,
      'current_week'::text AS source
    FROM transactions t
    JOIN products p ON p.id = t.product_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND p.type IN ('black_wire','black_wire_pora')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
    GROUP BY p.size
  ),
  -- Zinc material purchase rates this week
  zinc_rates AS (
    SELECT
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate,
      'current_week'::text AS source
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND LOWER(m.name) LIKE '%zinc%'
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),
  -- Lead rates
  lead_rates AS (
    SELECT
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND (LOWER(m.name) LIKE '%lead%' OR LOWER(m.name) LIKE '%শিশা%' OR LOWER(m.name) LIKE '%সীসা%')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),
  -- Sala rates
  sala_rates AS (
    SELECT
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND (LOWER(m.name) LIKE '%sala%' OR LOWER(m.name) LIKE '%সালা%' OR LOWER(m.name) LIKE '%cloth%')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),
  -- Active zinc standards
  zinc_std AS (
    SELECT DISTINCT ON (wire_size)
      wire_size,
      zinc_grams,
      reference_output_kg
    FROM consumption_standards
    WHERE status = 'approved'
      AND zinc_grams IS NOT NULL
      AND effective_from <= p_week_end
      AND (effective_to IS NULL OR effective_to >= p_week_start)
    ORDER BY wire_size, effective_from DESC
  )
  SELECT
    pr.wire_size,
    pr.product_id,
    pr.product_name,
    pr.output_kg,
    pr.bw_consumed_kg,
    -- BW rate (use size-specific, fallback to current week all-BW avg if no size match)
    COALESCE(bwr.rate,
      (SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0)
       FROM transactions t JOIN products p2 ON p2.id = t.product_id
       WHERE t.entry_type IN ('purchase','material_purchase') AND t.is_deleted = false
         AND t.qty_in_kg > 0 AND t.rate > 0
         AND p2.type IN ('black_wire','black_wire_pora')
         AND t.entry_date BETWEEN p_week_start AND p_week_end)
    )                               AS bw_purchase_rate,
    COALESCE(bwr.source, 'missing') AS bw_rate_source,
    -- BW cost = consumed × rate
    pr.bw_consumed_kg * COALESCE(bwr.rate, 0)  AS bw_cost,
    pr.zinc_kg,
    COALESCE(zr.rate, 0)            AS zinc_purchase_rate,
    COALESCE(zr.source, 'missing')  AS zinc_rate_source,
    pr.zinc_kg * COALESCE(zr.rate, 0) AS zinc_cost,
    -- Standard zinc
    COALESCE(zs.zinc_grams, 0)      AS zinc_standard_grams,
    -- Standard zinc cost = (output_kg / ref_kg × zinc_grams / 1000) × zinc_rate
    CASE WHEN zs.reference_output_kg > 0 THEN
      (pr.output_kg / zs.reference_output_kg) * (COALESCE(zs.zinc_grams,0)/1000.0) * COALESCE(zr.rate,0)
    ELSE 0 END                      AS zinc_standard_cost,
    pr.lead_kg,
    pr.lead_kg * COALESCE(lr.rate, 0) AS lead_cost,
    pr.sala_yards,
    pr.sala_yards * COALESCE(sr.rate, 0) AS sala_cost,
    pr.scrap_kg,
    pr.bundle_count
  FROM prod pr
  LEFT JOIN bw_rates bwr ON bwr.size = pr.wire_size
  LEFT JOIN zinc_rates zr ON true
  LEFT JOIN lead_rates lr ON true
  LEFT JOIN sala_rates sr ON true
  LEFT JOIN zinc_std zs ON zs.wire_size = pr.wire_size
  ORDER BY pr.wire_size;
$$;

-- ── 10. RPC: rpc_weekly_labour_cost ──────────────────────────────────────────
-- Returns weekly labour cost from payroll
CREATE OR REPLACE FUNCTION rpc_weekly_labour_cost(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  total_earned    numeric,
  total_paid      numeric,
  worker_count    bigint,
  overtime_cost   numeric,
  advance_given   numeric
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT
    COALESCE(SUM(
      CASE WHEN w.pay_type = 'weekly' THEN
        COALESCE((
          SELECT sh.salary / sh.work_days_per_week * aw.days_worked
          FROM salary_history sh
          WHERE sh.worker_id = aw.worker_id AND sh.effective_from <= p_week_end
          ORDER BY sh.effective_from DESC LIMIT 1
        ), 0)
      ELSE 0 END
    ), 0)                              AS total_earned,
    -- Payments via cashbook
    (SELECT COALESCE(SUM(COALESCE(amount_input,0)),0)
     FROM transactions
     WHERE entry_type = 'wage_payment'
       AND is_deleted = false
       AND entry_date BETWEEN p_week_start AND p_week_end
    )                                  AS total_paid,
    COUNT(DISTINCT aw.worker_id)       AS worker_count,
    -- Overtime: friday_extra_days × daily_rate
    COALESCE(SUM(
      aw.friday_extra_days * COALESCE((
        SELECT sh.salary / sh.work_days_per_week
        FROM salary_history sh
        WHERE sh.worker_id = aw.worker_id AND sh.effective_from <= p_week_end
        ORDER BY sh.effective_from DESC LIMIT 1
      ), 0)
    ), 0)                              AS overtime_cost,
    -- Worker advances
    (SELECT COALESCE(SUM(COALESCE(amount_input,0)),0)
     FROM transactions
     WHERE entry_type = 'worker_advance'
       AND is_deleted = false
       AND entry_date BETWEEN p_week_start AND p_week_end
    )                                  AS advance_given
  FROM attendance_weekly aw
  JOIN workers w ON w.id = aw.worker_id
  WHERE aw.week_start = p_week_start;
$$;

-- ── 11. RPC: rpc_weekly_expenses_by_category ──────────────────────────────────
-- Returns all expenses for the week grouped by P&L category
CREATE OR REPLACE FUNCTION rpc_weekly_expenses_by_category(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  pl_group      text,
  total_amount  numeric,
  txn_count     bigint,
  items         jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  WITH exp AS (
    SELECT
      ei.pl_group,
      ei.name AS item_name,
      COALESCE(t.amount_input, 0) AS amount,
      t.id AS txn_id
    FROM transactions t
    JOIN expense_items ei ON ei.id = t.expense_item_id
    WHERE t.entry_type IN ('expense','maintenance_expense','other_expense')
      AND t.is_deleted = false
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  )
  SELECT
    pl_group,
    SUM(amount)       AS total_amount,
    COUNT(*)          AS txn_count,
    jsonb_agg(jsonb_build_object('name', item_name, 'amount', amount)) AS items
  FROM exp
  GROUP BY pl_group
  ORDER BY total_amount DESC;
$$;

-- ── 12. RPC: rpc_cost_doctor_alerts ──────────────────────────────────────────
-- Rules-based cost validation — returns list of issues
CREATE OR REPLACE FUNCTION rpc_cost_doctor_alerts(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  severity      text,  -- 'critical', 'warning', 'info'
  category      text,
  alert_code    text,
  title_bn      text,
  detail_bn     text,
  affected_item text,
  recommended   text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
BEGIN
  -- Check 1: Wire sizes produced this week without current-week BW purchase rate
  RETURN QUERY
  SELECT
    'warning'::text,
    'ক্রয়দর'::text,
    'MISSING_BW_RATE'::text,
    'ব্ল্যাক ওয়্যার ক্রয়দর নেই'::text,
    ('এই সপ্তাহে ' || p.size || ' নং সাইজের ব্ল্যাক ওয়্যার ক্রয় নেই — পুরোনো দর ব্যবহার হবে')::text,
    p.name::text,
    'এই সপ্তাহে ক্রয় করুন অথবা অস্থায়ী রেফারেন্স রেট সেট করুন'::text
  FROM v_production_daily pd
  JOIN products p ON p.id = pd.product_id
  WHERE pd.entry_date BETWEEN p_week_start AND p_week_end
    AND NOT EXISTS (
      SELECT 1 FROM transactions t JOIN products bw ON bw.id = t.product_id
      WHERE t.entry_type IN ('purchase','material_purchase')
        AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
        AND bw.type IN ('black_wire','black_wire_pora')
        AND bw.size = p.size
        AND t.entry_date BETWEEN p_week_start AND p_week_end
    )
  GROUP BY p.id, p.size, p.name;

  -- Check 2: Zinc consumed but no zinc purchase rate available
  RETURN QUERY
  SELECT
    'critical'::text,
    'জিংক'::text,
    'MISSING_ZINC_RATE'::text,
    'জিংক ক্রয়দর নেই'::text,
    'এই সপ্তাহে কোনো জিংক ক্রয় নেই — জিংক খরচ শূন্য দেখাবে'::text,
    'জিংক'::text,
    'জিংক ক্রয় এন্ট্রি দিন অথবা রেফারেন্স রেট সেট করুন'::text
  WHERE (
    SELECT SUM(zinc_kg) FROM v_production_daily
    WHERE entry_date BETWEEN p_week_start AND p_week_end
  ) > 0
  AND NOT EXISTS (
    SELECT 1 FROM transactions t JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND LOWER(m.name) LIKE '%zinc%'
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  );

  -- Check 3: Production this week but no payroll entry
  RETURN QUERY
  SELECT
    'warning'::text,
    'শ্রমিক মজুরি'::text,
    'MISSING_PAYROLL'::text,
    'সাপ্তাহিক হাজিরা এন্ট্রি নেই'::text,
    'এই সপ্তাহে উৎপাদন হয়েছে কিন্তু হাজিরা এন্ট্রি নেই'::text,
    'সাপ্তাহিক হাজিরা'::text,
    'attendance_weekly-এ হাজিরা এন্ট্রি দিন'::text
  WHERE (
    SELECT SUM(output_kg) FROM v_production_daily
    WHERE entry_date BETWEEN p_week_start AND p_week_end
  ) > 0
  AND NOT EXISTS (
    SELECT 1 FROM attendance_weekly
    WHERE week_start = p_week_start
  );

  -- Check 4: Wire size produced without zinc standard
  RETURN QUERY
  SELECT
    'warning'::text,
    'জিংক মান'::text,
    'MISSING_ZINC_STANDARD'::text,
    'জিংক মান নির্ধারিত নেই'::text,
    ('সাইজ ' || p.size || '-এর জন্য অনুমোদিত জিংক স্ট্যান্ডার্ড নেই')::text,
    p.name::text,
    'Consumption Standards-এ এই সাইজের জিংক মান যোগ করুন'::text
  FROM v_production_daily pd
  JOIN products p ON p.id = pd.product_id
  WHERE pd.entry_date BETWEEN p_week_start AND p_week_end
    AND p.type = 'gi_wire'
    AND NOT EXISTS (
      SELECT 1 FROM consumption_standards cs
      WHERE cs.wire_size = p.size
        AND cs.status = 'approved'
        AND cs.zinc_grams IS NOT NULL
        AND cs.effective_from <= p_week_end
        AND (cs.effective_to IS NULL OR cs.effective_to >= p_week_start)
    )
  GROUP BY p.id, p.size, p.name;

  -- Check 5: No production recorded this week
  RETURN QUERY
  SELECT
    'info'::text,
    'উৎপাদন'::text,
    'NO_PRODUCTION'::text,
    'এই সপ্তাহে উৎপাদন নেই'::text,
    'নির্বাচিত সপ্তাহে কোনো উৎপাদন রেকর্ড পাওয়া যায়নি'::text,
    ''::text,
    'উৎপাদন এন্ট্রি দিন অথবা অন্য সপ্তাহ নির্বাচন করুন'::text
  WHERE NOT EXISTS (
    SELECT 1 FROM v_production_daily
    WHERE entry_date BETWEEN p_week_start AND p_week_end
  );

  RETURN;
END;
$$;

-- ── 13. RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE costing_overhead_config         ENABLE ROW LEVEL SECURITY;
ALTER TABLE costing_expense_classification  ENABLE ROW LEVEL SECURITY;
ALTER TABLE costing_aluminium_cycles        ENABLE ROW LEVEL SECURITY;
ALTER TABLE costing_weekly_snapshots        ENABLE ROW LEVEL SECURITY;
ALTER TABLE costing_rate_fallback_log       ENABLE ROW LEVEL SECURITY;
ALTER TABLE costing_temp_reference_rates    ENABLE ROW LEVEL SECURITY;

-- Drop policies first (safe re-run)
DROP POLICY IF EXISTS "coh_select"  ON costing_overhead_config;
DROP POLICY IF EXISTS "coh_modify"  ON costing_overhead_config;
DROP POLICY IF EXISTS "cec_select"  ON costing_expense_classification;
DROP POLICY IF EXISTS "cec_modify"  ON costing_expense_classification;
DROP POLICY IF EXISTS "cac_select"  ON costing_aluminium_cycles;
DROP POLICY IF EXISTS "cac_modify"  ON costing_aluminium_cycles;
DROP POLICY IF EXISTS "cws_select"  ON costing_weekly_snapshots;
DROP POLICY IF EXISTS "cws_modify"  ON costing_weekly_snapshots;
DROP POLICY IF EXISTS "crfl_select" ON costing_rate_fallback_log;
DROP POLICY IF EXISTS "crfl_insert" ON costing_rate_fallback_log;
DROP POLICY IF EXISTS "ctrr_select" ON costing_temp_reference_rates;
DROP POLICY IF EXISTS "ctrr_modify" ON costing_temp_reference_rates;

CREATE POLICY "coh_select" ON costing_overhead_config FOR SELECT USING (fn_is_active(auth.uid()));
CREATE POLICY "coh_modify" ON costing_overhead_config FOR ALL
  USING (fn_is_active(auth.uid()) AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin');

CREATE POLICY "cec_select" ON costing_expense_classification FOR SELECT USING (fn_is_active(auth.uid()));
CREATE POLICY "cec_modify" ON costing_expense_classification FOR ALL
  USING (fn_is_active(auth.uid()) AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

CREATE POLICY "cac_select" ON costing_aluminium_cycles FOR SELECT USING (fn_is_active(auth.uid()));
CREATE POLICY "cac_modify" ON costing_aluminium_cycles FOR ALL
  USING (fn_is_active(auth.uid()) AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

CREATE POLICY "cws_select" ON costing_weekly_snapshots FOR SELECT USING (fn_is_active(auth.uid()));
CREATE POLICY "cws_modify" ON costing_weekly_snapshots FOR ALL
  USING (fn_is_active(auth.uid()) AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin'));

CREATE POLICY "crfl_select" ON costing_rate_fallback_log FOR SELECT USING (fn_is_active(auth.uid()));
CREATE POLICY "crfl_insert" ON costing_rate_fallback_log FOR INSERT WITH CHECK (fn_is_active(auth.uid()));

CREATE POLICY "ctrr_select" ON costing_temp_reference_rates FOR SELECT USING (fn_is_active(auth.uid()));
CREATE POLICY "ctrr_modify" ON costing_temp_reference_rates FOR ALL
  USING (fn_is_active(auth.uid()) AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin');

-- ── 14. Grants ────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON costing_overhead_config        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON costing_expense_classification  TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON costing_aluminium_cycles        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON costing_weekly_snapshots        TO authenticated;
GRANT SELECT, INSERT               ON costing_rate_fallback_log        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON costing_temp_reference_rates   TO authenticated;

GRANT EXECUTE ON FUNCTION rpc_weekly_purchase_rates(date, date)        TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_rate_with_fallback(uuid, uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_size_wise_production_cost(date, date)    TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_weekly_labour_cost(date, date)           TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_weekly_expenses_by_category(date, date)  TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_cost_doctor_alerts(date, date)           TO authenticated;

-- =============================================================================
-- FIX: Add zinc_standard_ref_kg to rpc_size_wise_production_cost return.
-- Run this block in Supabase SQL editor.
-- =============================================================================
CREATE OR REPLACE FUNCTION rpc_size_wise_production_cost(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  wire_size             text,
  product_id            uuid,
  product_name          text,
  output_kg             numeric,
  bw_consumed_kg        numeric,
  bw_purchase_rate      numeric,
  bw_rate_source        text,
  bw_cost               numeric,
  zinc_kg               numeric,
  zinc_purchase_rate    numeric,
  zinc_rate_source      text,
  zinc_cost             numeric,
  zinc_standard_grams   numeric,
  zinc_standard_ref_kg  numeric,
  zinc_standard_cost    numeric,
  lead_kg               numeric,
  lead_cost             numeric,
  sala_yards            numeric,
  sala_cost             numeric,
  scrap_kg              numeric,
  bundle_count          integer
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  WITH
  prod AS (
    SELECT
      p.size                              AS wire_size,
      pd.product_id,
      pd.product_name,
      SUM(pd.output_kg)                   AS output_kg,
      SUM(pd.bw_used_kg)                  AS bw_consumed_kg,
      SUM(pd.zinc_kg)                     AS zinc_kg,
      SUM(pd.lead_kg)                     AS lead_kg,
      0::numeric                          AS sala_yards,
      SUM(pd.scrap_kg)                    AS scrap_kg,
      SUM(pd.bundle_count)::integer       AS bundle_count
    FROM v_production_daily pd
    JOIN products p ON p.id = pd.product_id
    WHERE pd.entry_date BETWEEN p_week_start AND p_week_end
      AND p.type IN ('gi_wire','jhar_wire')
    GROUP BY p.size, pd.product_id, pd.product_name
  ),
  bw_rates AS (
    SELECT p.size,
      SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate,
      'week_purchase'::text AS source
    FROM transactions t
    JOIN products p ON p.id = t.product_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND p.type IN ('black_wire','black_wire_pora')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
    GROUP BY p.size
  ),
  zinc_rates AS (
    SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate,
      'week_purchase'::text AS source
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND (LOWER(m.name) LIKE '%zinc%' OR LOWER(m.name) LIKE '%জিংক%' OR LOWER(m.name) LIKE '%জিঙ্ক%')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),
  lead_rates AS (
    SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND (LOWER(m.name) LIKE '%lead%' OR LOWER(m.name) LIKE '%সীসা%')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),
  sala_rates AS (
    SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND (LOWER(m.name) LIKE '%sala%' OR LOWER(m.name) LIKE '%সালা%' OR LOWER(m.name) LIKE '%cloth%')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),
  zinc_std AS (
    SELECT DISTINCT ON (wire_size)
      wire_size, zinc_grams, reference_output_kg
    FROM consumption_standards
    WHERE status = 'approved' AND zinc_grams IS NOT NULL
      AND effective_from <= p_week_end
      AND (effective_to IS NULL OR effective_to >= p_week_start)
    ORDER BY wire_size, effective_from DESC
  )
  SELECT
    pr.wire_size, pr.product_id, pr.product_name, pr.output_kg,
    pr.bw_consumed_kg,
    COALESCE(bwr.rate,
      (SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0)
       FROM transactions t JOIN products p2 ON p2.id = t.product_id
       WHERE t.entry_type IN ('purchase','material_purchase') AND t.is_deleted = false
         AND t.qty_in_kg > 0 AND t.rate > 0
         AND p2.type IN ('black_wire','black_wire_pora')
         AND t.entry_date BETWEEN p_week_start AND p_week_end)
    )                               AS bw_purchase_rate,
    COALESCE(bwr.source, 'missing') AS bw_rate_source,
    pr.bw_consumed_kg * COALESCE(bwr.rate, 0) AS bw_cost,
    pr.zinc_kg,
    COALESCE(zr.rate, 0)            AS zinc_purchase_rate,
    COALESCE(zr.source, 'missing')  AS zinc_rate_source,
    pr.zinc_kg * COALESCE(zr.rate, 0) AS zinc_cost,
    COALESCE(zs.zinc_grams, 0)      AS zinc_standard_grams,
    COALESCE(zs.reference_output_kg, 50) AS zinc_standard_ref_kg,
    CASE WHEN COALESCE(zs.reference_output_kg,0) > 0 THEN
      (pr.output_kg / zs.reference_output_kg) * (COALESCE(zs.zinc_grams,0)/1000.0) * COALESCE(zr.rate,0)
    ELSE 0 END                      AS zinc_standard_cost,
    pr.lead_kg,
    pr.lead_kg * COALESCE(lr.rate, 0) AS lead_cost,
    pr.sala_yards,
    pr.sala_yards * COALESCE(sr.rate, 0) AS sala_cost,
    pr.scrap_kg,
    pr.bundle_count
  FROM prod pr
  LEFT JOIN bw_rates bwr ON bwr.size = pr.wire_size
  LEFT JOIN zinc_rates zr ON true
  LEFT JOIN lead_rates lr ON true
  LEFT JOIN sala_rates sr ON true
  LEFT JOIN zinc_std zs ON zs.wire_size = pr.wire_size
  ORDER BY pr.wire_size;
$$;

GRANT EXECUTE ON FUNCTION rpc_size_wise_production_cost(date, date) TO authenticated;

-- ── FIX: rpc_weekly_labour_cost — read from daily_attendance + attendance_weekly ─
-- Replaces the old version that only read attendance_weekly (which is often empty).
-- Strategy: use daily_attendance (individual rows) when available; fall back to
-- attendance_weekly (aggregate) for workers not in daily_attendance for that week.
DROP FUNCTION IF EXISTS rpc_weekly_labour_cost(date, date) CASCADE;

CREATE OR REPLACE FUNCTION rpc_weekly_labour_cost(
  p_week_start date,
  p_week_end   date
)
RETURNS TABLE (
  total_earned  numeric,
  total_paid    numeric,
  worker_count  bigint,
  overtime_cost numeric,
  advance_given numeric
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  WITH

  -- Daily attendance in the week: count present days per worker
  daily_agg AS (
    SELECT
      da.worker_id,
      COUNT(*) FILTER (WHERE da.is_present = true)        AS days_worked,
      COALESCE(SUM(da.overtime_minutes) FILTER (WHERE da.is_present = true), 0) AS total_ot_minutes
    FROM daily_attendance da
    WHERE da.attendance_date BETWEEN p_week_start AND p_week_end
    GROUP BY da.worker_id
  ),

  -- attendance_weekly aggregate (old system)
  weekly_agg AS (
    SELECT
      aw.worker_id,
      aw.days_worked,
      aw.friday_extra_days,
      aw.bonus
    FROM attendance_weekly aw
    WHERE aw.week_start = p_week_start
  ),

  -- Merge: prefer daily_attendance; fall back to attendance_weekly
  merged AS (
    SELECT
      COALESCE(da.worker_id, wa.worker_id)              AS worker_id,
      COALESCE(da.days_worked, wa.days_worked, 0)       AS days_worked,
      COALESCE(da.total_ot_minutes, 0)                  AS total_ot_minutes,
      COALESCE(wa.friday_extra_days, 0)                 AS friday_extra_days,
      COALESCE(wa.bonus, 0)                             AS bonus
    FROM daily_agg da
    FULL OUTER JOIN weekly_agg wa ON wa.worker_id = da.worker_id
  ),

  -- Compute earned wage per worker using latest salary_history
  earned AS (
    SELECT
      m.worker_id,
      m.days_worked,
      m.total_ot_minutes,
      m.friday_extra_days,
      m.bonus,
      COALESCE((
        SELECT sh.salary / NULLIF(sh.work_days_per_week, 0)
        FROM salary_history sh
        WHERE sh.worker_id = m.worker_id
          AND sh.effective_from <= p_week_end
        ORDER BY sh.effective_from DESC
        LIMIT 1
      ), 0) AS daily_rate,
      COALESCE((
        SELECT sh.overtime_rate_multiplier
        FROM salary_history sh
        WHERE sh.worker_id = m.worker_id
          AND sh.effective_from <= p_week_end
        ORDER BY sh.effective_from DESC
        LIMIT 1
      ), 1.0) AS ot_multiplier
    FROM merged m
    JOIN workers w ON w.id = m.worker_id
    WHERE w.pay_type = 'weekly'
  )

  SELECT
    -- Regular earned wages
    COALESCE(SUM(
      e.days_worked * e.daily_rate + e.bonus
    ), 0)                                                 AS total_earned,

    -- Cash paid via cashbook
    (SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0)
     FROM transactions
     WHERE entry_type = 'wage_payment'
       AND is_deleted = false
       AND entry_date BETWEEN p_week_start AND p_week_end
    )                                                     AS total_paid,

    COUNT(DISTINCT e.worker_id)                           AS worker_count,

    -- Overtime: OT minutes from daily_attendance + friday_extra_days from attendance_weekly
    COALESCE(SUM(
      -- OT minutes (daily_attendance)
      (e.total_ot_minutes / 60.0) * e.daily_rate * e.ot_multiplier
      -- Friday extra days (attendance_weekly legacy)
      + e.friday_extra_days * e.daily_rate
    ), 0)                                                 AS overtime_cost,

    -- Worker advances
    (SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0)
     FROM transactions
     WHERE entry_type = 'worker_advance'
       AND is_deleted = false
       AND entry_date BETWEEN p_week_start AND p_week_end
    )                                                     AS advance_given

  FROM earned e;
$$;

GRANT EXECUTE ON FUNCTION rpc_weekly_labour_cost(date, date) TO authenticated;
