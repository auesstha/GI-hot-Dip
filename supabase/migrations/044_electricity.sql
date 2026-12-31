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
INSERT INTO costing_overhead_config (key, value, description)
VALUES
    (
        'electricity_costing_method',
        'monthly_bill',
        'বিদ্যুৎ খরচ পদ্ধতি: monthly_bill / weekly_reading'
    ),
    (
        'electricity_weekly_allocation',
        'pro_rata_days',
        'সাপ্তাহিক বরাদ্দ: pro_rata_days / reading_based'
    ),
    (
        'electricity_meter_serial',
        '00014339',
        'মিটার সিরিয়াল নম্বর'
    )
ON CONFLICT (key) DO NOTHING;
