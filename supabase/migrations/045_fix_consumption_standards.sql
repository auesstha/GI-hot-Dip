-- =============================================================================
-- 045_fix_consumption_standards.sql
-- Fix corrupted consumption_standards zinc values and retroactively
-- recompute production_items.zinc_kg for auto/standard entries.
-- Safe to run multiple times.
-- =============================================================================

-- ── 1. Archive any approved records with clearly wrong values ─────────────────
-- Wrong: reference_output_kg = 1000 (should be 50), or zinc_grams < 100 for GI wire
UPDATE consumption_standards
SET status = 'archived',
    change_reason = 'ভুল মান — reference_output_kg বা zinc_grams ভুল ছিল, সংশোধিত রেকর্ড দিয়ে প্রতিস্থাপিত'
WHERE status IN ('approved','active')
  AND wire_size IN ('10','12','14','16')
  AND (
    reference_output_kg <> 50
    OR (zinc_grams IS NOT NULL AND zinc_grams < 100)
  );

-- ── 2. Insert correct approved standards ──────────────────────────────────────
-- Per spec: Size 10=700g, 12=1000g, 14=1400g, 16=1700g per 50 KG reference
-- Only insert if no approved record with correct values already exists
INSERT INTO consumption_standards
  (wire_size, reference_output_kg, zinc_grams, lead_grams,
   sala_yards_per_hontor, status, change_reason, effective_from, review_interval)
SELECT v.wire_size, 50, v.zinc_grams, NULL, 1, 'approved',
       'সংশোধিত মান — ৪৫নং মাইগ্রেশন', '2026-01-01', '6 months'
FROM (VALUES
  ('10', 700::numeric),
  ('12', 1000::numeric),
  ('14', 1400::numeric),
  ('16', 1700::numeric)
) AS v(wire_size, zinc_grams)
WHERE NOT EXISTS (
  SELECT 1 FROM consumption_standards cs
  WHERE cs.wire_size     = v.wire_size
    AND cs.status        = 'approved'
    AND cs.zinc_grams    = v.zinc_grams
    AND cs.reference_output_kg = 50
);

-- ── 3. Retroactively recompute zinc_kg in production_items ───────────────────
-- Only update rows where zinc was auto/standard computed (not manually overridden)
-- and the computed value looks wrong (< 0.1 KG for a typical GI wire batch)
UPDATE production_items pi
SET zinc_kg = ROUND(
    pi.output_kg
    / cs.reference_output_kg
    * cs.zinc_grams
    / 1000.0,
  3)
FROM production_batches pb
JOIN products p ON p.id = pi.product_id
JOIN consumption_standards cs
  ON cs.wire_size = p.size
  AND cs.status = 'approved'
  AND cs.zinc_grams IS NOT NULL
WHERE pi.batch_id = pb.id
  AND pi.zinc_mode IN ('auto','standard','')
  AND p.type IN ('gi_wire','jhar_wire')
  AND p.size <> '10'  -- size 10 jhar_wire exempt from zinc
  AND pi.zinc_kg < 0.5   -- only fix clearly wrong (near-zero) values
  AND pi.output_kg > 0;

-- ── 4. Report what was fixed ──────────────────────────────────────────────────
DO $$
DECLARE
  archived_count integer;
  inserted_count integer;
  updated_items  integer;
BEGIN
  SELECT COUNT(*) INTO archived_count
  FROM consumption_standards WHERE status = 'archived' AND change_reason LIKE '%৪৫নং%';

  SELECT COUNT(*) INTO inserted_count
  FROM consumption_standards WHERE status = 'approved' AND change_reason LIKE '%৪৫নং%';

  RAISE NOTICE 'Migration 045 complete: % old records archived, % new standards inserted',
    archived_count, inserted_count;
END $$;
