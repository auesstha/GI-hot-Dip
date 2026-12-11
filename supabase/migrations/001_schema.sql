-- ============================================================
-- 001_schema.sql
-- All tables for AMA Metal GI Wire Factory app
-- Run ONCE in Supabase SQL Editor (project: revwlcivdswpmqgdsaow)
-- ============================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- ============================================================
-- PROFILES
-- ============================================================
create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text unique not null,
  full_name   text,
  role        text check (role in ('super_admin','admin','staff')),
  status      text not null default 'pending'
                check (status in ('pending','active','inactive','deleted')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Auto-create profile on signup
create or replace function handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure handle_new_user();

-- Protect super_admin: cannot be demoted, deactivated, or deleted
create or replace function guard_super_admin()
returns trigger language plpgsql as $$
begin
  -- Block a second super_admin
  if TG_OP = 'INSERT' and new.role = 'super_admin' then
    if exists (select 1 from profiles where role = 'super_admin') then
      raise exception 'Only one super_admin allowed';
    end if;
  end if;

  if TG_OP = 'UPDATE' then
    -- Cannot demote super_admin
    if old.role = 'super_admin' and new.role <> 'super_admin' then
      raise exception 'Cannot demote super_admin';
    end if;
    -- Cannot deactivate/delete super_admin
    if old.role = 'super_admin' and new.status <> 'active' then
      raise exception 'Cannot deactivate or delete super_admin';
    end if;
  end if;

  if TG_OP = 'DELETE' and old.role = 'super_admin' then
    raise exception 'Cannot delete super_admin';
  end if;

  new.updated_at = now();
  return new;
end;
$$;

create trigger tg_guard_super_admin
  before insert or update or delete on profiles
  for each row execute procedure guard_super_admin();

-- ============================================================
-- PERMISSIONS
-- ============================================================
create table permissions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  module      text not null,
  can_view    bool not null default false,
  can_create  bool not null default false,
  can_edit    bool not null default false,
  can_delete  bool not null default false,
  can_backdate bool not null default false,
  can_export  bool not null default false,
  updated_by  uuid references profiles(id),
  updated_at  timestamptz not null default now(),
  unique (user_id, module)
);

-- ============================================================
-- AUDIT LOG
-- ============================================================
create table audit_log (
  id            uuid primary key default gen_random_uuid(),
  performed_by  uuid references profiles(id),
  action        text not null,
  target_table  text,
  target_id     uuid,
  old_value     jsonb,
  new_value     jsonb,
  note          text,
  created_at    timestamptz not null default now()
);

-- ============================================================
-- MASTER DATA
-- ============================================================

create table payment_accounts (
  id      uuid primary key default gen_random_uuid(),
  name    text unique not null,
  type    text not null check (type in ('cash','bank')),
  status  text not null default 'active' check (status in ('active','inactive'))
);

create table cost_centers (
  id      uuid primary key default gen_random_uuid(),
  name    text unique not null,
  status  text not null default 'active' check (status in ('active','inactive'))
);

create table parties (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  phone        text,
  address      text,
  type         text not null check (type in (
                 'supplier','customer','worker','outside_labour',
                 'bhatti_owner','driver','lender','investor',
                 'borrower','internal')),
  opening_due  numeric not null default 0,
  credit_limit numeric not null default 0,
  status       text not null default 'active' check (status in ('active','inactive')),
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);

-- Case-insensitive unique name per type
create unique index parties_name_unique
  on parties (lower(trim(name)));

create table products (
  id                   uuid primary key default gen_random_uuid(),
  code                 text unique not null,
  name                 text not null,
  type                 text not null check (type in (
                         'black_wire','black_wire_pora','gi_wire','jhar_wire','scrap')),
  size                 text,
  unit                 text not null default 'KG',
  opening_qty          numeric not null default 0,
  opening_rate         numeric not null default 0,
  coating_kg_per_1000  numeric not null default 0,
  status               text not null default 'active' check (status in ('active','inactive')),
  created_at           timestamptz not null default now()
);

create table materials (
  id           uuid primary key default gen_random_uuid(),
  name         text unique not null,
  unit         text not null default 'KG',
  category     text not null check (category in ('raw','packaging')),
  opening_qty  numeric not null default 0,
  opening_rate numeric not null default 0,
  status       text not null default 'active' check (status in ('active','inactive')),
  created_at   timestamptz not null default now()
);

create table expense_items (
  id        uuid primary key default gen_random_uuid(),
  name      text unique not null,
  pl_group  text not null check (pl_group in (
              'repairs_spares','utilities_rent','food','local_transport',
              'truck','wages_expense','office_other','finance')),
  status    text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now()
);

-- ============================================================
-- TRANSACTIONS (CASHBOOK)
-- ============================================================
create table transactions (
  id                  uuid primary key default gen_random_uuid(),
  txn_no              text unique not null,
  entry_date          date not null,
  entry_type          text not null,
  party_id            uuid references parties(id),
  product_id          uuid references products(id),
  material_id         uuid references materials(id),
  expense_item_id     uuid references expense_items(id),
  qty_in_kg           numeric not null default 0,
  qty_out_kg          numeric not null default 0,
  rate                numeric,          -- null = rate pending
  amount_input        numeric,          -- overrides qty×rate when set
  discount            numeric not null default 0,
  payment_account_id  uuid references payment_accounts(id),
  reference           text,
  description         text,
  photo_url           text,
  cost_center_id      uuid references cost_centers(id),
  bundle_count        integer not null default 0,
  rate_status         text not null default 'confirmed'
                        check (rate_status in ('confirmed','pending')),
  is_deleted          bool not null default false,
  deleted_by          uuid references profiles(id),
  deleted_at          timestamptz,
  created_by          uuid not null references profiles(id),
  created_at          timestamptz not null default now(),
  updated_by          uuid references profiles(id),
  updated_at          timestamptz not null default now()
);

-- Auto txn_no: TXN-YYYYMMDD-NNNN
create sequence txn_seq;

create or replace function set_txn_no()
returns trigger language plpgsql as $$
declare
  today_str text := to_char(now() at time zone 'Asia/Dhaka', 'YYYYMMDD');
  seq_val   int;
begin
  seq_val := nextval('txn_seq');
  new.txn_no := 'TXN-' || today_str || '-' || lpad(seq_val::text, 4, '0');
  return new;
end;
$$;

create trigger tg_set_txn_no
  before insert on transactions
  for each row
  when (new.txn_no is null or new.txn_no = '')
  execute procedure set_txn_no();

-- ============================================================
-- PRODUCTION LOG
-- ============================================================
create table production_log (
  id                uuid primary key default gen_random_uuid(),
  entry_date        date not null,
  product_id        uuid not null references products(id),
  source_product_id uuid references products(id),
  output_kg         numeric not null check (output_kg > 0),
  lead_kg           numeric not null default 0,
  note              text,
  created_by        uuid not null references profiles(id),
  created_at        timestamptz not null default now(),
  updated_by        uuid references profiles(id),
  updated_at        timestamptz not null default now()
);

-- ============================================================
-- OUTSIDE BHATTI
-- ============================================================
create table bhatti_log (
  id               uuid primary key default gen_random_uuid(),
  send_date        date not null,
  bhatti_owner_id  uuid not null references parties(id),
  product_id       uuid not null references products(id),
  sent_kg          numeric not null check (sent_kg > 0),
  return_date      date,
  returned_kg      numeric not null default 0,
  rate_per_kg      numeric,
  note             text,
  status           text not null default 'open'
                     check (status in ('open','partial','closed')),
  created_by       uuid not null references profiles(id),
  created_at       timestamptz not null default now()
);

-- ============================================================
-- WORKERS & PAYROLL
-- ============================================================
create table workers (
  id          uuid primary key default gen_random_uuid(),
  party_id    uuid not null references parties(id),
  designation text,
  pay_type    text not null check (pay_type in ('weekly','monthly')),
  team        text,
  status      text not null default 'active' check (status in ('active','inactive')),
  created_at  timestamptz not null default now()
);

create table salary_history (
  id                  uuid primary key default gen_random_uuid(),
  worker_id           uuid not null references workers(id),
  effective_from      date not null,
  salary              numeric not null check (salary > 0),
  work_days_per_week  integer not null default 6,
  paid_days_per_week  integer not null default 6,
  created_by          uuid references profiles(id),
  created_at          timestamptz not null default now()
);

create table attendance_weekly (
  id               uuid primary key default gen_random_uuid(),
  week_start       date not null,  -- Saturday
  week_end         date not null,  -- Friday
  worker_id        uuid not null references workers(id),
  days_worked      numeric not null default 0,
  friday_extra_days numeric not null default 0,
  bonus            numeric not null default 0,
  created_by       uuid references profiles(id),
  created_at       timestamptz not null default now(),
  unique (worker_id, week_start)
);

create table attendance_monthly (
  id          uuid primary key default gen_random_uuid(),
  month       date not null,  -- first day of month
  worker_id   uuid not null references workers(id),
  absent_days numeric not null default 0,
  bonus       numeric not null default 0,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  unique (worker_id, month)
);

-- ============================================================
-- OUTSIDE LABOUR / TRIPS / BHATTI FIRE LOG
-- ============================================================
create table outside_labour_bills (
  id               uuid primary key default gen_random_uuid(),
  entry_date       date not null,
  party_id         uuid not null references parties(id),
  work_description text,
  days             numeric not null default 0,
  rate             numeric not null default 0,
  lump_sum         numeric not null default 0,
  cost_center_id   uuid references cost_centers(id),
  created_by       uuid references profiles(id),
  created_at       timestamptz not null default now()
);

create table trips (
  id             uuid primary key default gen_random_uuid(),
  entry_date     date not null,
  driver_id      uuid not null references parties(id),
  vehicle        text,
  from_location  text,
  to_location    text,
  goods          text,
  weight_kg      numeric not null default 0,
  trip_count     integer not null default 1,
  fare_per_trip  numeric not null default 0,
  cost_center_id uuid references cost_centers(id),
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now()
);

create table bhatti_fire_log (
  id          uuid primary key default gen_random_uuid(),
  entry_date  date not null,
  fire_no     text,
  pot_no      text,
  coil_kg     numeric not null default 0,
  bhushi_kg   numeric not null default 0,
  notes       text,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now()
);

-- ============================================================
-- LOANS & ASSETS
-- ============================================================
create table loans (
  id            uuid primary key default gen_random_uuid(),
  reference_id  text unique not null,
  loan_type     text not null check (loan_type in (
                  'received','given','samity','investor','security_deposit')),
  party_id      uuid references parties(id),
  principal     numeric not null check (principal > 0),
  interest_rate numeric not null default 0,
  start_date    date,
  notes         text,
  status        text not null default 'active' check (status in ('active','closed')),
  created_at    timestamptz not null default now()
);

create table assets (
  id            uuid primary key default gen_random_uuid(),
  reference_id  text unique not null,
  name          text not null,
  category      text,
  qty           integer not null default 1,
  location      text,
  status        text not null default 'in_use'
                  check (status in ('in_use','stored','for_sale','sold','scrapped')),
  purchase_date date,
  purchase_cost numeric not null default 0,
  sale_amount   numeric not null default 0,
  notes         text,
  created_at    timestamptz not null default now()
);

-- ============================================================
-- BOOKS CLOSED & PHYSICAL STOCK COUNT
-- ============================================================
create table books_closed (
  id            uuid primary key default gen_random_uuid(),
  closed_up_to  date not null,
  set_by        uuid references profiles(id),
  set_at        timestamptz not null default now()
);

create table physical_stock_counts (
  id           uuid primary key default gen_random_uuid(),
  count_date   date not null,
  item_type    text not null check (item_type in ('product','material')),
  product_id   uuid references products(id),
  material_id  uuid references materials(id),
  counted_qty  numeric not null,
  system_qty   numeric not null,
  difference   numeric generated always as (counted_qty - system_qty) stored,
  notes        text,
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);

-- ============================================================
-- INDEXES for performance
-- ============================================================
create index idx_transactions_entry_date  on transactions(entry_date);
create index idx_transactions_entry_type  on transactions(entry_type);
create index idx_transactions_party_id    on transactions(party_id);
create index idx_transactions_product_id  on transactions(product_id);
create index idx_transactions_is_deleted  on transactions(is_deleted);
create index idx_production_log_date      on production_log(entry_date);
create index idx_audit_log_performed_by   on audit_log(performed_by);
create index idx_audit_log_created_at     on audit_log(created_at);
