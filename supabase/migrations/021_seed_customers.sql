-- ============================================================
-- 021_seed_customers.sql
-- Seed initial customers
-- ============================================================

DO $$
DECLARE
  v_created_by uuid;
BEGIN
  SELECT id INTO v_created_by FROM profiles WHERE role = 'super_admin' LIMIT 1;

  INSERT INTO parties (name, address, type, status, created_by) VALUES
    ('Kayes Hardware',              'Imamgonj',                                         'customer', 'active', v_created_by),
    ('M/s. Sharif Enterprise',      '22 Yousuf Market D.I.T Building, Nayabazar',       'customer', 'active', v_created_by),
    ('Selim Enterprise',            'Imamgonj',                                         'customer', 'active', v_created_by),
    ('Jitu Vai Doyagonj',           'Doyagonj',                                         'customer', 'active', v_created_by),
    ('Miraj Traders',               'Imamgonj',                                         'customer', 'active', v_created_by),
    ('ABS Traders',                 'Imamgonj',                                         'customer', 'active', v_created_by),
    ('Alom & Sons',                 'Imamgonj',                                         'customer', 'active', v_created_by),
    ('Roni Hasan Hardware Mart',    'Imamgonj',                                         'customer', 'active', v_created_by),
    ('Rupali Hardware',             'Imamgonj',                                         'customer', 'active', v_created_by),
    ('Sattar Metal',                'Namashampur',                                      'customer', 'active', v_created_by),
    ('New Hardware Store',          'Imamgonj',                                         'customer', 'active', v_created_by)
  ON CONFLICT (name) DO NOTHING;

  RAISE NOTICE '11 customers seeded successfully.';
END $$;
