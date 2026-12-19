-- =============================================================================
-- 025_finance_module.sql
--
-- PURPOSE:
--   Complete Investor Management, Weekly Return, Loan Schedule and
--   Factory Closure Management system.
--
--   New tables:
--     investors, investor_rate_history, factory_closure_log,
--     investor_weekly_bills, investor_bill_payments,
--     loan_schedules, loan_installment_payments
--
--   Extends:
--     transactions.entry_type CHECK — adds 3 new types
--     loans table — adds schedule-related columns
-- =============================================================================

-- =============================================================================
-- 1. Extend transactions.entry_type CHECK constraint
--    Drop the unnamed inline constraint (Postgres names it <table>_<col>_check)
--    and recreate with new types.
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
    -- Non-cash
    'purchase_discount','sales_discount','worker_advance_adjustment',
    'material_issue','job_work_issue','job_work_return'
  ));

-- =============================================================================
-- 2. Extend loans table with schedule metadata
-- =============================================================================
ALTER TABLE loans
  ADD COLUMN IF NOT EXISTS opening_outstanding    numeric         NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS disbursement_date      date,
  ADD COLUMN IF NOT EXISTS duration_months        integer,
  ADD COLUMN IF NOT EXISTS installment_frequency  text            DEFAULT 'monthly'
    CHECK (installment_frequency IN ('weekly','monthly','quarterly','annually','custom')),
  ADD COLUMN IF NOT EXISTS total_installments     integer,
  ADD COLUMN IF NOT EXISTS installment_amount     numeric,
  ADD COLUMN IF NOT EXISTS first_installment_date date,
  ADD COLUMN IF NOT EXISTS recurring_due_day      integer         CHECK (recurring_due_day BETWEEN 1 AND 31),
  ADD COLUMN IF NOT EXISTS processing_fees        numeric         DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lender_name            text;

-- =============================================================================
-- 3. investors — extended profile per investor party
-- =============================================================================
CREATE TABLE IF NOT EXISTS investors (
  id                    uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id              uuid    NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
  investor_code         text    UNIQUE NOT NULL,
  opening_capital       numeric NOT NULL DEFAULT 0,
  default_rate_per_lakh numeric NOT NULL DEFAULT 0,  -- BDT per 1,00,000 per week
  opening_unpaid_return numeric NOT NULL DEFAULT 0,
  opening_advance       numeric NOT NULL DEFAULT 0,
  capital_basis_policy  text    NOT NULL DEFAULT 'opening'
    CHECK (capital_basis_policy IN ('opening','closing','daily_weighted','custom')),
  investment_start_date date,
  agreement_reference   text,
  accounting_class      text    NOT NULL DEFAULT 'investor'
    CHECK (accounting_class IN ('investor','lender','partner')),
  notes                 text,
  status                text    NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','inactive')),
  created_by            uuid    REFERENCES profiles(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_investors_party_id ON investors(party_id);
CREATE INDEX IF NOT EXISTS idx_investors_status   ON investors(status);

-- =============================================================================
-- 4. investor_rate_history — effective-dated rate changes
-- =============================================================================
CREATE TABLE IF NOT EXISTS investor_rate_history (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  investor_id     uuid    NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  previous_rate   numeric,
  new_rate        numeric NOT NULL,
  effective_date  date    NOT NULL,
  change_type     text    NOT NULL DEFAULT 'permanent'
    CHECK (change_type IN ('permanent','temporary')),
  week_start      date,     -- for temporary: applies to this specific week only
  change_reason   text    NOT NULL,
  changed_by      uuid    REFERENCES profiles(id),
  approved_by     uuid    REFERENCES profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_rate_hist_investor ON investor_rate_history(investor_id, effective_date);

-- =============================================================================
-- 5. factory_closure_log — weekly factory operating status register
-- =============================================================================
CREATE TABLE IF NOT EXISTS factory_closure_log (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start      date    NOT NULL,  -- Saturday
  week_end        date    NOT NULL,  -- Friday
  status          text    NOT NULL DEFAULT 'closed'
    CHECK (status IN ('operational','partial','closed')),
  department      text,
  closure_reason  text    NOT NULL,
  notes           text,
  created_by      uuid    REFERENCES profiles(id),
  approved_by     uuid    REFERENCES profiles(id),
  approved_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE(week_start)
);

-- =============================================================================
-- 6. investor_weekly_bills — weekly bill per investor per week
-- =============================================================================
CREATE TABLE IF NOT EXISTS investor_weekly_bills (
  id                 uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_no            text    UNIQUE NOT NULL,
  investor_id        uuid    NOT NULL REFERENCES investors(id) ON DELETE RESTRICT,
  week_start         date    NOT NULL,
  week_end           date    NOT NULL,
  capital_basis      numeric NOT NULL DEFAULT 0,
  applicable_rate    numeric NOT NULL DEFAULT 0,
  calculated_amount  numeric NOT NULL DEFAULT 0,
  adjustment_amount  numeric NOT NULL DEFAULT 0,
  adjustment_reason  text,
  final_amount       numeric NOT NULL DEFAULT 0,
  factory_closure_id uuid    REFERENCES factory_closure_log(id),
  status             text    NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','approved','partially_paid','paid','waived','cancelled')),
  approved_by        uuid    REFERENCES profiles(id),
  approved_at        timestamptz,
  waive_reason       text,
  created_by         uuid    REFERENCES profiles(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE(investor_id, week_start)
);

CREATE INDEX IF NOT EXISTS idx_inv_bills_investor   ON investor_weekly_bills(investor_id);
CREATE INDEX IF NOT EXISTS idx_inv_bills_week       ON investor_weekly_bills(week_start);
CREATE INDEX IF NOT EXISTS idx_inv_bills_status     ON investor_weekly_bills(status);

-- =============================================================================
-- 7. investor_bill_payments — allocations: payment txn → specific bill(s)
-- =============================================================================
CREATE TABLE IF NOT EXISTS investor_bill_payments (
  id               uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id          uuid    NOT NULL REFERENCES investor_weekly_bills(id) ON DELETE RESTRICT,
  transaction_id   uuid    NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  amount_allocated numeric NOT NULL CHECK (amount_allocated > 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE(bill_id, transaction_id)
);

CREATE INDEX IF NOT EXISTS idx_inv_bill_pay_bill   ON investor_bill_payments(bill_id);
CREATE INDEX IF NOT EXISTS idx_inv_bill_pay_txn    ON investor_bill_payments(transaction_id);

-- =============================================================================
-- 8. loan_schedules — installment repayment schedule per loan
-- =============================================================================
CREATE TABLE IF NOT EXISTS loan_schedules (
  id                   uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id              uuid    NOT NULL REFERENCES loans(id) ON DELETE RESTRICT,
  installment_no       integer NOT NULL,
  due_date             date    NOT NULL,
  opening_principal    numeric NOT NULL DEFAULT 0,
  principal_component  numeric NOT NULL DEFAULT 0,
  interest_component   numeric NOT NULL DEFAULT 0,
  other_charges        numeric NOT NULL DEFAULT 0,
  total_installment    numeric NOT NULL DEFAULT 0,
  closing_principal    numeric NOT NULL DEFAULT 0,
  status               text    NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','partial','paid','overdue','skipped')),
  notes                text,
  created_by           uuid    REFERENCES profiles(id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE(loan_id, installment_no)
);

CREATE INDEX IF NOT EXISTS idx_loan_sched_loan    ON loan_schedules(loan_id);
CREATE INDEX IF NOT EXISTS idx_loan_sched_due     ON loan_schedules(due_date);
CREATE INDEX IF NOT EXISTS idx_loan_sched_status  ON loan_schedules(status);

-- =============================================================================
-- 9. loan_installment_payments — actual payments against schedule rows
-- =============================================================================
CREATE TABLE IF NOT EXISTS loan_installment_payments (
  id                   uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id          uuid    NOT NULL REFERENCES loan_schedules(id) ON DELETE RESTRICT,
  transaction_id       uuid    NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  amount_paid          numeric NOT NULL CHECK (amount_paid > 0),
  principal_paid       numeric NOT NULL DEFAULT 0,
  interest_paid        numeric NOT NULL DEFAULT 0,
  other_charges_paid   numeric NOT NULL DEFAULT 0,
  late_fee             numeric NOT NULL DEFAULT 0,
  payment_date         date    NOT NULL,
  notes                text,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loan_inst_pay_sched ON loan_installment_payments(schedule_id);
CREATE INDEX IF NOT EXISTS idx_loan_inst_pay_txn   ON loan_installment_payments(transaction_id);

-- =============================================================================
-- 10. Enable RLS on all new tables
-- =============================================================================
ALTER TABLE investors                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE investor_rate_history     ENABLE ROW LEVEL SECURITY;
ALTER TABLE factory_closure_log       ENABLE ROW LEVEL SECURITY;
ALTER TABLE investor_weekly_bills     ENABLE ROW LEVEL SECURITY;
ALTER TABLE investor_bill_payments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_schedules            ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_installment_payments ENABLE ROW LEVEL SECURITY;

-- investors: anyone active can read; write = admin
DROP POLICY IF EXISTS "investors_select" ON investors;
CREATE POLICY "investors_select" ON investors
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "investors_write" ON investors;
CREATE POLICY "investors_write" ON investors
  FOR ALL TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- investor_rate_history: read = active; write = super_admin only
DROP POLICY IF EXISTS "inv_rate_select" ON investor_rate_history;
CREATE POLICY "inv_rate_select" ON investor_rate_history
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "inv_rate_write" ON investor_rate_history;
CREATE POLICY "inv_rate_write" ON investor_rate_history
  FOR ALL TO authenticated
  USING (fn_is_super_admin(auth.uid()))
  WITH CHECK (fn_is_super_admin(auth.uid()));

-- factory_closure_log: read = active; write = super_admin
DROP POLICY IF EXISTS "factory_closure_select" ON factory_closure_log;
CREATE POLICY "factory_closure_select" ON factory_closure_log
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "factory_closure_write" ON factory_closure_log;
CREATE POLICY "factory_closure_write" ON factory_closure_log
  FOR ALL TO authenticated
  USING (fn_is_super_admin(auth.uid()))
  WITH CHECK (fn_is_super_admin(auth.uid()));

-- investor_weekly_bills: read = active; insert/update = admin; approve = super_admin (via RPC)
DROP POLICY IF EXISTS "inv_bills_select" ON investor_weekly_bills;
CREATE POLICY "inv_bills_select" ON investor_weekly_bills
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "inv_bills_insert" ON investor_weekly_bills;
CREATE POLICY "inv_bills_insert" ON investor_weekly_bills
  FOR INSERT TO authenticated WITH CHECK (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "inv_bills_update" ON investor_weekly_bills;
CREATE POLICY "inv_bills_update" ON investor_weekly_bills
  FOR UPDATE TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- investor_bill_payments: read = active; write = admin
DROP POLICY IF EXISTS "inv_bill_pay_select" ON investor_bill_payments;
CREATE POLICY "inv_bill_pay_select" ON investor_bill_payments
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "inv_bill_pay_write" ON investor_bill_payments;
CREATE POLICY "inv_bill_pay_write" ON investor_bill_payments
  FOR ALL TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- loan_schedules: read = active; write = admin
DROP POLICY IF EXISTS "loan_sched_select" ON loan_schedules;
CREATE POLICY "loan_sched_select" ON loan_schedules
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "loan_sched_write" ON loan_schedules;
CREATE POLICY "loan_sched_write" ON loan_schedules
  FOR ALL TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- loan_installment_payments: read = active; write = admin
DROP POLICY IF EXISTS "loan_inst_pay_select" ON loan_installment_payments;
CREATE POLICY "loan_inst_pay_select" ON loan_installment_payments
  FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "loan_inst_pay_write" ON loan_installment_payments;
CREATE POLICY "loan_inst_pay_write" ON loan_installment_payments
  FOR ALL TO authenticated
  USING (fn_is_admin(auth.uid()))
  WITH CHECK (fn_is_admin(auth.uid()));

-- =============================================================================
-- 11. updated_at trigger for new tables
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS trg_investors_updated_at           ON investors;
CREATE TRIGGER trg_investors_updated_at
  BEFORE UPDATE ON investors
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_inv_bills_updated_at           ON investor_weekly_bills;
CREATE TRIGGER trg_inv_bills_updated_at
  BEFORE UPDATE ON investor_weekly_bills
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- =============================================================================
-- 12. Grant SELECT on new tables to authenticated
-- =============================================================================
GRANT SELECT ON investors                 TO authenticated;
GRANT SELECT ON investor_rate_history     TO authenticated;
GRANT SELECT ON factory_closure_log       TO authenticated;
GRANT SELECT ON investor_weekly_bills     TO authenticated;
GRANT SELECT ON investor_bill_payments    TO authenticated;
GRANT SELECT ON loan_schedules            TO authenticated;
GRANT SELECT ON loan_installment_payments TO authenticated;
