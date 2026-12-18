-- =============================================================================
-- 008_production_upgrade.sql
-- Multi-Item Production Batch System — Phase 1
-- Safe to run on existing DB (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS)
-- =============================================================================

-- ── 1. production_batches ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS production_batches (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_no     text UNIQUE NOT NULL,            -- PB-YYYYMMDD-NNN  auto from frontend
  entry_date   date NOT NULL,
  section      text NOT NULL DEFAULT 'gi'
                 CHECK (section IN ('gi','bhatti')),
  shift        text,                             -- optional: morning / afternoon / night
  remarks      text,
  status       text NOT NULL DEFAULT 'posted'
                 CHECK (status IN ('draft','posted','cancelled')),
  created_by   uuid NOT NULL REFERENCES profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid REFERENCES profiles(id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pbatch_date       ON production_batches(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_pbatch_created_by ON production_batches(created_by);

-- ── 2. production_items ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS production_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id         uuid NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
  seq              integer NOT NULL DEFAULT 1,
  product_id       uuid NOT NULL REFERENCES products(id),   -- finished: gi_wire / jhar_wire
  output_kg        numeric NOT NULL CHECK (output_kg > 0),
  zinc_kg          numeric NOT NULL DEFAULT 0,              -- actual zinc consumed
  zinc_material_id uuid REFERENCES materials(id),           -- which zinc/lead material
  zinc_allocated   boolean NOT NULL DEFAULT false,          -- true = estimated allocation
  bundle_count     integer NOT NULL DEFAULT 0,              -- actual packed bundles
  loose_kg         numeric NOT NULL DEFAULT 0,
  scrap_kg         numeric NOT NULL DEFAULT 0,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pitem_batch_id   ON production_items(batch_id);
CREATE INDEX IF NOT EXISTS idx_pitem_product_id ON production_items(product_id);

-- ── 3. production_item_inputs ─────────────────────────────────────────────────
-- Multiple raw material inputs per production item
CREATE TABLE IF NOT EXISTS production_item_inputs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id      uuid NOT NULL REFERENCES production_items(id) ON DELETE CASCADE,
  product_id   uuid NOT NULL REFERENCES products(id),  -- BW / Burnt Wire
  consumed_kg  numeric NOT NULL CHECK (consumed_kg > 0),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_piinput_item_id    ON production_item_inputs(item_id);
CREATE INDEX IF NOT EXISTS idx_piinput_product_id ON production_item_inputs(product_id);

-- ── 4. Remove UNIQUE(entry_date, product_id) from production_log ─────────────
-- The old constraint prevented multiple same-product entries on the same date.
-- New batch system has no such restriction. Old constraint is safe to drop since
-- new entries no longer go into production_log.
ALTER TABLE production_log DROP CONSTRAINT IF EXISTS production_log_entry_date_product_id_key;

-- ── 5. updated_at triggers ────────────────────────────────────────────────────
DROP TRIGGER IF EXISTS trg_pbatch_updated_at ON production_batches;
CREATE TRIGGER trg_pbatch_updated_at
  BEFORE UPDATE ON production_batches
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 6. RLS policies ───────────────────────────────────────────────────────────
ALTER TABLE production_batches       ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_items         ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_item_inputs   ENABLE ROW LEVEL SECURITY;

-- production_batches
DROP POLICY IF EXISTS "pbatch_select" ON production_batches;
CREATE POLICY "pbatch_select" ON production_batches FOR SELECT
  USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "pbatch_insert" ON production_batches;
CREATE POLICY "pbatch_insert" ON production_batches FOR INSERT
  WITH CHECK (
    fn_is_active(auth.uid())
    AND fn_has_permission(auth.uid(), 'production', 'create')
    AND (
      (SELECT role FROM profiles WHERE id = auth.uid()) IN ('super_admin','admin')
      OR entry_date = fn_today_dhaka()
    )
  );

DROP POLICY IF EXISTS "pbatch_update" ON production_batches;
CREATE POLICY "pbatch_update" ON production_batches FOR UPDATE
  USING (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'edit'))
  WITH CHECK (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "pbatch_delete" ON production_batches;
CREATE POLICY "pbatch_delete" ON production_batches FOR DELETE
  USING (fn_is_active(auth.uid()) AND (SELECT role FROM profiles WHERE id = auth.uid()) = 'super_admin');

-- production_items (follow parent batch permissions)
DROP POLICY IF EXISTS "pitem_select" ON production_items;
CREATE POLICY "pitem_select" ON production_items FOR SELECT
  USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "pitem_insert" ON production_items;
CREATE POLICY "pitem_insert" ON production_items FOR INSERT
  WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'create'));

DROP POLICY IF EXISTS "pitem_update" ON production_items;
CREATE POLICY "pitem_update" ON production_items FOR UPDATE
  USING (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'edit'));

DROP POLICY IF EXISTS "pitem_delete" ON production_items;
CREATE POLICY "pitem_delete" ON production_items FOR DELETE
  USING (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'edit'));

-- production_item_inputs (follow parent batch permissions)
DROP POLICY IF EXISTS "piinput_select" ON production_item_inputs;
CREATE POLICY "piinput_select" ON production_item_inputs FOR SELECT
  USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "piinput_insert" ON production_item_inputs;
CREATE POLICY "piinput_insert" ON production_item_inputs FOR INSERT
  WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'create'));

DROP POLICY IF EXISTS "piinput_update" ON production_item_inputs;
CREATE POLICY "piinput_update" ON production_item_inputs FOR UPDATE
  USING (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'edit'));

DROP POLICY IF EXISTS "piinput_delete" ON production_item_inputs;
CREATE POLICY "piinput_delete" ON production_item_inputs FOR DELETE
  USING (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'production', 'edit'));

-- ── 7. Grants ─────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON production_batches       TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON production_items         TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON production_item_inputs   TO authenticated;
