-- =============================================================================
-- 026_finance_views.sql
--
-- Finance module views:
--   v_investor_capital     — capital transactions per investor
--   v_investor_returns     — weekly bill totals per investor
--   v_investor_ledger      — full investor statement (replaces basic version)
--   v_investor_summary     — one row per investor for the list screen
--   v_loan_schedule_view   — loan schedule with payment totals
--   v_finance_dashboard    — single-row finance snapshot
-- =============================================================================

-- =============================================================================
-- 1. v_investor_capital — capital receipts and refunds per investor
-- =============================================================================
DROP VIEW IF EXISTS v_investor_capital CASCADE;
CREATE OR REPLACE VIEW v_investor_capital AS
SELECT
    inv.id                                          AS investor_id,
    inv.party_id,
    p.name                                          AS investor_name,
    t.id                                            AS txn_id,
    t.txn_no,
    t.entry_date,
    t.entry_type,
    CASE
      WHEN t.entry_type = 'investor_capital_receipt' THEN 'receipt'
      WHEN t.entry_type = 'investor_capital_refund'  THEN 'refund'
    END                                             AS movement_type,
    COALESCE(t.amount_input, 0)                     AS amount,
    t.description,
    t.created_at
FROM investors inv
JOIN parties p ON p.id = inv.party_id
LEFT JOIN transactions t ON t.party_id = inv.party_id
  AND t.entry_type IN ('investor_capital_receipt','investor_capital_refund')
  AND t.is_deleted = false
  AND (t.status IS NULL OR t.status = 'posted')
WHERE inv.status = 'active';

-- =============================================================================
-- 2. v_investor_returns — bill and payment totals per investor
-- =============================================================================
DROP VIEW IF EXISTS v_investor_returns CASCADE;
CREATE OR REPLACE VIEW v_investor_returns AS
SELECT
    iwb.investor_id,
    SUM(CASE WHEN iwb.status IN ('approved','partially_paid','paid') THEN iwb.final_amount ELSE 0 END) AS total_billed,
    SUM(CASE WHEN iwb.status = 'waived'    THEN iwb.final_amount ELSE 0 END)                           AS total_waived,
    SUM(CASE WHEN iwb.status = 'cancelled' THEN 0 ELSE 0 END)                                         AS total_cancelled,
    COUNT(*) FILTER (WHERE iwb.status IN ('approved','partially_paid','paid'))                         AS approved_bill_count,
    COUNT(*) FILTER (WHERE iwb.status IN ('partially_paid','paid'))                                    AS paid_bill_count,
    COALESCE(SUM(ibp.amount_allocated), 0)                                                             AS total_paid,
    SUM(CASE WHEN iwb.status IN ('approved','partially_paid','paid') THEN iwb.final_amount ELSE 0 END)
      - COALESCE(SUM(ibp.amount_allocated), 0)                                                        AS outstanding_return
FROM investor_weekly_bills iwb
LEFT JOIN investor_bill_payments ibp ON ibp.bill_id = iwb.id
GROUP BY iwb.investor_id;

-- =============================================================================
-- 3. v_investor_ledger — full investor statement (replaces 004_views.sql version)
-- =============================================================================
DROP VIEW IF EXISTS v_investor_ledger CASCADE;
CREATE OR REPLACE VIEW v_investor_ledger AS
WITH
capital_in AS (
  SELECT party_id,
    COALESCE(SUM(amount_input), 0) AS total_received
  FROM transactions
  WHERE entry_type = 'investor_capital_receipt'
    AND is_deleted = false
    AND (status IS NULL OR status = 'posted')
  GROUP BY party_id
),
capital_out AS (
  SELECT party_id,
    COALESCE(SUM(amount_input), 0) AS total_refunded
  FROM transactions
  WHERE entry_type = 'investor_capital_refund'
    AND is_deleted = false
    AND (status IS NULL OR status = 'posted')
  GROUP BY party_id
),
return_paid AS (
  SELECT party_id,
    COALESCE(SUM(amount_input), 0) AS total_return_paid
  FROM transactions
  WHERE entry_type = 'investor_return_payment'
    AND is_deleted = false
    AND (status IS NULL OR status = 'posted')
  GROUP BY party_id
)
SELECT
  inv.id                                                      AS investor_id,
  inv.party_id,
  p.name                                                      AS investor_name,
  p.phone,
  inv.investor_code,
  inv.opening_capital,
  inv.default_rate_per_lakh,
  inv.opening_unpaid_return,
  inv.opening_advance,
  inv.capital_basis_policy,
  inv.investment_start_date,
  inv.agreement_reference,
  inv.accounting_class,
  inv.status,
  inv.notes,
  -- Capital position
  COALESCE(ci.total_received,  0)                             AS capital_received,
  COALESCE(co.total_refunded,  0)                             AS capital_refunded,
  inv.opening_capital
    + COALESCE(ci.total_received, 0)
    - COALESCE(co.total_refunded, 0)                         AS current_capital,
  -- Return position
  COALESCE(r.total_billed,     0)                             AS total_return_billed,
  COALESCE(r.total_waived,     0)                             AS total_return_waived,
  inv.opening_unpaid_return
    + COALESCE(r.total_billed, 0)
    - COALESCE(rp.total_return_paid, 0)                      AS outstanding_return,
  COALESCE(rp.total_return_paid, 0)                          AS total_return_paid,
  COALESCE(r.approved_bill_count, 0)                         AS approved_bill_count
FROM investors inv
JOIN parties p ON p.id = inv.party_id
LEFT JOIN capital_in  ci ON ci.party_id  = inv.party_id
LEFT JOIN capital_out co ON co.party_id  = inv.party_id
LEFT JOIN return_paid rp ON rp.party_id  = inv.party_id
LEFT JOIN v_investor_returns r ON r.investor_id = inv.id;

-- =============================================================================
-- 4. v_investor_summary — one-row-per-investor list view
-- =============================================================================
DROP VIEW IF EXISTS v_investor_summary CASCADE;
CREATE OR REPLACE VIEW v_investor_summary AS
SELECT
  il.investor_id,
  il.party_id,
  il.investor_name,
  il.phone,
  il.investor_code,
  il.opening_capital,
  il.default_rate_per_lakh,
  il.capital_basis_policy,
  il.investment_start_date,
  il.status,
  il.current_capital,
  il.capital_received,
  il.capital_refunded,
  il.total_return_billed,
  il.total_return_waived,
  il.outstanding_return,
  il.total_return_paid,
  -- This week's computed bill (for preview; not an approved bill)
  ROUND(il.current_capital / 100000.0 * il.default_rate_per_lakh, 2) AS default_weekly_return,
  -- Pending approval bills
  (SELECT COUNT(*) FROM investor_weekly_bills iwb
   WHERE iwb.investor_id = il.investor_id
     AND iwb.status IN ('draft','pending_approval'))          AS pending_bill_count
FROM v_investor_ledger il;

-- =============================================================================
-- 5. v_investor_weekly_bills — bills with investor name and payment totals
-- =============================================================================
DROP VIEW IF EXISTS v_investor_weekly_bills CASCADE;
CREATE OR REPLACE VIEW v_investor_weekly_bills AS
SELECT
  iwb.id,
  iwb.bill_no,
  iwb.investor_id,
  p.name                                AS investor_name,
  inv.investor_code,
  iwb.week_start,
  iwb.week_end,
  iwb.capital_basis,
  iwb.applicable_rate,
  iwb.calculated_amount,
  iwb.adjustment_amount,
  iwb.adjustment_reason,
  iwb.final_amount,
  iwb.status,
  iwb.approved_by,
  iwb.approved_at,
  iwb.waive_reason,
  iwb.factory_closure_id,
  fcl.status                            AS factory_status,
  COALESCE(paid.total_paid, 0)          AS total_paid,
  iwb.final_amount - COALESCE(paid.total_paid, 0) AS outstanding,
  iwb.created_at,
  iwb.updated_at,
  pr.full_name                          AS approved_by_name
FROM investor_weekly_bills iwb
JOIN investors inv ON inv.id = iwb.investor_id
JOIN parties p ON p.id = inv.party_id
LEFT JOIN factory_closure_log fcl ON fcl.id = iwb.factory_closure_id
LEFT JOIN profiles pr ON pr.id = iwb.approved_by
LEFT JOIN (
  SELECT bill_id, SUM(amount_allocated) AS total_paid
  FROM investor_bill_payments
  GROUP BY bill_id
) paid ON paid.bill_id = iwb.id;

-- =============================================================================
-- 6. v_loan_schedule_view — schedule rows with running payment totals
-- =============================================================================
DROP VIEW IF EXISTS v_loan_schedule_view CASCADE;
CREATE OR REPLACE VIEW v_loan_schedule_view AS
SELECT
  ls.id,
  ls.loan_id,
  l.reference_id,
  pa.name                               AS lender_name,
  l.loan_type,
  l.status                              AS loan_status,
  ls.installment_no,
  ls.due_date,
  ls.opening_principal,
  ls.principal_component,
  ls.interest_component,
  ls.other_charges,
  ls.total_installment,
  ls.closing_principal,
  ls.status,
  ls.notes,
  COALESCE(paid.amount_paid,       0)   AS amount_paid,
  COALESCE(paid.principal_paid,    0)   AS principal_paid,
  COALESCE(paid.interest_paid,     0)   AS interest_paid,
  ls.total_installment - COALESCE(paid.amount_paid, 0) AS outstanding_installment,
  paid.last_payment_date
FROM loan_schedules ls
JOIN loans l ON l.id = ls.loan_id
LEFT JOIN parties pa ON pa.id = l.party_id
LEFT JOIN (
  SELECT
    schedule_id,
    SUM(amount_paid)       AS amount_paid,
    SUM(principal_paid)    AS principal_paid,
    SUM(interest_paid)     AS interest_paid,
    MAX(payment_date)      AS last_payment_date
  FROM loan_installment_payments
  GROUP BY schedule_id
) paid ON paid.schedule_id = ls.id;

-- =============================================================================
-- 7. v_loan_summary — one row per loan with balance and schedule status
-- =============================================================================
DROP VIEW IF EXISTS v_loan_summary CASCADE;
CREATE OR REPLACE VIEW v_loan_summary AS
SELECT
  l.id                                              AS loan_id,
  l.reference_id,
  l.loan_type,
  l.status,
  pa.id                                             AS party_id,
  COALESCE(pa.name, l.lender_name, 'অজানা')       AS lender_name,
  pa.phone,
  l.principal,
  l.opening_outstanding,
  l.interest_rate,
  l.start_date,
  l.disbursement_date,
  l.total_installments,
  l.installment_amount,
  l.installment_frequency,
  l.first_installment_date,
  l.recurring_due_day,
  l.notes,
  -- Payments via installment_payments
  COALESCE(paid.total_principal_paid, 0)            AS total_principal_paid,
  COALESCE(paid.total_interest_paid,  0)            AS total_interest_paid,
  COALESCE(paid.total_paid,           0)            AS total_paid,
  -- Outstanding principal
  l.opening_outstanding - COALESCE(paid.total_principal_paid, 0) AS outstanding_principal,
  -- Schedule stats
  COALESCE(sched.total_installments,  0)            AS schedule_count,
  COALESCE(sched.paid_count,          0)            AS paid_count,
  COALESCE(sched.overdue_count,       0)            AS overdue_count,
  sched.next_due_date,
  sched.next_due_amount
FROM loans l
LEFT JOIN parties pa ON pa.id = l.party_id
LEFT JOIN (
  SELECT
    ls.loan_id,
    SUM(lip.principal_paid)  AS total_principal_paid,
    SUM(lip.interest_paid)   AS total_interest_paid,
    SUM(lip.amount_paid)     AS total_paid
  FROM loan_installment_payments lip
  JOIN loan_schedules ls ON ls.id = lip.schedule_id
  GROUP BY ls.loan_id
) paid ON paid.loan_id = l.id
LEFT JOIN (
  SELECT
    loan_id,
    COUNT(*)                                              AS total_installments,
    COUNT(*) FILTER (WHERE status = 'paid')               AS paid_count,
    COUNT(*) FILTER (WHERE status = 'overdue')            AS overdue_count,
    MIN(due_date)  FILTER (WHERE status IN ('pending','partial')) AS next_due_date,
    MIN(total_installment - COALESCE(0, 0))
      FILTER (WHERE status IN ('pending','partial'))      AS next_due_amount
  FROM loan_schedules
  GROUP BY loan_id
) sched ON sched.loan_id = l.id;

-- =============================================================================
-- 8. v_finance_dashboard — single-row finance snapshot
-- =============================================================================
DROP VIEW IF EXISTS v_finance_dashboard CASCADE;
CREATE OR REPLACE VIEW v_finance_dashboard AS
SELECT
  -- Investor capital totals
  COALESCE(inv.total_active_capital,       0) AS total_investor_capital,
  COALESCE(inv.total_capital_received,     0) AS total_capital_received,
  COALESCE(inv.total_capital_refunded,     0) AS total_capital_refunded,
  COALESCE(inv.outstanding_return,         0) AS outstanding_investor_return,
  COALESCE(inv.active_investors,           0) AS active_investors,
  -- This week's projected return (sum across active investors)
  COALESCE(inv.projected_weekly_return,    0) AS projected_weekly_return,
  -- Loan totals
  COALESCE(ln.total_loan_outstanding,      0) AS total_loan_outstanding,
  COALESCE(ln.total_interest_paid_ytd,     0) AS total_interest_paid_ytd,
  COALESCE(ln.overdue_installments,        0) AS overdue_installments,
  COALESCE(ln.this_month_obligations,      0) AS this_month_obligations,
  COALESCE(ln.paid_this_month,             0) AS paid_this_month,
  -- Upcoming 7 days installments
  COALESCE(ln.upcoming_7d,                 0) AS upcoming_7d_obligations,
  COALESCE(ln.upcoming_30d,                0) AS upcoming_30d_obligations,
  now()::date                                  AS as_of_date
FROM
  (
    SELECT
      SUM(il.current_capital)                           AS total_active_capital,
      SUM(il.capital_received)                          AS total_capital_received,
      SUM(il.capital_refunded)                          AS total_capital_refunded,
      SUM(il.outstanding_return)                        AS outstanding_return,
      COUNT(*) FILTER (WHERE il.status = 'active')      AS active_investors,
      SUM(ROUND(il.current_capital / 100000.0 * il.default_rate_per_lakh, 2)) AS projected_weekly_return
    FROM v_investor_ledger il
  ) inv,
  (
    SELECT
      SUM(ls.outstanding_principal)                     AS total_loan_outstanding,
      SUM(ls.total_interest_paid)                       AS total_interest_paid_ytd,
      COALESCE(SUM(sch.overdue_count), 0)               AS overdue_installments,
      COALESCE(SUM(CASE
        WHEN due.due_date >= date_trunc('month', now())
          AND due.due_date < date_trunc('month', now()) + interval '1 month'
        THEN due.total_installment ELSE 0 END), 0)      AS this_month_obligations,
      0                                                  AS paid_this_month,
      COALESCE(SUM(CASE
        WHEN due.due_date BETWEEN now()::date AND now()::date + 7
        THEN due.total_installment ELSE 0 END), 0)      AS upcoming_7d,
      COALESCE(SUM(CASE
        WHEN due.due_date BETWEEN now()::date AND now()::date + 30
        THEN due.total_installment ELSE 0 END), 0)      AS upcoming_30d
    FROM v_loan_summary ls
    LEFT JOIN (SELECT overdue_count, loan_id FROM (
      SELECT loan_id, COUNT(*) FILTER (WHERE status='overdue') AS overdue_count
      FROM loan_schedules GROUP BY loan_id
    ) x) sch ON sch.loan_id = ls.loan_id
    LEFT JOIN loan_schedules due ON due.loan_id = ls.loan_id
      AND due.status IN ('pending','partial')
    WHERE ls.status = 'active'
  ) ln;

-- =============================================================================
-- 9. Grants
-- =============================================================================
GRANT SELECT ON v_investor_capital      TO authenticated;
GRANT SELECT ON v_investor_returns      TO authenticated;
GRANT SELECT ON v_investor_ledger       TO authenticated;
GRANT SELECT ON v_investor_summary      TO authenticated;
GRANT SELECT ON v_investor_weekly_bills TO authenticated;
GRANT SELECT ON v_loan_schedule_view    TO authenticated;
GRANT SELECT ON v_loan_summary          TO authenticated;
GRANT SELECT ON v_finance_dashboard     TO authenticated;
