-- =============================================================================
-- 014_daily_attendance_overtime.sql
-- Add overtime support, joining_date, rebuild v_weekly_wage_bill as per-worker view
-- Run in Supabase SQL Editor
-- =============================================================================

-- ── 1. Create daily_attendance table if it doesn't exist ────────────────────
CREATE TABLE IF NOT EXISTS daily_attendance (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_date      date NOT NULL,
    worker_id            uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    is_present           boolean NOT NULL DEFAULT false,
    hours_worked_minutes integer,          -- regular hours (NULL = use default_duty_minutes)
    overtime_minutes     integer DEFAULT 0, -- NEW: explicit OT on top of regular shift
    note                 text,
    created_by           uuid REFERENCES profiles(id),
    updated_by           uuid REFERENCES profiles(id),
    created_at           timestamptz DEFAULT now(),
    updated_at           timestamptz DEFAULT now(),
    UNIQUE(worker_id, attendance_date)
);

-- Add overtime_minutes if table already existed without it
ALTER TABLE daily_attendance
    ADD COLUMN IF NOT EXISTS overtime_minutes integer DEFAULT 0;

-- ── 2. Extend workers table ─────────────────────────────────────────────────
ALTER TABLE workers
    ADD COLUMN IF NOT EXISTS joining_date             date,
    ADD COLUMN IF NOT EXISTS overtime_rate_multiplier numeric DEFAULT 1.0;

-- Change default to 1.0 if column already existed with old 1.5 default
ALTER TABLE workers
    ALTER COLUMN overtime_rate_multiplier SET DEFAULT 1.0;

-- Reset any workers still at the old system default (1.5 → 1.0)
UPDATE workers
SET overtime_rate_multiplier = 1.0
WHERE overtime_rate_multiplier = 1.5;

-- ── 2b. Add overtime_rate_multiplier to salary_history (per increment) ──────
ALTER TABLE salary_history
    ADD COLUMN IF NOT EXISTS overtime_rate_multiplier numeric NOT NULL DEFAULT 1.0;

-- Backfill: copy worker's current multiplier into existing salary rows
UPDATE salary_history sh
SET overtime_rate_multiplier = COALESCE(w.overtime_rate_multiplier, 1.0)
FROM workers w
WHERE sh.worker_id = w.id;

-- ── 3. Indexes ──────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_daily_attendance_date
    ON daily_attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_worker_date
    ON daily_attendance(worker_id, attendance_date);

-- ── 4. Trigger for updated_at ───────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_daily_attendance_updated_at ON daily_attendance;
CREATE TRIGGER trg_daily_attendance_updated_at
    BEFORE UPDATE ON daily_attendance
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 5. RLS on daily_attendance ──────────────────────────────────────────────
ALTER TABLE daily_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "att_select" ON daily_attendance;
DROP POLICY IF EXISTS "att_insert" ON daily_attendance;
DROP POLICY IF EXISTS "att_update" ON daily_attendance;
DROP POLICY IF EXISTS "att_delete" ON daily_attendance;

CREATE POLICY "att_select" ON daily_attendance FOR SELECT
    USING (EXISTS (
        SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'
    ));

CREATE POLICY "att_insert" ON daily_attendance FOR INSERT
    WITH CHECK (EXISTS (
        SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'
    ));

CREATE POLICY "att_update" ON daily_attendance FOR UPDATE
    USING (EXISTS (
        SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'
    ));

CREATE POLICY "att_delete" ON daily_attendance FOR DELETE
    USING (EXISTS (
        SELECT 1 FROM profiles p WHERE p.id = auth.uid()
        AND p.role IN ('super_admin','admin')
    ));

-- ── 6. Rebuild v_weekly_wage_bill as per-worker-per-week detailed view ──────
-- Drop dependents first
DROP VIEW IF EXISTS v_weekly_wage_bill CASCADE;

-- =============================================================================
-- v_weekly_wage_bill  (replaces old aggregate version)
-- Per worker × per payroll week (Saturday–Friday, Asia/Dhaka)
-- Includes per-day minute breakdown, OT, effective salary, payments
-- =============================================================================
CREATE OR REPLACE VIEW v_weekly_wage_bill AS
WITH

-- ── Week-assign each attendance record to its Saturday start ────────────────
week_assigned AS (
    SELECT
        da.worker_id,
        da.attendance_date,
        da.is_present,
        -- Regular minutes: use hours_worked_minutes if set, else worker default
        CASE WHEN da.is_present
             THEN COALESCE(da.hours_worked_minutes,
                           w.default_duty_minutes,
                           480)
             ELSE 0
        END                                                AS reg_minutes,
        CASE WHEN da.is_present
             THEN COALESCE(da.overtime_minutes, 0)
             ELSE 0
        END                                                AS ot_minutes,
        -- Saturday-based week start
        -- DOW: 0=Sun,1=Mon,2=Tue,3=Wed,4=Thu,5=Fri,6=Sat
        (da.attendance_date
            - (((EXTRACT(DOW FROM da.attendance_date)::int + 1) % 7)
               * interval '1 day')
        )::date                                            AS week_start,
        EXTRACT(DOW FROM da.attendance_date)::int          AS dow
    FROM daily_attendance da
    JOIN workers w ON w.id = da.worker_id
),

-- ── Pivot attendance by day-of-week ─────────────────────────────────────────
pivoted AS (
    SELECT
        worker_id,
        week_start,
        SUM(CASE WHEN dow = 6 THEN reg_minutes ELSE 0 END) AS sat_minutes,
        SUM(CASE WHEN dow = 0 THEN reg_minutes ELSE 0 END) AS sun_minutes,
        SUM(CASE WHEN dow = 1 THEN reg_minutes ELSE 0 END) AS mon_minutes,
        SUM(CASE WHEN dow = 2 THEN reg_minutes ELSE 0 END) AS tue_minutes,
        SUM(CASE WHEN dow = 3 THEN reg_minutes ELSE 0 END) AS wed_minutes,
        SUM(CASE WHEN dow = 4 THEN reg_minutes ELSE 0 END) AS thu_minutes,
        SUM(CASE WHEN dow = 5 THEN reg_minutes ELSE 0 END) AS fri_minutes,
        SUM(reg_minutes)                                    AS total_reg_minutes,
        SUM(ot_minutes)                                     AS total_ot_minutes,
        COUNT(CASE WHEN is_present THEN 1 END)              AS total_days
    FROM week_assigned
    GROUP BY worker_id, week_start
)

SELECT
    p.worker_id,
    pa.name                                                     AS worker_name,
    COALESCE(w.section, 'অজানা')                               AS section,
    p.week_start,
    (p.week_start + interval '6 days')::date                   AS week_end,
    COALESCE(w.default_duty_minutes, 480)                      AS default_duty_minutes,

    -- Effective salary (latest salary_history record valid at week end)
    COALESCE(sh.salary, 0)                                     AS salary,
    COALESCE(sh.work_days_per_week, 6)                         AS work_days_per_week,
    COALESCE(sh.salary, 0)
        / NULLIF(sh.work_days_per_week, 6)                     AS daily_rate,

    -- Full attendance wage = daily_rate × work_days_per_week
    COALESCE(sh.salary, 0)                                     AS full_attendance_wage,

    -- Per-day minutes
    p.sat_minutes,
    p.sun_minutes,
    p.mon_minutes,
    p.tue_minutes,
    p.wed_minutes,
    p.thu_minutes,
    p.fri_minutes,

    p.total_days::numeric                                      AS total_days,
    (p.total_reg_minutes + p.total_ot_minutes)::numeric        AS total_minutes,
    p.total_reg_minutes::numeric                               AS regular_minutes,
    p.total_ot_minutes::numeric                                AS overtime_minutes,

    -- Attendance equivalent in days (regular mins / default shift)
    p.total_reg_minutes::numeric
        / NULLIF(COALESCE(w.default_duty_minutes, 480), 0)     AS attendance_equiv,

    -- Regular wage = attendance_equiv × daily_rate
    (p.total_reg_minutes::numeric
        / NULLIF(COALESCE(w.default_duty_minutes, 480), 0))
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0))       AS regular_wage,

    -- Overtime wage = OT hours × hourly_rate × ot_multiplier
    -- hourly_rate = daily_rate / (default_duty_minutes / 60)
    (p.total_ot_minutes::numeric / 60.0)
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0)
        / NULLIF(COALESCE(w.default_duty_minutes, 480) / 60.0, 0))
    * COALESCE(sh.overtime_rate_multiplier, 1.0)                AS overtime_wage,

    -- Bonus from attendance_weekly (if separate bonus recorded)
    COALESCE(aw.bonus, 0)                                      AS bonus,

    -- Gross wage
    (p.total_reg_minutes::numeric
        / NULLIF(COALESCE(w.default_duty_minutes, 480), 0))
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0))
    + (p.total_ot_minutes::numeric / 60.0)
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0)
        / NULLIF(COALESCE(w.default_duty_minutes, 480) / 60.0, 0))
    * COALESCE(sh.overtime_rate_multiplier, 1.0)
    + COALESCE(aw.bonus, 0)                                    AS gross_wage,

    -- Advance deductions (advance recoveries within this week)
    COALESCE(py.advance_adjustment, 0)                         AS advance_deduction,
    0::numeric                                                 AS other_deductions,

    -- Net payable = gross − advance_deduction
    (p.total_reg_minutes::numeric
        / NULLIF(COALESCE(w.default_duty_minutes, 480), 0))
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0))
    + (p.total_ot_minutes::numeric / 60.0)
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0)
        / NULLIF(COALESCE(w.default_duty_minutes, 480) / 60.0, 0))
    * COALESCE(sh.overtime_rate_multiplier, 1.0)
    + COALESCE(aw.bonus, 0)
    - COALESCE(py.advance_adjustment, 0)                       AS net_payable,

    -- Total paid (wage_payment transactions this week)
    COALESCE(py.cash_paid, 0)                                  AS total_paid,

    -- Outstanding = gross - paid
    (p.total_reg_minutes::numeric
        / NULLIF(COALESCE(w.default_duty_minutes, 480), 0))
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0))
    + (p.total_ot_minutes::numeric / 60.0)
    * (COALESCE(sh.salary, 0)
        / NULLIF(COALESCE(sh.work_days_per_week, 6), 0)
        / NULLIF(COALESCE(w.default_duty_minutes, 480) / 60.0, 0))
    * COALESCE(sh.overtime_rate_multiplier, 1.0)
    + COALESCE(aw.bonus, 0)
    - COALESCE(py.cash_paid, 0)                                AS outstanding,

    -- Running advance balance
    COALESCE(adv.advance_balance, 0)                           AS advance_balance_total,

    -- Payment status
    CASE
        WHEN COALESCE(py.cash_paid, 0) = 0 THEN 'unpaid'
        WHEN COALESCE(py.cash_paid, 0) >= (
            (p.total_reg_minutes::numeric
                / NULLIF(COALESCE(w.default_duty_minutes, 480), 0))
            * (COALESCE(sh.salary, 0)
                / NULLIF(COALESCE(sh.work_days_per_week, 6), 0))
            + (p.total_ot_minutes::numeric / 60.0)
            * (COALESCE(sh.salary, 0)
                / NULLIF(COALESCE(sh.work_days_per_week, 6), 0)
                / NULLIF(COALESCE(w.default_duty_minutes, 480) / 60.0, 0))
            * COALESCE(sh.overtime_rate_multiplier, 1.0)
            + COALESCE(aw.bonus, 0)
        ) THEN 'paid'
        ELSE 'partial'
    END                                                        AS payment_status

FROM pivoted p
JOIN workers w    ON w.id  = p.worker_id
JOIN parties pa   ON pa.id = w.party_id

-- Effective salary at week end
LEFT JOIN LATERAL (
    SELECT s.salary, s.work_days_per_week,
           COALESCE(s.overtime_rate_multiplier, 1.0) AS overtime_rate_multiplier
    FROM salary_history s
    WHERE s.worker_id = p.worker_id
      AND s.effective_from <= (p.week_start + interval '6 days')::date
    ORDER BY s.effective_from DESC
    LIMIT 1
) sh ON true

-- Bonus from attendance_weekly if present
LEFT JOIN LATERAL (
    SELECT aw2.bonus
    FROM attendance_weekly aw2
    WHERE aw2.worker_id = p.worker_id
      AND aw2.week_start = p.week_start
    LIMIT 1
) aw ON true

-- Payments within the week window
LEFT JOIN LATERAL (
    SELECT
        SUM(CASE WHEN t.entry_type = 'wage_payment'
                 THEN COALESCE(t.amount_input, 0) ELSE 0 END)              AS cash_paid,
        SUM(CASE WHEN t.entry_type = 'worker_advance_adjustment'
                 THEN COALESCE(t.amount_input, 0) ELSE 0 END)              AS advance_adjustment
    FROM transactions t
    WHERE t.party_id = w.party_id
      AND t.entry_type IN ('wage_payment', 'worker_advance_adjustment')
      AND t.entry_date BETWEEN p.week_start
                           AND (p.week_start + interval '6 days')::date
      AND t.is_deleted = false
) py ON true

-- Running advance balance (all time, not week-specific)
LEFT JOIN LATERAL (
    SELECT
        SUM(CASE WHEN t.entry_type = 'worker_advance'
                 THEN COALESCE(t.amount_input, 0) ELSE 0 END)
        - SUM(CASE WHEN t.entry_type = 'worker_advance_adjustment'
                   THEN COALESCE(t.amount_input, 0) ELSE 0 END)            AS advance_balance
    FROM transactions t
    WHERE t.party_id = w.party_id
      AND t.entry_type IN ('worker_advance', 'worker_advance_adjustment')
      AND t.is_deleted = false
) adv ON true

WHERE w.pay_type = 'weekly';

-- ── 7. Grants ────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE ON daily_attendance TO authenticated;
GRANT SELECT ON v_weekly_wage_bill TO authenticated;
