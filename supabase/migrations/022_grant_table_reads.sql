-- 022_grant_table_reads.sql
-- Grant SELECT on all tables and views to authenticated role.
-- Without this, PostgREST cannot read data even when RLS policies allow it.

grant select on public.v_product_stock          to authenticated;
grant select on public.v_material_stock         to authenticated;
grant select on public.v_product_avg_cost       to authenticated;
grant select on public.v_production_derived     to authenticated;
grant select on public.products                 to authenticated;
grant select on public.transactions             to authenticated;
grant select on public.production_log           to authenticated;
grant select on public.bhatti_log               to authenticated;
grant select on public.materials                to authenticated;
grant select on public.parties                  to authenticated;
grant select on public.payment_accounts         to authenticated;
grant select on public.expense_items            to authenticated;
grant select on public.cost_centers             to authenticated;
grant select on public.workers                  to authenticated;
grant select on public.salary_history           to authenticated;
grant select on public.attendance_weekly        to authenticated;
grant select on public.attendance_monthly       to authenticated;
grant select on public.outside_labour_bills     to authenticated;
grant select on public.trips                    to authenticated;
grant select on public.loans                    to authenticated;
grant select on public.assets                   to authenticated;
grant select on public.profiles                 to authenticated;
grant select on public.permissions              to authenticated;
grant select on public.audit_log                to authenticated;
grant select on public.books_closed             to authenticated;
grant select on public.physical_stock_counts    to authenticated;
