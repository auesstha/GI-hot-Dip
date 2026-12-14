-- ============================================================
-- 004_functions.sql
-- P&L function, net position, integrity checks
-- Run AFTER 003_views.sql
-- ============================================================

-- ============================================================
-- P&L SUMMARY  fn_pl_summary(start_date, end_date)
-- ============================================================
drop function if exists fn_pl_summary(date, date);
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
  -- helper: net amount for a transaction
  -- net = coalesce(amount_input, greatest(qty_in,qty_out)*rate) - discount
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
  -- Aggregate from v_cashbook (which already computes net)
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
    -- Opex by pl_group (join expense_items to get pl_group)
    coalesce(sum(case when ei.pl_group = 'repairs_spares'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'utilities_rent'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'food'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'local_transport'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'truck'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'wages_expense'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'office_other'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when ei.pl_group = 'finance'
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0)
  into
    v_gross_sales, v_sales_discount, v_sales_returns,
    v_other_income, v_purchase_discount_income,
    v_material_issue_cost, v_direct_material_cost, v_total_sales_kg,
    v_opex_repairs, v_opex_utilities, v_opex_food,
    v_opex_local_transport, v_opex_truck,
    v_opex_wages_expense, v_opex_office_other, v_finance_cost
  from transactions c
  left join expense_items ei on ei.id = c.expense_item_id
  where c.entry_date between p_start and p_end
    and c.is_deleted = false;

  -- BW & lead production costs from v_production_daily
  select
    coalesce(sum(pd.bw_cost),   0),
    coalesce(sum(pd.lead_cost), 0)
  into v_bw_production_cost, v_lead_production_cost
  from v_production_daily pd
  where pd.entry_date between p_start and p_end;

  -- Bhatti loss cost
  select coalesce(sum((bl.sent_kg - bl.returned_kg) * coalesce(ac.avg_cost,0)), 0)
  into v_bhatti_loss_cost
  from bhatti_log bl
  join v_product_avg_cost ac on ac.product_id = bl.product_id
  where bl.send_date between p_start and p_end;

  -- Worker weekly bills
  select coalesce(sum(
    (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus
  ), 0)
  into v_worker_bill_cost
  from attendance_weekly aw
  join salary_history sh on sh.worker_id = aw.worker_id
    and sh.effective_from = (
      select max(effective_from) from salary_history
      where worker_id = aw.worker_id and effective_from <= aw.week_end
    )
  where aw.week_start between p_start and p_end;

  -- Staff monthly bills
  select coalesce(sum(sh.salary - sh.salary/30.0 * am.absent_days + am.bonus), 0)
  into v_staff_bill_cost
  from attendance_monthly am
  join salary_history sh on sh.worker_id = am.worker_id
    and sh.effective_from = (
      select max(effective_from) from salary_history
      where worker_id = am.worker_id
        and effective_from <= (am.month + interval '1 month - 1 day')::date
    )
  where am.month between p_start and p_end;

  -- Outside labour bills
  select coalesce(sum(case when lump_sum > 0 then lump_sum else days * rate end), 0)
  into v_outside_labour_cost
  from outside_labour_bills
  where entry_date between p_start and p_end;

  -- Bhatti job bills
  select coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg,0)), 0)
  into v_bhatti_bill_cost
  from bhatti_log bl
  where bl.send_date between p_start and p_end;

  -- Truck from trips register (add to opex_truck)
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
    -- net_profit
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

-- ============================================================
-- NET POSITION
-- ============================================================
create or replace function fn_net_position()
returns numeric language sql stable as $$
  select
    coalesce((select sum(balance) from v_cash_position), 0)
    + coalesce((select sum(debit - credit) from v_customer_ledger), 0)
    - coalesce((select sum(debit - credit) from v_supplier_ledger), 0)
    + coalesce((select sum(stock_value) from v_product_stock), 0)
    + coalesce((select sum(stock_value) from v_material_stock), 0);
$$;

-- ============================================================
-- INTEGRITY CHECKS
-- ============================================================
create or replace view v_integrity_checks as

select 'purchase_no_rate' as check_type,
  txn_no, entry_date::text as detail, party_id::text as ref
from transactions
where entry_type = 'purchase'
  and rate is null and rate_status = 'confirmed'
  and is_deleted = false

union all

select 'sale_no_rate', txn_no, entry_date::text, party_id::text
from transactions
where entry_type = 'sale'
  and rate is null and rate_status = 'confirmed'
  and qty_out_kg > 0 and is_deleted = false

union all

select 'negative_product_stock', code, factory_stock::text, id::text
from v_product_stock
where factory_stock < 0

union all

select 'negative_material_stock', name, stock_qty::text, id::text
from v_material_stock
where is_negative = true

union all

select 'missing_entry_type', txn_no, entry_date::text, id::text
from transactions
where (entry_type is null or entry_type = '') and is_deleted = false;
