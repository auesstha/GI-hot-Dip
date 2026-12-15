-- ============================================================
-- REBUILD_VIEWS.sql
-- Drop all views/functions first, then recreate in correct order.
-- Safe on existing data — does NOT touch tables or rows.
-- ============================================================

-- Drop views that cannot be replaced due to column renames
drop view if exists v_integrity_checks        cascade;
drop view if exists v_dashboard               cascade;
drop view if exists v_pl_monthly              cascade;
drop view if exists v_pending_rates           cascade;
drop view if exists v_bhatti_open             cascade;
drop view if exists v_product_avg_cost        cascade;
drop view if exists v_material_stock          cascade;
drop view if exists v_product_stock           cascade;
drop view if exists v_cashbook                cascade;
drop view if exists v_cash_position           cascade;
drop view if exists v_weekly_payroll          cascade;
drop view if exists v_monthly_payroll         cascade;
drop view if exists v_outside_labour_weekly   cascade;
drop view if exists v_trip_weekly             cascade;
drop view if exists v_production_daily        cascade;
drop view if exists v_production_monthly      cascade;
drop view if exists v_bhatti_statement        cascade;
drop view if exists v_supplier_ledger         cascade;
drop view if exists v_customer_ledger         cascade;
drop view if exists v_worker_ledger           cascade;
drop view if exists v_outside_labour_ledger   cascade;
drop view if exists v_driver_ledger           cascade;
drop view if exists v_bhatti_owner_ledger     cascade;
drop view if exists v_loan_ledger             cascade;
drop view if exists v_investor_ledger         cascade;
drop view if exists v_supplier_summary        cascade;
drop view if exists v_customer_summary        cascade;
drop view if exists v_market_orders           cascade;
drop view if exists v_market_order_items_detail cascade;
drop view if exists v_market_stock_live       cascade;
drop view if exists v_market_reserved         cascade;

-- Drop functions that will be recreated
drop function if exists fn_pl_summary(date, date) cascade;
drop function if exists fn_net_position()          cascade;

-- ============================================================
-- 003_views.sql
-- All computed views — NO balances stored in tables
-- Run AFTER 002_rls.sql
-- ============================================================

-- ============================================================
-- COMPUTED COLUMNS HELPER
-- gross = amount_input if set, else qty × rate
-- net   = gross − discount
-- ============================================================

-- ============================================================
-- CASHBOOK VIEW
-- ============================================================
create or replace view v_cashbook as
select
  t.*,
  -- gross
  coalesce(
    t.amount_input,
    case when t.rate is not null
      then greatest(t.qty_in_kg, t.qty_out_kg) * t.rate
      else 0
    end
  ) as gross,
  -- net
  coalesce(
    t.amount_input,
    case when t.rate is not null
      then greatest(t.qty_in_kg, t.qty_out_kg) * t.rate
      else 0
    end
  ) - t.discount as net,
  -- cash_in (receipt types with payment_account)
  case when t.entry_type in (
    'sale','customer_collection','customer_advance','other_receipt',
    'other_income','opening_balance','loan_received'
  ) and t.payment_account_id is not null
  then coalesce(t.amount_input,
    case when t.rate is not null then greatest(t.qty_in_kg,t.qty_out_kg)*t.rate else 0 end
  ) - t.discount
  else 0 end as cash_in,
  -- cash_out (payment types with payment_account)
  case when t.entry_type in (
    'purchase','purchase_payment','supplier_advance','wage_payment',
    'worker_advance','worker_bonus','worker_donation','outside_labour_advance',
    'outside_labour_payment','expense','maintenance_expense','other_expense',
    'loan_installment','other_payment','job_work_payment','sales_return'
  ) and t.payment_account_id is not null
  then coalesce(t.amount_input,
    case when t.rate is not null then greatest(t.qty_in_kg,t.qty_out_kg)*t.rate else 0 end
  ) - t.discount
  else 0 end as cash_out,
  pa.name  as payment_account_name,
  cc.name  as cost_center_name,
  p.name   as party_name,
  pr.code  as product_code,
  pr.name  as product_name,
  m.name   as material_name,
  ei.name  as expense_item_name,
  ei.pl_group
from transactions t
left join payment_accounts pa on pa.id = t.payment_account_id
left join cost_centers     cc on cc.id = t.cost_center_id
left join parties          p  on p.id  = t.party_id
left join products         pr on pr.id = t.product_id
left join materials        m  on m.id  = t.material_id
left join expense_items    ei on ei.id = t.expense_item_id
where t.is_deleted = false;

-- ============================================================
-- CASH POSITION (balance per payment account)
-- ============================================================
create or replace view v_cash_position as
select
  pa.id,
  pa.name,
  pa.type,
  sum(c.cash_in) - sum(c.cash_out) as balance
from payment_accounts pa
left join v_cashbook c on c.payment_account_id = pa.id
where pa.status = 'active'
group by pa.id, pa.name, pa.type;

-- ============================================================
-- WEIGHTED AVERAGE COST per product (from purchases only)
-- ============================================================
create or replace view v_product_avg_cost as
select
  product_id,
  case when sum(qty_in_kg) > 0
    then sum(qty_in_kg * rate) / sum(qty_in_kg)
    else 0
  end as avg_cost
from transactions
where entry_type = 'purchase'
  and product_id is not null
  and rate is not null
  and is_deleted = false
group by product_id;

-- ============================================================
-- WEIGHTED AVERAGE COST per material
-- ============================================================
create or replace view v_material_avg_cost as
select
  material_id,
  case when sum(qty_in_kg) > 0
    then sum(qty_in_kg * rate) / sum(qty_in_kg)
    else 0
  end as avg_cost
from transactions
where entry_type = 'purchase'
  and material_id is not null
  and rate is not null
  and is_deleted = false
group by material_id;

-- ============================================================
-- PRODUCTION — derived quantities per row
-- ============================================================
create or replace view v_production_derived as
select
  pl.*,
  pr.coating_kg_per_1000,
  pr.type as product_type,
  pr.code as product_code,
  pr.name as product_name,
  sp.code as source_code,
  sp.name as source_name,
  -- black_wire_used
  case
    when pl.lead_kg > 0
      then pl.output_kg - pl.lead_kg          -- Jhar: output − lead
    else
      pl.output_kg * (1 - pr.coating_kg_per_1000 / 1000.0)  -- GI
  end as bw_used_kg
from production_log pl
join products pr on pr.id = pl.product_id
left join products sp on sp.id = pl.source_product_id;

-- ============================================================
-- PRODUCT STOCK
-- ============================================================
create or replace view v_product_stock as
with
  opening as (
    select id as product_id, opening_qty as qty from products
  ),
  txn_in as (
    -- purchases + sales_return
    select product_id, sum(qty_in_kg) as qty
    from transactions
    where entry_type in ('purchase','sales_return')
      and product_id is not null and is_deleted = false
    group by product_id
  ),
  txn_out as (
    -- sales + job_work_issue + material_issue (product)
    select product_id, sum(qty_out_kg) as qty
    from transactions
    where entry_type in ('sale','job_work_issue','material_issue')
      and product_id is not null and is_deleted = false
    group by product_id
  ),
  prod_out as (
    -- black wire consumed in production
    select source_product_id as product_id, sum(bw_used_kg) as qty
    from v_production_derived
    group by source_product_id
  ),
  prod_in as (
    -- finished product added from production
    select product_id, sum(output_kg) as qty
    from production_log
    group by product_id
  ),
  bhatti_sent as (
    select product_id, sum(sent_kg) as qty
    from bhatti_log group by product_id
  ),
  bhatti_returned as (
    select product_id, sum(returned_kg) as qty
    from bhatti_log group by product_id
  ),
  bhatti_open as (
    select product_id, sum(sent_kg - returned_kg) as qty
    from bhatti_log where status <> 'closed' group by product_id
  )
select
  p.id,
  p.code,
  p.name,
  p.type,
  p.size,
  p.status,
  coalesce(o.qty,0)
    + coalesce(ti.qty,0)
    + coalesce(pi2.qty,0)
    + coalesce(br.qty,0)
    - coalesce(to2.qty,0)
    - coalesce(po.qty,0)
    - coalesce(bs.qty,0) as factory_stock,
  coalesce(bo.qty,0)    as at_bhatti,
  coalesce(o.qty,0)
    + coalesce(ti.qty,0)
    + coalesce(pi2.qty,0)
    - coalesce(to2.qty,0)
    - coalesce(po.qty,0) as total_stock,
  coalesce(ac.avg_cost, p.opening_rate) as avg_cost,
  (coalesce(o.qty,0)
    + coalesce(ti.qty,0)
    + coalesce(pi2.qty,0)
    - coalesce(to2.qty,0)
    - coalesce(po.qty,0)) * coalesce(ac.avg_cost, p.opening_rate) as stock_value
from products p
left join opening          o   on o.product_id  = p.id
left join txn_in           ti  on ti.product_id  = p.id
left join txn_out          to2 on to2.product_id = p.id
left join prod_out         po  on po.product_id  = p.id
left join prod_in          pi2 on pi2.product_id = p.id
left join bhatti_sent      bs  on bs.product_id  = p.id
left join bhatti_returned  br  on br.product_id  = p.id
left join bhatti_open      bo  on bo.product_id  = p.id
left join v_product_avg_cost ac on ac.product_id = p.id;

-- ============================================================
-- MATERIAL STOCK
-- ============================================================
create or replace view v_material_stock as
with
  txn_in as (
    select material_id, sum(qty_in_kg) as qty
    from transactions
    where entry_type = 'purchase' and material_id is not null and is_deleted = false
    group by material_id
  ),
  txn_out as (
    select material_id, sum(qty_out_kg) as qty
    from transactions
    where entry_type = 'material_issue' and material_id is not null and is_deleted = false
    group by material_id
  ),
  lead_used as (
    -- lead consumed in Jhar production
    select
      m.id as material_id,
      sum(pl.lead_kg) as qty
    from production_log pl
    join materials m on lower(m.name) like '%lead%' or lower(m.name) like '%shisha%'
    where pl.lead_kg > 0
    group by m.id
  )
select
  m.id,
  m.name,
  m.unit,
  m.category,
  m.status,
  m.opening_qty
    + coalesce(ti.qty,0)
    - coalesce(to2.qty,0)
    - coalesce(lu.qty,0) as stock_qty,
  coalesce(ac.avg_cost, m.opening_rate) as avg_cost,
  (m.opening_qty
    + coalesce(ti.qty,0)
    - coalesce(to2.qty,0)
    - coalesce(lu.qty,0)) * coalesce(ac.avg_cost, m.opening_rate) as stock_value,
  (m.opening_qty
    + coalesce(ti.qty,0)
    - coalesce(to2.qty,0)
    - coalesce(lu.qty,0)) < 0 as is_negative
from materials m
left join txn_in            ti  on ti.material_id  = m.id
left join txn_out           to2 on to2.material_id = m.id
left join lead_used         lu  on lu.material_id  = m.id
left join v_material_avg_cost ac on ac.material_id = m.id;

-- ============================================================
-- PENDING RATES
-- ============================================================
create or replace view v_pending_rates as
select
  t.id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  p.name  as party_name,
  p.type  as party_type,
  pr.code as product_code,
  pr.name as product_name,
  t.qty_in_kg,
  t.qty_out_kg,
  (fn_today_dhaka() - t.entry_date) as days_pending
from transactions t
left join parties  p  on p.id  = t.party_id
left join products pr on pr.id = t.product_id
where t.rate_status = 'pending'
  and t.is_deleted = false
order by t.entry_date;

-- ============================================================
-- SUPPLIER LEDGER
-- ============================================================
create or replace view v_supplier_ledger as
select
  p.id   as party_id,
  p.name as party_name,
  t.id   as txn_id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  t.description,
  t.rate_status,
  -- debit = we owe more (purchase)
  case when t.entry_type = 'purchase'
    then coalesce(t.amount_input, t.qty_in_kg * coalesce(t.rate,0)) - t.discount
    else 0
  end as debit,
  -- credit = we paid / discount
  case when t.entry_type in (
    'purchase_payment','supplier_advance','purchase_discount'
  ) then coalesce(t.amount_input, coalesce(t.rate,0)) - t.discount
    else 0
  end as credit
from parties p
join transactions t on t.party_id = p.id and t.is_deleted = false
where p.type = 'supplier'
  and t.entry_type in ('purchase','purchase_payment','supplier_advance','purchase_discount');

-- ============================================================
-- CUSTOMER LEDGER
-- ============================================================
create or replace view v_customer_ledger as
select
  p.id   as party_id,
  p.name as party_name,
  p.credit_limit,
  t.id   as txn_id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  t.description,
  t.rate_status,
  case when t.entry_type in ('sale','customer_advance')
    then coalesce(t.amount_input, t.qty_out_kg * coalesce(t.rate,0)) - t.discount
    else 0
  end as debit,
  case when t.entry_type in (
    'customer_collection','sales_discount','sales_return'
  ) then coalesce(t.amount_input, coalesce(t.rate,0)) - t.discount
    else 0
  end as credit
from parties p
join transactions t on t.party_id = p.id and t.is_deleted = false
where p.type = 'customer'
  and t.entry_type in (
    'sale','customer_collection','customer_advance','sales_discount','sales_return'
  );

-- ============================================================
-- WORKER LEDGER
-- ============================================================
create or replace view v_worker_ledger as
select
  w.id          as worker_id,
  p.name        as worker_name,
  w.pay_type,
  -- weekly bill from attendance
  coalesce((
    select sum(
      (aw.days_worked + aw.friday_extra_days)
        * (sh.salary / sh.paid_days_per_week)
        + aw.bonus
    )
    from attendance_weekly aw
    join salary_history sh on sh.worker_id = aw.worker_id
      and sh.effective_from = (
        select max(effective_from) from salary_history
        where worker_id = aw.worker_id and effective_from <= aw.week_end
      )
    where aw.worker_id = w.id
  ), 0) as total_bill,
  coalesce((
    select sum(
      coalesce(t.amount_input, t.rate * coalesce(t.qty_in_kg, t.qty_out_kg, 1))
      - t.discount
    )
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and t.is_deleted = false
  ), 0) as total_paid,
  coalesce((
    select sum(
      coalesce(t.amount_input, t.rate * coalesce(t.qty_in_kg, t.qty_out_kg, 1))
      - t.discount
    )
    from transactions t
    where t.party_id = p.id
      and t.entry_type = 'worker_advance'
      and t.is_deleted = false
  ), 0) as total_advance
from workers w
join parties p on p.id = w.party_id;

-- ============================================================
-- OUTSIDE BHATTI STATEMENT
-- ============================================================
create or replace view v_bhatti_statement as
select
  bl.id,
  bl.send_date,
  bl.return_date,
  bl.status,
  p.id   as owner_id,
  p.name as owner_name,
  pr.code as product_code,
  bl.sent_kg,
  bl.returned_kg,
  bl.sent_kg - bl.returned_kg as at_bhatti_kg,
  bl.rate_per_kg,
  bl.sent_kg * coalesce(bl.rate_per_kg,0) as bill,
  coalesce((
    select sum(
      coalesce(t.amount_input, coalesce(t.rate,0)) - t.discount
    )
    from transactions t
    where t.party_id = bl.bhatti_owner_id
      and t.entry_type in ('outside_labour_payment','outside_labour_advance','wage_payment')
      and t.is_deleted = false
  ), 0) as paid
from bhatti_log bl
join parties  p  on p.id  = bl.bhatti_owner_id
join products pr on pr.id = bl.product_id;

-- ============================================================
-- PRODUCTION DAILY
-- ============================================================
create or replace view v_production_daily as
select
  pd.id,
  pd.entry_date,
  pd.product_id,
  pd.product_code,
  pd.product_name,
  pd.product_type,
  pd.source_product_id,
  pd.source_code,
  pd.source_name,
  pd.output_kg,
  pd.lead_kg,
  pd.bw_used_kg,
  pd.bw_used_kg * coalesce(ac.avg_cost,0) as bw_cost,
  pd.lead_kg    * coalesce(lc.avg_cost,0) as lead_cost,
  pd.bw_used_kg * coalesce(ac.avg_cost,0)
    + pd.lead_kg * coalesce(lc.avg_cost,0) as total_production_cost,
  prof.full_name as created_by_name
from v_production_derived pd
left join v_product_avg_cost ac on ac.product_id = pd.source_product_id
left join (
  -- lead avg cost: join by material name
  select mac.material_id, mac.avg_cost
  from v_material_avg_cost mac
  join materials m on m.id = mac.material_id
  where lower(m.name) like '%lead%' or lower(m.name) like '%shisha%'
  limit 1
) lc on true
left join profiles prof on prof.id = pd.created_by;

-- ============================================================
-- PRODUCTION MONTHLY SUMMARY
-- ============================================================
create or replace view v_production_monthly as
select
  date_trunc('month', pd.entry_date)::date as month,
  pd.product_id,
  pd.product_code,
  pd.product_name,
  sum(pd.output_kg)  as total_output_kg,
  sum(pd.bw_used_kg) as total_bw_used_kg,
  sum(pd.lead_kg)    as total_lead_kg,
  sum(pd.total_production_cost) as total_cost
from v_production_daily pd
group by 1, 2, 3, 4;

-- ============================================================
-- DASHBOARD SNAPSHOT
-- (single row; refresh via realtime or on-demand)
-- ============================================================
create or replace view v_dashboard as
select
  -- cash positions
  coalesce((select balance from v_cash_position where lower(name) like '%cash%' limit 1), 0) as cash_in_hand,
  coalesce((select sum(balance) from v_cash_position where type = 'bank'), 0)                 as bank_total,
  -- today
  fn_today_dhaka() as today_date,
  (select coalesce(sum(net),0) from v_cashbook
   where entry_type = 'sale' and entry_date = fn_today_dhaka()) as today_sales,
  (select coalesce(sum(output_kg),0) from production_log
   where entry_date = fn_today_dhaka()) as today_production_kg,
  -- pending rates
  (select count(*) from v_pending_rates) as pending_rate_count,
  -- open bhatti
  (select coalesce(sum(sent_kg - returned_kg),0)
   from bhatti_log where status <> 'closed') as kg_at_bhatti,
  -- total stock value
  (select coalesce(sum(stock_value),0) from v_product_stock)  as wire_stock_value,
  (select coalesce(sum(stock_value),0) from v_material_stock) as raw_stock_value;
-- ============================================================
-- 004_functions.sql
-- P&L function, net position, integrity checks
-- Run AFTER 003_views.sql
-- ============================================================

-- ============================================================
-- P&L SUMMARY  fn_pl_summary(start_date, end_date)
-- ============================================================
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
    -- Opex by pl_group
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

  -- BW & lead production costs from v_production_daily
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

  -- Worker weekly bills: lateral join prevents duplicate salary rows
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

-- fn_net_position and v_integrity_checks are defined AFTER the 006 section,
-- once v_product_stock and v_loan_outstanding are both available.
-- ============================================================
-- 006_production_fix.sql
-- Fix production derived view and material stock
-- ============================================================

-- Drop first to avoid column-rename restrictions
drop view if exists v_production_derived cascade;
drop view if exists v_material_stock cascade;

-- ============================================================
-- PRODUCTION DERIVED (fixed: use product type, not lead_kg > 0)
-- GI wire:   BW = output × (1 − coating/1000),  zinc = lead_kg (actual)
-- Jhar wire: BW = output − lead_kg,              lead = lead_kg (actual)
-- ============================================================
create view v_production_derived as
select
  pl.*,
  pr.coating_kg_per_1000,
  pr.type   as product_type,
  pr.code   as product_code,
  pr.name   as product_name,
  sp.code   as source_code,
  sp.name   as source_name,
  case
    when pr.type = 'jhar_wire'
      then pl.output_kg - pl.lead_kg                          -- Jhar: BW = output − lead
    else
      pl.output_kg * (1.0 - pr.coating_kg_per_1000 / 1000.0) -- GI:   BW = output × (1 − coating/1000)
  end as bw_used_kg
from production_log pl
join  products pr on pr.id = pl.product_id
left join products sp on sp.id = pl.source_product_id;


-- ============================================================
-- MATERIAL STOCK (fixed lead_used CTE)
-- GI wire  → zinc consumed → deduct from material with 'zinc' / 'জিঙ্ক' in name
-- Jhar wire → lead consumed → deduct from material with 'lead' / 'shisha' / 'সীসা' / 'শিশা'
-- ============================================================
create view v_material_stock as
with
  txn_in as (
    select material_id, sum(qty_in_kg) as qty
    from transactions
    where entry_type = 'purchase'
      and material_id is not null
      and is_deleted = false
    group by material_id
  ),
  txn_out as (
    select material_id, sum(qty_out_kg) as qty
    from transactions
    where entry_type = 'material_issue'
      and material_id is not null
      and is_deleted = false
    group by material_id
  ),
  coating_used as (
    -- zinc (GI) or lead (Jhar) consumed in production
    -- matches EACH production row to the right material by product type + material name pattern
    select
      m.id   as material_id,
      sum(pd.lead_kg) as qty
    from v_production_derived pd
    join materials m on (
      ( pd.product_type in ('gi_wire')
        and (lower(m.name) like '%zinc%' or lower(m.name) like '%জিঙ্ক%') )
      or
      ( pd.product_type = 'jhar_wire'
        and (lower(m.name) like '%lead%' or lower(m.name) like '%shisha%'
             or lower(m.name) like '%সীসা%' or lower(m.name) like '%শিশা%') )
    )
    where pd.lead_kg > 0
    group by m.id
  )
select
  m.id,
  m.name,
  m.unit,
  m.category,
  m.status,
  m.opening_qty
    + coalesce(ti.qty,  0)
    - coalesce(to2.qty, 0)
    - coalesce(cu.qty,  0) as stock_qty,
  coalesce(ac.avg_cost, m.opening_rate) as avg_cost,
  ( m.opening_qty
    + coalesce(ti.qty,  0)
    - coalesce(to2.qty, 0)
    - coalesce(cu.qty,  0)
  ) * coalesce(ac.avg_cost, m.opening_rate) as stock_value,
  ( m.opening_qty
    + coalesce(ti.qty,  0)
    - coalesce(to2.qty, 0)
    - coalesce(cu.qty,  0)
  ) < 0 as is_negative
from materials m
left join txn_in              ti  on ti.material_id  = m.id
left join txn_out             to2 on to2.material_id = m.id
left join coating_used        cu  on cu.material_id  = m.id
left join v_material_avg_cost ac  on ac.material_id  = m.id;


-- ============================================================
-- PRODUCTION LOG SCREEN VIEW
-- ============================================================
drop view if exists v_production_log cascade;
create view v_production_log as
select
  pd.*,
  pd.lead_kg  as coating_used_kg,   -- zinc for GI, lead for Jhar
  pd.lead_kg * coalesce(mac.avg_cost, 0) as coating_cost,
  pd.bw_used_kg * coalesce(bwac.avg_cost, sp.opening_rate, 0) as bw_cost,
  pd.bw_used_kg * coalesce(bwac.avg_cost, sp.opening_rate, 0)
    + pd.lead_kg * coalesce(mac.avg_cost, 0) as total_input_cost,
  case when pd.output_kg > 0
    then (pd.bw_used_kg * coalesce(bwac.avg_cost, sp.opening_rate, 0)
          + pd.lead_kg * coalesce(mac.avg_cost, 0)) / pd.output_kg
    else 0
  end as cost_per_kg
from v_production_derived pd
left join products sp on sp.id = pd.source_product_id
left join v_product_avg_cost  bwac on bwac.product_id  = pd.source_product_id
-- match coating material by product type
left join lateral (
  select avg_cost
  from v_material_avg_cost mac2
  join materials mat on mat.id = mac2.material_id
  where (
    pd.product_type in ('gi_wire')
    and (lower(mat.name) like '%zinc%' or lower(mat.name) like '%জিঙ্ক%')
  ) or (
    pd.product_type = 'jhar_wire'
    and (lower(mat.name) like '%lead%' or lower(mat.name) like '%shisha%'
         or lower(mat.name) like '%সীসা%' or lower(mat.name) like '%শিশা%')
  )
  limit 1
) mac on true;

-- ============================================================
-- Restore views cascade-dropped by 006's DROP VIEW ... CASCADE
-- (006 dropped v_production_derived cascade which killed v_product_stock,
--  v_production_daily, v_production_monthly; v_material_stock cascade
--  killed fn_net_position; both cascades killed v_integrity_checks)
-- ============================================================

create or replace view v_product_stock as
with
  opening as (
    select id as product_id, opening_qty as qty from products
  ),
  txn_in as (
    select product_id, sum(qty_in_kg) as qty
    from transactions
    where entry_type in ('purchase','sales_return')
      and product_id is not null and is_deleted = false
    group by product_id
  ),
  txn_out as (
    select product_id, sum(qty_out_kg) as qty
    from transactions
    where entry_type in ('sale','job_work_issue','material_issue')
      and product_id is not null and is_deleted = false
    group by product_id
  ),
  prod_out as (
    select source_product_id as product_id, sum(bw_used_kg) as qty
    from v_production_derived
    group by source_product_id
  ),
  prod_in as (
    select product_id, sum(output_kg) as qty
    from production_log
    group by product_id
  ),
  bhatti_sent as (
    select product_id, sum(sent_kg) as qty
    from bhatti_log group by product_id
  ),
  bhatti_returned as (
    select product_id, sum(returned_kg) as qty
    from bhatti_log group by product_id
  ),
  bhatti_open as (
    select product_id, sum(sent_kg - returned_kg) as qty
    from bhatti_log where status <> 'closed' group by product_id
  )
select
  p.id, p.code, p.name, p.type, p.size, p.status,
  coalesce(o.qty,0) + coalesce(ti.qty,0) + coalesce(pi2.qty,0) + coalesce(br.qty,0)
    - coalesce(to2.qty,0) - coalesce(po.qty,0) - coalesce(bs.qty,0) as factory_stock,
  coalesce(bo.qty,0) as at_bhatti,
  coalesce(o.qty,0) + coalesce(ti.qty,0) + coalesce(pi2.qty,0)
    - coalesce(to2.qty,0) - coalesce(po.qty,0) as total_stock,
  coalesce(ac.avg_cost, p.opening_rate) as avg_cost,
  (coalesce(o.qty,0) + coalesce(ti.qty,0) + coalesce(pi2.qty,0)
    - coalesce(to2.qty,0) - coalesce(po.qty,0)) * coalesce(ac.avg_cost, p.opening_rate) as stock_value
from products p
left join opening          o   on o.product_id  = p.id
left join txn_in           ti  on ti.product_id  = p.id
left join txn_out          to2 on to2.product_id = p.id
left join prod_out         po  on po.product_id  = p.id
left join prod_in          pi2 on pi2.product_id = p.id
left join bhatti_sent      bs  on bs.product_id  = p.id
left join bhatti_returned  br  on br.product_id  = p.id
left join bhatti_open      bo  on bo.product_id  = p.id
left join v_product_avg_cost ac on ac.product_id = p.id;


create or replace view v_production_daily as
select
  pd.id, pd.entry_date, pd.product_id, pd.product_code, pd.product_name, pd.product_type,
  pd.source_product_id, pd.source_code, pd.source_name,
  pd.output_kg, pd.lead_kg, pd.bw_used_kg,
  pd.bw_used_kg * coalesce(ac.avg_cost,0) as bw_cost,
  pd.lead_kg    * coalesce(lc.avg_cost,0) as lead_cost,
  pd.bw_used_kg * coalesce(ac.avg_cost,0)
    + pd.lead_kg * coalesce(lc.avg_cost,0) as total_production_cost,
  prof.full_name as created_by_name
from v_production_derived pd
left join v_product_avg_cost ac on ac.product_id = pd.source_product_id
left join (
  select mac.material_id, mac.avg_cost
  from v_material_avg_cost mac
  join materials m on m.id = mac.material_id
  where lower(m.name) like '%lead%' or lower(m.name) like '%shisha%'
  limit 1
) lc on true
left join profiles prof on prof.id = pd.created_by;


create or replace view v_production_monthly as
select
  date_trunc('month', pd.entry_date)::date as month,
  pd.product_id, pd.product_code, pd.product_name,
  sum(pd.output_kg)  as total_output_kg,
  sum(pd.bw_used_kg) as total_bw_used_kg,
  sum(pd.lead_kg)    as total_lead_kg,
  sum(pd.total_production_cost) as total_cost
from v_production_daily pd
group by 1, 2, 3, 4;


-- v_integrity_checks depends on v_product_stock and v_material_stock — both now exist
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
from v_product_stock where factory_stock < 0
union all
select 'negative_material_stock', name, stock_qty::text, id::text
from v_material_stock where is_negative = true
union all
select 'missing_entry_type', txn_no, entry_date::text, id::text
from transactions
where (entry_type is null or entry_type = '') and is_deleted = false;

-- ============================================================
-- 007 + 012 + 018: Supplier & customer ledger/summary views
-- (018_fix_ledger_views.sql is the authoritative version)
-- ============================================================

-- Drop in dependency order
drop view if exists v_customer_summary   cascade;
drop view if exists v_supplier_summary   cascade;
drop view if exists v_customer_ledger    cascade;
drop view if exists v_supplier_ledger    cascade;

-- ============================================================
-- SUPPLIER LEDGER  (one row per transaction + optional opening)
-- Debit  = purchase          (we owe the supplier more)
-- Credit = payment/advance/discount  (we owe less)
-- ============================================================
create view v_supplier_ledger as

-- Synthetic opening-balance row (only when opening_due > 0)
select
  p.id                                   as party_id,
  p.name                                 as party_name,
  p.id                                   as id,
  ('OPN-' || left(p.id::text, 8))        as txn_no,
  p.created_at::date                     as entry_date,
  'opening_balance'::text                as entry_type,
  'প্রারম্ভিক ব্যালেন্স'::text           as description,
  'confirmed'::text                      as rate_status,
  p.opening_due                          as debit,
  0::numeric                             as credit
from parties p
where p.type = 'supplier'
  and p.opening_due > 0

union all

-- Live transaction rows
select
  p.id                                   as party_id,
  p.name                                 as party_name,
  t.id                                   as id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  t.description,
  t.rate_status,
  case when t.entry_type = 'purchase'
    then coalesce(t.amount_input,
           greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end                                    as debit,
  case when t.entry_type in ('purchase_payment', 'supplier_advance', 'purchase_discount')
    then coalesce(t.amount_input,
           greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end                                    as credit
from parties p
join transactions t
  on t.party_id = p.id
 and t.is_deleted = false
where p.type = 'supplier'
  and t.entry_type in (
    'purchase', 'purchase_payment', 'supplier_advance', 'purchase_discount'
  );


-- ============================================================
-- CUSTOMER LEDGER  (one row per transaction + optional opening)
-- Debit  = sale / advance    (customer owes us more)
-- Credit = collection / discount / return  (they owe less)
-- ============================================================
create view v_customer_ledger as

-- Synthetic opening-balance row
select
  p.id                                   as party_id,
  p.name                                 as party_name,
  p.credit_limit,
  p.id                                   as id,
  ('OPN-' || left(p.id::text, 8))        as txn_no,
  p.created_at::date                     as entry_date,
  'opening_balance'::text                as entry_type,
  'প্রারম্ভিক ব্যালেন্স'::text           as description,
  'confirmed'::text                      as rate_status,
  p.opening_due                          as debit,
  0::numeric                             as credit
from parties p
where p.type = 'customer'
  and p.opening_due > 0

union all

-- Live transaction rows
select
  p.id                                   as party_id,
  p.name                                 as party_name,
  p.credit_limit,
  t.id                                   as id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  t.description,
  t.rate_status,
  case when t.entry_type = 'sale'
    then coalesce(t.amount_input,
           t.qty_out_kg * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end                                    as debit,
  case when t.entry_type in (
    'customer_collection', 'customer_advance', 'sales_discount', 'sales_return'
  )
    then coalesce(t.amount_input,
           greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end                                    as credit
from parties p
join transactions t
  on t.party_id = p.id
 and t.is_deleted = false
where p.type = 'customer'
  and t.entry_type in (
    'sale', 'customer_collection', 'customer_advance',
    'sales_discount', 'sales_return'
  );


-- ============================================================
-- SUPPLIER SUMMARY  (one row per supplier for the list screen)
-- ============================================================
create view v_supplier_summary as
select
  p.id                                                            as party_id,
  p.name                                                          as party_name,
  p.phone,
  p.address,
  p.status,
  coalesce(sum(sl.debit),  0)                                     as total_debit,
  coalesce(sum(sl.credit), 0)                                     as total_credit,
  coalesce(sum(sl.debit),  0) - coalesce(sum(sl.credit), 0)      as balance,
  max(sl.entry_date)                                              as last_txn_date,
  count(case when sl.entry_type = 'purchase' then 1 end)          as purchase_count
from parties p
left join v_supplier_ledger sl on sl.party_id = p.id
where p.type = 'supplier'
group by p.id, p.name, p.phone, p.address, p.status;


-- ============================================================
-- CUSTOMER SUMMARY  (one row per customer for the list screen)
-- ============================================================
create view v_customer_summary as
select
  p.id                                                            as party_id,
  p.name                                                          as party_name,
  p.phone,
  p.address,
  p.status,
  p.credit_limit,
  coalesce(sum(cl.debit),  0)                                     as total_debit,
  coalesce(sum(cl.credit), 0)                                     as total_credit,
  coalesce(sum(cl.debit),  0) - coalesce(sum(cl.credit), 0)      as balance,
  max(cl.entry_date)                                              as last_txn_date,
  0::bigint                                                        as active_orders
from parties p
left join v_customer_ledger cl on cl.party_id = p.id
where p.type = 'customer'
group by p.id, p.name, p.phone, p.address, p.status, p.credit_limit;

-- Grants
grant select on public.v_supplier_ledger  to authenticated, service_role;
grant select on public.v_supplier_summary to authenticated, service_role;
grant select on public.v_customer_ledger  to authenticated, service_role;
grant select on public.v_customer_summary to authenticated, service_role;
-- ============================================================
-- 008_payroll_views.sql
-- Payroll, outside labour, trip, bhatti owner views
-- ============================================================

-- Drop first to avoid column-rename restrictions
drop view if exists v_bhatti_owner_ledger cascade;
drop view if exists v_driver_ledger cascade;
drop view if exists v_outside_labour_ledger cascade;
drop view if exists v_monthly_payroll cascade;
drop view if exists v_weekly_payroll cascade;
drop view if exists v_worker_ledger cascade;

-- ============================================================
-- FIX v_worker_ledger — add balance column
-- balance > 0 = worker should receive (we owe them)
-- ============================================================
create view v_worker_ledger as
select
  w.id          as worker_id,
  p.name        as worker_name,
  w.pay_type,
  w.status      as worker_status,
  -- total bill from attendance
  coalesce((
    select sum(
      (aw.days_worked + aw.friday_extra_days)
        * (sh.salary / sh.paid_days_per_week)
        + aw.bonus
    )
    from attendance_weekly aw
    join lateral (
      select salary, paid_days_per_week
      from salary_history sh2
      where sh2.worker_id = aw.worker_id
        and sh2.effective_from <= aw.week_end
      order by sh2.effective_from desc
      limit 1
    ) sh on true
    where aw.worker_id = w.id
  ), 0)
  +
  coalesce((
    select sum(
      am.bonus
      + sh_m.salary
      - am.absent_days * (sh_m.salary / (sh_m.work_days_per_week * 52.0 / 12.0))
    )
    from attendance_monthly am
    join lateral (
      select salary, work_days_per_week
      from salary_history sh2
      where sh2.worker_id = am.worker_id
        and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
      order by sh2.effective_from desc
      limit 1
    ) sh_m on true
    where am.worker_id = w.id
  ), 0)                             as total_bill,
  -- total paid (wage_payment, bonus, donation)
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
  -- balance = bill - paid - advance  (>0 = worker gets, <0 = overpaid/advance excess)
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


-- ============================================================
-- WEEKLY PAYROLL
-- per attendance row: bill, cash paid that week, advance that week, balance
-- ============================================================
create view v_weekly_payroll as
select
  aw.worker_id,
  p.name                                                        as worker_name,
  aw.week_start,
  aw.week_end,
  sh.salary / sh.paid_days_per_week                            as daily_rate,
  aw.days_worked,
  aw.friday_extra_days,
  aw.bonus,
  -- bill this week
  (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week)
    + aw.bonus                                                  as bill,
  -- cash payments made in this week window
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and t.entry_date between aw.week_start and aw.week_end
      and t.is_deleted = false
  ), 0)                                                         as cash_paid,
  -- advance given in this week window
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type = 'worker_advance'
      and t.entry_date between aw.week_start and aw.week_end
      and t.is_deleted = false
  ), 0)                                                         as advance,
  -- balance for this week (bill - paid - advance)
  ( (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus )
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t
      where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation','worker_advance')
        and t.entry_date between aw.week_start and aw.week_end
        and t.is_deleted = false
    ), 0)                                                       as balance
from attendance_weekly aw
join workers  w on w.id = aw.worker_id
join parties  p on p.id = w.party_id
-- latest salary effective on or before week_end
join lateral (
  select salary, paid_days_per_week
  from salary_history sh2
  where sh2.worker_id = aw.worker_id
    and sh2.effective_from <= aw.week_end
  order by sh2.effective_from desc
  limit 1
) sh on true;


-- ============================================================
-- MONTHLY PAYROLL
-- per attendance_monthly row: salary, absent_deduct, bonus, bill, paid, balance
-- ============================================================
create view v_monthly_payroll as
select
  am.worker_id,
  p.name                                                                    as worker_name,
  am.month,
  sh.salary,
  -- daily rate = salary ÷ (work_days_per_week × 52/12)
  -- 6 days/week → 26 working days/month; 5 days/week → 21.67 days/month
  am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0))    as absent_deduct,
  am.bonus,
  -- bill = salary − absent_deduct + bonus
  sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus as bill,
  -- cash payments in calendar month
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and date_trunc('month', t.entry_date) = am.month
      and t.is_deleted = false
  ), 0)                                                                     as cash_paid,
  -- balance = bill - cash_paid - advance_this_month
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
    ), 0)                                                                   as balance
from attendance_monthly am
join workers  w on w.id = am.worker_id
join parties  p on p.id = w.party_id
-- latest salary effective on or before last day of month
join lateral (
  select salary, work_days_per_week
  from salary_history sh2
  where sh2.worker_id = am.worker_id
    and sh2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
  order by sh2.effective_from desc
  limit 1
) sh on true;


-- ============================================================
-- OUTSIDE LABOUR LEDGER
-- per outside_labour party: bills vs payments
-- ============================================================
create view v_outside_labour_ledger as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.status,
  coalesce(bills.total_bill, 0)  as total_bill,
  coalesce(pays.total_paid, 0)   as total_paid,
  coalesce(bills.total_bill, 0) - coalesce(pays.total_paid, 0) as balance
from parties p
left join (
  select
    party_id,
    sum(case when lump_sum > 0 then lump_sum else days * rate end) as total_bill
  from outside_labour_bills
  group by party_id
) bills on bills.party_id = p.id
left join (
  select
    party_id,
    sum(coalesce(amount_input,
      greatest(coalesce(qty_in_kg,0),coalesce(qty_out_kg,0),0) * coalesce(rate,0)
    ) - coalesce(discount,0)) as total_paid
  from transactions
  where entry_type in ('outside_labour_payment', 'outside_labour_advance')
    and is_deleted = false
  group by party_id
) pays on pays.party_id = p.id
where p.type = 'outside_labour';


-- ============================================================
-- DRIVER LEDGER
-- per driver party: trip fares vs payments
-- ============================================================
create view v_driver_ledger as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.status,
  coalesce(fare.total_fare, 0)   as total_fare,
  coalesce(pays.total_paid, 0)   as total_paid,
  coalesce(fare.total_fare, 0) - coalesce(pays.total_paid, 0) as balance
from parties p
left join (
  select driver_id as party_id,
    sum(trip_count * fare_per_trip) as total_fare
  from trips
  group by driver_id
) fare on fare.party_id = p.id
left join (
  select
    party_id,
    sum(coalesce(amount_input,
      greatest(coalesce(qty_in_kg,0),coalesce(qty_out_kg,0),0) * coalesce(rate,0)
    ) - coalesce(discount,0)) as total_paid
  from transactions
  where entry_type in ('other_payment', 'job_work_payment', 'wage_payment', 'outside_labour_payment')
    and is_deleted = false
  group by party_id
) pays on pays.party_id = p.id
where p.type = 'driver';


-- ============================================================
-- BHATTI OWNER LEDGER
-- per bhatti_owner party: sent/returned stock + bill vs payments
-- ============================================================
create view v_bhatti_owner_ledger as
select
  p.id                                          as party_id,
  p.name                                        as party_name,
  coalesce(sum(bl.sent_kg),          0)         as total_sent_kg,
  coalesce(sum(
    case when bl.status = 'closed'
      then 0
      else bl.sent_kg - bl.returned_kg
    end
  ), 0)                                         as total_at_bhatti_kg,
  coalesce(sum(bl.returned_kg),      0)         as total_returned_kg,
  -- loss = total sent to closed lots minus returned (open lots not counted as loss yet)
  coalesce(sum(
    case when bl.status = 'closed'
      then bl.sent_kg - bl.returned_kg
      else 0
    end
  ), 0)                                         as total_loss_kg,
  -- bill = sum(sent_kg × rate_per_kg) for rows with a confirmed rate
  coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg, 0)), 0) as total_bill,
  -- paid = all job_work_payment / outside_labour_payment / advance to this party
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t
    where t.party_id = p.id
      and t.entry_type in (
        'job_work_payment', 'outside_labour_payment', 'outside_labour_advance'
      )
      and t.is_deleted = false
  ), 0)                                         as total_paid,
  coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg, 0)), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t
      where t.party_id = p.id
        and t.entry_type in (
          'job_work_payment', 'outside_labour_payment', 'outside_labour_advance'
        )
        and t.is_deleted = false
    ), 0)                                       as balance
from parties p
left join bhatti_log bl on bl.bhatti_owner_id = p.id
where p.type = 'bhatti_owner'
group by p.id, p.name;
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

-- ============================================================
-- fn_net_position (defined here, after 009, so v_loan_outstanding exists)
-- ============================================================
create or replace function fn_net_position()
returns numeric
language sql stable as $$
  select
    -- Assets: cash + net customer receivables + stock
    coalesce((select sum(balance) from v_cash_position), 0)
    + coalesce((select sum(debit - credit) from v_customer_ledger), 0)
    + coalesce((select sum(stock_value) from v_product_stock), 0)
    + coalesce((select sum(stock_value) from v_material_stock), 0)
    -- Liabilities: net supplier payables + loans
    - coalesce((select sum(debit - credit) from v_supplier_ledger), 0)
    - coalesce((select sum(outstanding) from v_loan_outstanding where status = 'active'), 0)
$$;

-- ============================================================
-- 010: Extend v_dashboard + integrity check count
-- ============================================================

-- Drop and recreate v_dashboard with full fields
create or replace view v_dashboard as
select
  -- cash positions
  coalesce((select balance from v_cash_position where lower(name) like '%cash%' limit 1), 0) as cash_in_hand,
  coalesce((select sum(balance) from v_cash_position where type = 'bank'), 0)                 as bank_total,
  -- today
  fn_today_dhaka() as today_date,
  (select coalesce(sum(net),0) from v_cashbook
   where entry_type = 'sale' and entry_date = fn_today_dhaka()) as today_sales,
  (select coalesce(sum(output_kg),0) from production_log
   where entry_date = fn_today_dhaka()) as today_production_kg,
  -- pending rates
  (select count(*) from v_pending_rates) as pending_rate_count,
  -- open bhatti
  (select coalesce(sum(sent_kg - returned_kg),0)
   from bhatti_log where status <> 'closed') as kg_at_bhatti,
  -- total stock value
  (select coalesce(sum(stock_value),0) from v_product_stock)  as wire_stock_value,
  (select coalesce(sum(stock_value),0) from v_material_stock) as raw_stock_value,
  -- receivables: sum of positive customer balances (customers owe us)
  (select coalesce(sum(balance),0)
   from (
     select coalesce(sum(cl.debit),0) - coalesce(sum(cl.credit),0) as balance
     from parties p
     left join v_customer_ledger cl on cl.party_id = p.id
     where p.type = 'customer' and p.status = 'active'
     group by p.id
     having coalesce(sum(cl.debit),0) - coalesce(sum(cl.credit),0) > 0
   ) r) as receivables_total,
  -- payables: sum of positive supplier balances (we owe suppliers)
  (select coalesce(sum(balance),0)
   from (
     select coalesce(sum(sl.debit),0) - coalesce(sum(sl.credit),0) as balance
     from parties p
     left join v_supplier_ledger sl on sl.party_id = p.id
     where p.type = 'supplier' and p.status = 'active'
     group by p.id
     having coalesce(sum(sl.debit),0) - coalesce(sum(sl.credit),0) > 0
   ) s) as payables_total,
  -- net position
  fn_net_position() as net_position,
  -- month-to-date net profit
  (select net_profit from fn_pl_summary(
    date_trunc('month', fn_today_dhaka())::date,
    fn_today_dhaka()
  )) as pl_net_profit_mtd,
  -- integrity: count of issues
  (select count(*) from v_integrity_checks) as integrity_issue_count;
