-- ============================================================
-- 011_market_orders.sql
-- Market Order Cutting System
-- Tables: market_orders, market_order_items,
--         market_deliveries, market_delivery_items
-- Views:  v_market_reserved, v_market_stock_live,
--         v_market_order_summary
-- ============================================================

-- ============================================================
-- TABLES
-- ============================================================

create table if not exists market_orders (
  id           uuid primary key default gen_random_uuid(),
  order_no     text unique not null,          -- ORD-YYYYMMDD-NNNN
  order_date   date not null,
  party_id     uuid references parties(id),   -- customer
  delivery_date date,
  notes        text,
  status       text not null default 'confirmed'
               check (status in (
                 'draft','pending_confirmation','confirmed',
                 'stock_shortage','pending_delivery',
                 'partially_delivered','fully_delivered','cancelled'
               )),
  created_by   uuid references profiles(id) not null,
  created_at   timestamptz default now(),
  updated_by   uuid references profiles(id),
  updated_at   timestamptz default now()
);

create table if not exists market_order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid references market_orders(id) on delete cascade not null,
  product_id   uuid references products(id) not null,
  qty_pieces   numeric not null default 0,
  kg_per_piece numeric not null default 50,
  qty_kg       numeric not null,              -- qty_pieces × kg_per_piece (stored for flexibility)
  sort_order   integer default 0
);

create table if not exists market_deliveries (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid references market_orders(id) on delete cascade not null,
  delivery_date date not null,
  notes         text,
  created_by    uuid references profiles(id) not null,
  created_at    timestamptz default now()
);

create table if not exists market_delivery_items (
  id              uuid primary key default gen_random_uuid(),
  delivery_id     uuid references market_deliveries(id) on delete cascade not null,
  order_item_id   uuid references market_order_items(id) not null,
  delivered_kg    numeric not null default 0
);

-- order_no sequence helper: ORD-YYYYMMDD-NNNN
create or replace function fn_next_order_no(p_date date)
returns text language plpgsql as $$
declare
  v_prefix text := 'ORD-' || to_char(p_date, 'YYYYMMDD') || '-';
  v_max    text;
  v_seq    integer;
begin
  select max(order_no) into v_max
  from market_orders
  where order_no like v_prefix || '%';

  if v_max is null then
    v_seq := 1;
  else
    v_seq := (substring(v_max from length(v_prefix)+1))::integer + 1;
  end if;

  return v_prefix || lpad(v_seq::text, 4, '0');
end;
$$;

-- ============================================================
-- VIEWS
-- ============================================================

-- Reserved KG per product from active (non-cancelled/non-fully-delivered) orders
-- accounting for already-delivered quantities
create or replace view v_market_reserved as
select
  i.product_id,
  sum(
    i.qty_kg - coalesce(d.delivered_kg, 0)
  ) as reserved_kg
from market_order_items i
join market_orders o on o.id = i.order_id
left join (
  select order_item_id, sum(delivered_kg) as delivered_kg
  from market_delivery_items
  group by order_item_id
) d on d.order_item_id = i.id
where o.status not in ('cancelled', 'fully_delivered')
group by i.product_id;

-- Live stock availability: joins product stock with reserved
create or replace view v_market_stock_live as
select
  ps.id                                             as product_id,
  ps.code,
  ps.name,
  ps.size,
  ps.type,
  ps.factory_stock,
  floor(ps.factory_stock / 50)                      as packed_bundles,
  mod(ps.factory_stock, 50)                         as loose_kg,
  coalesce(rs.reserved_kg, 0)                       as reserved_kg,
  ceil(coalesce(rs.reserved_kg, 0) / 50)            as reserved_pieces,
  ps.factory_stock - coalesce(rs.reserved_kg, 0)    as available_kg,
  floor((ps.factory_stock - coalesce(rs.reserved_kg, 0)) / 50) as available_pieces
from v_product_stock ps
left join v_market_reserved rs on rs.product_id = ps.id
where ps.status = 'active';

-- Full order summary with delivery progress per item
create or replace view v_market_order_items_detail as
select
  i.id,
  i.order_id,
  i.product_id,
  i.qty_pieces,
  i.kg_per_piece,
  i.qty_kg,
  i.sort_order,
  p.code    as product_code,
  p.name    as product_name,
  p.size    as product_size,
  p.type    as product_type,
  coalesce(d.delivered_kg, 0)                              as delivered_kg,
  ceil(coalesce(d.delivered_kg, 0) / i.kg_per_piece)      as delivered_pieces,
  i.qty_kg - coalesce(d.delivered_kg, 0)                   as remaining_kg,
  ceil((i.qty_kg - coalesce(d.delivered_kg, 0)) / i.kg_per_piece) as remaining_pieces
from market_order_items i
join products p on p.id = i.product_id
left join (
  select order_item_id, sum(delivered_kg) as delivered_kg
  from market_delivery_items
  group by order_item_id
) d on d.order_item_id = i.id;

-- Top-level order view with totals and party name
create or replace view v_market_orders as
select
  o.*,
  pa.name  as party_name,
  pa.phone as party_phone,
  sum(i.qty_kg)                             as total_ordered_kg,
  sum(i.qty_pieces)                         as total_ordered_pieces,
  coalesce(sum(d.delivered_kg), 0)          as total_delivered_kg,
  coalesce(sum(d.delivered_pieces), 0)      as total_delivered_pieces,
  sum(i.qty_kg) - coalesce(sum(d.delivered_kg), 0) as total_remaining_kg
from market_orders o
left join parties pa on pa.id = o.party_id
left join v_market_order_items_detail d on d.order_id = o.id
left join market_order_items i on i.order_id = o.id
group by o.id, pa.name, pa.phone;

-- ============================================================
-- RLS (same pattern as rest of app)
-- ============================================================

alter table market_orders         enable row level security;
alter table market_order_items    enable row level security;
alter table market_deliveries     enable row level security;
alter table market_delivery_items enable row level security;

-- market_orders: active users with cashbook permission can view/create
create policy "market_orders_select" on market_orders
  for select using (fn_is_active(auth.uid()));

create policy "market_orders_insert" on market_orders
  for insert with check (
    fn_is_active(auth.uid()) and
    fn_has_permission(auth.uid(), 'cashbook', 'create')
  );

create policy "market_orders_update" on market_orders
  for update using (
    fn_is_active(auth.uid()) and
    fn_has_permission(auth.uid(), 'cashbook', 'edit')
  );

-- order items: cascade from order permissions
create policy "market_order_items_all" on market_order_items
  for all using (fn_is_active(auth.uid()));

create policy "market_deliveries_all" on market_deliveries
  for all using (fn_is_active(auth.uid()));

create policy "market_delivery_items_all" on market_delivery_items
  for all using (fn_is_active(auth.uid()));
