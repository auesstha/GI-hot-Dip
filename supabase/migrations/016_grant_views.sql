-- ============================================================
-- 016_grant_views.sql
-- Grant SELECT on all views to authenticated and service_role.
-- Without this, PostgREST cannot read views even when the
-- underlying tables are accessible.
-- ============================================================

grant select on public.v_supplier_ledger        to authenticated, service_role;
grant select on public.v_supplier_summary       to authenticated, service_role;
grant select on public.v_customer_ledger        to authenticated, service_role;
grant select on public.v_customer_summary       to authenticated, service_role;
grant select on public.v_worker_ledger          to authenticated, service_role;
grant select on public.v_outside_labour_ledger  to authenticated, service_role;
grant select on public.v_driver_ledger          to authenticated, service_role;
grant select on public.v_bhatti_owner_ledger    to authenticated, service_role;
grant select on public.v_bhatti_statement       to authenticated, service_role;
grant select on public.v_loan_outstanding       to authenticated, service_role;
grant select on public.v_investor_ledger        to authenticated, service_role;
grant select on public.v_cashbook               to authenticated, service_role;
grant select on public.v_cash_position          to authenticated, service_role;
grant select on public.v_pending_rates          to authenticated, service_role;
grant select on public.v_product_stock          to authenticated, service_role;
grant select on public.v_material_stock         to authenticated, service_role;
grant select on public.v_product_avg_cost       to authenticated, service_role;
grant select on public.v_material_avg_cost      to authenticated, service_role;
grant select on public.v_production_log         to authenticated, service_role;
grant select on public.v_production_daily       to authenticated, service_role;
grant select on public.v_production_monthly     to authenticated, service_role;
grant select on public.v_production_derived     to authenticated, service_role;
grant select on public.v_weekly_payroll         to authenticated, service_role;
grant select on public.v_monthly_payroll        to authenticated, service_role;
grant select on public.v_dashboard              to authenticated, service_role;
grant select on public.v_integrity_checks       to authenticated, service_role;
-- market order views (grant these only after running 011_market_orders.sql)
-- grant select on public.v_market_orders          to authenticated, service_role;
-- grant select on public.v_market_order_items_detail to authenticated, service_role;
-- grant select on public.v_market_reserved        to authenticated, service_role;
-- grant select on public.v_market_stock_live      to authenticated, service_role;
