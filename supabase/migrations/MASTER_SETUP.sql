-- ============================================================
-- MASTER_SETUP.sql
-- AMA Metal GI Wire Factory — consolidated schema
-- Generated from migrations 001–019 + REBUILD_VIEWS
-- Run as service_role in Supabase SQL Editor
-- ============================================================


-- ============================================================
-- SECTION 1: EXTENSIONS
-- ============================================================

create extension if not exists "pgcrypto";


-- ============================================================
-- SECTION 2: HELPER FUNCTIONS
-- (defined before tables so triggers can reference them)
-- ============================================================

create or replace function fn_today_dhaka()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Dhaka')::date;
$$;

create or replace function fn_is_active(uid uuid)
returns bool language sql stable security definer as $$
  select exists (
    select 1 from profiles
    where id = uid and status = 'active'
  );
$$;

create or replace function fn_is_super_admin(uid uuid)
returns bool language sql stable security definer as $$
  select exists (
    select 1 from profiles
    where id = uid and role = 'super_admin' and status = 'active'
  );
$$;

create or replace function fn_is_admin(uid uuid)
returns bool language sql stable security definer as $$
  select exists (
    select 1 from profiles
    where id = uid and role in ('super_admin','admin') and status = 'active'
  );
$$;

create or replace function fn_has_permission(uid uuid, mod text, action text)
returns bool language plpgsql stable security definer as $$
declare
  r text;
begin
  select role into r from profiles where id = uid and status = 'active';
  if r = 'super_admin' then return true; end if;
  if r is null then return false; end if;
  return exists (
    select 1 from permissions p
    where p.user_id = uid and p.module = mod
      and case action
        when 'view'     then p.can_view
        when 'create'   then p.can_create
        when 'edit'     then p.can_edit
        when 'delete'   then p.can_delete
        when 'backdate' then p.can_backdate
        when 'export'   then p.can_export
        else false
      end
  );
end;
$$;

create or replace function fn_can_backdate(uid uuid)
returns bool language sql stable security definer as $$
  select fn_is_admin(uid)
      or fn_has_permission(uid, 'cashbook', 'backdate');
$$;

-- Saturday-based week start (used by daily attendance)
create or replace function fn_week_start(d date)
returns date language sql immutable as $$
  select d - (extract(dow from d)::int + 1) % 7
$$;

-- Generic updated_at trigger function
create or replace function fn_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;


-- ============================================================
-- SECTION 3: TABLES
-- ============================================================

-- ── profiles ─────────────────────────────────────────────────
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

-- ── permissions ───────────────────────────────────────────────
create table permissions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references profiles(id) on delete cascade,
  module       text not null,
  can_view     bool not null default false,
  can_create   bool not null default false,
  can_edit     bool not null default false,
  can_delete   bool not null default false,
  can_backdate bool not null default false,
  can_export   bool not null default false,
  updated_by   uuid references profiles(id),
  updated_at   timestamptz not null default now(),
  unique (user_id, module)
);

-- ── audit_log ─────────────────────────────────────────────────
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

-- ── master data ───────────────────────────────────────────────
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

create unique index parties_name_unique on parties (lower(trim(name)));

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
  id         uuid primary key default gen_random_uuid(),
  name       text unique not null,
  pl_group   text not null check (pl_group in (
               'repairs_spares','utilities_rent','food','local_transport',
               'truck','wages_expense','office_other','finance')),
  status     text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz not null default now()
);

-- ── transactions (cashbook) ───────────────────────────────────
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
  rate                numeric,
  amount_input        numeric,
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

create sequence txn_seq;

create index idx_transactions_entry_date on transactions(entry_date);
create index idx_transactions_entry_type on transactions(entry_type);
create index idx_transactions_party_id   on transactions(party_id);
create index idx_transactions_product_id on transactions(product_id);
create index idx_transactions_is_deleted on transactions(is_deleted);

-- ── production_log ────────────────────────────────────────────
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
  updated_at        timestamptz not null default now(),
  constraint uq_production_log_date_product unique (entry_date, product_id)
);

create index idx_production_log_date on production_log(entry_date);

-- ── bhatti_log ────────────────────────────────────────────────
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

-- ── workers & payroll ─────────────────────────────────────────
create table workers (
  id                   uuid primary key default gen_random_uuid(),
  party_id             uuid not null references parties(id),
  designation          text,
  pay_type             text not null check (pay_type in ('weekly','monthly')),
  team                 text,
  section              text check (section in ('GI_PRODUCTION','BHATTI','ADMIN')),
  default_duty_minutes integer not null default 480,
  status               text not null default 'active' check (status in ('active','inactive')),
  created_at           timestamptz not null default now()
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
  id                uuid primary key default gen_random_uuid(),
  week_start        date not null,
  week_end          date not null,
  worker_id         uuid not null references workers(id),
  days_worked       numeric not null default 0,
  friday_extra_days numeric not null default 0,
  bonus             numeric not null default 0,
  created_by        uuid references profiles(id),
  created_at        timestamptz not null default now(),
  unique (worker_id, week_start)
);

create table attendance_monthly (
  id          uuid primary key default gen_random_uuid(),
  month       date not null,
  worker_id   uuid not null references workers(id),
  absent_days numeric not null default 0,
  bonus       numeric not null default 0,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  unique (worker_id, month)
);

-- ── daily attendance (migration 019) ─────────────────────────
create table if not exists daily_attendance (
  id                   uuid        primary key default gen_random_uuid(),
  attendance_date      date        not null,
  worker_id            uuid        not null references workers(id) on delete restrict,
  is_present           boolean     not null default false,
  hours_worked_minutes integer,
  is_holiday           boolean     not null default false,
  note                 text,
  created_by           uuid        not null references profiles(id),
  created_at           timestamptz not null default now(),
  updated_by           uuid        references profiles(id),
  updated_at           timestamptz not null default now(),
  unique (worker_id, attendance_date)
);

create index if not exists idx_daily_attendance_date
  on daily_attendance (attendance_date);
create index if not exists idx_daily_attendance_worker_date
  on daily_attendance (worker_id, attendance_date);

create table if not exists worker_overtime_policy (
  id                     uuid    primary key default gen_random_uuid(),
  worker_id              uuid    not null references workers(id) on delete restrict,
  effective_from         date    not null,
  weekly_regular_minutes integer not null default 2880,
  overtime_multiplier    numeric not null default 2.0,
  created_by             uuid    references profiles(id),
  created_at             timestamptz not null default now(),
  unique (worker_id, effective_from)
);

create table if not exists weekly_payroll_snapshots (
  id                uuid        primary key default gen_random_uuid(),
  week_start        date        not null,
  week_end          date        not null,
  worker_id         uuid        not null references workers(id),
  section           text,
  regular_wage      numeric     not null default 0,
  overtime_wage     numeric     not null default 0,
  bonus             numeric     not null default 0,
  gross_wage        numeric     not null default 0,
  advance_deduction numeric     not null default 0,
  other_deductions  numeric     not null default 0,
  net_payable       numeric     not null default 0,
  status            text        not null default 'draft'
                    check (status in ('draft','approved','partially_paid','fully_paid','locked')),
  approved_by       uuid        references profiles(id),
  approved_at       timestamptz,
  notes             text,
  created_by        uuid        not null references profiles(id),
  created_at        timestamptz not null default now(),
  updated_by        uuid        references profiles(id),
  updated_at        timestamptz not null default now(),
  unique (worker_id, week_start)
);

-- ── outside labour / trips / bhatti fire log ─────────────────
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

-- ── loans & assets ────────────────────────────────────────────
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

-- ── books closed & physical stock count ──────────────────────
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

create index idx_audit_log_performed_by on audit_log(performed_by);
create index idx_audit_log_created_at   on audit_log(created_at);


-- ============================================================
-- SECTION 4: TRIGGERS
-- ============================================================

-- Auto-create profile on new auth user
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

-- Guard super_admin: prevent demotion, deactivation, deletion, duplication
create or replace function guard_super_admin()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and new.role = 'super_admin' then
    if exists (select 1 from profiles where role = 'super_admin') then
      raise exception 'Only one super_admin allowed';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if old.role = 'super_admin' and new.role <> 'super_admin' then
      raise exception 'Cannot demote super_admin';
    end if;
    if old.role = 'super_admin' and new.status <> 'active' then
      raise exception 'Cannot deactivate or delete super_admin';
    end if;
  end if;
  if tg_op = 'DELETE' and old.role = 'super_admin' then
    raise exception 'Cannot delete super_admin';
  end if;
  new.updated_at = now();
  return new;
end;
$$;

create trigger tg_guard_super_admin
  before insert or update or delete on profiles
  for each row execute procedure guard_super_admin();

-- Auto txn_no: TXN-YYYYMMDD-NNNN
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

-- updated_at triggers for daily attendance tables
drop trigger if exists tg_daily_attendance_updated_at on daily_attendance;
create trigger tg_daily_attendance_updated_at
  before update on daily_attendance
  for each row execute function fn_set_updated_at();

drop trigger if exists tg_weekly_payroll_snapshots_updated_at on weekly_payroll_snapshots;
create trigger tg_weekly_payroll_snapshots_updated_at
  before update on weekly_payroll_snapshots
  for each row execute function fn_set_updated_at();


-- ============================================================
-- SECTION 5: ROW LEVEL SECURITY
-- ============================================================

alter table profiles               enable row level security;
alter table permissions            enable row level security;
alter table audit_log              enable row level security;
alter table payment_accounts       enable row level security;
alter table cost_centers           enable row level security;
alter table parties                enable row level security;
alter table products               enable row level security;
alter table materials              enable row level security;
alter table expense_items          enable row level security;
alter table transactions           enable row level security;
alter table production_log         enable row level security;
alter table bhatti_log             enable row level security;
alter table workers                enable row level security;
alter table salary_history         enable row level security;
alter table attendance_weekly      enable row level security;
alter table attendance_monthly     enable row level security;
alter table daily_attendance       enable row level security;
alter table worker_overtime_policy enable row level security;
alter table weekly_payroll_snapshots enable row level security;
alter table outside_labour_bills   enable row level security;
alter table trips                  enable row level security;
alter table bhatti_fire_log        enable row level security;
alter table loans                  enable row level security;
alter table assets                 enable row level security;
alter table books_closed           enable row level security;
alter table physical_stock_counts  enable row level security;

-- profiles
create policy "profiles_select" on profiles for select
  using (auth.uid() = id or fn_is_admin(auth.uid()));
create policy "profiles_update_self" on profiles for update
  using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_update_admin" on profiles for update
  using (fn_is_admin(auth.uid()));
create policy "profiles_insert_trigger" on profiles for insert
  with check (true);

-- permissions
create policy "permissions_select" on permissions for select
  using (user_id = auth.uid() or fn_is_admin(auth.uid()));
create policy "permissions_all_super_admin" on permissions for all
  using (fn_is_super_admin(auth.uid()));

-- audit_log
create policy "audit_log_select" on audit_log for select
  using (fn_is_admin(auth.uid()));
create policy "audit_log_insert" on audit_log for insert
  with check (fn_is_active(auth.uid()));

-- master data — write open to admin (migration 013 upgrade)
create policy "payment_accounts_select" on payment_accounts for select
  using (fn_is_active(auth.uid()));
create policy "payment_accounts_write" on payment_accounts for all
  using (fn_is_admin(auth.uid()));

create policy "cost_centers_select" on cost_centers for select
  using (fn_is_active(auth.uid()));
create policy "cost_centers_write" on cost_centers for all
  using (fn_is_admin(auth.uid()));

create policy "parties_select" on parties for select
  using (fn_is_active(auth.uid()));
create policy "parties_write" on parties for all
  using (fn_is_admin(auth.uid()));

create policy "products_select" on products for select
  using (fn_is_active(auth.uid()));
create policy "products_write" on products for all
  using (fn_is_admin(auth.uid()));

create policy "materials_select" on materials for select
  using (fn_is_active(auth.uid()));
create policy "materials_write" on materials for all
  using (fn_is_admin(auth.uid()));

create policy "expense_items_select" on expense_items for select
  using (fn_is_active(auth.uid()));
create policy "expense_items_write" on expense_items for all
  using (fn_is_admin(auth.uid()));

-- transactions
create policy "txn_select" on transactions for select
  using (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'cashbook', 'view')
    and (is_deleted = false or fn_is_admin(auth.uid()))
  );
create policy "txn_insert" on transactions for insert
  with check (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'cashbook', 'create')
    and (fn_can_backdate(auth.uid()) or entry_date = fn_today_dhaka())
    and entry_date <= fn_today_dhaka()
    and (
      not exists (select 1 from books_closed)
      or fn_is_super_admin(auth.uid())
      or entry_date > (select max(closed_up_to) from books_closed)
    )
  );
create policy "txn_update" on transactions for update
  using (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'cashbook', 'edit')
    and is_deleted = false
  )
  with check (
    entry_date <= fn_today_dhaka()
    and (fn_can_backdate(auth.uid()) or entry_date = fn_today_dhaka())
  );
create policy "txn_delete" on transactions for update
  using (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'cashbook', 'delete')
  );

-- production_log
create policy "production_select" on production_log for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'production', 'view'));
create policy "production_insert" on production_log for insert
  with check (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'production', 'create')
    and (fn_can_backdate(auth.uid()) or entry_date = fn_today_dhaka())
    and entry_date <= fn_today_dhaka()
  );
create policy "production_update" on production_log for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'production', 'edit'));

-- bhatti_log
create policy "bhatti_log_select" on bhatti_log for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'view'));
create policy "bhatti_log_insert" on bhatti_log for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'create'));
create policy "bhatti_log_update" on bhatti_log for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'edit'));

-- workers & payroll
create policy "workers_select" on workers for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'view'));
create policy "workers_write" on workers for all
  using (fn_is_admin(auth.uid()));

create policy "salary_history_select" on salary_history for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'view'));
create policy "salary_history_write" on salary_history for all
  using (fn_is_admin(auth.uid()));

create policy "attendance_weekly_select" on attendance_weekly for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'view'));
create policy "attendance_weekly_insert" on attendance_weekly for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'create'));
create policy "attendance_weekly_update" on attendance_weekly for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'edit'));

create policy "attendance_monthly_select" on attendance_monthly for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'view'));
create policy "attendance_monthly_insert" on attendance_monthly for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'create'));
create policy "attendance_monthly_update" on attendance_monthly for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'edit'));

-- daily_attendance (migration 019)
create policy "daily_att_select" on daily_attendance for select
  using (fn_is_active(auth.uid()));
create policy "daily_att_insert" on daily_attendance for insert
  with check (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'workers_payroll', 'create')
  );
create policy "daily_att_update" on daily_attendance for update
  using (
    fn_is_active(auth.uid())
    and (
      (attendance_date >= fn_week_start(fn_today_dhaka())
        and fn_has_permission(auth.uid(), 'workers_payroll', 'edit'))
      or
      (attendance_date < fn_week_start(fn_today_dhaka())
        and exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin')))
    )
  );
create policy "daily_att_delete" on daily_attendance for delete
  using (
    fn_is_active(auth.uid())
    and exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
  );

create policy "ot_policy_select" on worker_overtime_policy for select
  using (fn_is_active(auth.uid()));
create policy "ot_policy_manage" on worker_overtime_policy for all
  using (
    fn_is_active(auth.uid())
    and exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
  );

create policy "snapshot_select" on weekly_payroll_snapshots for select
  using (fn_is_active(auth.uid()));
create policy "snapshot_manage" on weekly_payroll_snapshots for all
  using (
    fn_is_active(auth.uid())
    and exists (select 1 from profiles where id = auth.uid() and role in ('super_admin','admin'))
  );

-- outside_labour / trips / bhatti_fire_log
create policy "outside_labour_bills_select" on outside_labour_bills for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'outside_labour', 'view'));
create policy "outside_labour_bills_insert" on outside_labour_bills for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'outside_labour', 'create'));
create policy "outside_labour_bills_update" on outside_labour_bills for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'outside_labour', 'edit'));

create policy "trips_select" on trips for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'trips', 'view'));
create policy "trips_insert" on trips for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'trips', 'create'));
create policy "trips_update" on trips for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'trips', 'edit'));

create policy "bhatti_fire_log_select" on bhatti_fire_log for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'view'));
create policy "bhatti_fire_log_insert" on bhatti_fire_log for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'create'));

-- loans & assets
create policy "loans_select" on loans for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'loans', 'view'));
create policy "loans_write" on loans for all
  using (fn_is_admin(auth.uid()));

create policy "assets_select" on assets for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'assets', 'view'));
create policy "assets_write" on assets for all
  using (fn_is_admin(auth.uid()));

-- books_closed
create policy "books_closed_select" on books_closed for select
  using (fn_is_active(auth.uid()));
create policy "books_closed_write" on books_closed for all
  using (fn_is_admin(auth.uid()));

-- physical_stock_counts
create policy "stock_counts_select" on physical_stock_counts for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'stock', 'view'));
create policy "stock_counts_insert" on physical_stock_counts for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'stock', 'create'));


-- ============================================================
-- SECTION 6: VIEWS
-- (Drop in reverse-dependency order then recreate latest versions)
-- ============================================================

drop view if exists v_integrity_checks         cascade;
drop view if exists v_dashboard                cascade;
drop view if exists v_weekly_wage_summary      cascade;
drop view if exists v_weekly_wage_bill         cascade;
drop view if exists v_daily_wage               cascade;
drop view if exists v_weekly_payroll           cascade;
drop view if exists v_monthly_payroll          cascade;
drop view if exists v_outside_labour_ledger    cascade;
drop view if exists v_driver_ledger            cascade;
drop view if exists v_bhatti_owner_ledger      cascade;
drop view if exists v_worker_ledger            cascade;
drop view if exists v_customer_summary         cascade;
drop view if exists v_supplier_summary         cascade;
drop view if exists v_customer_ledger          cascade;
drop view if exists v_supplier_ledger          cascade;
drop view if exists v_investor_ledger          cascade;
drop view if exists v_loan_outstanding         cascade;
drop view if exists v_production_monthly       cascade;
drop view if exists v_production_daily         cascade;
drop view if exists v_production_log           cascade;
drop view if exists v_bhatti_statement         cascade;
drop view if exists v_product_stock            cascade;
drop view if exists v_material_stock           cascade;
drop view if exists v_production_derived       cascade;
drop view if exists v_pending_rates            cascade;
drop view if exists v_material_avg_cost        cascade;
drop view if exists v_product_avg_cost         cascade;
drop view if exists v_cash_position            cascade;
drop view if exists v_cashbook                 cascade;

-- ── v_cashbook ────────────────────────────────────────────────
create or replace view v_cashbook as
select
  t.*,
  coalesce(
    t.amount_input,
    case when t.rate is not null
      then greatest(t.qty_in_kg, t.qty_out_kg) * t.rate
      else 0
    end
  ) as gross,
  coalesce(
    t.amount_input,
    case when t.rate is not null
      then greatest(t.qty_in_kg, t.qty_out_kg) * t.rate
      else 0
    end
  ) - t.discount as net,
  case when t.entry_type in (
    'sale','customer_collection','customer_advance','other_receipt',
    'other_income','opening_balance','loan_received'
  ) and t.payment_account_id is not null
  then coalesce(t.amount_input,
    case when t.rate is not null then greatest(t.qty_in_kg,t.qty_out_kg)*t.rate else 0 end
  ) - t.discount
  else 0 end as cash_in,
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

-- ── v_cash_position ───────────────────────────────────────────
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

-- ── v_product_avg_cost ────────────────────────────────────────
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

-- ── v_material_avg_cost ───────────────────────────────────────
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

-- ── v_pending_rates ───────────────────────────────────────────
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

-- ── v_production_derived (006 fixed version: type-based BW calc) ──
create or replace view v_production_derived as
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
      then pl.output_kg - pl.lead_kg
    else
      pl.output_kg * (1.0 - pr.coating_kg_per_1000 / 1000.0)
  end as bw_used_kg
from production_log pl
join  products pr on pr.id = pl.product_id
left join products sp on sp.id = pl.source_product_id;

-- ── v_material_stock (006 fixed: separate zinc vs lead by type) ──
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
  coating_used as (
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
  m.id, m.name, m.unit, m.category, m.status,
  m.opening_qty + coalesce(ti.qty,0) - coalesce(to2.qty,0) - coalesce(cu.qty,0) as stock_qty,
  coalesce(ac.avg_cost, m.opening_rate) as avg_cost,
  (m.opening_qty + coalesce(ti.qty,0) - coalesce(to2.qty,0) - coalesce(cu.qty,0))
    * coalesce(ac.avg_cost, m.opening_rate) as stock_value,
  (m.opening_qty + coalesce(ti.qty,0) - coalesce(to2.qty,0) - coalesce(cu.qty,0)) < 0 as is_negative
from materials m
left join txn_in              ti  on ti.material_id  = m.id
left join txn_out             to2 on to2.material_id = m.id
left join coating_used        cu  on cu.material_id  = m.id
left join v_material_avg_cost ac  on ac.material_id  = m.id;

-- ── v_product_stock ───────────────────────────────────────────
create or replace view v_product_stock as
with
  opening as (select id as product_id, opening_qty as qty from products),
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
    from v_production_derived group by source_product_id
  ),
  prod_in as (
    select product_id, sum(output_kg) as qty from production_log group by product_id
  ),
  bhatti_sent as (
    select product_id, sum(sent_kg) as qty from bhatti_log group by product_id
  ),
  bhatti_returned as (
    select product_id, sum(returned_kg) as qty from bhatti_log group by product_id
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

-- ── v_production_log (006) ────────────────────────────────────
create or replace view v_production_log as
select
  pd.*,
  pd.lead_kg  as coating_used_kg,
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

-- ── v_production_daily ────────────────────────────────────────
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

-- ── v_production_monthly ──────────────────────────────────────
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

-- ── v_bhatti_statement ────────────────────────────────────────
create or replace view v_bhatti_statement as
select
  bl.id, bl.send_date, bl.return_date, bl.status,
  p.id   as owner_id,
  p.name as owner_name,
  pr.code as product_code,
  bl.sent_kg, bl.returned_kg,
  bl.sent_kg - bl.returned_kg as at_bhatti_kg,
  bl.rate_per_kg,
  bl.sent_kg * coalesce(bl.rate_per_kg,0) as bill,
  coalesce((
    select sum(coalesce(t.amount_input, coalesce(t.rate,0)) - t.discount)
    from transactions t
    where t.party_id = bl.bhatti_owner_id
      and t.entry_type in ('outside_labour_payment','outside_labour_advance','wage_payment')
      and t.is_deleted = false
  ), 0) as paid
from bhatti_log bl
join parties  p  on p.id  = bl.bhatti_owner_id
join products pr on pr.id = bl.product_id;

-- ── v_supplier_ledger (018 authoritative) ────────────────────
create or replace view v_supplier_ledger as
select
  p.id as party_id, p.name as party_name,
  p.id as id,
  ('OPN-' || left(p.id::text, 8)) as txn_no,
  p.created_at::date as entry_date,
  'opening_balance'::text as entry_type,
  'প্রারম্ভিক ব্যালেন্স'::text as description,
  'confirmed'::text as rate_status,
  p.opening_due as debit, 0::numeric as credit
from parties p
where p.type = 'supplier' and p.opening_due > 0
union all
select
  p.id as party_id, p.name as party_name,
  t.id as id, t.txn_no, t.entry_date, t.entry_type, t.description, t.rate_status,
  case when t.entry_type = 'purchase'
    then coalesce(t.amount_input, greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate,0))
         - coalesce(t.discount,0)
    else 0
  end as debit,
  case when t.entry_type in ('purchase_payment','supplier_advance','purchase_discount')
    then coalesce(t.amount_input, greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate,0))
         - coalesce(t.discount,0)
    else 0
  end as credit
from parties p
join transactions t on t.party_id = p.id and t.is_deleted = false
where p.type = 'supplier'
  and t.entry_type in ('purchase','purchase_payment','supplier_advance','purchase_discount');

-- ── v_customer_ledger (018 authoritative) ────────────────────
create or replace view v_customer_ledger as
select
  p.id as party_id, p.name as party_name, p.credit_limit,
  p.id as id,
  ('OPN-' || left(p.id::text, 8)) as txn_no,
  p.created_at::date as entry_date,
  'opening_balance'::text as entry_type,
  'প্রারম্ভিক ব্যালেন্স'::text as description,
  'confirmed'::text as rate_status,
  p.opening_due as debit, 0::numeric as credit
from parties p
where p.type = 'customer' and p.opening_due > 0
union all
select
  p.id as party_id, p.name as party_name, p.credit_limit,
  t.id as id, t.txn_no, t.entry_date, t.entry_type, t.description, t.rate_status,
  case when t.entry_type = 'sale'
    then coalesce(t.amount_input, t.qty_out_kg * coalesce(t.rate,0)) - coalesce(t.discount,0)
    else 0
  end as debit,
  case when t.entry_type in ('customer_collection','customer_advance','sales_discount','sales_return')
    then coalesce(t.amount_input, greatest(t.qty_in_kg, t.qty_out_kg, 0) * coalesce(t.rate,0))
         - coalesce(t.discount,0)
    else 0
  end as credit
from parties p
join transactions t on t.party_id = p.id and t.is_deleted = false
where p.type = 'customer'
  and t.entry_type in ('sale','customer_collection','customer_advance','sales_discount','sales_return');

-- ── v_supplier_summary (018 authoritative) ───────────────────
create or replace view v_supplier_summary as
select
  p.id as party_id, p.name as party_name, p.phone, p.address, p.status,
  coalesce(sum(sl.debit),0)  as total_debit,
  coalesce(sum(sl.credit),0) as total_credit,
  coalesce(sum(sl.debit),0) - coalesce(sum(sl.credit),0) as balance,
  max(sl.entry_date) as last_txn_date,
  count(case when sl.entry_type = 'purchase' then 1 end) as purchase_count
from parties p
left join v_supplier_ledger sl on sl.party_id = p.id
where p.type = 'supplier'
group by p.id, p.name, p.phone, p.address, p.status;

-- ── v_customer_summary (018 authoritative, active_orders=0) ──
create or replace view v_customer_summary as
select
  p.id as party_id, p.name as party_name, p.phone, p.address, p.status, p.credit_limit,
  coalesce(sum(cl.debit),0)  as total_debit,
  coalesce(sum(cl.credit),0) as total_credit,
  coalesce(sum(cl.debit),0) - coalesce(sum(cl.credit),0) as balance,
  max(cl.entry_date) as last_txn_date,
  0::bigint as active_orders
from parties p
left join v_customer_ledger cl on cl.party_id = p.id
where p.type = 'customer'
group by p.id, p.name, p.phone, p.address, p.status, p.credit_limit;

-- ── v_worker_ledger (014 fixed version) ──────────────────────
create or replace view v_worker_ledger as
select
  w.id as worker_id, p.id as party_id, p.name as worker_name,
  w.pay_type, w.status as worker_status,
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
  ), 0) as total_bill,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation') and t.is_deleted = false
  ), 0) as total_paid,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type = 'worker_advance' and t.is_deleted = false
  ), 0) as total_advance,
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
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation') and t.is_deleted = false
    ), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type = 'worker_advance' and t.is_deleted = false
    ), 0) as balance
from workers w join parties p on p.id = w.party_id;

-- ── v_weekly_payroll ──────────────────────────────────────────
create or replace view v_weekly_payroll as
select
  aw.worker_id, p.name as worker_name,
  aw.week_start, aw.week_end,
  sh.salary / sh.paid_days_per_week as daily_rate,
  aw.days_worked, aw.friday_extra_days, aw.bonus,
  (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus as bill,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and t.entry_date between aw.week_start and aw.week_end and t.is_deleted = false
  ), 0) as cash_paid,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type = 'worker_advance'
      and t.entry_date between aw.week_start and aw.week_end and t.is_deleted = false
  ), 0) as advance,
  ((aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation','worker_advance')
        and t.entry_date between aw.week_start and aw.week_end and t.is_deleted = false
    ), 0) as balance
from attendance_weekly aw
join workers  w on w.id = aw.worker_id
join parties  p on p.id = w.party_id
join lateral (
  select salary, paid_days_per_week from salary_history sh2
  where sh2.worker_id = aw.worker_id and sh2.effective_from <= aw.week_end
  order by sh2.effective_from desc limit 1
) sh on true;

-- ── v_monthly_payroll (014 fixed: consistent absent-day formula) ──
create or replace view v_monthly_payroll as
select
  am.worker_id, p.name as worker_name, am.month, sh.salary,
  am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) as absent_deduct,
  am.bonus,
  sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus as bill,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type in ('wage_payment','worker_bonus','worker_donation')
      and date_trunc('month', t.entry_date) = am.month and t.is_deleted = false
  ), 0) as cash_paid,
  (sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('wage_payment','worker_bonus','worker_donation','worker_advance')
        and date_trunc('month', t.entry_date) = am.month and t.is_deleted = false
    ), 0) as balance
from attendance_monthly am
join workers  w on w.id = am.worker_id
join parties  p on p.id = w.party_id
join lateral (
  select salary, work_days_per_week from salary_history sh2
  where sh2.worker_id = am.worker_id
    and sh2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
  order by sh2.effective_from desc limit 1
) sh on true;

-- ── v_outside_labour_ledger ───────────────────────────────────
create or replace view v_outside_labour_ledger as
select
  p.id as party_id, p.name as party_name, p.phone, p.status,
  coalesce(bills.total_bill, 0) as total_bill,
  coalesce(pays.total_paid, 0)  as total_paid,
  coalesce(bills.total_bill, 0) - coalesce(pays.total_paid, 0) as balance
from parties p
left join (
  select party_id,
    sum(case when lump_sum > 0 then lump_sum else days * rate end) as total_bill
  from outside_labour_bills group by party_id
) bills on bills.party_id = p.id
left join (
  select party_id,
    sum(coalesce(amount_input,
      greatest(coalesce(qty_in_kg,0),coalesce(qty_out_kg,0),0)*coalesce(rate,0)
    ) - coalesce(discount,0)) as total_paid
  from transactions
  where entry_type in ('outside_labour_payment','outside_labour_advance') and is_deleted = false
  group by party_id
) pays on pays.party_id = p.id
where p.type = 'outside_labour';

-- ── v_driver_ledger ───────────────────────────────────────────
create or replace view v_driver_ledger as
select
  p.id as party_id, p.name as party_name, p.phone, p.status,
  coalesce(fare.total_fare, 0) as total_fare,
  coalesce(pays.total_paid, 0) as total_paid,
  coalesce(fare.total_fare, 0) - coalesce(pays.total_paid, 0) as balance
from parties p
left join (
  select driver_id as party_id, sum(trip_count * fare_per_trip) as total_fare
  from trips group by driver_id
) fare on fare.party_id = p.id
left join (
  select party_id,
    sum(coalesce(amount_input,
      greatest(coalesce(qty_in_kg,0),coalesce(qty_out_kg,0),0)*coalesce(rate,0)
    ) - coalesce(discount,0)) as total_paid
  from transactions
  where entry_type in ('other_payment','job_work_payment','wage_payment','outside_labour_payment')
    and is_deleted = false
  group by party_id
) pays on pays.party_id = p.id
where p.type = 'driver';

-- ── v_bhatti_owner_ledger ─────────────────────────────────────
create or replace view v_bhatti_owner_ledger as
select
  p.id as party_id, p.name as party_name,
  coalesce(sum(bl.sent_kg), 0) as total_sent_kg,
  coalesce(sum(case when bl.status = 'closed' then 0 else bl.sent_kg - bl.returned_kg end), 0) as total_at_bhatti_kg,
  coalesce(sum(bl.returned_kg), 0) as total_returned_kg,
  coalesce(sum(case when bl.status = 'closed' then bl.sent_kg - bl.returned_kg else 0 end), 0) as total_loss_kg,
  coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg,0)), 0) as total_bill,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type in ('job_work_payment','outside_labour_payment','outside_labour_advance')
      and t.is_deleted = false
  ), 0) as total_paid,
  coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg,0)), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('job_work_payment','outside_labour_payment','outside_labour_advance')
        and t.is_deleted = false
    ), 0) as balance
from parties p
left join bhatti_log bl on bl.bhatti_owner_id = p.id
where p.type = 'bhatti_owner'
group by p.id, p.name;

-- ── v_loan_outstanding ────────────────────────────────────────
create or replace view v_loan_outstanding as
select
  l.id, l.reference_id, l.loan_type, l.principal,
  l.interest_rate, l.start_date, l.status, l.notes,
  l.party_id, p.name as party_name, p.phone as party_phone,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.reference = l.reference_id
      and t.entry_type in ('loan_installment','other_payment','other_receipt')
      and t.is_deleted = false
  ), 0) as installments_paid,
  l.principal - coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.reference = l.reference_id
      and t.entry_type in ('loan_installment','other_payment','other_receipt')
      and t.is_deleted = false
  ), 0) as outstanding
from loans l
left join parties p on p.id = l.party_id;

-- ── v_investor_ledger ─────────────────────────────────────────
create or replace view v_investor_ledger as
select
  p.id as party_id, p.name as party_name, p.phone, p.status,
  coalesce((select sum(principal) from loans where party_id = p.id and loan_type = 'investor'), 0) as capital,
  coalesce((select interest_rate from loans where party_id = p.id and loan_type = 'investor'
    order by start_date desc nulls last limit 1), 0) as interest_rate,
  coalesce((
    select sum(coalesce(t.amount_input,
      greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
    ) - coalesce(t.discount,0))
    from transactions t where t.party_id = p.id
      and t.entry_type in ('loan_installment','other_payment','other_expense') and t.is_deleted = false
  ), 0) as total_paid,
  coalesce((select sum(principal) from loans where party_id = p.id and loan_type = 'investor'), 0)
  - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t where t.party_id = p.id
        and t.entry_type in ('loan_installment','other_payment','other_expense') and t.is_deleted = false
    ), 0) as balance
from parties p where p.type = 'investor';

-- ── v_daily_wage (019) ────────────────────────────────────────
drop view if exists v_daily_wage cascade;
create view v_daily_wage as
select
  da.id, da.attendance_date, da.worker_id,
  p.name as worker_name, w.section, w.default_duty_minutes,
  da.is_present, da.is_holiday,
  case when da.is_present
    then coalesce(da.hours_worked_minutes, w.default_duty_minutes)
    else 0
  end as actual_minutes,
  coalesce((
    select sh.salary / nullif(sh.paid_days_per_week, 0)
    from salary_history sh where sh.worker_id = da.worker_id
      and sh.effective_from <= da.attendance_date
    order by sh.effective_from desc limit 1
  ), 0) as daily_rate,
  case when da.is_present and w.default_duty_minutes > 0
    then coalesce(da.hours_worked_minutes, w.default_duty_minutes)::numeric / w.default_duty_minutes
    else 0
  end as attendance_equiv,
  case when da.is_present and w.default_duty_minutes > 0
    then coalesce((
           select sh.salary / nullif(sh.paid_days_per_week, 0)
           from salary_history sh where sh.worker_id = da.worker_id
             and sh.effective_from <= da.attendance_date
           order by sh.effective_from desc limit 1
         ), 0)
         * (coalesce(da.hours_worked_minutes, w.default_duty_minutes)::numeric / w.default_duty_minutes)
    else 0
  end as earned_wage,
  da.note
from daily_attendance da
join workers  w on w.id  = da.worker_id
join parties  p on p.id  = w.party_id;

-- ── v_weekly_wage_bill (019) ──────────────────────────────────
drop view if exists v_weekly_wage_bill cascade;
create view v_weekly_wage_bill as
with
att as (
  select
    da.worker_id,
    fn_week_start(da.attendance_date) as week_start,
    da.attendance_date, da.is_present, da.is_holiday,
    case when da.is_present then coalesce(da.hours_worked_minutes, w.default_duty_minutes) else 0 end as actual_minutes,
    w.default_duty_minutes, w.section
  from daily_attendance da join workers w on w.id = da.worker_id
  where w.pay_type = 'weekly'
),
week_agg as (
  select
    worker_id, week_start, week_start + 6 as week_end, section, default_duty_minutes,
    count(case when is_present then 1 end)::numeric as total_days,
    sum(case when is_present then actual_minutes else 0 end) as total_minutes,
    max(case when (attendance_date - week_start) = 0 and is_present then actual_minutes else 0 end) as sat_minutes,
    max(case when (attendance_date - week_start) = 1 and is_present then actual_minutes else 0 end) as sun_minutes,
    max(case when (attendance_date - week_start) = 2 and is_present then actual_minutes else 0 end) as mon_minutes,
    max(case when (attendance_date - week_start) = 3 and is_present then actual_minutes else 0 end) as tue_minutes,
    max(case when (attendance_date - week_start) = 4 and is_present then actual_minutes else 0 end) as wed_minutes,
    max(case when (attendance_date - week_start) = 5 and is_present then actual_minutes else 0 end) as thu_minutes,
    max(case when (attendance_date - week_start) = 6 and is_present then actual_minutes else 0 end) as fri_minutes
  from att group by worker_id, week_start, section, default_duty_minutes
),
payroll as (
  select
    wa.*, p.name as worker_name,
    sh.salary, sh.work_days_per_week, sh.paid_days_per_week,
    round(sh.salary / nullif(sh.paid_days_per_week,0), 4) as daily_rate,
    sh.salary as full_attendance_wage,
    coalesce(op.weekly_regular_minutes, wa.default_duty_minutes * sh.work_days_per_week) as regular_weekly_minutes,
    coalesce(op.overtime_multiplier, 2.0) as overtime_multiplier
  from week_agg wa
  join workers  w on w.id  = wa.worker_id
  join parties  p on p.id  = w.party_id
  join lateral (
    select salary, work_days_per_week, paid_days_per_week from salary_history sh2
    where sh2.worker_id = wa.worker_id and sh2.effective_from <= wa.week_end
    order by sh2.effective_from desc limit 1
  ) sh on true
  left join lateral (
    select weekly_regular_minutes, overtime_multiplier from worker_overtime_policy op2
    where op2.worker_id = wa.worker_id and op2.effective_from <= wa.week_end
    order by op2.effective_from desc limit 1
  ) op on true
),
wages as (
  select p.*,
    least(p.total_minutes, p.regular_weekly_minutes) as regular_minutes,
    greatest(0, p.total_minutes - p.regular_weekly_minutes) as overtime_minutes,
    case when p.regular_weekly_minutes > 0
      then round(least(p.total_minutes, p.regular_weekly_minutes)::numeric / p.regular_weekly_minutes, 6)
      else 0 end as attendance_equiv,
    case when p.regular_weekly_minutes > 0
      then round(least(p.total_minutes, p.regular_weekly_minutes)::numeric / p.regular_weekly_minutes * p.salary, 2)
      else 0 end as regular_wage,
    case when p.regular_weekly_minutes > 0 and p.total_minutes > p.regular_weekly_minutes
      then round(greatest(0, p.total_minutes - p.regular_weekly_minutes)::numeric
                 / p.regular_weekly_minutes * p.salary * p.overtime_multiplier, 2)
      else 0 end as overtime_wage,
    coalesce((select aw.bonus from attendance_weekly aw
      where aw.worker_id = p.worker_id and aw.week_start = p.week_start), 0) as bonus
  from payroll p
),
fin as (
  select w.*,
    w.regular_wage + w.overtime_wage + w.bonus as gross_wage,
    coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t join parties pp on pp.id = t.party_id
      join workers ww on ww.party_id = pp.id and ww.id = w.worker_id
      where t.entry_type = 'worker_advance' and t.entry_date between w.week_start and w.week_end
        and t.is_deleted = false
    ), 0) as advance_deduction,
    coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t join parties pp on pp.id = t.party_id
      join workers ww on ww.party_id = pp.id and ww.id = w.worker_id
      where t.entry_type in ('wage_payment','worker_bonus','worker_donation')
        and t.entry_date between w.week_start and w.week_end and t.is_deleted = false
    ), 0) as total_paid,
    coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t join parties pp on pp.id = t.party_id
      join workers ww on ww.party_id = pp.id and ww.id = w.worker_id
      where t.entry_type = 'worker_advance' and t.is_deleted = false
    ), 0)
    - coalesce((
      select sum(coalesce(t.amount_input,
        greatest(coalesce(t.qty_in_kg,0),coalesce(t.qty_out_kg,0),0)*coalesce(t.rate,0)
      ) - coalesce(t.discount,0))
      from transactions t join parties pp on pp.id = t.party_id
      join workers ww on ww.party_id = pp.id and ww.id = w.worker_id
      where t.entry_type = 'worker_advance_adjustment' and t.is_deleted = false
    ), 0) as advance_balance_total
  from wages w
)
select
  fin.worker_id, fin.worker_name,
  coalesce(fin.section, 'অজানা') as section,
  fin.week_start, fin.week_end, fin.default_duty_minutes,
  fin.full_attendance_wage, fin.daily_rate,
  fin.sat_minutes, fin.sun_minutes, fin.mon_minutes, fin.tue_minutes,
  fin.wed_minutes, fin.thu_minutes, fin.fri_minutes,
  fin.total_days, fin.total_minutes, fin.regular_weekly_minutes,
  fin.regular_minutes, fin.overtime_minutes, fin.attendance_equiv,
  fin.overtime_multiplier, fin.regular_wage, fin.overtime_wage,
  fin.bonus, fin.gross_wage, fin.advance_deduction,
  0::numeric as other_deductions,
  round(fin.gross_wage - fin.advance_deduction, 2) as net_payable,
  fin.total_paid,
  round(fin.gross_wage - fin.advance_deduction - fin.total_paid, 2) as outstanding,
  fin.advance_balance_total,
  case
    when fin.total_paid = 0 and fin.gross_wage = 0 then 'কোনো বিল নেই'
    when fin.total_paid = 0                         then 'অপরিশোধিত'
    when fin.total_paid < round(fin.gross_wage - fin.advance_deduction, 2) then 'আংশিক পরিশোধ'
    else 'সম্পূর্ণ পরিশোধ'
  end as payment_status
from fin;

-- ── v_weekly_wage_summary (019) ───────────────────────────────
drop view if exists v_weekly_wage_summary cascade;
create view v_weekly_wage_summary as
select
  week_start, week_end, section,
  count(distinct worker_id)   as worker_count,
  sum(total_days)             as total_working_days,
  sum(total_minutes)          as total_worked_minutes,
  sum(regular_minutes)        as total_regular_minutes,
  sum(overtime_minutes)       as total_overtime_minutes,
  sum(regular_wage)           as total_regular_wages,
  sum(overtime_wage)          as total_overtime_wages,
  sum(bonus)                  as total_bonus,
  sum(gross_wage)             as total_gross_wages,
  sum(advance_deduction)      as total_advance_deductions,
  sum(net_payable)            as total_net_payable,
  sum(total_paid)             as total_paid,
  sum(outstanding)            as total_outstanding
from v_weekly_wage_bill
group by week_start, week_end, section;

-- ── v_integrity_checks ────────────────────────────────────────
create or replace view v_integrity_checks as
select 'purchase_no_rate' as check_type, txn_no, entry_date::text as detail, party_id::text as ref
from transactions
where entry_type = 'purchase' and rate is null and rate_status = 'confirmed' and is_deleted = false
union all
select 'sale_no_rate', txn_no, entry_date::text, party_id::text
from transactions
where entry_type = 'sale' and rate is null and rate_status = 'confirmed'
  and qty_out_kg > 0 and is_deleted = false
union all
select 'negative_product_stock', code, factory_stock::text, id::text
from v_product_stock where factory_stock < 0
union all
select 'negative_material_stock', name, stock_qty::text, id::text
from v_material_stock where is_negative = true
union all
select 'missing_entry_type', txn_no, entry_date::text, id::text
from transactions where (entry_type is null or entry_type = '') and is_deleted = false;


-- ============================================================
-- SECTION 7: RPC FUNCTIONS
-- ============================================================

-- ── fn_pl_summary (014 final version: v_cashbook source, lateral joins) ──
drop function if exists fn_pl_summary(date, date);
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
  select
    coalesce(sum(case when c.entry_type = 'sale'
      then coalesce(c.amount_input, greatest(c.qty_in_kg,c.qty_out_kg)*coalesce(c.rate,0)) - c.discount else 0 end), 0),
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
    coalesce(sum(case when c.entry_type in ('expense','maintenance_expense') and c.material_id is not null
      then coalesce(c.amount_input, coalesce(c.rate,0)) - c.discount else 0 end), 0),
    coalesce(sum(case when c.entry_type = 'sale' then c.qty_out_kg else 0 end), 0),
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
  from v_cashbook c
  where c.entry_date between p_start and p_end;

  select coalesce(sum(pd.bw_cost),0), coalesce(sum(pd.lead_cost),0)
  into v_bw_production_cost, v_lead_production_cost
  from v_production_daily pd where pd.entry_date between p_start and p_end;

  select coalesce(sum((bl.sent_kg - bl.returned_kg) * coalesce(ac.avg_cost,0)), 0)
  into v_bhatti_loss_cost
  from bhatti_log bl join v_product_avg_cost ac on ac.product_id = bl.product_id
  where bl.status = 'closed' and bl.return_date between p_start and p_end;

  select coalesce(sum(
    (aw.days_worked + aw.friday_extra_days) * (sh.salary / sh.paid_days_per_week) + aw.bonus
  ), 0)
  into v_worker_bill_cost
  from attendance_weekly aw
  join lateral (select salary, paid_days_per_week from salary_history sh2
    where sh2.worker_id = aw.worker_id and sh2.effective_from <= aw.week_end
    order by sh2.effective_from desc limit 1) sh on true
  where aw.week_start between p_start and p_end;

  select coalesce(sum(
    sh.salary - am.absent_days * (sh.salary / (sh.work_days_per_week * 52.0 / 12.0)) + am.bonus
  ), 0)
  into v_staff_bill_cost
  from attendance_monthly am
  join lateral (select salary, work_days_per_week from salary_history sh2
    where sh2.worker_id = am.worker_id
      and sh2.effective_from <= (am.month + interval '1 month - 1 day')::date
    order by sh2.effective_from desc limit 1) sh on true
  where am.month between p_start and p_end;

  select coalesce(sum(case when lump_sum > 0 then lump_sum else days * rate end), 0)
  into v_outside_labour_cost
  from outside_labour_bills where entry_date between p_start and p_end;

  select coalesce(sum(bl.sent_kg * coalesce(bl.rate_per_kg,0)), 0)
  into v_bhatti_bill_cost
  from bhatti_log bl where bl.status <> 'open' and bl.return_date between p_start and p_end;

  select v_opex_truck + coalesce(sum(tr.trip_count * tr.fare_per_trip), 0)
  into v_opex_truck
  from trips tr where tr.entry_date between p_start and p_end;

  return query select
    v_gross_sales, v_sales_discount, v_sales_returns,
    v_other_income, v_purchase_discount_income,
    v_gross_sales - v_sales_discount - v_sales_returns + v_other_income + v_purchase_discount_income,
    v_material_issue_cost, v_bw_production_cost, v_lead_production_cost,
    v_bhatti_loss_cost, v_direct_material_cost, v_worker_bill_cost,
    v_staff_bill_cost, v_outside_labour_cost, v_bhatti_bill_cost,
    v_material_issue_cost + v_bw_production_cost + v_lead_production_cost
      + v_bhatti_loss_cost + v_direct_material_cost + v_worker_bill_cost
      + v_staff_bill_cost + v_outside_labour_cost + v_bhatti_bill_cost,
    v_opex_repairs, v_opex_utilities, v_opex_food,
    v_opex_local_transport, v_opex_truck, v_opex_wages_expense, v_opex_office_other,
    v_opex_repairs + v_opex_utilities + v_opex_food + v_opex_local_transport
      + v_opex_truck + v_opex_wages_expense + v_opex_office_other,
    v_finance_cost,
    (v_gross_sales - v_sales_discount - v_sales_returns + v_other_income + v_purchase_discount_income)
    - (v_material_issue_cost + v_bw_production_cost + v_lead_production_cost
       + v_bhatti_loss_cost + v_direct_material_cost + v_worker_bill_cost
       + v_staff_bill_cost + v_outside_labour_cost + v_bhatti_bill_cost),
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

-- ── fn_net_position (014 final: includes loan liabilities) ────
create or replace function fn_net_position()
returns numeric language sql stable as $$
  select
    coalesce((select sum(balance) from v_cash_position), 0)
    + coalesce((select sum(debit - credit) from v_customer_ledger), 0)
    - coalesce((select sum(debit - credit) from v_supplier_ledger), 0)
    + coalesce((select sum(stock_value) from v_product_stock), 0)
    + coalesce((select sum(stock_value) from v_material_stock), 0)
    - coalesce((select sum(outstanding) from v_loan_outstanding where status = 'active'), 0);
$$;

-- ── v_dashboard (010 full version, defined after fn_* exist) ──
create or replace view v_dashboard as
select
  coalesce((select balance from v_cash_position where lower(name) like '%cash%' limit 1), 0) as cash_in_hand,
  coalesce((select sum(balance) from v_cash_position where type = 'bank'), 0) as bank_total,
  fn_today_dhaka() as today_date,
  (select coalesce(sum(net),0) from v_cashbook
   where entry_type = 'sale' and entry_date = fn_today_dhaka()) as today_sales,
  (select coalesce(sum(output_kg),0) from production_log
   where entry_date = fn_today_dhaka()) as today_production_kg,
  (select count(*) from v_pending_rates) as pending_rate_count,
  (select coalesce(sum(sent_kg - returned_kg),0) from bhatti_log where status <> 'closed') as kg_at_bhatti,
  (select coalesce(sum(stock_value),0) from v_product_stock)  as wire_stock_value,
  (select coalesce(sum(stock_value),0) from v_material_stock) as raw_stock_value,
  (select coalesce(sum(balance),0) from (
     select coalesce(sum(cl.debit),0) - coalesce(sum(cl.credit),0) as balance
     from parties p left join v_customer_ledger cl on cl.party_id = p.id
     where p.type = 'customer' and p.status = 'active'
     group by p.id having coalesce(sum(cl.debit),0) - coalesce(sum(cl.credit),0) > 0
   ) r) as receivables_total,
  (select coalesce(sum(balance),0) from (
     select coalesce(sum(sl.debit),0) - coalesce(sum(sl.credit),0) as balance
     from parties p left join v_supplier_ledger sl on sl.party_id = p.id
     where p.type = 'supplier' and p.status = 'active'
     group by p.id having coalesce(sum(sl.debit),0) - coalesce(sum(sl.credit),0) > 0
   ) s) as payables_total,
  fn_net_position() as net_position,
  (select net_profit from fn_pl_summary(
    date_trunc('month', fn_today_dhaka())::date, fn_today_dhaka()
  )) as pl_net_profit_mtd,
  (select count(*) from v_integrity_checks) as integrity_issue_count;


-- ============================================================
-- SECTION 8: GRANTS
-- ============================================================

-- Table-level grants for authenticated and service_role
grant select, insert, update, delete on public.parties          to authenticated, service_role;
grant select, insert, update, delete on public.products         to authenticated, service_role;
grant select, insert, update, delete on public.materials        to authenticated, service_role;
grant select, insert, update, delete on public.expense_items    to authenticated, service_role;
grant select, insert, update, delete on public.workers          to authenticated, service_role;
grant select, insert, update, delete on public.salary_history   to authenticated, service_role;
grant select, insert, update, delete on public.payment_accounts to authenticated, service_role;
grant select, insert, update, delete on public.cost_centers     to authenticated, service_role;

-- View grants
grant select on public.v_cashbook               to authenticated, service_role;
grant select on public.v_cash_position          to authenticated, service_role;
grant select on public.v_product_avg_cost       to authenticated, service_role;
grant select on public.v_material_avg_cost      to authenticated, service_role;
grant select on public.v_pending_rates          to authenticated, service_role;
grant select on public.v_production_derived     to authenticated, service_role;
grant select on public.v_production_log         to authenticated, service_role;
grant select on public.v_production_daily       to authenticated, service_role;
grant select on public.v_production_monthly     to authenticated, service_role;
grant select on public.v_product_stock          to authenticated, service_role;
grant select on public.v_material_stock         to authenticated, service_role;
grant select on public.v_bhatti_statement       to authenticated, service_role;
grant select on public.v_supplier_ledger        to authenticated, service_role;
grant select on public.v_supplier_summary       to authenticated, service_role;
grant select on public.v_customer_ledger        to authenticated, service_role;
grant select on public.v_customer_summary       to authenticated, service_role;
grant select on public.v_worker_ledger          to authenticated, service_role;
grant select on public.v_weekly_payroll         to authenticated, service_role;
grant select on public.v_monthly_payroll        to authenticated, service_role;
grant select on public.v_outside_labour_ledger  to authenticated, service_role;
grant select on public.v_driver_ledger          to authenticated, service_role;
grant select on public.v_bhatti_owner_ledger    to authenticated, service_role;
grant select on public.v_loan_outstanding       to authenticated, service_role;
grant select on public.v_investor_ledger        to authenticated, service_role;
grant select on public.v_daily_wage             to authenticated;
grant select on public.v_weekly_wage_bill       to authenticated;
grant select on public.v_weekly_wage_summary    to authenticated;
grant select on public.v_dashboard              to authenticated, service_role;
grant select on public.v_integrity_checks       to authenticated, service_role;


-- ============================================================
-- SECTION 9: SEED DATA
-- Run as service_role (bypasses RLS) or disable RLS temporarily
-- ============================================================

insert into payment_accounts (name, type) values
  ('Cash in Hand', 'cash'),
  ('Bank - Main',  'bank'),
  ('Bank - Other', 'bank')
on conflict (name) do nothing;

insert into cost_centers (name) values
  ('GI PRODUCTION'),
  ('BHATTI'),
  ('ADMIN')
on conflict (name) do nothing;

insert into products (code, name, type, size, coating_kg_per_1000) values
  ('BW-08',      'Black Wire 8',       'black_wire',      '8',    0),
  ('BW-09',      'Black Wire 9',       'black_wire',      '9',    0),
  ('BW-10',      'Black Wire 10',      'black_wire',      '10',   0),
  ('BW-11',      'Black Wire 11',      'black_wire',      '11',   0),
  ('BW-11.5',    'Black Wire 11.5',    'black_wire',      '11.5', 0),
  ('BW-12',      'Black Wire 12',      'black_wire',      '12',   0),
  ('BW-12.5',    'Black Wire 12.5',    'black_wire',      '12.5', 0),
  ('BW-13',      'Black Wire 13',      'black_wire',      '13',   0),
  ('BW-13.5',    'Black Wire 13.5',    'black_wire',      '13.5', 0),
  ('BW-14',      'Black Wire 14',      'black_wire',      '14',   0),
  ('BW-14.5',    'Black Wire 14.5',    'black_wire',      '14.5', 0),
  ('BW-15',      'Black Wire 15',      'black_wire',      '15',   0),
  ('BW-16',      'Black Wire 16',      'black_wire',      '16',   0),
  ('BW-16.5',    'Black Wire 16.5',    'black_wire',      '16.5', 0),
  ('BW-PORA-10', 'Black Wire Pora 10', 'black_wire_pora', '10',   0),
  ('GI-08',      'GI Wire 8',          'gi_wire',         '8',    40),
  ('GI-09',      'GI Wire 9',          'gi_wire',         '9',    40),
  ('GI-10',      'GI Wire 10',         'gi_wire',         '10',   40),
  ('GI-11',      'GI Wire 11',         'gi_wire',         '11',   40),
  ('GI-11.5',    'GI Wire 11.5',       'gi_wire',         '11.5', 40),
  ('GI-12',      'GI Wire 12',         'gi_wire',         '12',   40),
  ('GI-12.5',    'GI Wire 12.5',       'gi_wire',         '12.5', 40),
  ('GI-13',      'GI Wire 13',         'gi_wire',         '13',   40),
  ('GI-13.5',    'GI Wire 13.5',       'gi_wire',         '13.5', 40),
  ('GI-14',      'GI Wire 14',         'gi_wire',         '14',   40),
  ('GI-14.5',    'GI Wire 14.5',       'gi_wire',         '14.5', 40),
  ('GI-15',      'GI Wire 15',         'gi_wire',         '15',   40),
  ('GI-16',      'GI Wire 16',         'gi_wire',         '16',   40),
  ('GI-16.5',    'GI Wire 16.5',       'gi_wire',         '16.5', 40),
  ('JHAR-10',    'Jhar Wire 10',       'jhar_wire',       '10',   0),
  ('GI-SCRAP',   'GI Scrap',           'scrap',           null,   0)
on conflict (code) do nothing;

insert into materials (name, unit, category) values
  ('Rod',               'KG',   'raw'),
  ('Zinc',              'KG',   'raw'),
  ('Lead/Shisha',       'KG',   'raw'),
  ('Bhushi',            'KG',   'raw'),
  ('Chemical',          'KG',   'raw'),
  ('Aluminium',         'KG',   'raw'),
  ('Ammonium Chloride', 'KG',   'raw'),
  ('Packaging',         'KG',   'packaging'),
  ('Sala/Chot',         'PCS',  'packaging'),
  ('Kostip',            'PCS',  'packaging'),
  ('Plastic Roll',      'ROLL', 'packaging'),
  ('Packaging Tape',    'PCS',  'packaging'),
  ('Label/Tag',         'PCS',  'packaging')
on conflict (name) do nothing;

insert into expense_items (name, pl_group) values
  ('Bearing',                          'repairs_spares'),
  ('Machine Spare',                    'repairs_spares'),
  ('Machine Spare Hotdip/Vatti',       'repairs_spares'),
  ('Machine Maintenance Hotdip/Vatti', 'repairs_spares'),
  ('Bhatti Pot',                       'repairs_spares'),
  ('Bhatti Repair',                    'repairs_spares'),
  ('Repair & Maintenance',             'repairs_spares'),
  ('Electricity',                      'utilities_rent'),
  ('Water Bill',                       'utilities_rent'),
  ('Net Bill',                         'utilities_rent'),
  ('Factory Rent',                     'utilities_rent'),
  ('Scale Bill',                       'utilities_rent'),
  ('Tea & Snacks',                     'food'),
  ('Lunch',                            'food'),
  ('Dinner',                           'food'),
  ('Local Transport',                  'local_transport'),
  ('Transport',                        'local_transport'),
  ('Truck Transport',                  'truck'),
  ('Guard Salary',                     'wages_expense'),
  ('Mosque Salary',                    'wages_expense'),
  ('Staff Salary',                     'wages_expense'),
  ('GI Labour',                        'wages_expense'),
  ('Bhatti Labour',                    'wages_expense'),
  ('Outside Labour',                   'wages_expense'),
  ('Office',                           'office_other'),
  ('Other',                            'office_other'),
  ('Loan Interest',                    'finance'),
  ('Investor Monthly Return',          'finance')
on conflict (name) do nothing;

insert into parties (name, type) values
  ('FACTORY STORE',  'internal'),
  ('LOCAL CASH',     'internal'),
  ('PETTY PURCHASE', 'internal')
on conflict do nothing;

-- ============================================================
-- POST-SEED: Activate super_admin
-- After signup with au.esstha@gmail.com via Supabase Auth, run:
--
--   update profiles
--   set role = 'super_admin', status = 'active'
--   where email = 'au.esstha@gmail.com';
--
-- ============================================================
