-- ============================================================
-- 003_views.sql
-- All computed views — NO balances stored in tables
-- Run AFTER 002_rls.sql
-- ============================================================

-- Drop all views in reverse-dependency order before recreating
-- (required when column names change between runs)
drop view if exists v_dashboard              cascade;
drop view if exists v_production_monthly     cascade;
drop view if exists v_production_daily       cascade;
drop view if exists v_bhatti_statement       cascade;
drop view if exists v_worker_ledger          cascade;
drop view if exists v_customer_ledger        cascade;
drop view if exists v_supplier_ledger        cascade;
drop view if exists v_pending_rates          cascade;
drop view if exists v_material_stock         cascade;
drop view if exists v_product_stock          cascade;
drop view if exists v_production_derived     cascade;
drop view if exists v_material_avg_cost      cascade;
drop view if exists v_product_avg_cost       cascade;
drop view if exists v_cash_position          cascade;
drop view if exists v_cashbook               cascade;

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
