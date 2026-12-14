-- ============================================================
-- 014_fix_calculations.sql
-- Fixes applied:
--   1. Monthly absent deduction: standardize to salary / (work_days_per_week × 52/12)
--      Previously v_monthly_payroll used salary/work_days_per_week (÷6 not ÷26),
--      v_worker_ledger same, fn_pl_summary staff used salary/30 — all inconsistent.
--   2. fn_pl_summary weekly salary_history join: correlated subquery → lateral
--      (prevents double-count when two rows share the same effective_from date)
--   3. fn_pl_summary bhatti costs: send_date → return_date + status guard
--      (open lots are not yet a confirmed cost; loss only on closed lots)
--   4. fn_net_position: subtract outstanding loans from net position
-- ============================================================

-- ── 1. Monthly payroll view ───────────────────────────────────
drop view if exists v_monthly_payroll cascade;

create view v_monthly_payroll as
select
  am.worker_id,
  p.name                                                                        as worker_name,
  am.month,
  sh.salary,
  -- daily rate = salary ÷ (work_days_per_week × 52/12)
  -- 6 days/week → 26 working days/month; 5 days/week → 21.67 days/month
  am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0))        as absent_deduct,
  am.bonus,
  sh.salary
    - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0))
    + am.bonus                                                                  as bill,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and date_trunc('month', t.entry_date) = am.month
      and t.is_deleted = false
  ), 0)                                                                         as cash_paid,
  ( sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus )
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t
      where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation','worker_advance')
        and date_trunc('month', t.entry_date) = am.month
        and t.is_deleted = false
    ), 0)                                                                       as balance
from attendance_monthly am
join workers  w on w.id = am.worker_id
join parties  p on p.id = w.party_id
join lateral (
  select salary, work_days_per_week
  from salary_history sh2
  where sh2.worker_id = am.worker_id
    and sh2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
  order by sh2.effective_from desc
  limit 1
) sh on true;


-- ── 2. Worker ledger view ─────────────────────────────────────
drop view if exists v_worker_ledger cascade;

create view v_worker_ledger as
select
  w.id          as worker_id,
  p.id          as party_id,
  p.name        as worker_name,
  w.pay_type,
  w.status      as worker_status,
  -- total bill = weekly + monthly attendance
  coalesce((
    select sum(
      (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week)
      + aw.bonus
    )
    from attendance_weekly aw
    join lateral (
      select salary, paid_days_per_week
      from salary_history sh2
      where sh2.worker_id = aw.worker_id and sh2.effective_from <= aw.week_end
      order by sh2.effective_from desc limit 1
    ) sh on true
    where aw.worker_id = w.id
  ), 0)
  +
  coalesce((
    select sum(
      sh_m.salary
      - am.absent_days * (sh_m.salary / (sh_m.work_days_per_week * 52.0 / 12.0))
      + am.bonus
    )
    from attendance_monthly am
    join lateral (
      select salary, work_days_per_week
      from salary_history sh2
      where sh2.worker_id = am.worker_id
        and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
      order by sh2.effective_from desc limit 1
    ) sh_m on true
    where am.worker_id = w.id
  ), 0)                             as total_bill,
  -- total paid (wages, bonus, donation)
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and t.is_deleted = false
  ), 0)                             as total_paid,
  -- total advance
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type = 'worker_advance'
      and t.is_deleted = false
  ), 0)                             as total_advance,
  -- balance > 0 = we owe worker; < 0 = worker credit (overpaid)
  (
    coalesce((
      select sum((aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus)
      from attendance_weekly aw
      join lateral (select salary, paid_days_per_week from salary_history sh2
        where sh2.worker_id = aw.worker_id and sh2.effective_from <= aw.week_end
        order by sh2.effective_from desc limit 1) sh on true
      where aw.worker_id = w.id
    ), 0)
    +
    coalesce((
      select sum(sh_m.salary - am.absent_days * (sh_m.salary / (sh_m.work_days_per_week * 52.0 / 12.0)) + am.bonus)
      from attendance_monthly am
      join lateral (select salary, work_days_per_week from salary_history sh2
        where sh2.worker_id = am.worker_id
          and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
        order by sh2.effective_from desc limit 1) sh_m on true
      where am.worker_id = w.id
    ), 0)
  )
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
        and t.is_deleted = false
    ), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0), coalesce(t.qty_out_kg,0), 0) * coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type = 'worker_advance' and t.is_deleted = false
    ), 0)                           as balance
from workers w
join parties p on p.id = w.party_id;


-- ── 3. P&L summary function ───────────────────────────────────
drop function if exists fn_pl_summary(date, date) cascade;

create or replace function fn_pl_summary(p_start date, p_end date)
returns table (
  gross_sales              numeric,
  sales_discount           numeric,
  sales_returns            numeric,
  other_income             numeric,
  purchase_discount_income numeric,
  net_income               numeric,
  material_issue_cost      numeric,
  bw_production_cost       numeric,
  lead_production_cost     numeric,
  bhatti_loss_cost         numeric,
  direct_material_cost     numeric,
  worker_bill_cost         numeric,
  staff_bill_cost          numeric,
  outside_labour_cost      numeric,
  bhatti_bill_cost         numeric,
  total_production_cost    numeric,
  opex_repairs             numeric,
  opex_utilities           numeric,
  opex_food                numeric,
  opex_local_transport     numeric,
  opex_truck               numeric,
  opex_wages_expense       numeric,
  opex_office_other        numeric,
  total_opex               numeric,
  finance_cost             numeric,
  gross_profit             numeric,
  net_profit               numeric,
  total_sales_kg           numeric
)
language plpgsql stable as $$
declare
  v_gross_sales              numeric := 0;
  v_sales_discount           numeric := 0;
  v_sales_returns            numeric := 0;
  v_other_income             numeric := 0;
  v_purchase_discount_income numeric := 0;
  v_material_issue_cost      numeric := 0;
  v_bw_production_cost       numeric := 0;
  v_lead_production_cost     numeric := 0;
  v_bhatti_loss_cost         numeric := 0;
  v_direct_material_cost     numeric := 0;
  v_worker_bill_cost         numeric := 0;
  v_staff_bill_cost          numeric := 0;
  v_outside_labour_cost      numeric := 0;
  v_bhatti_bill_cost         numeric := 0;
  v_opex_repairs             numeric := 0;
  v_opex_utilities           numeric := 0;
  v_opex_food                numeric := 0;
  v_opex_local_transport     numeric := 0;
  v_opex_truck               numeric := 0;
  v_opex_wages_expense       numeric := 0;
  v_opex_office_other        numeric := 0;
  v_finance_cost             numeric := 0;
  v_total_sales_kg           numeric := 0;
begin
  -- Income, opex, and other cashbook-sourced figures
  select
    coalesce(sum(case when c.entry_type = 'sale'
      then coalesce(c.amount_input, greatest(c.qty_in_kg,c.qty_out_kg)*coalesce(c.rate,0)) - c.discount
      else 0 end), 0),
    coalesce(sum(case when c.entry_type = 'sales_discount'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type = 'sales_return'
      then coalesce(c.amount_input, c.qty_in_kg*coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type in ('other_income','other_receipt')
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type = 'purchase_discount'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type = 'material_issue'
      then coalesce(c.amount_input, c.qty_out_kg*coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type in ('expense','maintenance_expense')
      and c.material_id is not null
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type = 'sale' then c.qty_out_kg else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'repairs_spares'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'utilities_rent'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'food'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'local_transport'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'truck'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'wages_expense'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'office_other'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.pl_group = 'finance'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0)
  into
    v_gross_sales, v_sales_discount, v_sales_returns,
    v_other_income, v_purchase_discount_income,
    v_material_issue_cost, v_direct_material_cost, v_total_sales_kg,
    v_opex_repairs, v_opex_utilities, v_opex_food,
    v_opex_local_transport, v_opex_truck,
    v_opex_wages_expense, v_opex_office_other, v_finance_cost
  from transactions c
  where c.entry_date between p_start and p_end
    and c.is_deleted = false;

  -- BW & lead/zinc production costs
  select
    coalesce(sum(pd.bw_cost),   0),
    coalesce(sum(pd.lead_cost), 0)
  into v_bw_production_cost, v_lead_production_cost
  from v_production_daily pd
  where pd.entry_date between p_start and p_end;

  -- Bhatti LOSS: only closed lots; use return_date for period attribution
  -- (open/partial lots are not a confirmed loss yet)
  select coalesce(sum((bl.sent_kg - bl.returned_kg) * coalesce(ac.avg_cost,0)), 0)
  into v_bhatti_loss_cost
  from bhatti_log bl
  join v_product_avg_cost ac on ac.product_id = bl.product_id
  where bl.status = 'closed'
    and bl.return_date between p_start and p_end;

  -- Worker weekly bills: use lateral join to avoid duplicate salary rows
  select coalesce(sum(
    (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus
  ), 0)
  into v_worker_bill_cost
  from attendance_weekly aw
  join lateral (
    select salary, paid_days_per_week
    from salary_history sh2
    where sh2.worker_id = aw.worker_id and sh2.effective_from <= aw.week_end
    order by sh2.effective_from desc limit 1
  ) sh on true
  where aw.week_start between p_start and p_end;

  -- Staff monthly bills: salary / (work_days_per_week × 52/12) per absent day
  -- Consistent with v_monthly_payroll and AttendanceForm.tsx preview
  select coalesce(sum(
    sh.salary
    - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0))
    + am.bonus
  ), 0)
  into v_staff_bill_cost
  from attendance_monthly am
  join lateral (
    select salary, work_days_per_week
    from salary_history sh2
    where sh2.worker_id = am.worker_id
      and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
    order by sh2.effective_from desc limit 1
  ) sh on true
  where am.month between p_start and p_end;

  -- Outside labour bills
  select coalesce(sum(case when lump_sum > 0 then lump_sum else days * rate end), 0)
  into v_outside_labour_cost
  from outside_labour_bills
  where entry_date between p_start and p_end;

  -- Bhatti BILL: non-open lots (partial/closed); use return_date
  select coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg,0)), 0)
  into v_bhatti_bill_cost
  from bhatti_log bl
  where bl.status <> 'open'
    and bl.return_date between p_start and p_end;

  -- Truck from trips register (adds to opex_truck)
  select v_opex_truck + coalesce(sum(tr.trip_count * tr.fare_per_trip), 0)
  into v_opex_truck
  from trips tr
  where tr.entry_date between p_start and p_end;

  return query select
    v_gross_sales,
    v_sales_discount,
    v_sales_returns,
    v_other_income,
    v_purchase_discount_income,
    -- net_income
    v_gross_sales - v_sales_discount - v_sales_returns
      + v_other_income + v_purchase_discount_income,
    v_material_issue_cost,
    v_bw_production_cost,
    v_lead_production_cost,
    v_bhatti_loss_cost,
    v_direct_material_cost,
    v_worker_bill_cost,
    v_staff_bill_cost,
    v_outside_labour_cost,
    v_bhatti_bill_cost,
    -- total_production_cost
    v_material_issue_cost + v_bw_production_cost + v_lead_production_cost
      + v_bhatti_loss_cost + v_direct_material_cost + v_worker_bill_cost
      + v_staff_bill_cost + v_outside_labour_cost + v_bhatti_bill_cost,
    v_opex_repairs,
    v_opex_utilities,
    v_opex_food,
    v_opex_local_transport,
    v_opex_truck,
    v_opex_wages_expense,
    v_opex_office_other,
    -- total_opex
    v_opex_repairs + v_opex_utilities + v_opex_food + v_opex_local_transport
      + v_opex_truck + v_opex_wages_expense + v_opex_office_other,
    v_finance_cost,
    -- gross_profit = net_income - total_production_cost
    (v_gross_sales - v_sales_discount - v_sales_returns + v_other_income + v_purchase_discount_income)
    - (v_material_issue_cost + v_bw_production_cost + v_lead_production_cost
       + v_bhatti_loss_cost + v_direct_material_cost + v_worker_bill_cost
       + v_staff_bill_cost + v_outside_labour_cost + v_bhatti_bill_cost),
    -- net_profit = gross_profit - opex - finance
    (v_gross_sales - v_sales_discount - v_sales_returns + v_other_income + v_purchase_discount_income)
    - (v_material_issue_cost + v_bw_production_cost + v_lead_production_cost
       + v_bhatti_loss_cost + v_direct_material_cost + v_worker_bill_cost
       + v_staff_bill_cost + v_outside_labour_cost + v_bhatti_bill_cost)
    - (v_opex_repairs + v_opex_utilities + v_opex_food + v_opex_local_transport
       + v_opex_truck + v_opex_wages_expense + v_opex_office_other)
    - v_finance_cost,
    v_total_sales_kg;
end;
$$;


-- ── 4. Net position — subtract outstanding loans ──────────────
create or replace function fn_net_position()
returns numeric language sql stable as $$
  select
    -- cash
    coalesce((select sum(balance) from v_cash_position), 0)
    -- receivables (customers owe us)
    + coalesce((select sum(debit - credit) from v_customer_ledger), 0)
    -- minus payables (we owe suppliers)
    - coalesce((select sum(debit - credit) from v_supplier_ledger), 0)
    -- stock value
    + coalesce((select sum(stock_value) from v_product_stock), 0)
    + coalesce((select sum(stock_value) from v_material_stock), 0)
    -- minus outstanding loan balances (money the company still owes)
    - coalesce((
        select sum(outstanding)
        from v_loan_outstanding
        where status = 'active'
      ), 0);
$$;
