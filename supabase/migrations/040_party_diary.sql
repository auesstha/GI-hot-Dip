-- =============================================================================
-- 040_party_diary.sql
-- Party Diary — notes, complaints and financial memos per party
-- =============================================================================

CREATE TABLE IF NOT EXISTS party_diary (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id     uuid NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  diary_type   text NOT NULL DEFAULT 'note'
                 CHECK (diary_type IN ('note','complaint','reminder','financial')),
  content      text NOT NULL,
  amount       numeric,                -- optional linked amount (financial type)
  txn_id       uuid REFERENCES transactions(id) ON DELETE SET NULL,
  resolved     bool NOT NULL DEFAULT false,
  resolved_at  timestamptz,
  resolved_by  uuid REFERENCES profiles(id),
  created_by   uuid NOT NULL REFERENCES profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_party_diary_party   ON party_diary(party_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_party_diary_type    ON party_diary(diary_type);
CREATE INDEX IF NOT EXISTS idx_party_diary_resolve ON party_diary(resolved) WHERE resolved = false;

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

-- Grant to authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON party_diary TO authenticated;
