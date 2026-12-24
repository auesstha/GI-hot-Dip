-- =============================================================================
-- 005_seed.sql
-- AMA Metal GI Wire Factory — Initial Seed Data
-- All inserts use ON CONFLICT ... DO NOTHING for idempotency.
-- =============================================================================

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
INSERT INTO payment_accounts (name, type, status) VALUES
    ('Cash in Hand', 'cash', 'active'),
    ('Bank - Main',  'bank', 'active'),
    ('Bank - Other', 'bank', 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- COST CENTERS
-- =============================================================================
INSERT INTO cost_centers (name, status) VALUES
    ('GI PRODUCTION', 'active'),
    ('BHATTI',        'active'),
    ('ADMIN',         'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- PRODUCTS
-- Black Wire sizes: 8, 9, 10, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5, 15, 16, 16.5
-- GI Wire same sizes, coating_kg_per_1000 = 40 (40 g zinc per kg output)
-- =============================================================================

-- Black Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('BW-08',  'Black Wire 8',    'black_wire', '8',    'KG', 0, 0, 0, 'active'),
    ('BW-09',  'Black Wire 9',    'black_wire', '9',    'KG', 0, 0, 0, 'active'),
    ('BW-10',  'Black Wire 10',   'black_wire', '10',   'KG', 0, 0, 0, 'active'),
    ('BW-11',  'Black Wire 11',   'black_wire', '11',   'KG', 0, 0, 0, 'active'),
    ('BW-115', 'Black Wire 11.5', 'black_wire', '11.5', 'KG', 0, 0, 0, 'active'),
    ('BW-12',  'Black Wire 12',   'black_wire', '12',   'KG', 0, 0, 0, 'active'),
    ('BW-125', 'Black Wire 12.5', 'black_wire', '12.5', 'KG', 0, 0, 0, 'active'),
    ('BW-13',  'Black Wire 13',   'black_wire', '13',   'KG', 0, 0, 0, 'active'),
    ('BW-135', 'Black Wire 13.5', 'black_wire', '13.5', 'KG', 0, 0, 0, 'active'),
    ('BW-14',  'Black Wire 14',   'black_wire', '14',   'KG', 0, 0, 0, 'active'),
    ('BW-145', 'Black Wire 14.5', 'black_wire', '14.5', 'KG', 0, 0, 0, 'active'),
    ('BW-15',  'Black Wire 15',   'black_wire', '15',   'KG', 0, 0, 0, 'active'),
    ('BW-16',  'Black Wire 16',   'black_wire', '16',   'KG', 0, 0, 0, 'active'),
    ('BW-165', 'Black Wire 16.5', 'black_wire', '16.5', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- Black Wire Pora
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('BWP-10', 'Black Wire Pora 10', 'black_wire_pora', '10', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- GI Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('GI-08',  'GI Wire 8',    'gi_wire', '8',    'KG', 0, 0, 40, 'active'),
    ('GI-09',  'GI Wire 9',    'gi_wire', '9',    'KG', 0, 0, 40, 'active'),
    ('GI-10',  'GI Wire 10',   'gi_wire', '10',   'KG', 0, 0, 40, 'active'),
    ('GI-11',  'GI Wire 11',   'gi_wire', '11',   'KG', 0, 0, 40, 'active'),
    ('GI-115', 'GI Wire 11.5', 'gi_wire', '11.5', 'KG', 0, 0, 40, 'active'),
    ('GI-12',  'GI Wire 12',   'gi_wire', '12',   'KG', 0, 0, 40, 'active'),
    ('GI-125', 'GI Wire 12.5', 'gi_wire', '12.5', 'KG', 0, 0, 40, 'active'),
    ('GI-13',  'GI Wire 13',   'gi_wire', '13',   'KG', 0, 0, 40, 'active'),
    ('GI-135', 'GI Wire 13.5', 'gi_wire', '13.5', 'KG', 0, 0, 40, 'active'),
    ('GI-14',  'GI Wire 14',   'gi_wire', '14',   'KG', 0, 0, 40, 'active'),
    ('GI-145', 'GI Wire 14.5', 'gi_wire', '14.5', 'KG', 0, 0, 40, 'active'),
    ('GI-15',  'GI Wire 15',   'gi_wire', '15',   'KG', 0, 0, 40, 'active'),
    ('GI-16',  'GI Wire 16',   'gi_wire', '16',   'KG', 0, 0, 40, 'active'),
    ('GI-165', 'GI Wire 16.5', 'gi_wire', '16.5', 'KG', 0, 0, 40, 'active')
ON CONFLICT (code) DO NOTHING;

-- Jhar Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('JW-10', 'Jhar Wire 10', 'jhar_wire', '10', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- GI Scrap
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('SCRAP-01', 'GI Scrap', 'scrap', NULL, 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- =============================================================================
-- MATERIALS
-- =============================================================================
INSERT INTO materials (name, unit, category, opening_qty, opening_rate, status) VALUES
    ('Rod',               'KG',   'raw',       0, 0, 'active'),
    ('Zinc',              'KG',   'raw',       0, 0, 'active'),
    ('Lead-Shisha',       'KG',   'raw',       0, 0, 'active'),
    ('Bhushi',            'KG',   'raw',       0, 0, 'active'),
    ('Chemical',          'KG',   'raw',       0, 0, 'active'),
    ('Aluminium',         'KG',   'raw',       0, 0, 'active'),
    ('Ammonium Chloride', 'KG',   'raw',       0, 0, 'active'),
    ('Packaging',         'KG',   'packaging', 0, 0, 'active'),
    ('Sala-Chot',         'Yard', 'raw',       0, 0, 'active'),
    ('Kostip',            'PCS',  'packaging', 0, 0, 'active'),
    ('Plastic Roll',      'ROLL', 'packaging', 0, 0, 'active'),
    ('Packaging Tape',    'PCS',  'packaging', 0, 0, 'active'),
    ('Label-Tag',         'PCS',  'packaging', 0, 0, 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- EXPENSE ITEMS
-- =============================================================================

-- repairs_spares
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Bearing',                    'repairs_spares', 'active'),
    ('Machine Spare',              'repairs_spares', 'active'),
    ('Machine Spare Hotdip/Vatti', 'repairs_spares', 'active'),
    ('Bhatti Pot',                 'repairs_spares', 'active'),
    ('Bhatti Repair',              'repairs_spares', 'active'),
    ('Repair & Maintenance',       'repairs_spares', 'active')
ON CONFLICT (name) DO NOTHING;

-- utilities_rent
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Electricity',  'utilities_rent', 'active'),
    ('Water Bill',   'utilities_rent', 'active'),
    ('Net Bill',     'utilities_rent', 'active'),
    ('Factory Rent', 'utilities_rent', 'active')
ON CONFLICT (name) DO NOTHING;

-- food
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Tea & Snacks', 'food', 'active'),
    ('Lunch',        'food', 'active')
ON CONFLICT (name) DO NOTHING;

-- local_transport
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Local Transport', 'local_transport', 'active')
ON CONFLICT (name) DO NOTHING;

-- truck
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Truck Transport', 'truck', 'active')
ON CONFLICT (name) DO NOTHING;

-- wages_expense
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Guard Salary',  'wages_expense', 'active'),
    ('Staff Salary',  'wages_expense', 'active'),
    ('GI Labour',     'wages_expense', 'active'),
    ('Bhatti Labour', 'wages_expense', 'active')
ON CONFLICT (name) DO NOTHING;

-- office_other
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Office', 'office_other', 'active'),
    ('Other',  'office_other', 'active')
ON CONFLICT (name) DO NOTHING;

-- finance
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Loan Interest',           'finance', 'active'),
    ('Investor Monthly Return', 'finance', 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- PARTIES (internal use)
-- Uses the case-insensitive unique index idx_parties_name_ci on lower(name)
-- =============================================================================
INSERT INTO parties (name, type, opening_due, credit_limit, status) VALUES
    ('FACTORY STORE', 'internal', 0, 0, 'active'),
    ('LOCAL CASH',    'internal', 0, 0, 'active')
ON CONFLICT (lower(name)) DO NOTHING;
