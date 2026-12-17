-- ============================================================
-- 021_seed_customers.sql
-- Seed initial customers
-- ============================================================

DO $$
DECLARE
  v_created_by uuid;
BEGIN
  SELECT id INTO v_created_by FROM profiles WHERE role = 'super_admin' LIMIT 1;

  -- Insert each customer only if name doesn't already exist (case-insensitive)
  INSERT INTO parties (name, address, type, status, created_by)
  SELECT v.name, v.address, 'customer', 'active', v_created_by
  FROM (VALUES
    ('Kayes Hardware',           'Imamgonj'),
    ('M/s. Sharif Enterprise',   '22 Yousuf Market D.I.T Building, Nayabazar'),
    ('Selim Enterprise',         'Imamgonj'),
    ('Jitu Vai Doyagonj',        'Doyagonj'),
    ('Miraj Traders',            'Imamgonj'),
    ('ABS Traders',              'Imamgonj'),
    ('Alom & Sons',              'Imamgonj'),
    ('Roni Hasan Hardware Mart', 'Imamgonj'),
    ('Rupali Hardware',          'Imamgonj'),
    ('Sattar Metal',             'Namashampur'),
    ('New Hardware Store',       'Imamgonj')
  ) AS v(name, address)
  WHERE NOT EXISTS (
    SELECT 1 FROM parties p WHERE lower(p.name) = lower(v.name)
  );

  RAISE NOTICE '11 customers seeded successfully.';
END $$;
