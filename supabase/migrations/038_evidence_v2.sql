-- =============================================================================
-- 038_evidence_v2.sql
-- Evidence system v2: Drive file ID storage, image detection, new categories,
-- tighter RLS (super_admin-only updates), performance indexes
-- Safe to run multiple times
-- =============================================================================

-- ── 1. New columns ────────────────────────────────────────────────────────────

ALTER TABLE transaction_evidence
  ADD COLUMN IF NOT EXISTS drive_file_id text;          -- extracted Google Drive file ID

ALTER TABLE transaction_evidence
  ADD COLUMN IF NOT EXISTS is_image boolean NOT NULL DEFAULT false;  -- true when file is a Drive image

-- ── 2. Expand document_category CHECK to include new Bengali-named categories ─

ALTER TABLE transaction_evidence
  DROP CONSTRAINT IF EXISTS transaction_evidence_document_category_check;

ALTER TABLE transaction_evidence
  ADD CONSTRAINT transaction_evidence_document_category_check
  CHECK (document_category IN (
    -- existing
    'document','invoice','receipt','photo','weighing_slip',
    'bank_slip','cheque','contract','delivery_challan',
    'maintenance','folder','other',
    -- new v2
    'scale_copy',         -- স্কেল কপি
    'sales_bill',         -- বিক্রয় বিল
    'goods_photo',        -- মালের ছবি
    'transport_receipt',  -- পরিবহন রসিদ
    'payment_receipt'     -- পেমেন্ট রসিদ
  ));

-- ── 3. Indexes ────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_ev_drive_id
  ON transaction_evidence(drive_file_id)
  WHERE drive_file_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ev_is_image
  ON transaction_evidence(parent_module, parent_record_id)
  WHERE is_image = true;

-- ── 4. Tighten UPDATE RLS: super_admin only ───────────────────────────────────
-- Previously: creator OR admin could update.
-- New: only super_admin may replace or correct an existing evidence link.
-- Admin/Staff may still INSERT (add new links); only super_admin may MODIFY them.

DROP POLICY IF EXISTS "ev_update" ON transaction_evidence;
CREATE POLICY "ev_update" ON transaction_evidence FOR UPDATE
  USING (
    fn_is_active(auth.uid())
    AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin'
  );

-- ── 5. History table: add change_reason column if missing ─────────────────────

ALTER TABLE transaction_evidence_history
  ADD COLUMN IF NOT EXISTS change_reason text;

-- ── 6. Comment ────────────────────────────────────────────────────────────────
COMMENT ON COLUMN transaction_evidence.drive_file_id IS
  'Extracted Google Drive file ID from document_url. Used for thumbnail and proxy fetch.';
COMMENT ON COLUMN transaction_evidence.is_image IS
  'True when the linked Drive file is a JPG/PNG/JPEG image (detected at save time).';
