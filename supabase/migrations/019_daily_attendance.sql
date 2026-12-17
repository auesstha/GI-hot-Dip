-- ============================================================
-- 019_daily_attendance.sql
-- Automatic weekly worker wage bill system
-- Daily attendance → automatic wage calculation → weekly bill
-- ============================================================

-- ── Extend workers table ──────────────────────────────────────
ALTER TABLE workers
  ADD COLUMN IF NOT EXISTS section text
    CHECK (section IN ('GI_PRODUCTION','BHATTI','ADMIN')),
  ADD COLUMN IF NOT EXISTS default_duty_minutes integer NOT NULL DEFAULT 480;
  -- 480 min = 8 hours per day

-- ── daily_attendance ──────────────────────────────────────────
-- Primary attendance source: one row per worker per date
CREATE TABLE IF NOT EXISTS daily_attendance (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_date      date        NOT NULL,
  worker_id            uuid        NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
  is_present           boolean     NOT NULL DEFAULT false,
  hours_worked_minutes integer,                        -- NULL = use worker default
  is_holiday           boolean     NOT NULL DEFAULT false,
  note                 text,
  created_by           uuid        NOT NULL REFERENCES profiles(id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid        REFERENCES profiles(id),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (worker_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_date
  ON daily_attendance (attendance_date);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_worker_date
  ON daily_attendance (worker_id, attendance_date);

-- ── worker_overtime_policy ────────────────────────────────────
-- Effective-dated overtime rules per worker
-- Super Admin must verify applicable Bangladesh labour requirements
-- before activating these policies.
CREATE TABLE IF NOT EXISTS worker_overtime_policy (
  id                      uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id               uuid    NOT NULL REFERENCES workers(id) ON DELETE RESTRICT,
  effective_from          date    NOT NULL,
  weekly_regular_minutes  integer NOT NULL DEFAULT 2880,  -- 48 h/wk standard
  overtime_multiplier     numeric NOT NULL DEFAULT 2.0,   -- 2× per Bangladesh labour law
  created_by              uuid    REFERENCES profiles(id),
  created_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (worker_id, effective_from)
);

-- ── weekly_payroll_snapshots ──────────────────────────────────
-- Finalized weekly payroll records (approved / paid)
-- Running bills are always recomputed live from daily_attendance.
CREATE TABLE IF NOT EXISTS weekly_payroll_snapshots (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start        date        NOT NULL,
  week_end          date        NOT NULL,
  worker_id         uuid        NOT NULL REFERENCES workers(id),
  section           text,
  regular_wage      numeric     NOT NULL DEFAULT 0,
  overtime_wage     numeric     NOT NULL DEFAULT 0,
  bonus             numeric     NOT NULL DEFAULT 0,
  gross_wage        numeric     NOT NULL DEFAULT 0,
  advance_deduction numeric     NOT NULL DEFAULT 0,
  other_deductions  numeric     NOT NULL DEFAULT 0,
  net_payable       numeric     NOT NULL DEFAULT 0,
  status            text        NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','approved','partially_paid','fully_paid','locked')),
  approved_by       uuid        REFERENCES profiles(id),
  approved_at       timestamptz,
  notes             text,
  created_by        uuid        NOT NULL REFERENCES profiles(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid        REFERENCES profiles(id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (worker_id, week_start)
);

-- ── Helper: Saturday-based week start ────────────────────────
-- Given any date, return the Saturday that opens its payroll week.
-- Uses property: 2000-01-01 was a Saturday.
-- DOW: 0=Sun,1=Mon,2=Tue,3=Wed,4=Thu,5=Fri,6=Sat
-- week_start = d - (DOW(d) + 1) % 7
CREATE OR REPLACE FUNCTION fn_week_start(d date)
RETURNS date LANGUAGE SQL IMMUTABLE AS $$
  SELECT d - (EXTRACT(DOW FROM d)::int + 1) % 7
$$;

-- ── Updated-at trigger for daily_attendance ───────────────────
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tg_daily_attendance_updated_at ON daily_attendance;
CREATE TRIGGER tg_daily_attendance_updated_at
  BEFORE UPDATE ON daily_attendance
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS tg_weekly_payroll_snapshots_updated_at ON weekly_payroll_snapshots;
CREATE TRIGGER tg_weekly_payroll_snapshots_updated_at
  BEFORE UPDATE ON weekly_payroll_snapshots
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();


-- ============================================================
-- VIEW: v_daily_wage
-- Per worker per date: wage calculation from daily attendance
-- ============================================================
DROP VIEW IF EXISTS v_daily_wage CASCADE;
CREATE VIEW v_daily_wage AS
SELECT
  da.id,
  da.attendance_date,
  da.worker_id,
  p.name                                      AS worker_name,
  w.section,
  w.default_duty_minutes,
  da.is_present,
  da.is_holiday,
  -- actual minutes worked this day
  CASE
    WHEN da.is_present
    THEN COALESCE(da.hours_worked_minutes, w.default_duty_minutes)
    ELSE 0
  END                                          AS actual_minutes,
  -- daily rate from latest effective salary
  COALESCE((
    SELECT sh.salary / NULLIF(sh.paid_days_per_week, 0)
    FROM salary_history sh
    WHERE sh.worker_id = da.worker_id
      AND sh.effective_from <= da.attendance_date
    ORDER BY sh.effective_from DESC
    LIMIT 1
  ), 0)                                        AS daily_rate,
  -- attendance equivalent (1.0 = complete shift)
  CASE
    WHEN da.is_present AND w.default_duty_minutes > 0
    THEN COALESCE(da.hours_worked_minutes, w.default_duty_minutes)::numeric
         / w.default_duty_minutes
    ELSE 0
  END                                          AS attendance_equiv,
  -- earned wage for this day (before weekly OT correction)
  CASE
    WHEN da.is_present AND w.default_duty_minutes > 0
    THEN COALESCE((
           SELECT sh.salary / NULLIF(sh.paid_days_per_week, 0)
           FROM salary_history sh
           WHERE sh.worker_id = da.worker_id
             AND sh.effective_from <= da.attendance_date
           ORDER BY sh.effective_from DESC
           LIMIT 1
         ), 0)
         * (COALESCE(da.hours_worked_minutes, w.default_duty_minutes)::numeric
            / w.default_duty_minutes)
    ELSE 0
  END                                          AS earned_wage,
  da.note
FROM daily_attendance da
JOIN workers  w ON w.id  = da.worker_id
JOIN parties  p ON p.id  = w.party_id;


-- ============================================================
-- VIEW: v_weekly_wage_bill
-- Full weekly payroll bill computed live from daily_attendance.
-- Covers all workers who have at least one daily_attendance row
-- in the given payroll week.
-- ============================================================
DROP VIEW IF EXISTS v_weekly_wage_bill CASCADE;
CREATE VIEW v_weekly_wage_bill AS
WITH

-- Step 1: attach week_start to every attendance row
att AS (
  SELECT
    da.worker_id,
    fn_week_start(da.attendance_date)        AS week_start,
    da.attendance_date,
    da.is_present,
    da.is_holiday,
    CASE WHEN da.is_present
         THEN COALESCE(da.hours_worked_minutes, w.default_duty_minutes)
         ELSE 0
    END                                       AS actual_minutes,
    w.default_duty_minutes,
    w.section
  FROM daily_attendance da
  JOIN workers w ON w.id = da.worker_id
  WHERE w.pay_type = 'weekly'                 -- wage bill is for weekly workers only
),

-- Step 2: aggregate per worker-week
week_agg AS (
  SELECT
    worker_id,
    week_start,
    week_start + 6                            AS week_end,
    section,
    default_duty_minutes,
    COUNT(CASE WHEN is_present THEN 1 END)::numeric               AS total_days,
    SUM(CASE WHEN is_present THEN actual_minutes ELSE 0 END)      AS total_minutes,
    -- per-day breakdown: offset 0=Sat, 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu, 6=Fri
    MAX(CASE WHEN (attendance_date - week_start) = 0 AND is_present THEN actual_minutes ELSE 0 END) AS sat_minutes,
    MAX(CASE WHEN (attendance_date - week_start) = 1 AND is_present THEN actual_minutes ELSE 0 END) AS sun_minutes,
    MAX(CASE WHEN (attendance_date - week_start) = 2 AND is_present THEN actual_minutes ELSE 0 END) AS mon_minutes,
    MAX(CASE WHEN (attendance_date - week_start) = 3 AND is_present THEN actual_minutes ELSE 0 END) AS tue_minutes,
    MAX(CASE WHEN (attendance_date - week_start) = 4 AND is_present THEN actual_minutes ELSE 0 END) AS wed_minutes,
    MAX(CASE WHEN (attendance_date - week_start) = 5 AND is_present THEN actual_minutes ELSE 0 END) AS thu_minutes,
    MAX(CASE WHEN (attendance_date - week_start) = 6 AND is_present THEN actual_minutes ELSE 0 END) AS fri_minutes
  FROM att
  GROUP BY worker_id, week_start, section, default_duty_minutes
),

-- Step 3: join salary history and overtime policy
payroll AS (
  SELECT
    wa.*,
    p.name                                    AS worker_name,
    sh.salary,
    sh.work_days_per_week,
    sh.paid_days_per_week,
    -- daily rate used for display
    ROUND(sh.salary / NULLIF(sh.paid_days_per_week, 0), 4)
                                              AS daily_rate,
    -- full-attendance wage (for display: what a 100% week earns)
    sh.salary                                 AS full_attendance_wage,
    -- regular weekly minutes from policy, or fallback to config
    COALESCE(op.weekly_regular_minutes,
             wa.default_duty_minutes * sh.work_days_per_week)
                                              AS regular_weekly_minutes,
    COALESCE(op.overtime_multiplier, 2.0)     AS overtime_multiplier
  FROM week_agg wa
  JOIN workers  w ON w.id  = wa.worker_id
  JOIN parties  p ON p.id  = w.party_id
  -- latest salary effective on or before week_end
  JOIN LATERAL (
    SELECT salary, work_days_per_week, paid_days_per_week
    FROM salary_history sh2
    WHERE sh2.worker_id = wa.worker_id
      AND sh2.effective_from <= wa.week_end
    ORDER BY sh2.effective_from DESC
    LIMIT 1
  ) sh ON TRUE
  -- latest overtime policy
  LEFT JOIN LATERAL (
    SELECT weekly_regular_minutes, overtime_multiplier
    FROM worker_overtime_policy op2
    WHERE op2.worker_id = wa.worker_id
      AND op2.effective_from <= wa.week_end
    ORDER BY op2.effective_from DESC
    LIMIT 1
  ) op ON TRUE
),

-- Step 4: derive reg/OT split and wages
wages AS (
  SELECT
    p.*,
    LEAST(p.total_minutes, p.regular_weekly_minutes)      AS regular_minutes,
    GREATEST(0, p.total_minutes - p.regular_weekly_minutes) AS overtime_minutes,
    -- attendance equivalent (regular portion only)
    CASE WHEN p.regular_weekly_minutes > 0
         THEN ROUND(LEAST(p.total_minutes, p.regular_weekly_minutes)::numeric
                    / p.regular_weekly_minutes, 6)
         ELSE 0
    END                                                     AS attendance_equiv,
    -- regular wage
    CASE WHEN p.regular_weekly_minutes > 0
         THEN ROUND(
                LEAST(p.total_minutes, p.regular_weekly_minutes)::numeric
                / p.regular_weekly_minutes * p.salary
              , 2)
         ELSE 0
    END                                                     AS regular_wage,
    -- overtime wage
    CASE WHEN p.regular_weekly_minutes > 0
              AND p.total_minutes > p.regular_weekly_minutes
         THEN ROUND(
                GREATEST(0, p.total_minutes - p.regular_weekly_minutes)::numeric
                / p.regular_weekly_minutes
                * p.salary * p.overtime_multiplier
              , 2)
         ELSE 0
    END                                                     AS overtime_wage,
    -- bonus from attendance_weekly (backward-compat bridge)
    COALESCE((
      SELECT aw.bonus
      FROM attendance_weekly aw
      WHERE aw.worker_id = p.worker_id
        AND aw.week_start = p.week_start
    ), 0)                                                   AS bonus
  FROM payroll p
),

-- Step 5: financial totals (advance, payments)
fin AS (
  SELECT
    w.*,
    -- gross earned = regular + overtime + bonus
    w.regular_wage + w.overtime_wage + w.bonus             AS gross_wage,
    -- advance given this week
    COALESCE((
      SELECT SUM(COALESCE(t.amount_input,
               GREATEST(COALESCE(t.qty_in_kg,0),COALESCE(t.qty_out_kg,0),0)*COALESCE(t.rate,0)
             ) - COALESCE(t.discount,0))
      FROM transactions t
      JOIN parties pp ON pp.id = t.party_id
      JOIN workers  ww ON ww.party_id = pp.id AND ww.id = w.worker_id
      WHERE t.entry_type = 'worker_advance'
        AND t.entry_date BETWEEN w.week_start AND w.week_end
        AND t.is_deleted = false
    ), 0)                                                   AS advance_deduction,
    -- paid this week
    COALESCE((
      SELECT SUM(COALESCE(t.amount_input,
               GREATEST(COALESCE(t.qty_in_kg,0),COALESCE(t.qty_out_kg,0),0)*COALESCE(t.rate,0)
             ) - COALESCE(t.discount,0))
      FROM transactions t
      JOIN parties pp ON pp.id = t.party_id
      JOIN workers  ww ON ww.party_id = pp.id AND ww.id = w.worker_id
      WHERE t.entry_type IN ('wage_payment','worker_bonus','worker_donation')
        AND t.entry_date BETWEEN w.week_start AND w.week_end
        AND t.is_deleted = false
    ), 0)                                                   AS total_paid,
    -- cumulative advance balance (all time, for "remaining advance balance" column)
    COALESCE((
      SELECT SUM(COALESCE(t.amount_input,
               GREATEST(COALESCE(t.qty_in_kg,0),COALESCE(t.qty_out_kg,0),0)*COALESCE(t.rate,0)
             ) - COALESCE(t.discount,0))
      FROM transactions t
      JOIN parties pp ON pp.id = t.party_id
      JOIN workers  ww ON ww.party_id = pp.id AND ww.id = w.worker_id
      WHERE t.entry_type = 'worker_advance'
        AND t.is_deleted = false
    ), 0)
    - COALESCE((
      SELECT SUM(COALESCE(t.amount_input,
               GREATEST(COALESCE(t.qty_in_kg,0),COALESCE(t.qty_out_kg,0),0)*COALESCE(t.rate,0)
             ) - COALESCE(t.discount,0))
      FROM transactions t
      JOIN parties pp ON pp.id = t.party_id
      JOIN workers  ww ON ww.party_id = pp.id AND ww.id = w.worker_id
      WHERE t.entry_type = 'worker_advance_adjustment'
        AND t.is_deleted = false
    ), 0)                                                   AS advance_balance_total
  FROM wages w
)

SELECT
  fin.worker_id,
  fin.worker_name,
  COALESCE(fin.section, 'অজানা')             AS section,
  fin.week_start,
  fin.week_end,
  fin.default_duty_minutes,
  fin.full_attendance_wage,
  fin.daily_rate,
  -- per-day minutes
  fin.sat_minutes,
  fin.sun_minutes,
  fin.mon_minutes,
  fin.tue_minutes,
  fin.wed_minutes,
  fin.thu_minutes,
  fin.fri_minutes,
  fin.total_days,
  fin.total_minutes,
  fin.regular_weekly_minutes,
  fin.regular_minutes,
  fin.overtime_minutes,
  fin.attendance_equiv,
  fin.overtime_multiplier,
  fin.regular_wage,
  fin.overtime_wage,
  fin.bonus,
  fin.gross_wage,
  fin.advance_deduction,
  0::numeric                                  AS other_deductions,   -- placeholder for future
  -- net payable = gross - advance this week
  ROUND(fin.gross_wage - fin.advance_deduction, 2) AS net_payable,
  fin.total_paid,
  -- outstanding = net_payable - paid
  ROUND(fin.gross_wage - fin.advance_deduction - fin.total_paid, 2) AS outstanding,
  fin.advance_balance_total,
  -- payment status
  CASE
    WHEN fin.total_paid = 0
         AND fin.gross_wage = 0 THEN 'কোনো বিল নেই'
    WHEN fin.total_paid = 0     THEN 'অপরিশোধিত'
    WHEN fin.total_paid < ROUND(fin.gross_wage - fin.advance_deduction, 2)
                                THEN 'আংশিক পরিশোধ'
    ELSE                             'সম্পূর্ণ পরিশোধ'
  END                                         AS payment_status
FROM fin;


-- ============================================================
-- VIEW: v_weekly_wage_summary
-- One-row-per-week summary with section subtotals
-- ============================================================
DROP VIEW IF EXISTS v_weekly_wage_summary CASCADE;
CREATE VIEW v_weekly_wage_summary AS
SELECT
  week_start,
  week_end,
  section,
  COUNT(DISTINCT worker_id)              AS worker_count,
  SUM(total_days)                        AS total_working_days,
  SUM(total_minutes)                     AS total_worked_minutes,
  SUM(regular_minutes)                   AS total_regular_minutes,
  SUM(overtime_minutes)                  AS total_overtime_minutes,
  SUM(regular_wage)                      AS total_regular_wages,
  SUM(overtime_wage)                     AS total_overtime_wages,
  SUM(bonus)                             AS total_bonus,
  SUM(gross_wage)                        AS total_gross_wages,
  SUM(advance_deduction)                 AS total_advance_deductions,
  SUM(net_payable)                       AS total_net_payable,
  SUM(total_paid)                        AS total_paid,
  SUM(outstanding)                       AS total_outstanding
FROM v_weekly_wage_bill
GROUP BY week_start, week_end, section;


-- ============================================================
-- RLS for new tables
-- ============================================================

ALTER TABLE daily_attendance          ENABLE ROW LEVEL SECURITY;
ALTER TABLE worker_overtime_policy    ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_payroll_snapshots  ENABLE ROW LEVEL SECURITY;

-- daily_attendance: active users with workers_payroll permission can view/create;
-- only admins can update/delete
CREATE POLICY "daily_att_select" ON daily_attendance FOR SELECT
  USING (fn_is_active(auth.uid()));

CREATE POLICY "daily_att_insert" ON daily_attendance FOR INSERT
  WITH CHECK (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'workers_payroll', 'create')
  );

CREATE POLICY "daily_att_update" ON daily_attendance FOR UPDATE
  USING (
    fn_is_active(auth.uid())
    AND (
      -- current week: any user with edit permission
      (
        attendance_date >= fn_week_start(fn_today_dhaka())
        AND fn_has_permission(auth.uid(), 'workers_payroll', 'edit')
      )
      OR
      -- historical: admin only
      (
        attendance_date < fn_week_start(fn_today_dhaka())
        AND EXISTS (
          SELECT 1 FROM profiles
          WHERE id = auth.uid()
            AND role IN ('super_admin','admin')
        )
      )
    )
  );

CREATE POLICY "daily_att_delete" ON daily_attendance FOR DELETE
  USING (
    fn_is_active(auth.uid())
    AND EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
        AND role IN ('super_admin','admin')
    )
  );

CREATE POLICY "ot_policy_select" ON worker_overtime_policy FOR SELECT
  USING (fn_is_active(auth.uid()));

CREATE POLICY "ot_policy_manage" ON worker_overtime_policy FOR ALL
  USING (
    fn_is_active(auth.uid())
    AND EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('super_admin','admin'))
  );

CREATE POLICY "snapshot_select" ON weekly_payroll_snapshots FOR SELECT
  USING (fn_is_active(auth.uid()));

CREATE POLICY "snapshot_manage" ON weekly_payroll_snapshots FOR ALL
  USING (
    fn_is_active(auth.uid())
    AND EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('super_admin','admin'))
  );

-- Grant view access
GRANT SELECT ON v_daily_wage          TO authenticated;
GRANT SELECT ON v_weekly_wage_bill    TO authenticated;
GRANT SELECT ON v_weekly_wage_summary TO authenticated;
