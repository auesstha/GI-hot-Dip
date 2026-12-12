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
