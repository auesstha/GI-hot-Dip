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
