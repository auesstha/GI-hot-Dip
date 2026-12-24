-- =============================================================================
-- 033_evidence.sql
-- Universal Google Drive Evidence Link System
-- Centralized document/evidence references for all business records
-- Includes v2 upgrades: drive_file_id, is_image, expanded categories,
-- super_admin-only UPDATE RLS, history change_reason column
-- Safe to run multiple times (IF NOT EXISTS / OR REPLACE)
-- =============================================================================

-- ── 1. transaction_evidence ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS transaction_evidence (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_module    text NOT NULL
                     CHECK (parent_module IN (
                       'cashbook','production','attendance',
                       'outside_labour','trip','bhatti','payroll','loan','asset'
                     )),
  parent_record_id uuid NOT NULL,
  document_title   text,
  document_category text NOT NULL DEFAULT 'document'
                     CHECK (document_category IN (
                       'document','invoice','receipt','photo','weighing_slip',
                       'bank_slip','cheque','contract','delivery_challan',
                       'maintenance','folder','other',
                       'scale_copy','sales_bill','goods_photo',
                       'transport_receipt','payment_receipt'
                     )),
  document_url     text NOT NULL,
  normalized_url   text NOT NULL,
  drive_file_id    text,
  is_image         boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'active'
                     CHECK (status IN (
                       'active','pending_review','reviewed',
                       'requires_correction','archived'
                     )),
  archive_reason   text,
  archived_by      uuid REFERENCES profiles(id),
  archived_at      timestamptz,
  created_by       uuid REFERENCES profiles(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES profiles(id),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- Security: only HTTPS allowed
  CONSTRAINT chk_evidence_https CHECK (document_url LIKE 'https://%')
);

-- Add v2 columns if table already existed (idempotent)
ALTER TABLE transaction_evidence ADD COLUMN IF NOT EXISTS drive_file_id text;
ALTER TABLE transaction_evidence ADD COLUMN IF NOT EXISTS is_image boolean NOT NULL DEFAULT false;

-- Expand category CHECK to include v2 categories (drop + re-add is idempotent)
ALTER TABLE transaction_evidence
  DROP CONSTRAINT IF EXISTS transaction_evidence_document_category_check;
ALTER TABLE transaction_evidence
  ADD CONSTRAINT transaction_evidence_document_category_check
  CHECK (document_category IN (
    'document','invoice','receipt','photo','weighing_slip',
    'bank_slip','cheque','contract','delivery_challan',
    'maintenance','folder','other',
    'scale_copy','sales_bill','goods_photo',
    'transport_receipt','payment_receipt'
  ));

CREATE INDEX IF NOT EXISTS idx_ev_parent  ON transaction_evidence(parent_module, parent_record_id);
CREATE INDEX IF NOT EXISTS idx_ev_status  ON transaction_evidence(status);
CREATE INDEX IF NOT EXISTS idx_ev_created ON transaction_evidence(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ev_norm    ON transaction_evidence(normalized_url);
CREATE INDEX IF NOT EXISTS idx_ev_drive_id
  ON transaction_evidence(drive_file_id)
  WHERE drive_file_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ev_is_image
  ON transaction_evidence(parent_module, parent_record_id)
  WHERE is_image = true;

-- ── 2. transaction_evidence_history ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS transaction_evidence_history (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_id      uuid NOT NULL REFERENCES transaction_evidence(id) ON DELETE CASCADE,
  parent_module    text,
  parent_record_id uuid,
  old_url          text,
  new_url          text,
  old_title        text,
  new_title        text,
  old_status       text,
  new_status       text,
  change_reason    text,
  changed_by       uuid REFERENCES profiles(id),
  changed_at       timestamptz NOT NULL DEFAULT now()
);

-- Add change_reason if table already existed
ALTER TABLE transaction_evidence_history ADD COLUMN IF NOT EXISTS change_reason text;

CREATE INDEX IF NOT EXISTS idx_evh_evidence_id ON transaction_evidence_history(evidence_id);

-- ── 3. Updated_at trigger ─────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_ev_updated_at ON transaction_evidence;
CREATE TRIGGER trg_ev_updated_at
  BEFORE UPDATE ON transaction_evidence
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 4. Auto-history trigger ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_evidence_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF OLD.document_url   IS DISTINCT FROM NEW.document_url
  OR OLD.document_title IS DISTINCT FROM NEW.document_title
  OR OLD.status         IS DISTINCT FROM NEW.status
  THEN
    INSERT INTO transaction_evidence_history(
      evidence_id, parent_module, parent_record_id,
      old_url, new_url, old_title, new_title,
      old_status, new_status,
      changed_by, changed_at
    ) VALUES (
      OLD.id, OLD.parent_module, OLD.parent_record_id,
      OLD.document_url, NEW.document_url,
      OLD.document_title, NEW.document_title,
      OLD.status, NEW.status,
      NEW.updated_by, now()
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ev_history ON transaction_evidence;
CREATE TRIGGER trg_ev_history
  AFTER UPDATE ON transaction_evidence
  FOR EACH ROW EXECUTE FUNCTION fn_evidence_history();

-- ── 5. Duplicate-detection helper ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_evidence_duplicate_count(
  p_parent_module    text,
  p_parent_record_id uuid,
  p_normalized_url   text,
  p_exclude_id       uuid DEFAULT NULL
) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT COUNT(*)::integer
  FROM transaction_evidence
  WHERE parent_module    = p_parent_module
    AND parent_record_id = p_parent_record_id
    AND normalized_url   = p_normalized_url
    AND status           NOT IN ('archived')
    AND (p_exclude_id IS NULL OR id <> p_exclude_id);
$$;

-- ── 6. RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE transaction_evidence         ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_evidence_history ENABLE ROW LEVEL SECURITY;

-- Evidence — SELECT: any active user
DROP POLICY IF EXISTS "ev_select" ON transaction_evidence;
CREATE POLICY "ev_select" ON transaction_evidence FOR SELECT
  USING (fn_is_active(auth.uid()));

-- Evidence — INSERT: any active user
DROP POLICY IF EXISTS "ev_insert" ON transaction_evidence;
CREATE POLICY "ev_insert" ON transaction_evidence FOR INSERT
  WITH CHECK (fn_is_active(auth.uid()));

-- Evidence — UPDATE: super_admin only
-- (admin/staff may add new links but may not modify or remove existing ones)
DROP POLICY IF EXISTS "ev_update" ON transaction_evidence;
CREATE POLICY "ev_update" ON transaction_evidence FOR UPDATE
  USING (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin'
  );

-- Evidence — DELETE: super_admin only (prefer archive over delete)
DROP POLICY IF EXISTS "ev_delete" ON transaction_evidence;
CREATE POLICY "ev_delete" ON transaction_evidence FOR DELETE
  USING (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin'
  );

-- History — SELECT: admin and above
DROP POLICY IF EXISTS "evh_select" ON transaction_evidence_history;
CREATE POLICY "evh_select" ON transaction_evidence_history FOR SELECT
  USING (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin')
  );

-- ── 7. Grants ────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON transaction_evidence         TO authenticated;
GRANT SELECT                          ON transaction_evidence_history TO authenticated;
GRANT EXECUTE ON FUNCTION fn_evidence_duplicate_count TO authenticated;

-- ── 8. Column comments ────────────────────────────────────────────────────────
COMMENT ON COLUMN transaction_evidence.drive_file_id IS
  'Extracted Google Drive file ID from document_url. Used for thumbnail and proxy fetch.';
COMMENT ON COLUMN transaction_evidence.is_image IS
  'True when the linked Drive file is a JPG/PNG/JPEG image (detected at save time).';
