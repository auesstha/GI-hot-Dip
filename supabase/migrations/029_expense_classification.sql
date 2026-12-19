-- Migration 029: Expense Classification (A-F hierarchy)
-- Adds subcategory, classification, cost_center_default, is_direct_cost to expense_items
-- Seeds 40+ categories organized by A-F classification

-- ── 1. Add new columns ──────────────────────────────────────────────────────
ALTER TABLE expense_items
  ADD COLUMN IF NOT EXISTS subcategory         text,
  ADD COLUMN IF NOT EXISTS classification      text CHECK (classification IN ('A','B','C','D','E','F')),
  ADD COLUMN IF NOT EXISTS cost_center_default text,
  ADD COLUMN IF NOT EXISTS is_direct_cost      bool DEFAULT false;

-- ── 2. Seed classification on existing rows (best-effort mapping) ───────────
UPDATE expense_items SET classification = 'B', is_direct_cost = false
  WHERE pl_group = 'repairs_spares' AND classification IS NULL;

UPDATE expense_items SET classification = 'B', is_direct_cost = false
  WHERE pl_group = 'utilities_rent' AND classification IS NULL;

UPDATE expense_items SET classification = 'D', is_direct_cost = false
  WHERE pl_group = 'food' AND classification IS NULL;

UPDATE expense_items SET classification = 'D', is_direct_cost = false
  WHERE pl_group = 'local_transport' AND classification IS NULL;

UPDATE expense_items SET classification = 'C', is_direct_cost = false
  WHERE pl_group = 'truck' AND classification IS NULL;

UPDATE expense_items SET classification = 'D', is_direct_cost = false
  WHERE pl_group = 'wages_expense' AND classification IS NULL;

UPDATE expense_items SET classification = 'D', is_direct_cost = false
  WHERE pl_group = 'office_other' AND classification IS NULL;

UPDATE expense_items SET classification = 'E', is_direct_cost = false
  WHERE pl_group = 'finance' AND classification IS NULL;

-- ── 3. Seed new standard expense categories ─────────────────────────────────
-- Classification A: Direct Manufacturing Cost
INSERT INTO expense_items (name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status) VALUES
  ('কাঁচামাল - কালো তার',       'wages_expense',   'Direct Material',    'A', 'GI PRODUCTION', true,  'active'),
  ('কাঁচামাল - দস্তা (Zinc)',   'wages_expense',   'Direct Material',    'A', 'GI PRODUCTION', true,  'active'),
  ('কাঁচামাল - সীসা (Lead)',    'wages_expense',   'Direct Material',    'A', 'BHATTI',        true,  'active'),
  ('উৎপাদন মজুরি - ভাট্টি',    'wages_expense',   'Direct Labour',      'A', 'BHATTI',        true,  'active'),
  ('উৎপাদন মজুরি - GI',        'wages_expense',   'Direct Labour',      'A', 'GI PRODUCTION', true,  'active'),
  ('জব ওয়ার্ক চার্জ',          'wages_expense',   'Job Work',           'A', 'GI PRODUCTION', true,  'active')
ON CONFLICT (name) DO UPDATE SET
  subcategory = EXCLUDED.subcategory,
  classification = EXCLUDED.classification,
  cost_center_default = EXCLUDED.cost_center_default,
  is_direct_cost = EXCLUDED.is_direct_cost;

-- Classification B: Manufacturing Overhead
INSERT INTO expense_items (name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status) VALUES
  ('বিদ্যুৎ বিল - কারখানা',      'utilities_rent',  'Factory Utilities',  'B', 'GI PRODUCTION', false, 'active'),
  ('গ্যাস/জ্বালানি - কারখানা',   'utilities_rent',  'Factory Utilities',  'B', 'GI PRODUCTION', false, 'active'),
  ('পানি বিল - কারখানা',          'utilities_rent',  'Factory Utilities',  'B', 'GI PRODUCTION', false, 'active'),
  ('কারখানা ভাড়া',               'utilities_rent',  'Factory Rent',       'B', 'GI PRODUCTION', false, 'active'),
  ('মেশিন মেরামত',                'repairs_spares',  'Machine Repair',     'B', 'GI PRODUCTION', false, 'active'),
  ('যন্ত্রাংশ ক্রয়',             'repairs_spares',  'Spare Parts',        'B', 'GI PRODUCTION', false, 'active'),
  ('ভাট্টি মেরামত',               'repairs_spares',  'Bhatti Repair',      'B', 'BHATTI',        false, 'active'),
  ('রাসায়নিক দ্রব্য',            'repairs_spares',  'Chemicals',          'B', 'GI PRODUCTION', false, 'active'),
  ('প্যাকেজিং সামগ্রী',           'repairs_spares',  'Packaging',          'B', 'GI PRODUCTION', false, 'active'),
  ('নিরাপত্তা সামগ্রী (PPE)',     'repairs_spares',  'Safety',             'B', 'GI PRODUCTION', false, 'active'),
  ('কারখানা পরিষ্কার',            'repairs_spares',  'Maintenance',        'B', 'GI PRODUCTION', false, 'active')
ON CONFLICT (name) DO UPDATE SET
  subcategory = EXCLUDED.subcategory,
  classification = EXCLUDED.classification,
  cost_center_default = EXCLUDED.cost_center_default,
  is_direct_cost = EXCLUDED.is_direct_cost;

-- Classification C: Marketing & Selling
INSERT INTO expense_items (name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status) VALUES
  ('মাল পরিবহন - বিক্রয়',       'truck',           'Sales Transport',    'C', 'ADMIN',         false, 'active'),
  ('ট্রাক ভাড়া',                 'truck',           'Sales Transport',    'C', 'ADMIN',         false, 'active'),
  ('লোডিং/আনলোডিং',              'truck',           'Sales Transport',    'C', 'ADMIN',         false, 'active'),
  ('বিক্রয় কমিশন',              'office_other',    'Sales Commission',   'C', 'ADMIN',         false, 'active'),
  ('বিজ্ঞাপন ও প্রচার',          'office_other',    'Marketing',          'C', 'ADMIN',         false, 'active'),
  ('নমুনা/পরীক্ষা খরচ',          'office_other',    'Marketing',          'C', 'ADMIN',         false, 'active')
ON CONFLICT (name) DO UPDATE SET
  subcategory = EXCLUDED.subcategory,
  classification = EXCLUDED.classification,
  cost_center_default = EXCLUDED.cost_center_default,
  is_direct_cost = EXCLUDED.is_direct_cost;

-- Classification D: Administrative & General
INSERT INTO expense_items (name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status) VALUES
  ('অফিস ভাড়া',                  'utilities_rent',  'Admin Rent',         'D', 'ADMIN',         false, 'active'),
  ('বিদ্যুৎ বিল - অফিস',         'utilities_rent',  'Admin Utilities',    'D', 'ADMIN',         false, 'active'),
  ('ইন্টারনেট/ফোন বিল',          'utilities_rent',  'Communication',      'D', 'ADMIN',         false, 'active'),
  ('কর্মী বেতন - অফিস',          'wages_expense',   'Admin Salary',       'D', 'ADMIN',         false, 'active'),
  ('কর্মী বেতন - নিরাপত্তা',     'wages_expense',   'Admin Salary',       'D', 'ADMIN',         false, 'active'),
  ('খাবার - কর্মী',               'food',            'Staff Food',         'D', 'ADMIN',         false, 'active'),
  ('চা/নাস্তা',                   'food',            'Staff Food',         'D', 'ADMIN',         false, 'active'),
  ('অতিথি আপ্যায়ন',              'food',            'Entertainment',      'D', 'ADMIN',         false, 'active'),
  ('স্থানীয় যাতায়াত',           'local_transport', 'Admin Transport',    'D', 'ADMIN',         false, 'active'),
  ('অফিস সামগ্রী',                'office_other',    'Office Supplies',    'D', 'ADMIN',         false, 'active'),
  ('ছাপা ও স্টেশনারি',            'office_other',    'Office Supplies',    'D', 'ADMIN',         false, 'active'),
  ('সরকারি ফি/লাইসেন্স',         'office_other',    'Legal/Govt',         'D', 'ADMIN',         false, 'active'),
  ('আইনি খরচ',                    'office_other',    'Legal/Govt',         'D', 'ADMIN',         false, 'active'),
  ('অডিট ফি',                     'office_other',    'Legal/Govt',         'D', 'ADMIN',         false, 'active'),
  ('দান/অনুদান',                  'office_other',    'Donation',           'D', 'ADMIN',         false, 'active'),
  ('বিবিধ ব্যয়',                  'office_other',    'Miscellaneous',      'D', 'ADMIN',         false, 'active')
ON CONFLICT (name) DO UPDATE SET
  subcategory = EXCLUDED.subcategory,
  classification = EXCLUDED.classification,
  cost_center_default = EXCLUDED.cost_center_default,
  is_direct_cost = EXCLUDED.is_direct_cost;

-- Classification E: Financial Cost
INSERT INTO expense_items (name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status) VALUES
  ('ব্যাংক সুদ',                  'finance',         'Bank Interest',      'E', 'ADMIN',         false, 'active'),
  ('ব্যাংক চার্জ',                'finance',         'Bank Charges',       'E', 'ADMIN',         false, 'active'),
  ('ঋণের সুদ',                    'finance',         'Loan Interest',      'E', 'ADMIN',         false, 'active'),
  ('বিনিয়োগকারীর রিটার্ন',       'finance',         'Investor Return',    'E', 'ADMIN',         false, 'active'),
  ('সমিতির কিস্তি',               'finance',         'Samity',             'E', 'ADMIN',         false, 'active'),
  ('এলসি চার্জ',                  'finance',         'LC/Import',          'E', 'ADMIN',         false, 'active')
ON CONFLICT (name) DO UPDATE SET
  subcategory = EXCLUDED.subcategory,
  classification = EXCLUDED.classification,
  cost_center_default = EXCLUDED.cost_center_default,
  is_direct_cost = EXCLUDED.is_direct_cost;

-- Classification F: Non-Expense / Capital / Asset Purchase
INSERT INTO expense_items (name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status) VALUES
  ('মেশিন ক্রয়',                 'office_other',    'Capital Purchase',   'F', 'GI PRODUCTION', false, 'active'),
  ('যানবাহন ক্রয়',               'office_other',    'Capital Purchase',   'F', 'ADMIN',         false, 'active'),
  ('জমি/ভবন ক্রয়',               'office_other',    'Capital Purchase',   'F', 'ADMIN',         false, 'active'),
  ('মূলধন উত্তোলন',              'finance',         'Drawings',           'F', 'ADMIN',         false, 'active'),
  ('অগ্রিম প্রদান',               'office_other',    'Advance',            'F', 'ADMIN',         false, 'active')
ON CONFLICT (name) DO UPDATE SET
  subcategory = EXCLUDED.subcategory,
  classification = EXCLUDED.classification,
  cost_center_default = EXCLUDED.cost_center_default,
  is_direct_cost = EXCLUDED.is_direct_cost;

-- ── 4. Grant SELECT on new columns ──────────────────────────────────────────
-- (RLS already covers expense_items; no additional grants needed)

COMMENT ON COLUMN expense_items.classification IS
  'A=Direct Manufacturing, B=Manufacturing Overhead, C=Marketing/Selling, D=Admin/General, E=Financial, F=Non-Expense/Capital';
COMMENT ON COLUMN expense_items.subcategory IS 'Sub-group within the classification for detailed P&L breakdown';
COMMENT ON COLUMN expense_items.cost_center_default IS 'Default cost center when creating an expense entry of this type';
COMMENT ON COLUMN expense_items.is_direct_cost IS 'True = included in COGS / cost per KG calculation';
