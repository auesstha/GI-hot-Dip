-- =============================================================================
-- 040_party_diary.sql
-- Party Diary — universal notes, complaints, calls, actions, reminders per party
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE / DROP IF EXISTS)
-- =============================================================================

CREATE TABLE IF NOT EXISTS party_diary (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id        uuid REFERENCES parties(id) ON DELETE CASCADE,   -- nullable for profile-level entries
  profile_id      uuid REFERENCES profiles(id) ON DELETE SET NULL, -- optional: user-specific diary
  diary_type      text NOT NULL DEFAULT 'note'
                    CHECK (diary_type IN (
                      'note',         -- সাধারণ নোট
                      'complaint',    -- অভিযোগ / সমস্যা
                      'reminder',     -- রিমাইন্ডার
                      'financial',    -- আর্থিক মেমো
                      'action',       -- পদক্ষেপ নেওয়া হয়েছে
                      'call',         -- ফোন কল রেকর্ড
                      'visit',        -- সরেজমিন পরিদর্শন
                      'instruction'   -- নির্দেশনা / আদেশ
                    )),
  content         text NOT NULL,
  amount          numeric,                           -- optional ৳ amount (financial type)
  txn_id          uuid REFERENCES transactions(id) ON DELETE SET NULL,
  resolved        bool NOT NULL DEFAULT false,
  resolved_at     timestamptz,
  resolved_by     uuid REFERENCES profiles(id),
  is_pinned       bool NOT NULL DEFAULT false,
  follow_up_date  date,                              -- for reminders / actions
  tags            text[] DEFAULT '{}',
  party_name      text,                              -- denormalised snapshot for global view
  created_by      uuid NOT NULL REFERENCES profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  -- at least one of party_id or profile_id must be set
  CONSTRAINT chk_diary_target CHECK (party_id IS NOT NULL OR profile_id IS NOT NULL)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_party_diary_party    ON party_diary(party_id,   created_at DESC) WHERE party_id   IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_party_diary_profile  ON party_diary(profile_id, created_at DESC) WHERE profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_party_diary_type     ON party_diary(diary_type);
CREATE INDEX IF NOT EXISTS idx_party_diary_resolve  ON party_diary(resolved)       WHERE resolved     = false;
CREATE INDEX IF NOT EXISTS idx_party_diary_pinned   ON party_diary(is_pinned)      WHERE is_pinned    = true;
CREATE INDEX IF NOT EXISTS idx_party_diary_followup ON party_diary(follow_up_date) WHERE follow_up_date IS NOT NULL;

-- updated_at trigger
CREATE OR REPLACE FUNCTION fn_party_diary_updated()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS trg_party_diary_updated ON party_diary;
CREATE TRIGGER trg_party_diary_updated
  BEFORE UPDATE ON party_diary
  FOR EACH ROW EXECUTE FUNCTION fn_party_diary_updated();

-- RLS
ALTER TABLE party_diary ENABLE ROW LEVEL SECURITY;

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
