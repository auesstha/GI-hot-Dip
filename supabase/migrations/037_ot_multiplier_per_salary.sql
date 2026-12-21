-- =============================================================================
-- 037_ot_multiplier_per_salary.sql
-- Move OT multiplier to salary_history (per increment) and change default to 1×
--
-- Changes:
--   1. Add overtime_rate_multiplier to salary_history (default 1.0)
--   2. Change default on workers.overtime_rate_multiplier from 1.5 to 1.0
--   3. Backfill salary_history rows from their worker's current multiplier
-- =============================================================================

-- ── 1. Add column to salary_history ─────────────────────────────────────────
ALTER TABLE salary_history
  ADD COLUMN IF NOT EXISTS overtime_rate_multiplier numeric NOT NULL DEFAULT 1.0;

-- ── 2. Backfill: copy worker's existing multiplier into each salary row ──────
UPDATE salary_history sh
SET overtime_rate_multiplier = COALESCE(w.overtime_rate_multiplier, 1.0)
FROM workers w
WHERE sh.worker_id = w.id;

-- ── 3. Change default on workers table to 1.0 ───────────────────────────────
ALTER TABLE workers
  ALTER COLUMN overtime_rate_multiplier SET DEFAULT 1.0;

-- ── 4. Update existing workers that still have 1.5 (factory standard is 1×) ──
-- Only update if they haven't been explicitly set to something other than the
-- old default. We keep any workers explicitly set to 2.0 etc. unchanged.
-- Since 1.5 was the system default and no worker was manually set higher,
-- we reset all 1.5 workers to 1.0.
UPDATE workers
SET overtime_rate_multiplier = 1.0
WHERE overtime_rate_multiplier = 1.5;
