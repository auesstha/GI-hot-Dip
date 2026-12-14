-- Fix: master data tables were only writable by super_admin.
-- Change to fn_is_admin so both admin and super_admin can create/edit/delete.

drop policy if exists "parties_write"       on parties;
drop policy if exists "products_write"      on products;
drop policy if exists "materials_write"     on materials;
drop policy if exists "expense_items_write" on expense_items;
drop policy if exists "workers_write"       on workers;
drop policy if exists "salary_history_write" on salary_history;
drop policy if exists "payment_accounts_write" on payment_accounts;
drop policy if exists "cost_centers_write"  on cost_centers;

create policy "parties_write"       on parties          for all using (fn_is_admin(auth.uid()));
create policy "products_write"      on products         for all using (fn_is_admin(auth.uid()));
create policy "materials_write"     on materials        for all using (fn_is_admin(auth.uid()));
create policy "expense_items_write" on expense_items    for all using (fn_is_admin(auth.uid()));
create policy "workers_write"       on workers          for all using (fn_is_admin(auth.uid()));
create policy "salary_history_write" on salary_history  for all using (fn_is_admin(auth.uid()));
create policy "payment_accounts_write" on payment_accounts for all using (fn_is_admin(auth.uid()));
create policy "cost_centers_write"  on cost_centers     for all using (fn_is_admin(auth.uid()));

-- Ensure authenticated and service_role have table-level access
grant select, insert, update, delete on public.parties          to authenticated, service_role;
grant select, insert, update, delete on public.products         to authenticated, service_role;
grant select, insert, update, delete on public.materials        to authenticated, service_role;
grant select, insert, update, delete on public.expense_items    to authenticated, service_role;
grant select, insert, update, delete on public.workers          to authenticated, service_role;
grant select, insert, update, delete on public.salary_history   to authenticated, service_role;
grant select, insert, update, delete on public.payment_accounts to authenticated, service_role;
grant select, insert, update, delete on public.cost_centers     to authenticated, service_role;
