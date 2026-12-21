-- =============================================================================
-- 036_approve_consumption_standards.sql
-- Approve the factory-provided draft consumption standards (sizes 10, 12, 16)
-- Root cause: 032 seeded standards with status='draft'; frontend queries status='approved'
-- This migration approves them so the production form loads them automatically.
-- =============================================================================

UPDATE consumption_standards
SET
  status      = 'approved',
  approved_by = (SELECT id FROM profiles WHERE role = 'super_admin' LIMIT 1),
  approved_at = now()
WHERE status    = 'draft'
  AND wire_size IN ('10', '12', '16')
  AND zinc_grams IS NOT NULL;
