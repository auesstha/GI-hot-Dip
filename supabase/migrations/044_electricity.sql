-- Migration 044: Electricity Metering, Billing & Cost Allocation
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE throughout)

-- ============================================================
-- TABLE 1: electricity_meters
-- ============================================================
CREATE TABLE IF NOT EXISTS electricity_meters (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    serial_no       text NOT NULL,
    model           text,
    location        text,
    phase_type      text NOT NULL DEFAULT 'three_phase'
                        CHECK (phase_type IN ('single_phase','three_phase')),
    has_tariff_split boolean NOT NULL DEFAULT true,
    status          text NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active','inactive')),
    notes           text,
    created_by      uuid REFERENCES profiles(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLE 2: electricity_readings
-- ============================================================
CREATE TABLE IF NOT EXISTS electricity_readings (
    id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    meter_id                    uuid NOT NULL REFERENCES electricity_meters(id),
    reading_date                date NOT NULL,
    reading_time                time NOT NULL,
    reading_datetime_dhaka      timestamptz NOT NULL,
    reg_1_8_0                   numeric NOT NULL,
    reg_1_8_1                   numeric NOT NULL,
    reg_1_8_2                   numeric NOT NULL,
    is_baseline                 boolean NOT NULL DEFAULT false,
    reading_type                text NOT NULL DEFAULT 'routine'
                                    CHECK (reading_type IN (
                                        'routine','month_start','month_end',
                                        'bill_reading','correction','baseline'
                                    )),
    consumption_since_prev_total  numeric,
    consumption_since_prev_t1     numeric,
    consumption_since_prev_t2     numeric,
    prev_reading_id             uuid REFERENCES electricity_readings(id),
    note                        text,
    verified                    boolean NOT NULL DEFAULT false,
    verified_by                 uuid REFERENCES profiles(id),
    verified_at                 timestamptz,
    created_by                  uuid NOT NULL REFERENCES profiles(id),
    created_at                  timestamptz NOT NULL DEFAULT now(),
    updated_at                  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_reading_consistency
        CHECK (
            ABS(reg_1_8_1 + reg_1_8_2 - reg_1_8_0) < 0.1
            OR (reg_1_8_1 = 0 AND reg_1_8_2 = 0)
        )
);

CREATE INDEX IF NOT EXISTS idx_electricity_readings_meter_date
    ON electricity_readings(meter_id, reading_date);

-- ============================================================
-- TABLE 3: electricity_tariffs
-- ============================================================
CREATE TABLE IF NOT EXISTS electricity_tariffs (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tariff_name     text NOT NULL,
    tariff_type     text NOT NULL
                        CHECK (tariff_type IN ('peak','off_peak','flat')),
    rate_per_kwh    numeric NOT NULL,
    vat_pct         numeric NOT NULL DEFAULT 5.0,
    effective_from  date NOT NULL,
    effective_to    date,
    version         integer DEFAULT 1,
    status          text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','active','superseded')),
    notes           text,
    approved_by     uuid REFERENCES profiles(id),
    approved_at     timestamptz,
    created_by      uuid REFERENCES profiles(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLE 4: electricity_monthly_bills
-- ============================================================
CREATE TABLE IF NOT EXISTS electricity_monthly_bills (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    meter_id            uuid NOT NULL REFERENCES electricity_meters(id),
    bill_month          date NOT NULL,
    start_reading_id    uuid REFERENCES electricity_readings(id),
    end_reading_id      uuid REFERENCES electricity_readings(id),
    total_kwh           numeric NOT NULL DEFAULT 0,
    t1_kwh              numeric NOT NULL DEFAULT 0,
    t2_kwh              numeric NOT NULL DEFAULT 0,
    t1_rate             numeric,
    t2_rate             numeric,
    t1_amount           numeric NOT NULL DEFAULT 0,
    t2_amount           numeric NOT NULL DEFAULT 0,
    subtotal            numeric NOT NULL DEFAULT 0,
    vat_amount          numeric NOT NULL DEFAULT 0,
    total_bill          numeric NOT NULL DEFAULT 0,
    demand_charge       numeric NOT NULL DEFAULT 0,
    other_charges       numeric NOT NULL DEFAULT 0,
    final_bill          numeric NOT NULL DEFAULT 0,
    status              text NOT NULL DEFAULT 'draft'
                            CHECK (status IN (
                                'draft','calculated','approved','paid','disputed'
                            )),
    approved_by         uuid REFERENCES profiles(id),
    approved_at         timestamptz,
    cashbook_txn_id     uuid REFERENCES transactions(id),
    notes               text,
    created_by          uuid REFERENCES profiles(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE(meter_id, bill_month)
);

-- ============================================================
-- TABLE 5: electricity_weekly_allocations
-- ============================================================
CREATE TABLE IF NOT EXISTS electricity_weekly_allocations (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    week_start          date NOT NULL,
    week_end            date NOT NULL,
    meter_id            uuid NOT NULL REFERENCES electricity_meters(id),
    t1_kwh              numeric NOT NULL DEFAULT 0,
    t2_kwh              numeric NOT NULL DEFAULT 0,
    total_kwh           numeric NOT NULL DEFAULT 0,
    t1_amount           numeric NOT NULL DEFAULT 0,
    t2_amount           numeric NOT NULL DEFAULT 0,
    total_amount        numeric NOT NULL DEFAULT 0,
    allocation_method   text NOT NULL DEFAULT 'pro_rata_days'
                            CHECK (allocation_method IN (
                                'pro_rata_days','reading_based','manual'
                            )),
    source_bill_id      uuid REFERENCES electricity_monthly_bills(id),
    production_kg       numeric NOT NULL DEFAULT 0,
    cost_per_kg         numeric,
    is_finalized        boolean NOT NULL DEFAULT false,
    notes               text,
    created_by          uuid REFERENCES profiles(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE(week_start, meter_id)
);

-- ============================================================
-- UPDATED_AT TRIGGERS
-- ============================================================
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_electricity_meters_updated_at'
    ) THEN
        CREATE TRIGGER trg_electricity_meters_updated_at
            BEFORE UPDATE ON electricity_meters
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_electricity_readings_updated_at'
    ) THEN
        CREATE TRIGGER trg_electricity_readings_updated_at
            BEFORE UPDATE ON electricity_readings
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_electricity_tariffs_updated_at'
    ) THEN
        CREATE TRIGGER trg_electricity_tariffs_updated_at
            BEFORE UPDATE ON electricity_tariffs
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_electricity_monthly_bills_updated_at'
    ) THEN
        CREATE TRIGGER trg_electricity_monthly_bills_updated_at
            BEFORE UPDATE ON electricity_monthly_bills
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_electricity_weekly_allocations_updated_at'
    ) THEN
        CREATE TRIGGER trg_electricity_weekly_allocations_updated_at
            BEFORE UPDATE ON electricity_weekly_allocations
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE electricity_meters             ENABLE ROW LEVEL SECURITY;
ALTER TABLE electricity_readings           ENABLE ROW LEVEL SECURITY;
ALTER TABLE electricity_tariffs            ENABLE ROW LEVEL SECURITY;
ALTER TABLE electricity_monthly_bills      ENABLE ROW LEVEL SECURITY;
ALTER TABLE electricity_weekly_allocations ENABLE ROW LEVEL SECURITY;

-- ---- electricity_meters ----
DROP POLICY IF EXISTS "elec_meters_select" ON electricity_meters;
CREATE POLICY "elec_meters_select" ON electricity_meters
    FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "elec_meters_insert" ON electricity_meters;
CREATE POLICY "elec_meters_insert" ON electricity_meters
    FOR INSERT WITH CHECK (
        fn_is_active(auth.uid())
        AND (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE id = auth.uid()
                  AND role IN ('super_admin','admin')
            )
            OR fn_has_permission(auth.uid(), 'utilities_rent', 'create')
        )
    );

DROP POLICY IF EXISTS "elec_meters_update" ON electricity_meters;
CREATE POLICY "elec_meters_update" ON electricity_meters
    FOR UPDATE USING (
        fn_is_active(auth.uid())
        AND (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE id = auth.uid()
                  AND role IN ('super_admin','admin')
            )
            OR fn_has_permission(auth.uid(), 'utilities_rent', 'edit')
        )
    );

-- ---- electricity_readings ----
DROP POLICY IF EXISTS "elec_readings_select" ON electricity_readings;
CREATE POLICY "elec_readings_select" ON electricity_readings
    FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "elec_readings_insert" ON electricity_readings;
CREATE POLICY "elec_readings_insert" ON electricity_readings
    FOR INSERT WITH CHECK (
        fn_is_active(auth.uid())
        AND (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE id = auth.uid()
                  AND role IN ('super_admin','admin')
            )
            OR (
                EXISTS (
                    SELECT 1 FROM profiles
                    WHERE id = auth.uid()
                      AND role = 'staff'
                )
                AND fn_has_permission(auth.uid(), 'utilities_rent', 'create')
            )
        )
    );

DROP POLICY IF EXISTS "elec_readings_update" ON electricity_readings;
CREATE POLICY "elec_readings_update" ON electricity_readings
    FOR UPDATE USING (
        fn_is_active(auth.uid())
        AND (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE id = auth.uid()
                  AND role IN ('super_admin','admin')
            )
            OR (
                EXISTS (
                    SELECT 1 FROM profiles
                    WHERE id = auth.uid()
                      AND role = 'staff'
                )
                AND fn_has_permission(auth.uid(), 'utilities_rent', 'edit')
            )
        )
    );

-- ---- electricity_tariffs (admin+ only) ----
DROP POLICY IF EXISTS "elec_tariffs_select" ON electricity_tariffs;
CREATE POLICY "elec_tariffs_select" ON electricity_tariffs
    FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "elec_tariffs_insert" ON electricity_tariffs;
CREATE POLICY "elec_tariffs_insert" ON electricity_tariffs
    FOR INSERT WITH CHECK (
        fn_is_active(auth.uid())
        AND EXISTS (
            SELECT 1 FROM profiles
            WHERE id = auth.uid()
              AND role IN ('super_admin','admin')
        )
    );

DROP POLICY IF EXISTS "elec_tariffs_update" ON electricity_tariffs;
CREATE POLICY "elec_tariffs_update" ON electricity_tariffs
    FOR UPDATE USING (
        fn_is_active(auth.uid())
        AND EXISTS (
            SELECT 1 FROM profiles
            WHERE id = auth.uid()
              AND role IN ('super_admin','admin')
        )
    );

-- ---- electricity_monthly_bills (admin+ only) ----
DROP POLICY IF EXISTS "elec_bills_select" ON electricity_monthly_bills;
CREATE POLICY "elec_bills_select" ON electricity_monthly_bills
    FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "elec_bills_insert" ON electricity_monthly_bills;
CREATE POLICY "elec_bills_insert" ON electricity_monthly_bills
    FOR INSERT WITH CHECK (
        fn_is_active(auth.uid())
        AND EXISTS (
            SELECT 1 FROM profiles
            WHERE id = auth.uid()
              AND role IN ('super_admin','admin')
        )
    );

DROP POLICY IF EXISTS "elec_bills_update" ON electricity_monthly_bills;
CREATE POLICY "elec_bills_update" ON electricity_monthly_bills
    FOR UPDATE USING (
        fn_is_active(auth.uid())
        AND EXISTS (
            SELECT 1 FROM profiles
            WHERE id = auth.uid()
              AND role IN ('super_admin','admin')
        )
    );

-- ---- electricity_weekly_allocations (admin+ only) ----
DROP POLICY IF EXISTS "elec_weekly_alloc_select" ON electricity_weekly_allocations;
CREATE POLICY "elec_weekly_alloc_select" ON electricity_weekly_allocations
    FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "elec_weekly_alloc_insert" ON electricity_weekly_allocations;
CREATE POLICY "elec_weekly_alloc_insert" ON electricity_weekly_allocations
    FOR INSERT WITH CHECK (
        fn_is_active(auth.uid())
        AND EXISTS (
            SELECT 1 FROM profiles
            WHERE id = auth.uid()
              AND role IN ('super_admin','admin')
        )
    );

DROP POLICY IF EXISTS "elec_weekly_alloc_update" ON electricity_weekly_allocations;
CREATE POLICY "elec_weekly_alloc_update" ON electricity_weekly_allocations
    FOR UPDATE USING (
        fn_is_active(auth.uid())
        AND EXISTS (
            SELECT 1 FROM profiles
            WHERE id = auth.uid()
              AND role IN ('super_admin','admin')
        )
    );

-- ============================================================
-- GRANTS
-- ============================================================
GRANT SELECT, INSERT, UPDATE ON electricity_meters             TO authenticated;
GRANT SELECT, INSERT, UPDATE ON electricity_readings           TO authenticated;
GRANT SELECT, INSERT, UPDATE ON electricity_tariffs            TO authenticated;
GRANT SELECT, INSERT, UPDATE ON electricity_monthly_bills      TO authenticated;
GRANT SELECT, INSERT, UPDATE ON electricity_weekly_allocations TO authenticated;

-- ============================================================
-- FUNCTIONS
-- ============================================================

CREATE OR REPLACE FUNCTION fn_electricity_consumption_between(
    p_meter_id  uuid,
    p_from_date date,
    p_to_date   date
)
RETURNS TABLE(
    total_kwh  numeric,
    t1_kwh     numeric,
    t2_kwh     numeric
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT
        COALESCE(SUM(consumption_since_prev_total), 0) AS total_kwh,
        COALESCE(SUM(consumption_since_prev_t1),    0) AS t1_kwh,
        COALESCE(SUM(consumption_since_prev_t2),    0) AS t2_kwh
    FROM electricity_readings
    WHERE meter_id        = p_meter_id
      AND reading_date   BETWEEN p_from_date AND p_to_date
      AND prev_reading_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION fn_electricity_weekly_cost(
    p_week_start date
)
RETURNS TABLE(
    t1_kwh       numeric,
    t2_kwh       numeric,
    total_kwh    numeric,
    t1_amount    numeric,
    t2_amount    numeric,
    total_amount numeric,
    cost_per_kg  numeric
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT
        wa.t1_kwh,
        wa.t2_kwh,
        wa.total_kwh,
        wa.t1_amount,
        wa.t2_amount,
        wa.total_amount,
        wa.cost_per_kg
    FROM electricity_weekly_allocations wa
    WHERE wa.week_start = p_week_start
      AND wa.is_finalized = true
    LIMIT 1;
$$;

-- ============================================================
-- SEED: Factory Meter
-- ============================================================
INSERT INTO electricity_meters (
    id,
    serial_no,
    model,
    location,
    phase_type,
    has_tariff_split,
    status
)
VALUES (
    'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
    '00014339',
    'Hosaf HMI34',
    'কারখানা মেইন',
    'three_phase',
    true,
    'active'
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- SEED: Baseline Reading
-- Note: created_by is required NOT NULL; we use the super_admin
-- profile. The DO block resolves the super_admin uuid at seed time.
-- ============================================================
DO $$
DECLARE
    v_meter_id    uuid := 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
    v_reading_id  uuid := 'b2c3d4e5-f6a7-8901-bcde-f12345678901';
    v_admin_id    uuid;
BEGIN
    -- Resolve super_admin user (created during Phase 1 seed)
    SELECT id INTO v_admin_id
    FROM profiles
    WHERE role = 'super_admin'
    LIMIT 1;

    IF v_admin_id IS NULL THEN
        RAISE NOTICE 'No super_admin found; skipping baseline reading seed. Run after user seed.';
        RETURN;
    END IF;

    INSERT INTO electricity_readings (
        id,
        meter_id,
        reading_date,
        reading_time,
        reading_datetime_dhaka,
        reg_1_8_0,
        reg_1_8_1,
        reg_1_8_2,
        is_baseline,
        reading_type,
        consumption_since_prev_total,
        consumption_since_prev_t1,
        consumption_since_prev_t2,
        prev_reading_id,
        note,
        verified,
        verified_by,
        verified_at,
        created_by
    ) VALUES (
        v_reading_id,
        v_meter_id,
        '2026-11-30',
        '21:44:00',
        '2026-11-30 21:44:00+06',
        10774.0,
        3172.3,
        7601.7,
        true,
        'baseline',
        NULL,
        NULL,
        NULL,
        NULL,
        'প্রারম্ভিক রিডিং — ৩০ নভেম্বর ২০২৬ রাত ৯:৪৪',
        true,
        v_admin_id,
        now(),
        v_admin_id
    )
    ON CONFLICT (id) DO NOTHING;
END $$;

-- ============================================================
-- SEED: Reference Tariff Rates (status='draft', needs approval)
-- ============================================================
INSERT INTO electricity_tariffs (
    id,
    tariff_name,
    tariff_type,
    rate_per_kwh,
    vat_pct,
    effective_from,
    version,
    status
)
VALUES
    (
        'c3d4e5f6-a7b8-9012-cdef-123456789012',
        'পিক (দিন)',
        'peak',
        15.27,
        5.0,
        '2026-01-01',
        1,
        'draft'
    ),
    (
        'd4e5f6a7-b8c9-0123-def0-234567890123',
        'অফ-পিক (রাত)',
        'off_peak',
        11.45,
        5.0,
        '2026-01-01',
        1,
        'draft'
    )
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- SEED: costing_overhead_config keys
-- ============================================================
INSERT INTO costing_overhead_config (config_key, config_value, description)
VALUES
    ('electricity_costing_method',   'monthly_bill',  'বিদ্যুৎ খরচ পদ্ধতি: monthly_bill / weekly_reading'),
    ('electricity_weekly_allocation','pro_rata_days',  'সাপ্তাহিক বরাদ্দ: pro_rata_days / reading_based'),
    ('electricity_meter_serial',     '00014339',       'মিটার সিরিয়াল নম্বর')
ON CONFLICT (config_key) DO NOTHING;

-- ============================================================
-- SMART ELECTRICITY COSTING ENGINE
-- Appended: auto-calculates weekly electricity cost from
-- meter readings using linear interpolation for missing
-- month-boundary readings.
--
-- Priority chain in rpc_electricity_weekly_with_fallback:
--   1. Finalized manual allocation (electricity_weekly_allocations)
--   2. Auto-calculated from meter readings (interpolated if needed)
--   3. Cashbook utilities_rent transactions
--   4. Missing (returns 0)
-- ============================================================

-- ── 1. Interpolated meter reading at any date ─────────────────
-- Uses linear interpolation between surrounding readings.
-- method: 'exact' | 'interpolated' | 'extrapolated' | 'no_data'
CREATE OR REPLACE FUNCTION fn_electricity_reading_at_date(
    p_meter_id    uuid,
    p_target_date date
)
RETURNS TABLE (
    reg_1_8_0 numeric,
    reg_1_8_1 numeric,
    reg_1_8_2 numeric,
    method    text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_prev_date date; v_prev_0 numeric; v_prev_1 numeric; v_prev_2 numeric;
    v_next_date date; v_next_0 numeric; v_next_1 numeric; v_next_2 numeric;
    v_frac      numeric;
BEGIN
    -- Exact reading on this date (latest time wins if multiple)
    SELECT r.reading_date, r.reg_1_8_0, r.reg_1_8_1, r.reg_1_8_2
    INTO v_prev_date, v_prev_0, v_prev_1, v_prev_2
    FROM electricity_readings r
    WHERE r.meter_id = p_meter_id AND r.reading_date = p_target_date
    ORDER BY r.reading_datetime_dhaka DESC LIMIT 1;

    IF FOUND THEN
        RETURN QUERY SELECT v_prev_0, v_prev_1, v_prev_2, 'exact'::text;
        RETURN;
    END IF;

    -- Nearest reading BEFORE target
    SELECT r.reading_date, r.reg_1_8_0, r.reg_1_8_1, r.reg_1_8_2
    INTO v_prev_date, v_prev_0, v_prev_1, v_prev_2
    FROM electricity_readings r
    WHERE r.meter_id = p_meter_id AND r.reading_date < p_target_date
    ORDER BY r.reading_date DESC, r.reading_datetime_dhaka DESC LIMIT 1;

    -- Nearest reading AFTER target
    SELECT r.reading_date, r.reg_1_8_0, r.reg_1_8_1, r.reg_1_8_2
    INTO v_next_date, v_next_0, v_next_1, v_next_2
    FROM electricity_readings r
    WHERE r.meter_id = p_meter_id AND r.reading_date > p_target_date
    ORDER BY r.reading_date ASC, r.reading_datetime_dhaka ASC LIMIT 1;

    IF v_prev_date IS NULL AND v_next_date IS NULL THEN
        RETURN QUERY SELECT 0::numeric, 0::numeric, 0::numeric, 'no_data'::text;
        RETURN;
    END IF;

    IF v_prev_date IS NULL THEN
        RETURN QUERY SELECT v_next_0, v_next_1, v_next_2, 'extrapolated'::text;
        RETURN;
    END IF;

    IF v_next_date IS NULL THEN
        RETURN QUERY SELECT v_prev_0, v_prev_1, v_prev_2, 'extrapolated'::text;
        RETURN;
    END IF;

    -- Linear interpolation between bracketing readings
    v_frac := (p_target_date - v_prev_date)::numeric
            / NULLIF((v_next_date - v_prev_date)::numeric, 0);

    RETURN QUERY SELECT
        ROUND(v_prev_0 + v_frac * (v_next_0 - v_prev_0), 3),
        ROUND(v_prev_1 + v_frac * (v_next_1 - v_prev_1), 3),
        ROUND(v_prev_2 + v_frac * (v_next_2 - v_prev_2), 3),
        'interpolated'::text;
END;
$$;
GRANT EXECUTE ON FUNCTION fn_electricity_reading_at_date(uuid, date) TO authenticated;


-- ── 2. Monthly bill from readings (with tariff application) ──
-- method: 'exact' | 'interpolated' | 'extrapolated' | 'no_data' | 'no_consumption'
CREATE OR REPLACE FUNCTION fn_electricity_auto_bill(
    p_meter_id    uuid,
    p_month_start date   -- first day of the calendar month
)
RETURNS TABLE (
    t1_kwh     numeric,
    t2_kwh     numeric,
    total_kwh  numeric,
    t1_rate    numeric,
    t2_rate    numeric,
    t1_amount  numeric,
    t2_amount  numeric,
    vat_pct    numeric,
    vat_amount numeric,
    final_bill numeric,
    method     text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_month_end   date;
    v_s0 numeric; v_s1 numeric; v_s2 numeric; v_s_method text;
    v_e0 numeric; v_e1 numeric; v_e2 numeric; v_e_method text;
    v_t1_kwh numeric; v_t2_kwh numeric; v_total_kwh numeric;
    v_t1_rate numeric := 0; v_t2_rate numeric := 0; v_vat_pct numeric := 5;
    v_t1_amount numeric; v_t2_amount numeric; v_subtotal numeric; v_vat numeric;
    v_has_split boolean;
    v_method text;
BEGIN
    v_month_end := (p_month_start + interval '1 month' - interval '1 day')::date;

    SELECT rs.reg_1_8_0, rs.reg_1_8_1, rs.reg_1_8_2, rs.method
    INTO v_s0, v_s1, v_s2, v_s_method
    FROM fn_electricity_reading_at_date(p_meter_id, p_month_start) rs;

    SELECT re.reg_1_8_0, re.reg_1_8_1, re.reg_1_8_2, re.method
    INTO v_e0, v_e1, v_e2, v_e_method
    FROM fn_electricity_reading_at_date(p_meter_id, v_month_end) re;

    IF v_s_method = 'no_data' OR v_e_method = 'no_data' THEN
        RETURN QUERY SELECT 0,0,0,0,0,0,0,5::numeric,0,0,'no_data'::text;
        RETURN;
    END IF;

    v_t1_kwh    := GREATEST(0, v_e1 - v_s1);
    v_t2_kwh    := GREATEST(0, v_e2 - v_s2);
    v_total_kwh := GREATEST(0, v_e0 - v_s0);

    IF v_total_kwh = 0 THEN
        RETURN QUERY SELECT 0,0,0,0,0,0,0,5::numeric,0,0,'no_consumption'::text;
        RETURN;
    END IF;

    SELECT has_tariff_split INTO v_has_split
    FROM electricity_meters WHERE id = p_meter_id;

    IF COALESCE(v_has_split, true) THEN
        -- Peak (T1) tariff — alias table to avoid ambiguity with output col vat_pct
        SELECT et1.rate_per_kwh, et1.vat_pct INTO v_t1_rate, v_vat_pct
        FROM electricity_tariffs et1
        WHERE et1.tariff_type = 'peak'
          AND et1.status IN ('active','draft')
          AND et1.effective_from <= p_month_start
        ORDER BY CASE et1.status WHEN 'active' THEN 0 ELSE 1 END, et1.effective_from DESC
        LIMIT 1;

        -- Off-peak (T2) tariff
        SELECT et2.rate_per_kwh INTO v_t2_rate
        FROM electricity_tariffs et2
        WHERE et2.tariff_type = 'off_peak'
          AND et2.status IN ('active','draft')
          AND et2.effective_from <= p_month_start
        ORDER BY CASE et2.status WHEN 'active' THEN 0 ELSE 1 END, et2.effective_from DESC
        LIMIT 1;

        v_t2_rate := COALESCE(v_t2_rate, v_t1_rate);
    ELSE
        -- Flat-rate meter
        SELECT etf.rate_per_kwh, etf.vat_pct INTO v_t1_rate, v_vat_pct
        FROM electricity_tariffs etf
        WHERE etf.tariff_type = 'flat'
          AND etf.status IN ('active','draft')
          AND etf.effective_from <= p_month_start
        ORDER BY CASE etf.status WHEN 'active' THEN 0 ELSE 1 END, etf.effective_from DESC
        LIMIT 1;

        IF v_t1_rate IS NULL THEN
            SELECT etd.rate_per_kwh, etd.vat_pct INTO v_t1_rate, v_vat_pct
            FROM electricity_tariffs etd
            WHERE etd.status IN ('active','draft')
            ORDER BY CASE etd.status WHEN 'active' THEN 0 ELSE 1 END, etd.effective_from DESC
            LIMIT 1;
        END IF;
        v_t2_rate   := v_t1_rate;
        v_t1_kwh    := v_total_kwh;
        v_t2_kwh    := 0;
    END IF;

    v_t1_rate   := COALESCE(v_t1_rate, 0);
    v_t2_rate   := COALESCE(v_t2_rate, 0);
    v_vat_pct   := COALESCE(v_vat_pct, 5);
    v_t1_amount := v_t1_kwh * v_t1_rate;
    v_t2_amount := v_t2_kwh * v_t2_rate;
    v_subtotal  := v_t1_amount + v_t2_amount;
    v_vat       := v_subtotal * v_vat_pct / 100;

    v_method := CASE
        WHEN v_s_method = 'exact'        AND v_e_method = 'exact'        THEN 'exact'
        WHEN v_s_method = 'extrapolated' OR  v_e_method = 'extrapolated' THEN 'extrapolated'
        ELSE 'interpolated'
    END;

    RETURN QUERY SELECT
        ROUND(v_t1_kwh,    2), ROUND(v_t2_kwh,    2), ROUND(v_total_kwh, 2),
        v_t1_rate,             v_t2_rate,
        ROUND(v_t1_amount, 2), ROUND(v_t2_amount, 2),
        v_vat_pct,             ROUND(v_vat, 2),
        ROUND(v_subtotal + v_vat, 2),
        v_method;
END;
$$;
GRANT EXECUTE ON FUNCTION fn_electricity_auto_bill(uuid, date) TO authenticated;


-- ── 3. Pro-rate monthly bill across a week ────────────────────
-- Handles weeks that span two calendar months.
-- source: 'auto_readings' | 'auto_interpolated' | 'partial_data' | 'no_meter'
CREATE OR REPLACE FUNCTION fn_electricity_weekly_from_readings(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (
    total_amount numeric,
    total_kwh    numeric,
    method       text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_meter_id  uuid;
    v_total_amt numeric := 0;
    v_total_kwh numeric := 0;
    v_method    text    := 'auto_readings';
    v_cur_month date;
    v_month_end date;
    v_days_month integer;
    v_overlap    integer;
    v_bill       record;
BEGIN
    SELECT id INTO v_meter_id
    FROM electricity_meters
    WHERE status = 'active'
    ORDER BY created_at LIMIT 1;

    IF v_meter_id IS NULL THEN
        RETURN QUERY SELECT 0::numeric, 0::numeric, 'no_meter'::text;
        RETURN;
    END IF;

    v_cur_month := date_trunc('month', p_week_start)::date;

    WHILE v_cur_month <= date_trunc('month', p_week_end)::date LOOP
        v_month_end  := (v_cur_month + interval '1 month' - interval '1 day')::date;
        v_days_month := v_month_end - v_cur_month + 1;

        v_overlap := GREATEST(0,
            LEAST(p_week_end, v_month_end) - GREATEST(p_week_start, v_cur_month) + 1
        );

        IF v_overlap > 0 THEN
            -- Use explicit column aliases to avoid ambiguity with output column 'method'
            DECLARE
                v_bill_method    text;
                v_bill_final     numeric;
                v_bill_total_kwh numeric;
            BEGIN
                SELECT ab.method, ab.final_bill, ab.total_kwh
                INTO v_bill_method, v_bill_final, v_bill_total_kwh
                FROM fn_electricity_auto_bill(v_meter_id, v_cur_month) ab;

                IF v_bill_method NOT IN ('no_data','no_consumption') AND v_bill_final > 0 THEN
                    v_total_amt := v_total_amt +
                        v_bill_final * v_overlap::numeric / v_days_month::numeric;
                    v_total_kwh := v_total_kwh +
                        v_bill_total_kwh * v_overlap::numeric / v_days_month::numeric;
                    IF v_bill_method != 'exact' AND v_method = 'auto_readings' THEN
                        v_method := 'auto_interpolated';
                    END IF;
                ELSE
                    IF v_method = 'auto_readings' THEN
                        v_method := 'partial_data';
                    END IF;
                END IF;
            END;
        END IF;

        v_cur_month := (v_cur_month + interval '1 month')::date;
    END LOOP;

    RETURN QUERY SELECT ROUND(v_total_amt, 2), ROUND(v_total_kwh, 2), v_method;
END;
$$;
GRANT EXECUTE ON FUNCTION fn_electricity_weekly_from_readings(date, date) TO authenticated;


-- ── 4. Updated rpc_electricity_weekly_with_fallback ───────────
-- New priority chain:
--   1. Finalized manual allocation
--   2. Auto-calculated from meter readings (interpolated if needed)
--   3. Cashbook utilities_rent transactions
--   4. Missing
DROP FUNCTION IF EXISTS rpc_electricity_weekly_with_fallback(date, date);
CREATE OR REPLACE FUNCTION rpc_electricity_weekly_with_fallback(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (
    total_amount numeric,
    total_kwh    numeric,
    source       text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_alloc_amount numeric := 0;
    v_alloc_kwh    numeric := 0;
    v_auto_amount  numeric := 0;
    v_auto_kwh     numeric := 0;
    v_auto_method  text    := 'missing';
    v_cashbook     numeric := 0;
BEGIN
    -- 1. Finalized manual allocation
    SELECT COALESCE(SUM(ewa.total_amount), 0),
           COALESCE(SUM(ewa.total_kwh),    0)
    INTO v_alloc_amount, v_alloc_kwh
    FROM electricity_weekly_allocations ewa
    WHERE ewa.week_start = p_week_start
      AND ewa.is_finalized = true;

    IF v_alloc_amount > 0 THEN
        RETURN QUERY SELECT v_alloc_amount, v_alloc_kwh, 'electricity_module'::text;
        RETURN;
    END IF;

    -- 2. Auto-calculate from meter readings (use aliased columns to avoid ambiguity)
    SELECT fa.total_amount, fa.total_kwh, fa.method
    INTO v_auto_amount, v_auto_kwh, v_auto_method
    FROM fn_electricity_weekly_from_readings(p_week_start, p_week_end) fa;

    IF v_auto_amount > 0 THEN
        RETURN QUERY SELECT v_auto_amount, v_auto_kwh, v_auto_method;
        RETURN;
    END IF;

    -- 3. Cashbook utilities_rent entries
    SELECT COALESCE(SUM(COALESCE(t.amount_input,
        CASE WHEN t.qty_in_kg > 0 AND t.rate IS NOT NULL
             THEN t.qty_in_kg * t.rate ELSE 0 END)), 0)
    INTO v_cashbook
    FROM transactions t
    JOIN expense_items ei ON ei.id = t.expense_item_id
    WHERE ei.pl_group = 'utilities_rent'
      AND t.is_deleted = false
      AND t.entry_date BETWEEN p_week_start AND p_week_end;

    RETURN QUERY SELECT
        v_cashbook,
        0::numeric,
        CASE WHEN v_cashbook > 0 THEN 'cashbook_utilities' ELSE 'missing' END::text;
END;
$$;
GRANT EXECUTE ON FUNCTION rpc_electricity_weekly_with_fallback(date, date) TO authenticated;

-- ============================================================
-- PRODUCTION CAPACITY STANDARDS (3-tier fallback, line ~940)
-- ============================================================
-- (continues below)

-- ============================================================
-- PRODUCTION CAPACITY STANDARDS
-- Machine output capacity per wire size used for electricity
-- allocation weighting. Slower-production sizes receive a higher
-- per-KG electricity allocation because they run longer per KG.
-- ============================================================
CREATE TABLE IF NOT EXISTS electricity_capacity_standards (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    wire_size       text NOT NULL,
    std_output_kg   numeric NOT NULL CHECK (std_output_kg > 0),
    std_hours       numeric NOT NULL DEFAULT 12 CHECK (std_hours > 0),
    -- kg_per_hour = std_output_kg / std_hours (derived, not stored)
    power_factor    numeric NOT NULL DEFAULT 1.0 CHECK (power_factor > 0),
    -- relative machine power vs reference size; 1.0 = equal power
    effective_from  date NOT NULL DEFAULT '2020-01-01',
    effective_to    date,
    status          text NOT NULL DEFAULT 'approved'
                        CHECK (status IN ('draft','approved')),
    notes           text,
    created_by      uuid REFERENCES profiles(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE(wire_size, effective_from)
);

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_elec_cap_std_updated_at') THEN
        CREATE TRIGGER trg_elec_cap_std_updated_at
            BEFORE UPDATE ON electricity_capacity_standards
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

ALTER TABLE electricity_capacity_standards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "elec_cap_std_select" ON electricity_capacity_standards;
CREATE POLICY "elec_cap_std_select" ON electricity_capacity_standards
    FOR SELECT USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "elec_cap_std_insert" ON electricity_capacity_standards;
CREATE POLICY "elec_cap_std_insert" ON electricity_capacity_standards
    FOR INSERT WITH CHECK (
        fn_is_active(auth.uid())
        AND EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('super_admin','admin'))
    );

DROP POLICY IF EXISTS "elec_cap_std_update" ON electricity_capacity_standards;
CREATE POLICY "elec_cap_std_update" ON electricity_capacity_standards
    FOR UPDATE USING (
        fn_is_active(auth.uid())
        AND EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('super_admin','admin'))
    );

GRANT SELECT, INSERT, UPDATE ON electricity_capacity_standards TO authenticated;

-- ── Seed: initial capacity standards per spec ────────────────
-- Size 10: 6000 KG / 12h → 500 KG/h
-- Size 12: 5500 KG / 12h → ~458.3 KG/h
-- Size 14: 3250 KG / 12h → ~270.8 KG/h
-- Size 16: 2800 KG / 12h → ~233.3 KG/h
-- Slower sizes run longer per KG → receive more electricity cost
INSERT INTO electricity_capacity_standards (wire_size, std_output_kg, std_hours, power_factor, status, notes)
VALUES
    ('10', 6000, 12, 1.0, 'approved', 'প্রারম্ভিক মানদণ্ড — ১২ ঘণ্টায় ৬০০০ KG'),
    ('12', 5500, 12, 1.0, 'approved', 'প্রারম্ভিক মানদণ্ড — ১২ ঘণ্টায় ৫৫০০ KG'),
    ('14', 3250, 12, 1.0, 'approved', 'প্রারম্ভিক মানদণ্ড — ১২ ঘণ্টায় ৩২৫০ KG'),
    ('16', 2800, 12, 1.0, 'approved', 'প্রারম্ভিক মানদণ্ড — ১২ ঘণ্টায় ২৮০০ KG')
ON CONFLICT (wire_size, effective_from) DO NOTHING;

-- ============================================================
-- UPDATED rpc_size_wise_production_cost
-- Electricity is now allocated per wire size using machine-hour
-- weighting rather than uniform kg-proportional allocation.
--
-- Formula:
--   est_hours = output_kg / (std_output_kg / std_hours)
--   weight    = est_hours × power_factor
--   elec_cost = total_weekly_electricity × weight / sum(all_weights)
--
-- Sizes with no capacity standard fall back to zero electricity
-- (shown as missing, not silently zero).
-- ============================================================
DROP FUNCTION IF EXISTS rpc_size_wise_production_cost(date, date) CASCADE;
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
  jute_kg               numeric,
  jute_cost             numeric,
  hontor_count          integer,
  scrap_kg              numeric,
  bundle_count          integer,
  -- Machine-hour weighted electricity allocation
  est_machine_hours     numeric,
  electricity_kwh       numeric,
  electricity_cost      numeric,
  electricity_source    text,
  has_capacity_std      boolean
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  WITH
  -- ── Production for the week ───────────────────────────────
  prod AS (
    SELECT
      p.size                              AS wire_size,
      pd.product_id,
      pd.product_name,
      SUM(pd.output_kg)                   AS output_kg,
      SUM(pd.bw_used_kg)                  AS bw_consumed_kg,
      SUM(pd.zinc_kg)                     AS zinc_kg,
      SUM(pd.lead_kg)                     AS lead_kg,
      SUM(COALESCE(pd.sala_yards, 0))     AS sala_yards,
      -- jute_kg: 0 here (computed separately via jute_items CTE below)
      0::numeric                          AS jute_kg,
      SUM(pd.scrap_kg)                    AS scrap_kg,
      SUM(pd.bundle_count)::integer       AS bundle_count,
      SUM(COALESCE(pd.hontor_count, 0))::integer AS hontor_count
    FROM v_production_daily pd
    JOIN products p ON p.id = pd.product_id
    WHERE pd.entry_date BETWEEN p_week_start AND p_week_end
      AND p.type IN ('gi_wire','jhar_wire')
    GROUP BY p.size, pd.product_id, pd.product_name
  ),

  -- ── BW purchase rate (this week, by size) ────────────────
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

  -- ── Zinc purchase rate (this week) ───────────────────────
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

  -- ── Lead purchase rate (this week) ───────────────────────
  lead_rates AS (
    SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0) AS rate
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
      AND (LOWER(m.name) LIKE '%lead%' OR LOWER(m.name) LIKE '%সীসা%')
      AND t.entry_date BETWEEN p_week_start AND p_week_end
  ),

  -- ── Sala rate: all-time weighted average ─────────────────
  sala_rates AS (
    SELECT
      (COALESCE(SUM(m.opening_qty * m.opening_rate), 0)
       + COALESCE(SUM(t.qty_in_kg * COALESCE(t.rate, 0)), 0))
      / NULLIF(
        COALESCE(SUM(m.opening_qty), 0) + COALESCE(SUM(t.qty_in_kg), 0), 0
      ) AS rate
    FROM materials m
    LEFT JOIN transactions t ON t.material_id = m.id
      AND t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
    WHERE (LOWER(m.name) LIKE '%sala%' OR LOWER(m.name) LIKE '%সালা%'
        OR LOWER(m.name) LIKE '%sala-chot%' OR LOWER(m.name) LIKE '%সালা-চট%')
  ),

  -- ── Jute usage per product: from material_issue transactions ─
  -- (independent of v_production_daily columns — works even without 039)
  jute_usage AS (
    SELECT
      t.reference                           AS batch_ref,
      SUM(t.qty_out_kg)                     AS jute_kg
    FROM transactions t
    JOIN materials m ON m.id = t.material_id
    WHERE t.entry_type = 'material_issue'
      AND t.is_deleted = false
      AND t.entry_date BETWEEN p_week_start AND p_week_end
      AND (LOWER(m.name) LIKE '%jute%' OR LOWER(m.name) LIKE '%পাট%'
        OR LOWER(m.name) LIKE '%জুট%')
    GROUP BY t.reference
  ),
  -- Total jute per product_id via production_batches + production_items
  jute_by_product AS (
    SELECT
      pi2.product_id,
      SUM(ju.jute_kg) AS jute_kg
    FROM jute_usage ju
    JOIN production_batches pb ON pb.batch_no = ju.batch_ref
    JOIN production_items   pi2 ON pi2.batch_id = pb.id
    WHERE pb.entry_date BETWEEN p_week_start AND p_week_end
      AND pb.status = 'posted'
    GROUP BY pi2.product_id
  ),

  -- ── Jute rate: all-time weighted average ─────────────────
  jute_rates AS (
    SELECT
      (COALESCE(SUM(m.opening_qty * m.opening_rate), 0)
       + COALESCE(SUM(t.qty_in_kg * COALESCE(t.rate, 0)), 0))
      / NULLIF(
        COALESCE(SUM(m.opening_qty), 0) + COALESCE(SUM(t.qty_in_kg), 0), 0
      ) AS rate
    FROM materials m
    LEFT JOIN transactions t ON t.material_id = m.id
      AND t.entry_type IN ('purchase','material_purchase')
      AND t.is_deleted = false AND t.qty_in_kg > 0 AND t.rate > 0
    WHERE (LOWER(m.name) LIKE '%jute%' OR LOWER(m.name) LIKE '%পাট%'
        OR LOWER(m.name) LIKE '%জুট%')
  ),

  -- ── Zinc standards ────────────────────────────────────────
  zinc_std AS (
    SELECT DISTINCT ON (wire_size)
      wire_size, zinc_grams, reference_output_kg
    FROM consumption_standards
    WHERE status = 'approved' AND zinc_grams IS NOT NULL
      AND effective_from <= p_week_end
      AND (effective_to IS NULL OR effective_to >= p_week_start)
    ORDER BY wire_size, effective_from DESC
  ),

  -- ── Electricity: total weekly cost via smart fallback ────
  elec_total AS (
    SELECT
      COALESCE(e.total_amount, 0) AS elec_amount,
      COALESCE(e.total_kwh,    0) AS elec_kwh,
      COALESCE(e.source, 'missing') AS elec_source
    FROM rpc_electricity_weekly_with_fallback(p_week_start, p_week_end) e
  ),

  -- ── Production capacity standards per wire size ──────────
  cap_std AS (
    SELECT DISTINCT ON (wire_size)
      wire_size,
      std_output_kg,
      std_hours,
      COALESCE(power_factor, 1.0) AS power_factor
    FROM electricity_capacity_standards
    WHERE status = 'approved'
      AND effective_from <= p_week_end
      AND (effective_to IS NULL OR effective_to >= p_week_start)
    ORDER BY wire_size, effective_from DESC
  ),

  -- ── Estimated machine hours per product ──────────────────
  -- est_hours = output_kg / (std_output_kg / std_hours)
  -- i.e. how long the machine ran to produce this week's output
  mach AS (
    SELECT
      pr.wire_size,
      pr.product_id,
      pr.output_kg,
      CASE
        WHEN cs.std_output_kg > 0 AND cs.std_hours > 0
        THEN pr.output_kg * cs.std_hours / cs.std_output_kg
        ELSE NULL
      END AS est_hours,
      COALESCE(cs.power_factor, 1.0) AS power_factor,
      (cs.wire_size IS NOT NULL)      AS has_std
    FROM prod pr
    LEFT JOIN cap_std cs ON cs.wire_size = pr.wire_size
  ),

  -- ── Energy weight = est_hours × power_factor ─────────────
  weights AS (
    SELECT
      wire_size, product_id, est_hours, has_std,
      COALESCE(est_hours * power_factor, 0) AS w
    FROM mach
  ),

  total_w AS (
    SELECT COALESCE(SUM(w), 0) AS tw FROM weights WHERE w > 0
  ),

  -- ── Electricity allocated per size ───────────────────────
  elec_alloc AS (
    SELECT
      wt.wire_size,
      wt.product_id,
      ROUND(COALESCE(wt.est_hours, 0), 4) AS est_hours,
      wt.has_std,
      CASE WHEN tw.tw > 0
        THEN ROUND(et.elec_kwh    * wt.w / tw.tw, 3)
        ELSE 0
      END AS kwh_alloc,
      CASE WHEN tw.tw > 0
        THEN ROUND(et.elec_amount * wt.w / tw.tw, 2)
        ELSE 0
      END AS cost_alloc,
      et.elec_source
    FROM weights wt
    CROSS JOIN total_w tw
    CROSS JOIN elec_total et
  )

  SELECT
    pr.wire_size, pr.product_id, pr.product_name, pr.output_kg,

    -- Black Wire
    pr.bw_consumed_kg,
    COALESCE(bwr.rate,
      (SELECT SUM(t.qty_in_kg * COALESCE(t.rate,0)) / NULLIF(SUM(t.qty_in_kg),0)
       FROM transactions t JOIN products p2 ON p2.id = t.product_id
       WHERE t.entry_type IN ('purchase','material_purchase') AND t.is_deleted = false
         AND t.qty_in_kg > 0 AND t.rate > 0
         AND p2.type IN ('black_wire','black_wire_pora')
         AND t.entry_date BETWEEN p_week_start AND p_week_end)
    )                                               AS bw_purchase_rate,
    COALESCE(bwr.source, 'missing')                 AS bw_rate_source,
    pr.bw_consumed_kg * COALESCE(bwr.rate, 0)       AS bw_cost,

    -- Zinc
    pr.zinc_kg,
    COALESCE(zr.rate, 0)                            AS zinc_purchase_rate,
    COALESCE(zr.source, 'missing')                  AS zinc_rate_source,
    pr.zinc_kg * COALESCE(zr.rate, 0)               AS zinc_cost,
    COALESCE(zs.zinc_grams, 0)                      AS zinc_standard_grams,
    COALESCE(zs.reference_output_kg, 50)            AS zinc_standard_ref_kg,
    CASE WHEN COALESCE(zs.reference_output_kg,0) > 0 THEN
      (pr.output_kg / zs.reference_output_kg)
      * (COALESCE(zs.zinc_grams,0)/1000.0)
      * COALESCE(zr.rate,0)
    ELSE 0 END                                      AS zinc_standard_cost,

    -- Lead
    pr.lead_kg,
    pr.lead_kg * COALESCE(lr.rate, 0)               AS lead_cost,

    -- Sala
    pr.sala_yards,
    pr.sala_yards * COALESCE(sr.rate, 0)            AS sala_cost,

    -- Jute (from material_issue transactions, not view column)
    COALESCE(jbp.jute_kg, 0)                         AS jute_kg,
    COALESCE(jbp.jute_kg, 0) * COALESCE(jr.rate, 0) AS jute_cost,

    -- Bundle / hantar
    pr.hontor_count,
    pr.scrap_kg,
    pr.bundle_count,

    -- Electricity (machine-hour weighted)
    COALESCE(ea.est_hours,  0)                      AS est_machine_hours,
    COALESCE(ea.kwh_alloc,  0)                      AS electricity_kwh,
    COALESCE(ea.cost_alloc, 0)                      AS electricity_cost,
    COALESCE(ea.elec_source,'missing')              AS electricity_source,
    COALESCE(ea.has_std,    false)                  AS has_capacity_std

  FROM prod pr
  LEFT JOIN bw_rates bwr ON bwr.size = pr.wire_size
  LEFT JOIN zinc_rates zr ON true
  LEFT JOIN lead_rates lr ON true
  LEFT JOIN sala_rates sr ON true
  LEFT JOIN jute_rates jr ON true
  LEFT JOIN jute_by_product jbp ON jbp.product_id = pr.product_id
  LEFT JOIN zinc_std zs ON zs.wire_size = pr.wire_size
  LEFT JOIN elec_alloc ea ON ea.product_id = pr.product_id
  ORDER BY pr.wire_size;
$$;

GRANT EXECUTE ON FUNCTION rpc_size_wise_production_cost(date, date) TO authenticated;

-- ============================================================
-- HISTORICAL ELECTRICITY INTELLIGENCE ENGINE
-- Analyzes all measured reading intervals to derive:
--   - kWh consumed per estimated machine hour
--   - Peak fraction (T1 / total)
--   - Reliability level based on sample count
-- Used to generate provisional electricity estimates when no
-- covering meter reading exists for a given period.
-- ============================================================

CREATE OR REPLACE FUNCTION fn_electricity_historical_intensity()
RETURNS TABLE(
    sample_intervals  integer,
    total_kwh         numeric,
    total_mach_hours  numeric,
    kwh_per_hour      numeric,
    t1_fraction       numeric,
    reliability       text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE v_meter_id uuid;
BEGIN
    SELECT id INTO v_meter_id FROM electricity_meters WHERE status = 'active' LIMIT 1;
    IF v_meter_id IS NULL THEN
        RETURN QUERY SELECT 0, 0::numeric, 0::numeric, 0::numeric, 0.15::numeric,
                           'পর্যাপ্ত তথ্য নেই'::text;
        RETURN;
    END IF;

    RETURN QUERY
    WITH
    -- Consecutive reading pairs via prev_reading_id linkage
    pairs AS (
        SELECT
            r_prev.reading_date AS start_date,
            r_cur.reading_date  AS end_date,
            GREATEST(0, r_cur.reg_1_8_0 - r_prev.reg_1_8_0) AS kwh_total,
            GREATEST(0, r_cur.reg_1_8_1 - r_prev.reg_1_8_1) AS kwh_t1
        FROM electricity_readings r_cur
        JOIN electricity_readings r_prev ON r_prev.id = r_cur.prev_reading_id
        WHERE r_cur.meter_id  = v_meter_id
          AND r_prev.meter_id = v_meter_id
          AND r_cur.reg_1_8_0 > r_prev.reg_1_8_0
          AND r_cur.reading_date > r_prev.reading_date
    ),
    -- Latest approved capacity standard per size
    cap AS (
        SELECT DISTINCT ON (wire_size) wire_size, std_output_kg, std_hours
        FROM electricity_capacity_standards
        WHERE status = 'approved'
        ORDER BY wire_size, effective_from DESC
    ),
    -- Machine hours per pair
    pair_hours AS (
        SELECT
            p.start_date, p.end_date, p.kwh_total, p.kwh_t1,
            COALESCE(SUM(
                CASE WHEN c.std_output_kg > 0 AND c.std_hours > 0
                THEN pd.output_kg * c.std_hours / c.std_output_kg
                ELSE NULL END
            ), 0) AS mach_hours
        FROM pairs p
        JOIN v_production_daily pd
             ON pd.entry_date BETWEEN p.start_date AND p.end_date
        JOIN products pr ON pr.id = pd.product_id
                         AND pr.type IN ('gi_wire','jhar_wire')
        LEFT JOIN cap c ON c.wire_size = pr.size
        WHERE p.kwh_total > 0
        GROUP BY p.start_date, p.end_date, p.kwh_total, p.kwh_t1
    )
    SELECT
        COUNT(*)::integer,
        COALESCE(SUM(kwh_total), 0),
        COALESCE(SUM(mach_hours), 0),
        CASE WHEN COALESCE(SUM(mach_hours), 0) > 0
            THEN ROUND(SUM(kwh_total) / SUM(mach_hours), 4)
            ELSE 0
        END,
        CASE WHEN COALESCE(SUM(kwh_total), 0) > 0
            THEN ROUND(SUM(kwh_t1) / SUM(kwh_total), 4)
            ELSE 0.15
        END,
        CASE
            WHEN COUNT(*) = 0 THEN 'পর্যাপ্ত তথ্য নেই'
            WHEN COUNT(*) < 2 THEN 'প্রাথমিক উৎপাদন অনুপাত'
            WHEN COUNT(*) < 5 THEN 'ঐতিহাসিক গড়ভিত্তিক'
            ELSE 'উন্নত তথ্যভিত্তিক অনুমান'
        END
    FROM pair_hours
    WHERE mach_hours > 0;
END;
$$;
GRANT EXECUTE ON FUNCTION fn_electricity_historical_intensity() TO authenticated;


-- ── Provisional weekly electricity from production logs ───────
-- Used when no meter reading covers the week. Estimates kWh from
-- this week's machine hours × historical kWh/machine-hour, then
-- applies current tariff rates for a BDT estimate.
CREATE OR REPLACE FUNCTION fn_electricity_provisional_weekly(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE(
    total_amount numeric,
    total_kwh    numeric,
    method       text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_intensity  record;
    v_mach_hours numeric;
    v_kwh        numeric;
    v_t1_frac    numeric;
    v_t1_rate    numeric := 0;
    v_t2_rate    numeric := 0;
    v_vat_pct    numeric := 5;
BEGIN
    SELECT * INTO v_intensity FROM fn_electricity_historical_intensity();

    IF v_intensity.kwh_per_hour IS NULL OR v_intensity.kwh_per_hour = 0 THEN
        RETURN QUERY SELECT 0::numeric, 0::numeric, 'no_history'::text;
        RETURN;
    END IF;

    -- Machine hours for this week from production records
    SELECT COALESCE(SUM(
        CASE WHEN c.std_output_kg > 0 AND c.std_hours > 0
        THEN pd.output_kg * c.std_hours / c.std_output_kg
        ELSE NULL END
    ), 0) INTO v_mach_hours
    FROM v_production_daily pd
    JOIN products pr ON pr.id = pd.product_id
                    AND pr.type IN ('gi_wire','jhar_wire')
    LEFT JOIN (
        SELECT DISTINCT ON (wire_size) wire_size, std_output_kg, std_hours
        FROM electricity_capacity_standards
        WHERE status = 'approved'
        ORDER BY wire_size, effective_from DESC
    ) c ON c.wire_size = pr.size
    WHERE pd.entry_date BETWEEN p_week_start AND p_week_end;

    IF v_mach_hours = 0 THEN
        RETURN QUERY SELECT 0::numeric, 0::numeric, 'no_production'::text;
        RETURN;
    END IF;

    v_kwh     := v_intensity.kwh_per_hour * v_mach_hours;
    v_t1_frac := COALESCE(NULLIF(v_intensity.t1_fraction, 0), 0.15);

    -- Current tariff rates
    SELECT rate_per_kwh, vat_pct INTO v_t1_rate, v_vat_pct
    FROM electricity_tariffs
    WHERE tariff_type = 'peak' AND status IN ('active','draft')
    ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, effective_from DESC
    LIMIT 1;

    SELECT rate_per_kwh INTO v_t2_rate
    FROM electricity_tariffs
    WHERE tariff_type = 'off_peak' AND status IN ('active','draft')
    ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, effective_from DESC
    LIMIT 1;

    v_t1_rate := COALESCE(v_t1_rate, 0);
    v_t2_rate := COALESCE(v_t2_rate, 0);
    v_vat_pct := COALESCE(v_vat_pct, 5);

    RETURN QUERY SELECT
        ROUND((v_kwh * v_t1_frac * v_t1_rate
             + v_kwh * (1 - v_t1_frac) * v_t2_rate)
             * (1 + v_vat_pct / 100), 2),
        ROUND(v_kwh, 2),
        'provisional_production'::text;
END;
$$;
GRANT EXECUTE ON FUNCTION fn_electricity_provisional_weekly(date, date) TO authenticated;


-- ── Updated rpc_electricity_weekly_with_fallback ─────────────
-- Full priority chain:
--   1. Finalized manual allocation
--   2. Auto from actual meter readings (interpolated if needed)
--   3. Provisional from production × historical intensity
--   4. Cashbook utilities_rent transactions
--   5. Missing
DROP FUNCTION IF EXISTS rpc_electricity_weekly_with_fallback(date, date);
CREATE OR REPLACE FUNCTION rpc_electricity_weekly_with_fallback(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (
    total_amount numeric,
    total_kwh    numeric,
    source       text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_alloc_amount numeric := 0;
    v_alloc_kwh    numeric := 0;
    v_auto_amount  numeric := 0;
    v_auto_kwh     numeric := 0;
    v_auto_method  text    := 'missing';
    v_prov_amount  numeric := 0;
    v_prov_kwh     numeric := 0;
    v_prov_method  text    := 'missing';
    v_cashbook     numeric := 0;
BEGIN
    -- 1. Finalized manual allocation
    SELECT COALESCE(SUM(ewa.total_amount), 0),
           COALESCE(SUM(ewa.total_kwh),    0)
    INTO v_alloc_amount, v_alloc_kwh
    FROM electricity_weekly_allocations ewa
    WHERE ewa.week_start = p_week_start AND ewa.is_finalized = true;

    IF v_alloc_amount > 0 THEN
        RETURN QUERY SELECT v_alloc_amount, v_alloc_kwh, 'electricity_module'::text;
        RETURN;
    END IF;

    -- 2. Auto-calculate from actual meter readings
    SELECT fa.total_amount, fa.total_kwh, fa.method
    INTO v_auto_amount, v_auto_kwh, v_auto_method
    FROM fn_electricity_weekly_from_readings(p_week_start, p_week_end) fa;

    IF v_auto_amount > 0 THEN
        RETURN QUERY SELECT v_auto_amount, v_auto_kwh, v_auto_method;
        RETURN;
    END IF;

    -- 3. Provisional: production logs × historical kWh/machine-hour
    SELECT fp.total_amount, fp.total_kwh, fp.method
    INTO v_prov_amount, v_prov_kwh, v_prov_method
    FROM fn_electricity_provisional_weekly(p_week_start, p_week_end) fp;

    IF v_prov_amount > 0 THEN
        RETURN QUERY SELECT v_prov_amount, v_prov_kwh, v_prov_method;
        RETURN;
    END IF;

    -- 4. Cashbook utilities_rent entries
    SELECT COALESCE(SUM(COALESCE(t.amount_input,
        CASE WHEN t.qty_in_kg > 0 AND t.rate IS NOT NULL
             THEN t.qty_in_kg * t.rate ELSE 0 END)), 0)
    INTO v_cashbook
    FROM transactions t
    JOIN expense_items ei ON ei.id = t.expense_item_id
    WHERE ei.pl_group = 'utilities_rent'
      AND t.is_deleted = false
      AND t.entry_date BETWEEN p_week_start AND p_week_end;

    RETURN QUERY SELECT
        v_cashbook, 0::numeric,
        CASE WHEN v_cashbook > 0 THEN 'cashbook_utilities' ELSE 'missing' END::text;
END;
$$;
GRANT EXECUTE ON FUNCTION rpc_electricity_weekly_with_fallback(date, date) TO authenticated;

-- ============================================================
-- SECTION: Universal Material Consumption Cycle Engine
-- Appended to 044_electricity.sql
-- ============================================================

-- Table: costing_material_cycles
CREATE TABLE IF NOT EXISTS costing_material_cycles (
    id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    material_id             uuid        NOT NULL REFERENCES materials(id),
    cycle_no                integer     NOT NULL DEFAULT 1,
    start_txn_id            uuid        REFERENCES transactions(id),
    cycle_start             date        NOT NULL,
    total_purchase_kg       numeric     NOT NULL DEFAULT 0,
    total_purchase_value    numeric     NOT NULL DEFAULT 0,
    bag_count               integer,
    bag_weight_kg           numeric,
    opening_stock_kg        numeric     NOT NULL DEFAULT 0,
    opening_stock_value     numeric     NOT NULL DEFAULT 0,
    end_txn_id              uuid        REFERENCES transactions(id),
    cycle_end               date,
    closing_remaining_kg    numeric     NOT NULL DEFAULT 0,
    closing_remaining_value numeric     NOT NULL DEFAULT 0,
    actual_consumed_kg      numeric,
    eligible_production_kg  numeric,
    cost_per_production_kg  numeric,
    consumption_per_ton     numeric,
    status                  text        NOT NULL DEFAULT 'active'
                                CHECK (status IN ('active','closed','estimated','revised')),
    notes                   text,
    created_by              uuid        REFERENCES profiles(id),
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_by              uuid        REFERENCES profiles(id),
    updated_at              timestamptz NOT NULL DEFAULT now(),
    UNIQUE (material_id, cycle_no)
);

-- Ensure all columns exist (safe if table was created by an earlier partial run)
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS bag_count               integer;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS bag_weight_kg           numeric;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS opening_stock_kg        numeric NOT NULL DEFAULT 0;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS opening_stock_value     numeric NOT NULL DEFAULT 0;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS end_txn_id              uuid REFERENCES transactions(id);
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS cycle_end               date;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS closing_remaining_kg    numeric NOT NULL DEFAULT 0;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS closing_remaining_value numeric NOT NULL DEFAULT 0;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS actual_consumed_kg      numeric;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS eligible_production_kg  numeric;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS cost_per_production_kg  numeric;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS consumption_per_ton     numeric;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS notes                   text;
ALTER TABLE costing_material_cycles ADD COLUMN IF NOT EXISTS updated_by              uuid REFERENCES profiles(id);

-- Table: material_allocation_factors
CREATE TABLE IF NOT EXISTS material_allocation_factors (
    id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    material_id     uuid        NOT NULL REFERENCES materials(id),
    wire_size       text        NOT NULL,
    applicable      boolean     NOT NULL DEFAULT true,
    ratio_factor    numeric     NOT NULL DEFAULT 1.0 CHECK (ratio_factor >= 0),
    effective_from  date        NOT NULL DEFAULT '2020-01-01',
    effective_to    date,
    status          text        NOT NULL DEFAULT 'approved'
                        CHECK (status IN ('draft','approved','superseded')),
    notes           text,
    created_by      uuid        REFERENCES profiles(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (material_id, wire_size, effective_from)
);
-- Triggers (use plain dollar-quote)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_cmc_updated_at') THEN
        CREATE TRIGGER trg_cmc_updated_at
            BEFORE UPDATE ON costing_material_cycles
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_maf_updated_at') THEN
        CREATE TRIGGER trg_maf_updated_at
            BEFORE UPDATE ON material_allocation_factors
            FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();
    END IF;
END $$;

ALTER TABLE costing_material_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE material_allocation_factors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cmc_select ON costing_material_cycles;
CREATE POLICY cmc_select ON costing_material_cycles FOR SELECT
    TO authenticated USING (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS cmc_insert ON costing_material_cycles;
CREATE POLICY cmc_insert ON costing_material_cycles FOR INSERT
    TO authenticated WITH CHECK (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS cmc_update ON costing_material_cycles;
CREATE POLICY cmc_update ON costing_material_cycles FOR UPDATE
    TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS maf_select ON material_allocation_factors;
CREATE POLICY maf_select ON material_allocation_factors FOR SELECT
    TO authenticated USING (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS maf_insert ON material_allocation_factors;
CREATE POLICY maf_insert ON material_allocation_factors FOR INSERT
    TO authenticated WITH CHECK (fn_is_active(auth.uid()));
DROP POLICY IF EXISTS maf_update ON material_allocation_factors;
CREATE POLICY maf_update ON material_allocation_factors FOR UPDATE
    TO authenticated USING (fn_is_active(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON costing_material_cycles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON material_allocation_factors TO authenticated;
-- Seed: NH4Cl + Aluminium allocation factors
DO $$
DECLARE
    v_nh4cl_id  uuid;
    v_alum_id   uuid;
BEGIN
    SELECT id INTO v_nh4cl_id FROM materials
    WHERE LOWER(name) LIKE '%ammonium%'
       OR LOWER(name) LIKE '%nh4cl%'
       OR LOWER(name) LIKE '%লবণ%'
       OR LOWER(name) LIKE '%লবন%'
    ORDER BY created_at LIMIT 1;

    IF v_nh4cl_id IS NULL THEN
        INSERT INTO materials (name, unit, category, opening_qty, opening_rate, status)
        VALUES ('Ammonium Chloride (লবণ)', 'KG', 'raw', 0, 0, 'active')
        RETURNING id INTO v_nh4cl_id;
    END IF;

    INSERT INTO material_allocation_factors (material_id, wire_size, applicable, ratio_factor, status, notes)
    VALUES
        (v_nh4cl_id, '8',  true, 1.0, 'approved', 'NH4Cl — সমান বরাদ্দ'),
        (v_nh4cl_id, '10', true, 1.0, 'approved', 'NH4Cl — সমান বরাদ্দ'),
        (v_nh4cl_id, '12', true, 1.0, 'approved', 'NH4Cl — সমান বরাদ্দ'),
        (v_nh4cl_id, '14', true, 1.0, 'approved', 'NH4Cl — সমান বরাদ্দ'),
        (v_nh4cl_id, '16', true, 1.0, 'approved', 'NH4Cl — সমান বরাদ্দ')
    ON CONFLICT (material_id, wire_size, effective_from) DO NOTHING;

    SELECT id INTO v_alum_id FROM materials
    WHERE LOWER(name) LIKE '%alumin%'
       OR LOWER(name) LIKE '%alum%'
    ORDER BY created_at LIMIT 1;

    IF v_alum_id IS NOT NULL THEN
        INSERT INTO material_allocation_factors (material_id, wire_size, applicable, ratio_factor, status, notes)
        VALUES
            (v_alum_id, '8',  true, 1.3, 'approved', 'Aluminium — ছোট সাইজে বেশি'),
            (v_alum_id, '10', true, 1.2, 'approved', 'Aluminium — ছোট সাইজে বেশি'),
            (v_alum_id, '12', true, 1.0, 'approved', 'Aluminium — মাঝারি'),
            (v_alum_id, '14', true, 0.9, 'approved', 'Aluminium — কম'),
            (v_alum_id, '16', true, 0.8, 'approved', 'Aluminium — কম')
        ON CONFLICT (material_id, wire_size, effective_from) DO NOTHING;
    END IF;
END $$;
-- Function: rpc_material_cycle_cost_by_size
-- LANGUAGE sql avoids plpgsql output-column ambiguity
DROP FUNCTION IF EXISTS rpc_material_cycle_cost_by_size(date, date);
CREATE OR REPLACE FUNCTION rpc_material_cycle_cost_by_size(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (
    material_id     uuid,
    material_name   text,
    wire_size       text,
    product_id      uuid,
    allocated_cost  numeric,
    is_provisional  boolean,
    cost_source     text
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    WITH
    wk_prod AS (
        SELECT pr.size AS wire_size, pd.product_id, SUM(pd.output_kg) AS output_kg
        FROM v_production_daily pd
        JOIN products pr ON pr.id = pd.product_id
            AND pr.type IN ('gi_wire', 'jhar_wire')
        WHERE pd.entry_date BETWEEN p_week_start AND p_week_end
        GROUP BY pr.size, pd.product_id
    ),
    cfg_mats AS (
        SELECT DISTINCT maf.material_id, m.name AS mat_name
        FROM material_allocation_factors maf
        JOIN materials m ON m.id = maf.material_id
        WHERE maf.status = 'approved'
    ),
    alloc_f AS (
        SELECT DISTINCT ON (maf2.material_id, maf2.wire_size)
            maf2.material_id, maf2.wire_size, maf2.ratio_factor, maf2.applicable
        FROM material_allocation_factors maf2
        WHERE maf2.status = 'approved'
          AND maf2.effective_from <= p_week_end
          AND (maf2.effective_to IS NULL OR maf2.effective_to >= p_week_start)
        ORDER BY maf2.material_id, maf2.wire_size, maf2.effective_from DESC
    ),
    appl_prod AS (
        SELECT cm.material_id, cm.mat_name, wp.wire_size, wp.product_id,
               wp.output_kg, af.ratio_factor AS ratio_f
        FROM cfg_mats cm
        CROSS JOIN wk_prod wp
        JOIN alloc_f af ON af.material_id = cm.material_id
            AND af.wire_size = wp.wire_size AND af.applicable = true
    ),
    wt_prod AS (
        SELECT material_id, mat_name, wire_size, product_id,
               output_kg, output_kg * ratio_f AS weighted_kg
        FROM appl_prod
    ),
    mat_elig_kg AS (SELECT material_id, SUM(output_kg) AS elig_kg FROM wt_prod GROUP BY material_id),
    mat_tw AS (SELECT material_id, SUM(weighted_kg) AS total_w FROM wt_prod GROUP BY material_id),
    closed_rate AS (
        SELECT DISTINCT ON (mc.material_id)
            mc.material_id,
            mc.cost_per_production_kg AS rate_kg,
            false                      AS is_prov,
            'closed_cycle'::text AS src
        FROM costing_material_cycles mc
        WHERE mc.status = 'closed'
          AND mc.cycle_start <= p_week_end
          AND mc.cycle_end   >= p_week_start
          AND mc.cost_per_production_kg > 0
        ORDER BY mc.material_id, mc.cycle_end DESC
    ),
    hist_avg AS (
        SELECT mc2.material_id, AVG(mc2.consumption_per_ton) AS avg_per_ton
        FROM costing_material_cycles mc2
        WHERE mc2.status = 'closed' AND mc2.consumption_per_ton > 0
        GROUP BY mc2.material_id
    ),
    active_rate AS (
        SELECT mc3.material_id,
            CASE WHEN mc3.total_purchase_kg > 0
                 THEN mc3.total_purchase_value / mc3.total_purchase_kg
                 ELSE COALESCE(t3.rate, 0) END AS rate_kg
        FROM costing_material_cycles mc3
        LEFT JOIN transactions t3 ON t3.id = mc3.start_txn_id AND t3.is_deleted = false
        WHERE mc3.status = 'active'
    ),
    mat_rate AS (
        SELECT cm2.material_id, cm2.mat_name,
            COALESCE(
                cr.rate_kg,
                CASE WHEN ha.avg_per_ton > 0 AND ar.rate_kg > 0
                     THEN ha.avg_per_ton * ar.rate_kg / 1000.0
                     ELSE 0 END
            ) AS cost_per_kg,
            COALESCE(cr.is_prov, true) AS is_provisional,
            COALESCE(cr.src,
                CASE WHEN ha.avg_per_ton > 0 AND ar.rate_kg > 0
                     THEN 'provisional_historical'
                     ELSE 'missing' END
            ) AS cost_source
        FROM cfg_mats cm2
        LEFT JOIN closed_rate  cr ON cr.material_id = cm2.material_id
        LEFT JOIN hist_avg      ha ON ha.material_id = cm2.material_id
        LEFT JOIN active_rate   ar ON ar.material_id = cm2.material_id
    ),
    mat_total AS (
        SELECT mr.material_id, mr.mat_name,
               mr.cost_per_kg * COALESCE(me.elig_kg, 0) AS total_cost,
               mr.is_provisional, mr.cost_source
        FROM mat_rate mr
        LEFT JOIN mat_elig_kg me ON me.material_id = mr.material_id
        WHERE mr.cost_per_kg > 0
    )
    SELECT wt.material_id, wt.mat_name AS material_name, wt.wire_size, wt.product_id,
        CASE WHEN mt2.total_w > 0
             THEN ROUND(mt.total_cost * wt.weighted_kg / mt2.total_w, 2)
             ELSE 0::numeric END AS allocated_cost,
        mt.is_provisional, mt.cost_source
    FROM wt_prod   wt
    JOIN mat_total mt  ON mt.material_id  = wt.material_id
    JOIN mat_tw    mt2 ON mt2.material_id = wt.material_id
    ORDER BY wt.mat_name, wt.wire_size
$$;

GRANT EXECUTE ON FUNCTION rpc_material_cycle_cost_by_size(date, date) TO authenticated;
-- Function: fn_material_historical_intensity
DROP FUNCTION IF EXISTS fn_material_historical_intensity(uuid);
CREATE OR REPLACE FUNCTION fn_material_historical_intensity(p_material_id uuid)
RETURNS TABLE (
    cycle_count     integer,
    avg_per_ton     numeric,
    avg_rate_per_kg numeric,
    reliability     text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_cnt  bigint  := 0;
    v_pt   numeric := 0;
    v_rate numeric := 0;
    v_rel  text;
BEGIN
    SELECT COUNT(*),
           COALESCE(AVG(mc.consumption_per_ton), 0),
           COALESCE(AVG(
               CASE WHEN mc.actual_consumed_kg > 0
                    THEN (mc.total_purchase_value + mc.opening_stock_value - mc.closing_remaining_value)
                         / mc.actual_consumed_kg
                    ELSE NULL END
           ), 0)
    INTO v_cnt, v_pt, v_rate
    FROM costing_material_cycles mc
    WHERE mc.material_id = p_material_id
      AND mc.status = 'closed'
      AND mc.consumption_per_ton > 0;

    v_rel := CASE
        WHEN v_cnt = 0 THEN 'তথ্য নেই'
        WHEN v_cnt < 2 THEN 'প্রাথমিক'
        WHEN v_cnt < 5 THEN 'ঐতিহাসিক গড়'
        ELSE                'উন্নত অনুমান'
    END;

    RETURN QUERY SELECT v_cnt::integer, v_pt, v_rate, v_rel;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_material_historical_intensity(uuid) TO authenticated;

-- ============================================================
-- SECTION: Monthly Bill Rate Allocation
-- Divides confirmed monthly bill by monthly production KG,
-- then allocates to each week (handles mid-week month crossings)
-- ============================================================

-- fn_electricity_bill_rate_weekly
-- Returns total_amount/total_kwh/method for a week using approved/paid monthly bills.
-- Mid-week month boundaries handled day-by-day.
DROP FUNCTION IF EXISTS fn_electricity_bill_rate_weekly(date, date);
CREATE OR REPLACE FUNCTION fn_electricity_bill_rate_weekly(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (total_amount numeric, total_kwh numeric, method text)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
WITH
week_days AS (
    SELECT d::date AS day,
           date_trunc('month', d)::date AS month_start
    FROM generate_series(p_week_start, p_week_end, '1 day'::interval) d
),
months AS (SELECT DISTINCT month_start FROM week_days),
month_bills AS (
    SELECT date_trunc('month', emb.bill_month)::date AS month_start,
           SUM(emb.final_bill) AS bill_amount,
           SUM(emb.total_kwh)  AS bill_kwh
    FROM electricity_monthly_bills emb
    WHERE emb.status IN ('approved', 'paid')
      AND date_trunc('month', emb.bill_month)::date IN (SELECT month_start FROM months)
    GROUP BY 1
),
monthly_prod AS (
    SELECT date_trunc('month', pd.entry_date)::date AS month_start,
           SUM(pd.output_kg) AS total_kg
    FROM v_production_daily pd
    WHERE date_trunc('month', pd.entry_date)::date IN (SELECT month_start FROM months)
    GROUP BY 1
),
monthly_rate AS (
    SELECT mb.month_start,
           mb.bill_kwh,
           CASE WHEN mp.total_kg > 0 THEN mb.bill_amount / mp.total_kg ELSE 0 END AS cost_per_kg,
           CASE WHEN mp.total_kg > 0 AND mb.bill_kwh > 0 THEN mb.bill_kwh / mp.total_kg ELSE 0 END AS kwh_per_kg
    FROM month_bills mb
    JOIN monthly_prod mp ON mp.month_start = mb.month_start
    WHERE mp.total_kg > 0
),
day_prod AS (
    SELECT wd.day, wd.month_start,
           COALESCE(SUM(pd.output_kg), 0) AS day_kg
    FROM week_days wd
    JOIN monthly_rate mr ON mr.month_start = wd.month_start
    LEFT JOIN v_production_daily pd ON pd.entry_date = wd.day
    GROUP BY wd.day, wd.month_start
),
allocated AS (
    SELECT dp.day_kg * mr.cost_per_kg AS day_cost,
           dp.day_kg * mr.kwh_per_kg  AS day_kwh
    FROM day_prod dp
    JOIN monthly_rate mr ON mr.month_start = dp.month_start
)
SELECT
    COALESCE(SUM(allocated.day_cost), 0)::numeric,
    COALESCE(SUM(allocated.day_kwh),  0)::numeric,
    'monthly_bill_rate'::text
FROM allocated
WHERE allocated.day_cost > 0
$$;

GRANT EXECUTE ON FUNCTION fn_electricity_bill_rate_weekly(date, date) TO authenticated;

-- Updated rpc_electricity_weekly_with_fallback: inserts monthly_bill_rate as step 2
DROP FUNCTION IF EXISTS rpc_electricity_weekly_with_fallback(date, date);
CREATE OR REPLACE FUNCTION rpc_electricity_weekly_with_fallback(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (total_amount numeric, total_kwh numeric, source text)
LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_alloc_amount numeric := 0; v_alloc_kwh    numeric := 0;
    v_bill_amount  numeric := 0; v_bill_kwh     numeric := 0; v_bill_method  text := 'missing';
    v_auto_amount  numeric := 0; v_auto_kwh     numeric := 0; v_auto_method  text := 'missing';
    v_cashbook     numeric := 0;
BEGIN
    -- 1. Finalized manual allocation (most specific override)
    SELECT COALESCE(SUM(ewa.total_amount), 0), COALESCE(SUM(ewa.total_kwh), 0)
    INTO v_alloc_amount, v_alloc_kwh
    FROM electricity_weekly_allocations ewa
    WHERE ewa.week_start = p_week_start AND ewa.is_finalized = true;
    IF v_alloc_amount > 0 THEN
        RETURN QUERY SELECT v_alloc_amount, v_alloc_kwh, 'electricity_module'::text;
        RETURN;
    END IF;

    -- 2. Approved/paid monthly bill divided by monthly production (primary method)
    SELECT fa.total_amount, fa.total_kwh, fa.method
    INTO v_bill_amount, v_bill_kwh, v_bill_method
    FROM fn_electricity_bill_rate_weekly(p_week_start, p_week_end) fa;
    IF COALESCE(v_bill_amount, 0) > 0 THEN
        RETURN QUERY SELECT v_bill_amount, v_bill_kwh, v_bill_method;
        RETURN;
    END IF;

    -- 3. Auto-calculate from meter readings (bill not yet approved)
    SELECT fa2.total_amount, fa2.total_kwh, fa2.method
    INTO v_auto_amount, v_auto_kwh, v_auto_method
    FROM fn_electricity_weekly_from_readings(p_week_start, p_week_end) fa2;
    IF COALESCE(v_auto_amount, 0) > 0 THEN
        RETURN QUERY SELECT v_auto_amount, v_auto_kwh, v_auto_method;
        RETURN;
    END IF;

    -- 4. Cashbook utilities_rent entries
    SELECT COALESCE(SUM(COALESCE(t.amount_input,
        CASE WHEN t.qty_in_kg > 0 AND t.rate IS NOT NULL
             THEN t.qty_in_kg * t.rate ELSE 0 END)), 0)
    INTO v_cashbook
    FROM transactions t
    JOIN expense_items ei ON ei.id = t.expense_item_id
    WHERE ei.pl_group = 'utilities_rent'
      AND t.is_deleted = false
      AND t.entry_date BETWEEN p_week_start AND p_week_end;

    RETURN QUERY SELECT v_cashbook, 0::numeric,
        CASE WHEN v_cashbook > 0 THEN 'cashbook_utilities' ELSE 'missing' END::text;
END;
$$;

GRANT EXECUTE ON FUNCTION rpc_electricity_weekly_with_fallback(date, date) TO authenticated;


-- =============================================================================
-- FIX: v_worker_ledger — replace weekly_bills CTE to read from daily_attendance
-- via v_weekly_wage_bill instead of attendance_weekly (old system)
-- Run in Supabase SQL Editor
-- =============================================================================

CREATE OR REPLACE VIEW v_worker_ledger AS
WITH
-- Weekly workers: total_bill from v_weekly_wage_bill (daily_attendance system)
weekly_bills AS (
    SELECT
        wwb.worker_id,
        SUM(wwb.gross_wage) AS total_bill
    FROM v_weekly_wage_bill wwb
    JOIN workers w ON w.id = wwb.worker_id
    WHERE w.pay_type = 'weekly'
    GROUP BY wwb.worker_id
),
-- Monthly workers: unchanged — still from attendance_monthly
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
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)   AS cash_paid,
        SUM(CASE WHEN t.entry_type = 'worker_advance'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)   AS advance_given,
        SUM(CASE WHEN t.entry_type = 'worker_bonus'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)   AS bonus_paid,
        SUM(CASE WHEN t.entry_type = 'worker_advance_adjustment'
            THEN COALESCE(t.amount_input, 0) ELSE 0 END)   AS advance_adjusted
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

GRANT SELECT ON v_worker_ledger TO authenticated;


-- =============================================================================
-- FIX: rpc_weekly_trip_cost — sum trip fares from trips table for a date range
-- Trips are stored in `trips` table, NOT in `transactions`, so they were missing
-- from rpc_weekly_expenses_by_category. This function covers that gap.
-- =============================================================================

CREATE OR REPLACE FUNCTION rpc_weekly_trip_cost(
    p_week_start date,
    p_week_end   date
)
RETURNS TABLE (total_fare numeric)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT COALESCE(SUM(t.trip_count * t.fare_per_trip), 0)::numeric
    FROM trips t
    WHERE t.entry_date BETWEEN p_week_start AND p_week_end;
$$;

GRANT EXECUTE ON FUNCTION rpc_weekly_trip_cost(date, date) TO authenticated;

-- =============================================================================
-- rpc_monthly_production_kg — total output_kg for the month containing p_date
-- Used by SizeWiseCost to compute rent per KG correctly
-- =============================================================================
CREATE OR REPLACE FUNCTION rpc_monthly_production_kg(p_date date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT COALESCE(SUM(output_kg), 0)::numeric
  FROM production_log
  WHERE date_trunc('month', entry_date) = date_trunc('month', p_date);
$$;
GRANT EXECUTE ON FUNCTION rpc_monthly_production_kg(date) TO authenticated;
