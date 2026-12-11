-- ============================================================
-- 004_functions.sql
-- P&L function, net position, integrity checks
-- Run AFTER 003_views.sql
-- ============================================================

-- ============================================================
-- P&L SUMMARY  fn_pl_summary(start_date, end_date)
-- Returns one row with all P&L lines
-- ============================================================
create or replace function fn_pl_summary(p_start date, p_end date)
returns table (
  -- Income
  gross_sales           numeric,
  sales_discount        numeric,
  sales_returns         numeric,
  other_income          numeric,
  purchase_discount_income numeric,
  net_income            numeric,

  -- Production cost
  material_issue_cost   numeric,
  bw_production_cost    numeric,
  lead_production_cost  numeric,
  bhatti_loss_cost      numeric,
  direct_material_cost  numeric,
  worker_bill_cost      numeric,
  staff_bill_cost       numeric,
  outside_labour_cost   numeric,
  bhatti_bill_cost      numeric,
  total_production_cost numeric,

  -- Operating expenses by group
  opex_repairs          numeric,
  opex_utilities        numeric,
  opex_food             numeric,
  opex_local_transport  numeric,
  opex_truck            numeric,
  opex_wages_expense    numeric,
  opex_office_other     numeric,
  total_opex            numeric,

  -- Finance
  finance_cost          numeric,

  -- Net
  gross_profit          numeric,
  net_profit            numeric,
  total_sales_kg        numeric
)
language sql stable as $$
with
  txns as (
    select * from v_cashbook
    where entry_date between p_start and p_end
  ),
  prod as (
    select * from v_production_daily
    where entry_date between p_start and p_end
  ),
  weekly_att as (
    select aw.worker_id, aw.days_worked, aw.friday_extra_days, aw.bonus,
           aw.week_start, aw.week_end,
           sh.salary, sh.paid_days_per_week
    from attendance_weekly aw
    join salary_history sh on sh.worker_id = aw.worker_id
      and sh.effective_from = (
        select max(effective_from) from salary_history
        where worker_id = aw.worker_id and effective_from <= aw.week_end
      )
    where aw.week_start between p_start and p_end
  ),
  monthly_att as (
    select am.worker_id, am.month, am.absent_days, am.bonus,
           sh.salary
    from attendance_monthly am
    join salary_history sh on sh.worker_id = am.worker_id
      and sh.effective_from = (
        select max(effective_from) from salary_history
        where worker_id = am.worker_id and effective_from <= (am.month + interval '1 month - 1 day')::date
      )
    where am.month between p_start and p_end
  )
select
  -- Income
  coalesce(sum(case when t.entry_type = 'sale' then t.net else 0 end),0) as gross_sales,
  coalesce(sum(case when t.entry_type = 'sales_discount' then t.net else 0 end),0) as sales_discount,
  coalesce(sum(case when t.entry_type = 'sales_return' then t.net else 0 end),0) as sales_returns,
  coalesce(sum(case when t.entry_type in ('other_income','other_receipt') then t.net else 0 end),0) as other_income,
  coalesce(sum(case when t.entry_type = 'purchase_discount' then t.net else 0 end),0) as purchase_discount_income,

  -- net_income
  coalesce(sum(case when t.entry_type = 'sale' then t.net else 0 end),0)
  - coalesce(sum(case when t.entry_type = 'sales_discount' then t.net else 0 end),0)
  - coalesce(sum(case when t.entry_type = 'sales_return' then t.net else 0 end),0)
  + coalesce(sum(case when t.entry_type in ('other_income','other_receipt') then t.net else 0 end),0)
  + coalesce(sum(case when t.entry_type = 'purchase_discount' then t.net else 0 end),0) as net_income,

  -- Production cost: material issues
  coalesce(sum(case when t.entry_type = 'material_issue' then t.net else 0 end),0) as material_issue_cost,

  -- BW & lead used in production (from production_daily)
  coalesce((select sum(bw_cost) from prod),0) as bw_production_cost,
  coalesce((select sum(lead_cost) from prod),0) as lead_production_cost,

  -- Bhatti loss (sent − returned) × avg BW cost
  coalesce((
    select sum((bl.sent_kg - bl.returned_kg) * coalesce(ac.avg_cost,0))
    from bhatti_log bl
    join v_product_avg_cost ac on ac.product_id = bl.product_id
    where bl.send_date between p_start and p_end
  ),0) as bhatti_loss_cost,

  -- Direct material/packaging expenses
  coalesce(sum(case when t.entry_type in ('expense','maintenance_expense')
    and t.material_id is not null then t.net else 0 end),0) as direct_material_cost,

  -- Worker bills (weekly)
  coalesce((
    select sum((wa.days_worked + wa.friday_extra_days) * wa.salary/wa.paid_days_per_week + wa.bonus)
    from weekly_att wa
    join workers w on w.id = wa.worker_id
    join parties p on p.id = w.party_id
    where p.type = 'worker'
  ),0) as worker_bill_cost,

  -- Staff bills (monthly)
  coalesce((
    select sum(ma.salary - ma.salary/30.0 * ma.absent_days + ma.bonus)
    from monthly_att ma
    join workers w on w.id = ma.worker_id
    join parties p on p.id = w.party_id
    where p.type = 'worker' and w.pay_type = 'monthly'
  ),0) as staff_bill_cost,

  -- Outside labour bills
  coalesce((
    select sum(case when lump_sum > 0 then lump_sum else days * rate end)
    from outside_labour_bills
    where entry_date between p_start and p_end
  ),0) as outside_labour_cost,

  -- Bhatti job bills
  coalesce((
    select sum(bl.sent_kg * coalesce(bl.rate_per_kg,0))
    from bhatti_log bl
    where bl.send_date between p_start and p_end
  ),0) as bhatti_bill_cost,

  -- total_production_cost placeholder (sum below)
  0::numeric as total_production_cost,

  -- Opex by group
  coalesce(sum(case when t.pl_group = 'repairs_spares'   then t.net else 0 end),0) as opex_repairs,
  coalesce(sum(case when t.pl_group = 'utilities_rent'   then t.net else 0 end),0) as opex_utilities,
  coalesce(sum(case when t.pl_group = 'food'             then t.net else 0 end),0) as opex_food,
  coalesce(sum(case when t.pl_group = 'local_transport'  then t.net else 0 end),0) as opex_local_transport,
  coalesce(sum(case when t.pl_group = 'truck'            then t.net else 0 end),0)
  + coalesce((select sum(tr.trip_count * tr.fare_per_trip) from trips tr where tr.entry_date between p_start and p_end),0) as opex_truck,
  coalesce(sum(case when t.pl_group = 'wages_expense'    then t.net else 0 end),0) as opex_wages_expense,
  coalesce(sum(case when t.pl_group = 'office_other'     then t.net else 0 end),0) as opex_office_other,
  0::numeric as total_opex,

  -- Finance
  coalesce(sum(case when t.pl_group = 'finance'          then t.net else 0 end),0) as finance_cost,

  -- gross_profit / net_profit / kg sold
  0::numeric as gross_profit,
  0::numeric as net_profit,
  coalesce(sum(case when t.entry_type = 'sale' then t.qty_out_kg else 0 end),0) as total_sales_kg

from txns t;
$$;

-- ============================================================
-- NET POSITION
-- ============================================================
create or replace function fn_net_position()
returns numeric language sql stable as $$
  select
    -- Assets: cash + bank + receivables (customers + workers owed + supplier advances)
    coalesce((select sum(balance) from v_cash_position),0)
    + coalesce((
        select sum(debit - credit)
        from v_customer_ledger
      ),0)
    -- Liabilities: supplier payables
    - coalesce((
        select sum(debit - credit)
        from v_supplier_ledger
      ),0)
    -- Wire stock
    + coalesce((select sum(stock_value) from v_product_stock),0)
    -- Raw material stock
    + coalesce((select sum(stock_value) from v_material_stock),0);
$$;

-- ============================================================
-- INTEGRITY CHECKS
-- ============================================================
create or replace view v_integrity_checks as

-- 1. Purchases without rate (confirmed, not pending)
select
  'purchase_no_rate' as check_type,
  txn_no, entry_date::text as detail, party_id::text as ref
from transactions
where entry_type = 'purchase'
  and rate is null and rate_status = 'confirmed'
  and is_deleted = false

union all

-- 2. Sales without rate (confirmed)
select 'sale_no_rate', txn_no, entry_date::text, party_id::text
from transactions
where entry_type = 'sale'
  and rate is null and rate_status = 'confirmed'
  and qty_out_kg > 0
  and is_deleted = false

union all

-- 3. Negative product stock
select 'negative_product_stock', code, factory_stock::text, id::text
from v_product_stock
where factory_stock < 0

union all

-- 4. Negative material stock
select 'negative_material_stock', name, stock_qty::text, id::text
from v_material_stock
where is_negative = true

union all

-- 5. Transactions with no entry_type
select 'missing_entry_type', txn_no, entry_date::text, id::text
from transactions
where entry_type is null or entry_type = ''

union all

-- 6. Production with output > source stock (simple warning)
select 'production_exceeds_source', product_code, bw_used_kg::text, source_product_id::text
from v_production_derived pd
where pd.bw_used_kg > coalesce((
  select factory_stock from v_product_stock where id = pd.source_product_id
), 0);
