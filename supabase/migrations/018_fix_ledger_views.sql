-- ============================================================
-- 018_fix_ledger_views.sql
-- Definitively rebuild supplier & customer ledger views.
--
-- Why this is needed:
--   Migration 003 defined v_supplier_ledger / v_customer_ledger
--   with column "txn_id" (instead of "id") and broken credit
--   amount calculations.  Migration 007 fixed these but may not
--   have been applied to the live database.  This migration is
--   idempotent and can be run safely at any time.
-- ============================================================

-- ── Drop in dependency order ──────────────────────────────────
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
  coalesce((
    select count(*)
    from market_orders mo
    where mo.party_id = p.id
      and mo.status not in ('cancelled', 'fully_delivered')
  ), 0)                                                           as active_orders
from parties p
left join v_customer_ledger cl on cl.party_id = p.id
where p.type = 'customer'
group by p.id, p.name, p.phone, p.address, p.status, p.credit_limit;


-- ── Re-grant SELECT on the rebuilt views ─────────────────────
grant select on public.v_supplier_ledger  to authenticated, service_role;
grant select on public.v_supplier_summary to authenticated, service_role;
grant select on public.v_customer_ledger  to authenticated, service_role;
grant select on public.v_customer_summary to authenticated, service_role;
