-- ============================================================
-- 005_seed.sql
-- Initial master data: payment accounts, cost centers,
-- products, materials, expense items
-- Run AFTER 002_rls.sql
-- NOTE: Run as service_role (bypass RLS) or temporarily
--       disable RLS on these tables while seeding.
-- ============================================================

-- ============================================================
-- PAYMENT ACCOUNTS
-- ============================================================
insert into payment_accounts (name, type) values
  ('Cash in Hand', 'cash'),
  ('Bank - Main',  'bank'),
  ('Bank - Other', 'bank')
on conflict (name) do nothing;

-- ============================================================
-- COST CENTERS
-- ============================================================
insert into cost_centers (name) values
  ('GI PRODUCTION'),
  ('BHATTI'),
  ('ADMIN')
on conflict (name) do nothing;

-- ============================================================
-- PRODUCTS
-- Black Wire (BW)
-- ============================================================
insert into products (code, name, type, size, coating_kg_per_1000) values
  ('BW-08',   'Black Wire 8',    'black_wire', '8',    0),
  ('BW-09',   'Black Wire 9',    'black_wire', '9',    0),
  ('BW-10',   'Black Wire 10',   'black_wire', '10',   0),
  ('BW-11',   'Black Wire 11',   'black_wire', '11',   0),
  ('BW-11.5', 'Black Wire 11.5', 'black_wire', '11.5', 0),
  ('BW-12',   'Black Wire 12',   'black_wire', '12',   0),
  ('BW-12.5', 'Black Wire 12.5', 'black_wire', '12.5', 0),
  ('BW-13',   'Black Wire 13',   'black_wire', '13',   0),
  ('BW-13.5', 'Black Wire 13.5', 'black_wire', '13.5', 0),
  ('BW-14',   'Black Wire 14',   'black_wire', '14',   0),
  ('BW-14.5', 'Black Wire 14.5', 'black_wire', '14.5', 0),
  ('BW-15',   'Black Wire 15',   'black_wire', '15',   0),
  ('BW-16',   'Black Wire 16',   'black_wire', '16',   0),
  ('BW-16.5', 'Black Wire 16.5', 'black_wire', '16.5', 0),
  -- Black Wire Pora
  ('BW-PORA-10', 'Black Wire Pora 10', 'black_wire_pora', '10', 0),
  -- GI Wire (coating_kg_per_1000 = 40)
  ('GI-08',   'GI Wire 8',    'gi_wire', '8',    40),
  ('GI-09',   'GI Wire 9',    'gi_wire', '9',    40),
  ('GI-10',   'GI Wire 10',   'gi_wire', '10',   40),
  ('GI-11',   'GI Wire 11',   'gi_wire', '11',   40),
  ('GI-11.5', 'GI Wire 11.5', 'gi_wire', '11.5', 40),
  ('GI-12',   'GI Wire 12',   'gi_wire', '12',   40),
  ('GI-12.5', 'GI Wire 12.5', 'gi_wire', '12.5', 40),
  ('GI-13',   'GI Wire 13',   'gi_wire', '13',   40),
  ('GI-13.5', 'GI Wire 13.5', 'gi_wire', '13.5', 40),
  ('GI-14',   'GI Wire 14',   'gi_wire', '14',   40),
  ('GI-14.5', 'GI Wire 14.5', 'gi_wire', '14.5', 40),
  ('GI-15',   'GI Wire 15',   'gi_wire', '15',   40),
  ('GI-16',   'GI Wire 16',   'gi_wire', '16',   40),
  ('GI-16.5', 'GI Wire 16.5', 'gi_wire', '16.5', 40),
  -- Jhar Wire
  ('JHAR-10', 'Jhar Wire 10', 'jhar_wire', '10', 0),
  -- Scrap
  ('GI-SCRAP', 'GI Scrap', 'scrap', null, 0)
on conflict (code) do nothing;

-- ============================================================
-- MATERIALS
-- ============================================================
insert into materials (name, unit, category) values
  -- Raw
  ('Rod',              'KG',   'raw'),
  ('Zinc',             'KG',   'raw'),
  ('Lead/Shisha',      'KG',   'raw'),
  ('Bhushi',           'KG',   'raw'),
  ('Chemical',         'KG',   'raw'),
  ('Aluminium',        'KG',   'raw'),
  ('Ammonium Chloride','KG',   'raw'),
  -- Packaging
  ('Packaging',        'KG',   'packaging'),
  ('Sala/Chot',        'PCS',  'packaging'),
  ('Kostip',           'PCS',  'packaging'),
  ('Plastic Roll',     'ROLL', 'packaging'),
  ('Packaging Tape',   'PCS',  'packaging'),
  ('Label/Tag',        'PCS',  'packaging')
on conflict (name) do nothing;

-- ============================================================
-- EXPENSE ITEMS
-- ============================================================
insert into expense_items (name, pl_group) values
  -- Repairs & spares
  ('Bearing',                     'repairs_spares'),
  ('Machine Spare',               'repairs_spares'),
  ('Machine Spare Hotdip/Vatti',  'repairs_spares'),
  ('Machine Maintenance Hotdip/Vatti', 'repairs_spares'),
  ('Bhatti Pot',                  'repairs_spares'),
  ('Bhatti Repair',               'repairs_spares'),
  ('Repair & Maintenance',        'repairs_spares'),
  -- Utilities & rent
  ('Electricity',                 'utilities_rent'),
  ('Water Bill',                  'utilities_rent'),
  ('Net Bill',                    'utilities_rent'),
  ('Factory Rent',                'utilities_rent'),
  ('Scale Bill',                  'utilities_rent'),
  -- Food
  ('Tea & Snacks',                'food'),
  ('Lunch',                       'food'),
  ('Dinner',                      'food'),
  -- Local transport
  ('Local Transport',             'local_transport'),
  ('Transport',                   'local_transport'),
  -- Truck
  ('Truck Transport',             'truck'),
  -- Wages as expense
  ('Guard Salary',                'wages_expense'),
  ('Mosque Salary',               'wages_expense'),
  ('Staff Salary',                'wages_expense'),
  ('GI Labour',                   'wages_expense'),
  ('Bhatti Labour',               'wages_expense'),
  ('Outside Labour',              'wages_expense'),
  -- Office & other
  ('Office',                      'office_other'),
  ('Other',                       'office_other'),
  -- Finance
  ('Loan Interest',               'finance'),
  ('Investor Monthly Return',     'finance')
on conflict (name) do nothing;

-- ============================================================
-- INTERNAL PARTIES
-- ============================================================
insert into parties (name, type) values
  ('FACTORY STORE',    'internal'),
  ('LOCAL CASH',       'internal'),
  ('PETTY PURCHASE',   'internal')
on conflict do nothing;

-- ============================================================
-- SUPER ADMIN PROFILE
-- NOTE: The auth.users row must exist first (created via
--       Supabase Auth signup or dashboard).
--       After signup with au.esstha@gmail.com, run:
--
--   update profiles
--   set role = 'super_admin', status = 'active'
--   where email = 'au.esstha@gmail.com';
--
-- ============================================================
