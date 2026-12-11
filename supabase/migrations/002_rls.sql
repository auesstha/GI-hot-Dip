-- ============================================================
-- 002_rls.sql
-- Row Level Security policies for all tables
-- Run AFTER 001_schema.sql
-- ============================================================

-- ============================================================
-- HELPER FUNCTIONS
-- ============================================================

-- Current date in Asia/Dhaka timezone
create or replace function fn_today_dhaka()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Dhaka')::date;
$$;

-- Check if a user is active
create or replace function fn_is_active(uid uuid)
returns bool language sql stable security definer as $$
  select exists (
    select 1 from profiles
    where id = uid and status = 'active'
  );
$$;

-- Check if a user is super_admin
create or replace function fn_is_super_admin(uid uuid)
returns bool language sql stable security definer as $$
  select exists (
    select 1 from profiles
    where id = uid and role = 'super_admin' and status = 'active'
  );
$$;

-- Check if a user is admin or super_admin
create or replace function fn_is_admin(uid uuid)
returns bool language sql stable security definer as $$
  select exists (
    select 1 from profiles
    where id = uid and role in ('super_admin','admin') and status = 'active'
  );
$$;

-- Check module permission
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

-- Check if user may use a past date (admin/super_admin or has backdate permission)
create or replace function fn_can_backdate(uid uuid)
returns bool language sql stable security definer as $$
  select fn_is_admin(uid)
      or fn_has_permission(uid, 'cashbook', 'backdate');
$$;

-- ============================================================
-- ENABLE RLS ON ALL TABLES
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
alter table outside_labour_bills   enable row level security;
alter table trips                  enable row level security;
alter table bhatti_fire_log        enable row level security;
alter table loans                  enable row level security;
alter table assets                 enable row level security;
alter table books_closed           enable row level security;
alter table physical_stock_counts  enable row level security;

-- ============================================================
-- PROFILES policies
-- ============================================================
-- Everyone can read their own profile; admins can read all
create policy "profiles_select" on profiles for select
  using (
    auth.uid() = id
    or fn_is_admin(auth.uid())
  );

-- Users can update their own name only; admins can update others (guarded by trigger)
create policy "profiles_update_self" on profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "profiles_update_admin" on profiles for update
  using (fn_is_admin(auth.uid()));

-- Only super_admin can insert (handle_new_user trigger runs as security definer)
create policy "profiles_insert_trigger" on profiles for insert
  with check (true);  -- trigger inserts only; guarded by guard_super_admin trigger

-- ============================================================
-- PERMISSIONS policies
-- ============================================================
create policy "permissions_select" on permissions for select
  using (
    user_id = auth.uid()
    or fn_is_admin(auth.uid())
  );

create policy "permissions_all_super_admin" on permissions for all
  using (fn_is_super_admin(auth.uid()));

-- ============================================================
-- AUDIT LOG policies
-- ============================================================
create policy "audit_log_select" on audit_log for select
  using (fn_is_admin(auth.uid()));

create policy "audit_log_insert" on audit_log for insert
  with check (fn_is_active(auth.uid()));

-- ============================================================
-- READ-ONLY MASTER DATA (all active users can read)
-- ============================================================

-- payment_accounts
create policy "payment_accounts_select" on payment_accounts for select
  using (fn_is_active(auth.uid()));
create policy "payment_accounts_write" on payment_accounts for all
  using (fn_is_super_admin(auth.uid()));

-- cost_centers
create policy "cost_centers_select" on cost_centers for select
  using (fn_is_active(auth.uid()));
create policy "cost_centers_write" on cost_centers for all
  using (fn_is_super_admin(auth.uid()));

-- parties
create policy "parties_select" on parties for select
  using (fn_is_active(auth.uid()));
create policy "parties_write" on parties for all
  using (fn_is_super_admin(auth.uid()));

-- products
create policy "products_select" on products for select
  using (fn_is_active(auth.uid()));
create policy "products_write" on products for all
  using (fn_is_super_admin(auth.uid()));

-- materials
create policy "materials_select" on materials for select
  using (fn_is_active(auth.uid()));
create policy "materials_write" on materials for all
  using (fn_is_super_admin(auth.uid()));

-- expense_items
create policy "expense_items_select" on expense_items for select
  using (fn_is_active(auth.uid()));
create policy "expense_items_write" on expense_items for all
  using (fn_is_super_admin(auth.uid()));

-- ============================================================
-- TRANSACTIONS
-- ============================================================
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
    -- Non-admins can only use today's date
    and (
      fn_can_backdate(auth.uid())
      or entry_date = fn_today_dhaka()
    )
    -- No future dates for anyone
    and entry_date <= fn_today_dhaka()
    -- Respect books closed date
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
    and (
      fn_can_backdate(auth.uid())
      or entry_date = fn_today_dhaka()
    )
  );

create policy "txn_delete" on transactions for update
  using (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'cashbook', 'delete')
  );  -- soft delete only (sets is_deleted=true)

-- ============================================================
-- PRODUCTION LOG
-- ============================================================
create policy "production_select" on production_log for select
  using (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'production', 'view')
  );

create policy "production_insert" on production_log for insert
  with check (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'production', 'create')
    and (fn_can_backdate(auth.uid()) or entry_date = fn_today_dhaka())
    and entry_date <= fn_today_dhaka()
  );

create policy "production_update" on production_log for update
  using (
    fn_is_active(auth.uid())
    and fn_has_permission(auth.uid(), 'production', 'edit')
  );

-- ============================================================
-- BHATTI LOG
-- ============================================================
create policy "bhatti_log_select" on bhatti_log for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'view'));

create policy "bhatti_log_insert" on bhatti_log for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'create'));

create policy "bhatti_log_update" on bhatti_log for update
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'bhatti', 'edit'));

-- ============================================================
-- WORKERS & PAYROLL
-- ============================================================
create policy "workers_select" on workers for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'view'));
create policy "workers_write" on workers for all
  using (fn_is_super_admin(auth.uid()));

create policy "salary_history_select" on salary_history for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'workers_payroll', 'view'));
create policy "salary_history_write" on salary_history for all
  using (fn_is_super_admin(auth.uid()));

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

-- ============================================================
-- OUTSIDE LABOUR / TRIPS / BHATTI FIRE LOG
-- ============================================================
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

-- ============================================================
-- LOANS & ASSETS
-- ============================================================
create policy "loans_select" on loans for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'loans', 'view'));
create policy "loans_write" on loans for all
  using (fn_is_admin(auth.uid()));

create policy "assets_select" on assets for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'assets', 'view'));
create policy "assets_write" on assets for all
  using (fn_is_admin(auth.uid()));

-- ============================================================
-- BOOKS CLOSED
-- ============================================================
create policy "books_closed_select" on books_closed for select
  using (fn_is_active(auth.uid()));
create policy "books_closed_write" on books_closed for all
  using (fn_is_admin(auth.uid()));

-- ============================================================
-- PHYSICAL STOCK COUNTS
-- ============================================================
create policy "stock_counts_select" on physical_stock_counts for select
  using (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'stock', 'view'));
create policy "stock_counts_insert" on physical_stock_counts for insert
  with check (fn_is_active(auth.uid()) and fn_has_permission(auth.uid(), 'stock', 'create'));
