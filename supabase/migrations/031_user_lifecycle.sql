-- ══════════════════════════════════════════════════════════════════
-- 031_user_lifecycle.sql
-- Permanent business data protection — user account lifecycle
--
-- Changes:
--   1. Extend profiles.status CHECK to include 'suspended' and 'archived'
--   2. fn_is_active already returns true only for status='active',
--      so suspended/archived users are already blocked from all RLS
--      policies on every business table — no policy changes needed.
--   3. Business-data FKs (transactions.created_by, etc.) have no
--      ON DELETE clause (defaults to NO ACTION), so the DB already
--      prevents deleting a profile that owns business records.
-- ══════════════════════════════════════════════════════════════════

-- 1. Extend the status CHECK on profiles
-- Drop the old constraint and re-add with extended set
ALTER TABLE profiles
  DROP CONSTRAINT IF EXISTS profiles_status_check;

ALTER TABLE profiles
  ADD CONSTRAINT profiles_status_check
  CHECK (status IN ('pending','active','inactive','suspended','archived','deleted'));

-- 2. Comment confirming FK protection (informational)
-- transactions.created_by  → profiles(id)  NO ACTION  ✓
-- transactions.deleted_by  → profiles(id)  NO ACTION  ✓
-- transactions.updated_by  → profiles(id)  NO ACTION  ✓
-- production_log.*_by      → profiles(id)  NO ACTION  ✓
-- audit_log.performed_by   → profiles(id)  NO ACTION  ✓
-- (all other created_by/updated_by columns are the same)
-- Deleting a profile with any of these references will be REJECTED
-- by Postgres — no migration needed to protect business data.

-- 3. Update get_profiles_for_admin to surface all lifecycle statuses
-- (function already returns all rows — no change needed)
