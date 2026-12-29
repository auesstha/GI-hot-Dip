-- =============================================================================
-- 041_party_diary_v2.sql
-- Extend party_diary: more entry types, global/profile diary, tags, pinning
-- =============================================================================

-- Add new diary_type values and extra columns
ALTER TABLE party_diary
  DROP CONSTRAINT IF EXISTS party_diary_diary_type_check;

ALTER TABLE party_diary
  ADD CONSTRAINT party_diary_diary_type_check
    CHECK (diary_type IN (
      'note',        -- সাধারণ নোট
      'complaint',   -- অভিযোগ / সমস্যা
      'reminder',    -- রিমাইন্ডার
      'financial',   -- আর্থিক মেমো
      'action',      -- কাজ / পদক্ষেপ নেওয়া হয়েছে
      'call',        -- ফোন কল রেকর্ড
      'visit',       -- সরেজমিন পরিদর্শন
      'instruction'  -- নির্দেশনা / আদেশ
    ));

-- Make party_id nullable for global / profile-level entries
ALTER TABLE party_diary
  ALTER COLUMN party_id DROP NOT NULL;

-- Add extra columns (safe to run multiple times)
ALTER TABLE party_diary
  ADD COLUMN IF NOT EXISTS profile_id  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_pinned   bool NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tags        text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS follow_up_date date,  -- for reminders
  ADD COLUMN IF NOT EXISTS party_name  text;      -- denormalised snapshot for global view

-- Index for profile-level diary
CREATE INDEX IF NOT EXISTS idx_party_diary_profile ON party_diary(profile_id, created_at DESC) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_party_diary_pinned  ON party_diary(is_pinned)                   WHERE is_pinned = true;
CREATE INDEX IF NOT EXISTS idx_party_diary_followup ON party_diary(follow_up_date)              WHERE follow_up_date IS NOT NULL;

-- Ensure party_id or profile_id always set
ALTER TABLE party_diary
  DROP CONSTRAINT IF EXISTS chk_diary_target;
ALTER TABLE party_diary
  ADD CONSTRAINT chk_diary_target
    CHECK (party_id IS NOT NULL OR profile_id IS NOT NULL);

-- RLS: allow select if profile_id matches or party-based
DROP POLICY IF EXISTS "diary_select" ON party_diary;
CREATE POLICY "diary_select" ON party_diary FOR SELECT
  USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "diary_insert" ON party_diary;
CREATE POLICY "diary_insert" ON party_diary FOR INSERT
  WITH CHECK (fn_is_active(auth.uid()) AND created_by = auth.uid());

DROP POLICY IF EXISTS "diary_update" ON party_diary;
CREATE POLICY "diary_update" ON party_diary FOR UPDATE
  USING (fn_is_active(auth.uid()) AND (
    created_by = auth.uid()
    OR (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin')
  ));

DROP POLICY IF EXISTS "diary_delete" ON party_diary;
CREATE POLICY "diary_delete" ON party_diary FOR DELETE
  USING (fn_is_active(auth.uid()) AND (
    created_by = auth.uid()
    OR (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin')
  ));

GRANT SELECT, INSERT, UPDATE, DELETE ON party_diary TO authenticated;
