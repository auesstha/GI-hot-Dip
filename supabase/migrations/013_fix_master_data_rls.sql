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
