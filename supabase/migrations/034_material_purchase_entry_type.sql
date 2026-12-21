-- =============================================================================
-- 034_material_purchase_entry_type.sql
-- Add 'material_purchase' to transactions.entry_type CHECK constraint
-- This was missing when the entry type was added to the frontend in migration 032
-- =============================================================================

ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_entry_type_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_entry_type_check CHECK (entry_type IN (
    -- Receipt
    'sale','customer_collection','customer_advance',
    'other_receipt','other_income','opening_balance','loan_received',
    'investor_capital_receipt',
    -- Payment
    'purchase','purchase_payment','supplier_advance',
    'wage_payment','worker_advance','worker_bonus','worker_donation',
    'outside_labour_advance','outside_labour_payment',
    'expense','maintenance_expense','other_expense',
    'loan_installment','other_payment','job_work_payment','sales_return',
    'investor_capital_refund','investor_return_payment',
    'material_purchase',
    -- Non-cash
    'purchase_discount','sales_discount','worker_advance_adjustment',
    'material_issue','job_work_issue','job_work_return'
  ));
