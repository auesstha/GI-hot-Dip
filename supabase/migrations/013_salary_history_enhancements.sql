-- =============================================================================
-- 013_salary_history_enhancements.sql
-- Enhance salary_history table for Salary Increment & Wage History system
-- Run in Supabase SQL Editor
-- =============================================================================

-- Add new columns to salary_history
ALTER TABLE salary_history
    ADD COLUMN IF NOT EXISTS prev_salary          numeric,
    ADD COLUMN IF NOT EXISTS increment_amount     numeric GENERATED ALWAYS AS (
        CASE WHEN prev_salary IS NOT NULL THEN salary - prev_salary ELSE NULL END
    ) STORED,
    ADD COLUMN IF NOT EXISTS increment_pct        numeric GENERATED ALWAYS AS (
        CASE WHEN prev_salary IS NOT NULL AND prev_salary > 0
             THEN ROUND(((salary - prev_salary) / prev_salary * 100)::numeric, 2)
             ELSE NULL END
    ) STORED,
    ADD COLUMN IF NOT EXISTS reason               text,
    ADD COLUMN IF NOT EXISTS revision_type        text CHECK (revision_type IN ('initial','increment','correction','decrement')) DEFAULT 'initial',
    ADD COLUMN IF NOT EXISTS approved_by          uuid REFERENCES profiles(id),
    ADD COLUMN IF NOT EXISTS effective_end_date   date;  -- NULL = currently active

-- Index for efficient lookup of active salary at a given date
CREATE INDEX IF NOT EXISTS idx_salary_history_worker_effective
    ON salary_history(worker_id, effective_from DESC);

-- =============================================================================
-- Update v_weekly_payroll to support midweek salary changes
-- For weeks where salary_history.effective_from falls WITHIN the week,
-- we calculate a weighted daily rate using proportional days.
-- =============================================================================

DROP VIEW IF EXISTS v_weekly_wage_bill CASCADE;
DROP VIEW IF EXISTS v_weekly_payroll CASCADE;

CREATE OR REPLACE VIEW v_weekly_payroll AS
WITH salary_for_week AS (
    -- For each attendance_weekly row, find up to 2 salary records:
    -- the one active at week_start, and (if changed mid-week) the new one
    SELECT
        aw.id                     AS attendance_id,
        aw.worker_id,
        aw.week_start,
        aw.week_end,
        -- Salary active at week start
        s_start.salary            AS salary_at_start,
        s_start.work_days_per_week AS work_days_at_start,
        -- Most recent salary active at week end (may differ if increment mid-week)
        s_end.salary              AS salary_at_end,
        s_end.work_days_per_week  AS work_days_at_end,
        s_end.effective_from      AS latest_effective_from,
        -- Was there a mid-week change?
        CASE
            WHEN s_end.effective_from > aw.week_start
                 AND s_end.effective_from <= aw.week_end
            THEN true
            ELSE false
        END                        AS has_midweek_change,
        -- Days in week at new rate (calendar days from effective_from to week_end)
        CASE
            WHEN s_end.effective_from > aw.week_start
                 AND s_end.effective_from <= aw.week_end
            THEN (aw.week_end - s_end.effective_from + 1)
            ELSE 7
        END                        AS new_rate_days,
        -- Days in week at old rate
        CASE
            WHEN s_end.effective_from > aw.week_start
                 AND s_end.effective_from <= aw.week_end
            THEN (s_end.effective_from - aw.week_start)
            ELSE 0
        END                        AS old_rate_days
    FROM attendance_weekly aw
    JOIN LATERAL (
        SELECT s.salary, s.work_days_per_week, s.effective_from
        FROM salary_history s
        WHERE s.worker_id = aw.worker_id
          AND s.effective_from <= aw.week_end
        ORDER BY s.effective_from DESC
        LIMIT 1
    ) s_end ON true
    JOIN LATERAL (
        SELECT s.salary, s.work_days_per_week, s.effective_from
        FROM salary_history s
        WHERE s.worker_id = aw.worker_id
          AND s.effective_from <= aw.week_start
        ORDER BY s.effective_from DESC
        LIMIT 1
    ) s_start ON true
),
computed AS (
    SELECT
        sfw.*,
        -- Effective daily rate (weighted if midweek change, else simple)
        CASE
            WHEN sfw.has_midweek_change THEN
                -- Weighted: (old_days * old_daily + new_days * new_daily) / 7
                (
                    sfw.old_rate_days::numeric
                        * (sfw.salary_at_start / NULLIF(sfw.work_days_at_start, 0))
                    + sfw.new_rate_days::numeric
                        * (sfw.salary_at_end   / NULLIF(sfw.work_days_at_end, 0))
                ) / 7.0
            ELSE
                sfw.salary_at_end / NULLIF(sfw.work_days_at_end, 0)
        END AS effective_daily_rate
    FROM salary_for_week sfw
)
SELECT
    aw.id,
    aw.week_start,
    aw.week_end,
    aw.worker_id,
    w.party_id,
    pa.name                                             AS worker_name,
    w.designation,
    w.team,
    w.pay_type,
    c.salary_at_end                                     AS salary,
    c.work_days_at_end                                  AS work_days_per_week,
    6                                                   AS paid_days_per_week,
    c.effective_daily_rate                              AS daily_rate,
    c.has_midweek_change,
    c.salary_at_start,
    c.salary_at_end,
    c.old_rate_days,
    c.new_rate_days,
    aw.days_worked,
    aw.friday_extra_days,
    aw.bonus,
    -- Weekly bill using effective daily rate
    c.effective_daily_rate
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus                                      AS weekly_bill,
    -- Alias for compatibility
    c.effective_daily_rate
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus                                      AS bill,
    -- Cash paid during this week window
    COALESCE(paid.cash_paid, 0)                         AS cash_paid,
    -- Advance given during this week window
    COALESCE(adv.advance_given, 0)                      AS advance_given,
    COALESCE(adv.advance_given, 0)                      AS advance,
    -- Balance
    c.effective_daily_rate
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus
        - COALESCE(paid.cash_paid, 0)
        - COALESCE(adv.advance_given, 0)                AS balance
FROM attendance_weekly aw
JOIN workers w    ON w.id  = aw.worker_id
JOIN parties pa   ON pa.id = w.party_id
JOIN computed c   ON c.attendance_id = aw.id
LEFT JOIN (
    SELECT
        t.party_id,
        t.entry_date,
        SUM(COALESCE(t.amount_input, 0)) AS cash_paid
    FROM transactions t
    WHERE t.entry_type = 'wage_payment' AND t.is_deleted = false
    GROUP BY t.party_id, t.entry_date
) paid ON paid.party_id = w.party_id
       AND paid.entry_date BETWEEN aw.week_start AND aw.week_end
LEFT JOIN (
    SELECT
        t.party_id,
        t.entry_date,
        SUM(COALESCE(t.amount_input, 0)) AS advance_given
    FROM transactions t
    WHERE t.entry_type = 'worker_advance' AND t.is_deleted = false
    GROUP BY t.party_id, t.entry_date
) adv ON adv.party_id = w.party_id
      AND adv.entry_date BETWEEN aw.week_start AND aw.week_end
WHERE w.pay_type = 'weekly';

-- =============================================================================
-- Recreate v_weekly_wage_bill (dropped via CASCADE above)
-- =============================================================================
CREATE OR REPLACE VIEW v_weekly_wage_bill AS
SELECT
    week_start,
    week_end,
    COUNT(DISTINCT worker_id)   AS worker_count,
    SUM(weekly_bill)            AS total_bill,
    SUM(cash_paid)              AS total_paid,
    SUM(advance_given)          AS total_advance,
    SUM(balance)                AS total_balance
FROM v_weekly_payroll
GROUP BY week_start, week_end
ORDER BY week_start;

-- Grant access
GRANT SELECT ON v_weekly_payroll   TO authenticated;
GRANT SELECT ON v_weekly_wage_bill TO authenticated;
GRANT SELECT ON salary_history     TO authenticated;
GRANT INSERT ON salary_history     TO authenticated;
