-- ============================================================
-- 007_ledger_views.sql
-- Fix supplier & customer ledger views + add summary views
-- ============================================================

-- Drop first to avoid column-rename restrictions
drop view if exists v_supplier_summary cascade;
drop view if exists v_customer_summary cascade;
drop view if exists v_supplier_ledger cascade;
drop view if exists v_customer_ledger cascade;

-- ============================================================
-- SUPPLIER LEDGER (per row)
-- Debit  = purchase (we owe more)
-- Credit = purchase_payment, supplier_advance, purchase_discount (we pay/reduce)
-- Opening balance from parties.opening_due
-- ============================================================
create view v_supplier_ledger as
-- Opening balance row (synthetic — only when opening_due > 0)
select
  p.id   as party_id,
  p.name as party_name,
  p.id   as id,                        -- stable key (party uuid)
  ('OPN-' || left(p.id::text,8))       as txn_no,
  p.created_at::date                   as entry_date,
  'opening_balance'::text              as entry_type,
  'প্রারম্ভিক ব্যালেন্স'::text          as description,
  'confirmed'::text                    as rate_status,
  p.opening_due                        as debit,
  0::numeric                           as credit
from parties p
where p.type = 'supplier'
  and p.opening_due > 0

union all

-- Transaction rows
select
  p.id   as party_id,
  p.name as party_name,
  t.id   as id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  t.description,
  t.rate_status,
  -- debit: purchase increases what we owe
  case when t.entry_type = 'purchase'
    then coalesce(t.amount_input,
           greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end as debit,
  -- credit: payment / advance / discount reduces what we owe
  case when t.entry_type in ('purchase_payment', 'supplier_advance', 'purchase_discount')
    then coalesce(t.amount_input,
           greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end as credit
from parties p
join transactions t on t.party_id = p.id and t.is_deleted = false
where p.type = 'supplier'
  and t.entry_type in ('purchase', 'purchase_payment', 'supplier_advance', 'purchase_discount');


-- ============================================================
-- CUSTOMER LEDGER (per row)
-- Debit  = sale (customer owes us more)
-- Credit = collection, advance, discount, return (reduces balance)
-- Opening balance from parties.opening_due
-- ============================================================
create view v_customer_ledger as
-- Opening balance
select
  p.id   as party_id,
  p.name as party_name,
  p.credit_limit,
  p.id   as id,
  ('OPN-' || left(p.id::text,8))       as txn_no,
  p.created_at::date                   as entry_date,
  'opening_balance'::text              as entry_type,
  'প্রারম্ভিক ব্যালেন্স'::text          as description,
  'confirmed'::text                    as rate_status,
  p.opening_due                        as debit,
  0::numeric                           as credit
from parties p
where p.type = 'customer'
  and p.opening_due > 0

union all

-- Transaction rows
select
  p.id   as party_id,
  p.name as party_name,
  p.credit_limit,
  t.id   as id,
  t.txn_no,
  t.entry_date,
  t.entry_type,
  t.description,
  t.rate_status,
  -- debit: sale increases what customer owes
  case when t.entry_type = 'sale'
    then coalesce(t.amount_input,
           t.qty_out_kg * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end as debit,
  -- credit: collection / advance / discount / return reduces balance
  case when t.entry_type in (
    'customer_collection', 'customer_advance', 'sales_discount', 'sales_return'
  )
    then coalesce(t.amount_input,
           greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate, 0)
         ) - coalesce(t.discount, 0)
    else 0
  end as credit
from parties p
join transactions t on t.party_id = p.id and t.is_deleted = false
where p.type = 'customer'
  and t.entry_type in (
    'sale', 'customer_collection', 'customer_advance', 'sales_discount', 'sales_return'
  );


-- ============================================================
-- SUPPLIER SUMMARY (one row per supplier — for list screen)
-- ============================================================
create view v_supplier_summary as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.address,
  p.status,
  coalesce(sum(sl.debit),  0)                      as total_debit,
  coalesce(sum(sl.credit), 0)                      as total_credit,
  coalesce(sum(sl.debit),  0) - coalesce(sum(sl.credit), 0) as balance
from parties p
left join v_supplier_ledger sl on sl.party_id = p.id
where p.type = 'supplier'
group by p.id, p.name, p.phone, p.address, p.status;


-- ============================================================
-- CUSTOMER SUMMARY (one row per customer — for list screen)
-- ============================================================
create view v_customer_summary as
select
  p.id          as party_id,
  p.name        as party_name,
  p.phone,
  p.address,
  p.status,
  p.credit_limit,
  coalesce(sum(cl.debit),  0)                      as total_debit,
  coalesce(sum(cl.credit), 0)                      as total_credit,
  coalesce(sum(cl.debit),  0) - coalesce(sum(cl.credit), 0) as balance
from parties p
left join v_customer_ledger cl on cl.party_id = p.id
where p.type = 'customer'
group by p.id, p.name, p.phone, p.address, p.status, p.credit_limit;
