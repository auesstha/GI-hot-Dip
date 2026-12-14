-- Fix: all entry/data tables were missing GRANT permissions for authenticated and service_role.
-- This caused "permission denied for table X" errors on all inserts/updates.

grant select, insert, update, delete on public.production_log        to authenticated, service_role;
grant select, insert, update, delete on public.transactions          to authenticated, service_role;
grant select, insert, update, delete on public.bhatti_log            to authenticated, service_role;
grant select, insert, update, delete on public.attendance_weekly     to authenticated, service_role;
grant select, insert, update, delete on public.attendance_monthly    to authenticated, service_role;
grant select, insert, update, delete on public.outside_labour_bills  to authenticated, service_role;
grant select, insert, update, delete on public.trips                 to authenticated, service_role;
grant select, insert, update, delete on public.bhatti_fire_log       to authenticated, service_role;
grant select, insert, update, delete on public.loans                 to authenticated, service_role;
grant select, insert, update, delete on public.assets                to authenticated, service_role;
grant select, insert, update, delete on public.physical_stock_counts to authenticated, service_role;
grant select, insert, update, delete on public.audit_log             to authenticated, service_role;
grant select, insert, update, delete on public.books_closed          to authenticated, service_role;
grant select, insert, update, delete on public.market_orders         to authenticated, service_role;
grant select, insert, update, delete on public.market_order_items    to authenticated, service_role;
grant select, insert, update, delete on public.market_deliveries     to authenticated, service_role;
grant select, insert, update, delete on public.market_delivery_items to authenticated, service_role;
grant usage on all sequences in schema public to authenticated, service_role;
