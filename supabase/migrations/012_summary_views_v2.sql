-- ============================================================
-- 012_summary_views_v2.sql
-- Enrich v_supplier_summary and v_customer_summary with:
--   last_txn_date, pending_orders (customers), pending_bills (suppliers)
-- ============================================================

-- ── Supplier summary ──────────────────────────────────────────
create or replace view v_supplier_summary as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.address,
  p.status,
  coalesce(sum(sl.debit),  0)                                   as total_debit,
  coalesce(sum(sl.credit), 0)                                   as total_credit,
  coalesce(sum(sl.debit),  0) - coalesce(sum(sl.credit), 0)    as balance,
  max(sl.entry_date)                                            as last_txn_date,
  -- purchases not yet fully paid (debit rows = purchases)
  count(case when sl.entry_type = 'purchase' then 1 end)        as purchase_count
from parties p
left join v_supplier_ledger sl on sl.party_id = p.id
where p.type = 'supplier'
group by p.id, p.name, p.phone, p.address, p.status;


-- ── Customer summary ──────────────────────────────────────────
create or replace view v_customer_summary as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.address,
  p.status,
  p.credit_limit,
  coalesce(sum(cl.debit),  0)                                   as total_debit,
  coalesce(sum(cl.credit), 0)                                   as total_credit,
  coalesce(sum(cl.debit),  0) - coalesce(sum(cl.credit), 0)    as balance,
  max(cl.entry_date)                                            as last_txn_date,
  -- active market orders (not cancelled / not fully delivered)
  coalesce((
    select count(*)
    from market_orders mo
    where mo.party_id = p.id
      and mo.status not in ('cancelled', 'fully_delivered')
  ), 0)                                                         as active_orders
from parties p
left join v_customer_ledger cl on cl.party_id = p.id
where p.type = 'customer'
group by p.id, p.name, p.phone, p.address, p.status, p.credit_limit;
