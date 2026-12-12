-- ============================================================
-- 009_loan_asset_views.sql
-- Loan outstanding view + investor ledger summary view
-- ============================================================

-- Drop first to avoid column-rename restrictions
drop view if exists v_investor_ledger cascade;
drop view if exists v_loan_outstanding cascade;

-- ============================================================
-- LOAN OUTSTANDING — per loan record
-- ============================================================
create view v_loan_outstanding as
select
  l.id,
  l.reference_id,
  l.loan_type,
  l.principal,
  l.interest_rate,
  l.start_date,
  l.status,
  l.notes,
  l.party_id,
  p.name as party_name,
  p.phone as party_phone,
  -- total installments paid against this loan
  coalesce((
    select sum(
      coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0)
    )
    from transactions t
    where t.reference = l.reference_id
      and t.entry_type in ('loan_installment', 'other_payment', 'other_receipt')
      and t.is_deleted = false
  ), 0) as installments_paid,
  -- outstanding = principal minus paid
  l.principal - coalesce((
    select sum(
      coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0)
    )
    from transactions t
    where t.reference = l.reference_id
      and t.entry_type in ('loan_installment', 'other_payment', 'other_receipt')
      and t.is_deleted = false
  ), 0) as outstanding
from loans l
left join parties p on p.id = l.party_id;


-- ============================================================
-- INVESTOR LEDGER SUMMARY — per investor party
-- capital = sum of principal from loan records (loan_type=investor)
-- paid    = all payments/returns made to investor via transactions
-- balance = capital - paid  (>0 = still owe the investor)
-- ============================================================
create view v_investor_ledger as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.status,
  -- capital injected (sum of all investor loan records for this party)
  coalesce((
    select sum(principal)
    from loans
    where party_id = p.id and loan_type = 'investor'
  ), 0)         as capital,
  -- interest rate (latest loan record)
  coalesce((
    select interest_rate
    from loans
    where party_id = p.id and loan_type = 'investor'
    order by start_date desc nulls last
    limit 1
  ), 0)         as interest_rate,
  -- total paid back to investor
  coalesce((
    select sum(
      coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0)
    )
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('loan_installment', 'other_payment', 'other_expense')
      and t.is_deleted = false
  ), 0)         as total_paid,
  -- balance = capital - paid  (>0 means we still owe them)
  coalesce((select sum(principal) from loans where party_id = p.id and loan_type = 'investor'), 0)
  - coalesce((
      select sum(
        coalesce(t.amount_input,
          greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
        ) - coalesce(t.discount,0)
      )
      from transactions t
      where t.party_id = p.id
        and t.entry_type in ('loan_installment', 'other_payment', 'other_expense')
        and t.is_deleted = false
    ), 0)       as balance
from parties p
where p.type = 'investor';
