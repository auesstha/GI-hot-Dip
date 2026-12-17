-- ============================================================
-- 020_seed_workers.sql
-- Seed initial factory workers
-- HotDip → GI_PRODUCTION section
-- Bhatti  → BHATTI section
-- ============================================================

DO $$
DECLARE
  v_created_by uuid;

  -- party ids
  p_sagor          uuid;
  p_rashid         uuid;
  p_shamim         uuid;
  p_razzak         uuid;
  p_rayhan         uuid;
  p_nasir          uuid;
  p_sharif         uuid;
  p_rana           uuid;
  p_babu           uuid;
  p_yeasin         uuid;
  p_anowar         uuid;

BEGIN
  -- Use super_admin as created_by
  SELECT id INTO v_created_by FROM profiles WHERE role = 'super_admin' LIMIT 1;

  -- ── Insert parties (skip if name already exists) ────────────

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Sagor', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_sagor;
  IF p_sagor IS NULL THEN
    SELECT id INTO p_sagor FROM parties WHERE name = 'Sagor' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Md. Rashid Vai', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_rashid;
  IF p_rashid IS NULL THEN
    SELECT id INTO p_rashid FROM parties WHERE name = 'Md. Rashid Vai' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Md. Shamim', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_shamim;
  IF p_shamim IS NULL THEN
    SELECT id INTO p_shamim FROM parties WHERE name = 'Md. Shamim' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Abdur Razzak', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_razzak;
  IF p_razzak IS NULL THEN
    SELECT id INTO p_razzak FROM parties WHERE name = 'Abdur Razzak' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Md. Rayhan', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_rayhan;
  IF p_rayhan IS NULL THEN
    SELECT id INTO p_rayhan FROM parties WHERE name = 'Md. Rayhan' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Md. Nasir', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_nasir;
  IF p_nasir IS NULL THEN
    SELECT id INTO p_nasir FROM parties WHERE name = 'Md. Nasir' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Sharif', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_sharif;
  IF p_sharif IS NULL THEN
    SELECT id INTO p_sharif FROM parties WHERE name = 'Sharif' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Rana - Shamim Vai', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_rana;
  IF p_rana IS NULL THEN
    SELECT id INTO p_rana FROM parties WHERE name = 'Rana - Shamim Vai' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Babu Kaka', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_babu;
  IF p_babu IS NULL THEN
    SELECT id INTO p_babu FROM parties WHERE name = 'Babu Kaka' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Yeasin', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_yeasin;
  IF p_yeasin IS NULL THEN
    SELECT id INTO p_yeasin FROM parties WHERE name = 'Yeasin' AND type = 'worker';
  END IF;

  INSERT INTO parties (name, type, status, created_by)
  VALUES ('Anowar', 'worker', 'active', v_created_by)
  ON CONFLICT DO NOTHING
  RETURNING id INTO p_anowar;
  IF p_anowar IS NULL THEN
    SELECT id INTO p_anowar FROM parties WHERE name = 'Anowar' AND type = 'worker';
  END IF;

  -- ── Insert workers ───────────────────────────────────────────
  -- GI_PRODUCTION section: Head Mistiri, HotDip Mistri, HotDip Helper
  -- BHATTI section: Bhatti Mistri, Bhatti Helper
  -- All: weekly pay, 8h default shift (480 min)

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_sagor,  'Head Mistiri',    'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_rashid, 'Head Mistiri',    'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_shamim, 'HotDip Mistri',   'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_razzak, 'HotDip Mistri',   'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_rayhan, 'Bhatti Mistri',   'weekly', 'BHATTI',        480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_nasir,  'Bhatti Mistri',   'weekly', 'BHATTI',        480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_sharif, 'HotDip Helper',   'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_rana,   'HotDip Helper',   'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_babu,   'Bhatti Helper',   'weekly', 'BHATTI',        480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_yeasin, 'Bhatti Helper',   'weekly', 'BHATTI',        480, 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO workers (party_id, designation, pay_type, section, default_duty_minutes, status)
  VALUES (p_anowar, 'HotDip Helper',   'weekly', 'GI_PRODUCTION', 480, 'active')
  ON CONFLICT DO NOTHING;

  RAISE NOTICE 'Workers seeded successfully.';
END $$;
