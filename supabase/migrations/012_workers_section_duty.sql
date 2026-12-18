-- =============================================================================
-- 012_workers_section_duty.sql
-- Add section and default_duty_minutes columns to workers table
-- Run in Supabase SQL Editor
-- =============================================================================

ALTER TABLE workers
    ADD COLUMN IF NOT EXISTS section               text,
    ADD COLUMN IF NOT EXISTS default_duty_minutes  integer DEFAULT 480;

-- section: which production area this worker belongs to
-- default_duty_minutes: standard shift length (480 = 8 hours, 720 = 12 hours)
