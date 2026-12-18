-- =============================================================================
-- 006_grants.sql
-- AMA Metal GI Wire Factory — Grants for authenticated role
-- Run AFTER all other migration files
-- =============================================================================

-- =============================================================================
-- BASE TABLES — SELECT
-- All authenticated users can SELECT (RLS enforces row-level filtering)
-- =============================================================================
GRANT SELECT ON TABLE profiles               TO authenticated;
GRANT SELECT ON TABLE permissions            TO authenticated;
GRANT SELECT ON TABLE audit_log              TO authenticated;
GRANT SELECT ON TABLE parties                TO authenticated;
GRANT SELECT ON TABLE products               TO authenticated;
GRANT SELECT ON TABLE materials              TO authenticated;
GRANT SELECT ON TABLE expense_items          TO authenticated;
GRANT SELECT ON TABLE payment_accounts       TO authenticated;
GRANT SELECT ON TABLE cost_centers           TO authenticated;
GRANT SELECT ON TABLE transactions           TO authenticated;
GRANT SELECT ON TABLE production_log         TO authenticated;
GRANT SELECT ON TABLE bhatti_log             TO authenticated;
GRANT SELECT ON TABLE workers                TO authenticated;
GRANT SELECT ON TABLE salary_history         TO authenticated;
GRANT SELECT ON TABLE attendance_weekly      TO authenticated;
GRANT SELECT ON TABLE attendance_monthly     TO authenticated;
GRANT SELECT ON TABLE outside_labour_bills   TO authenticated;
GRANT SELECT ON TABLE trips                  TO authenticated;
GRANT SELECT ON TABLE loans                  TO authenticated;
GRANT SELECT ON TABLE assets                 TO authenticated;
GRANT SELECT ON TABLE books_closed           TO authenticated;
GRANT SELECT ON TABLE physical_stock_counts  TO authenticated;

-- =============================================================================
-- BASE TABLES — INSERT
-- Active users can insert into data entry tables (RLS enforces backdate + permissions)
-- Master data tables only writable by admin (enforced by RLS; grant still needed)
-- =============================================================================
GRANT INSERT ON TABLE profiles              TO authenticated;
GRANT INSERT ON TABLE permissions           TO authenticated;
GRANT INSERT ON TABLE audit_log             TO authenticated;
GRANT INSERT ON TABLE parties               TO authenticated;
GRANT INSERT ON TABLE products              TO authenticated;
GRANT INSERT ON TABLE materials             TO authenticated;
GRANT INSERT ON TABLE expense_items         TO authenticated;
GRANT INSERT ON TABLE payment_accounts      TO authenticated;
GRANT INSERT ON TABLE cost_centers          TO authenticated;
GRANT INSERT ON TABLE transactions          TO authenticated;
GRANT INSERT ON TABLE production_log        TO authenticated;
GRANT INSERT ON TABLE bhatti_log            TO authenticated;
GRANT INSERT ON TABLE workers               TO authenticated;
GRANT INSERT ON TABLE salary_history        TO authenticated;
GRANT INSERT ON TABLE attendance_weekly     TO authenticated;
GRANT INSERT ON TABLE attendance_monthly    TO authenticated;
GRANT INSERT ON TABLE outside_labour_bills  TO authenticated;
GRANT INSERT ON TABLE trips                 TO authenticated;
GRANT INSERT ON TABLE loans                 TO authenticated;
GRANT INSERT ON TABLE assets                TO authenticated;
GRANT INSERT ON TABLE books_closed          TO authenticated;
GRANT INSERT ON TABLE physical_stock_counts TO authenticated;

-- =============================================================================
-- BASE TABLES — UPDATE
-- RLS policies restrict UPDATE to admin; grant at table level for authenticated
-- =============================================================================
GRANT UPDATE ON TABLE profiles              TO authenticated;
GRANT UPDATE ON TABLE permissions           TO authenticated;
GRANT UPDATE ON TABLE parties               TO authenticated;
GRANT UPDATE ON TABLE products              TO authenticated;
GRANT UPDATE ON TABLE materials             TO authenticated;
GRANT UPDATE ON TABLE expense_items         TO authenticated;
GRANT UPDATE ON TABLE payment_accounts      TO authenticated;
GRANT UPDATE ON TABLE cost_centers          TO authenticated;
GRANT UPDATE ON TABLE transactions          TO authenticated;
GRANT UPDATE ON TABLE production_log        TO authenticated;
GRANT UPDATE ON TABLE bhatti_log            TO authenticated;
GRANT UPDATE ON TABLE workers               TO authenticated;
GRANT UPDATE ON TABLE salary_history        TO authenticated;
GRANT UPDATE ON TABLE attendance_weekly     TO authenticated;
GRANT UPDATE ON TABLE attendance_monthly    TO authenticated;
GRANT UPDATE ON TABLE outside_labour_bills  TO authenticated;
GRANT UPDATE ON TABLE trips                 TO authenticated;
GRANT UPDATE ON TABLE loans                 TO authenticated;
GRANT UPDATE ON TABLE assets                TO authenticated;
GRANT UPDATE ON TABLE books_closed          TO authenticated;
GRANT UPDATE ON TABLE physical_stock_counts TO authenticated;

-- =============================================================================
-- BASE TABLES — DELETE
-- RLS policies restrict DELETE to admin
-- =============================================================================
GRANT DELETE ON TABLE profiles              TO authenticated;
GRANT DELETE ON TABLE permissions           TO authenticated;
GRANT DELETE ON TABLE parties               TO authenticated;
GRANT DELETE ON TABLE products              TO authenticated;
GRANT DELETE ON TABLE materials             TO authenticated;
GRANT DELETE ON TABLE expense_items         TO authenticated;
GRANT DELETE ON TABLE payment_accounts      TO authenticated;
GRANT DELETE ON TABLE cost_centers          TO authenticated;
GRANT DELETE ON TABLE transactions          TO authenticated;
GRANT DELETE ON TABLE production_log        TO authenticated;
GRANT DELETE ON TABLE bhatti_log            TO authenticated;
GRANT DELETE ON TABLE workers               TO authenticated;
GRANT DELETE ON TABLE salary_history        TO authenticated;
GRANT DELETE ON TABLE attendance_weekly     TO authenticated;
GRANT DELETE ON TABLE attendance_monthly    TO authenticated;
GRANT DELETE ON TABLE outside_labour_bills  TO authenticated;
GRANT DELETE ON TABLE trips                 TO authenticated;
GRANT DELETE ON TABLE loans                 TO authenticated;
GRANT DELETE ON TABLE assets                TO authenticated;
GRANT DELETE ON TABLE books_closed          TO authenticated;
GRANT DELETE ON TABLE physical_stock_counts TO authenticated;

-- audit_log: no UPDATE or DELETE (immutable)
-- (no grants for update/delete on audit_log)

-- =============================================================================
-- VIEWS — SELECT
-- =============================================================================
GRANT SELECT ON v_production_derived    TO authenticated;
GRANT SELECT ON v_product_avg_cost      TO authenticated;
GRANT SELECT ON v_product_stock         TO authenticated;
GRANT SELECT ON v_material_stock        TO authenticated;
GRANT SELECT ON v_supplier_ledger       TO authenticated;
GRANT SELECT ON v_customer_ledger       TO authenticated;
GRANT SELECT ON v_supplier_summary      TO authenticated;
GRANT SELECT ON v_customer_summary      TO authenticated;
GRANT SELECT ON v_worker_ledger         TO authenticated;
GRANT SELECT ON v_outside_labour_ledger TO authenticated;
GRANT SELECT ON v_driver_ledger         TO authenticated;
GRANT SELECT ON v_bhatti_owner_ledger   TO authenticated;
GRANT SELECT ON v_loan_outstanding      TO authenticated;
GRANT SELECT ON v_investor_ledger       TO authenticated;
GRANT SELECT ON v_weekly_payroll        TO authenticated;
GRANT SELECT ON v_monthly_payroll       TO authenticated;
GRANT SELECT ON v_weekly_wage_bill      TO authenticated;
GRANT SELECT ON v_production_daily      TO authenticated;
GRANT SELECT ON v_production_monthly    TO authenticated;
GRANT SELECT ON v_cashbook              TO authenticated;
GRANT SELECT ON v_cash_position         TO authenticated;
GRANT SELECT ON v_pending_rates         TO authenticated;
GRANT SELECT ON v_dashboard             TO authenticated;

-- =============================================================================
-- FUNCTIONS — EXECUTE
-- =============================================================================
GRANT EXECUTE ON FUNCTION fn_today_dhaka()                       TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_active(uuid)                     TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_admin(uuid)                      TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_super_admin(uuid)                TO authenticated;
GRANT EXECUTE ON FUNCTION fn_can_backdate(uuid)                  TO authenticated;
GRANT EXECUTE ON FUNCTION fn_has_permission(uuid, text, text)    TO authenticated;
GRANT EXECUTE ON FUNCTION fn_pl_summary(date, date)              TO authenticated;
GRANT EXECUTE ON FUNCTION fn_net_position()                      TO authenticated;

-- =============================================================================
-- SEQUENCES — USAGE
-- (uuid primary keys don't use sequences, but granting for completeness)
-- =============================================================================
-- No sequences to grant since all PKs use gen_random_uuid() or uuid_generate_v4()

-- =============================================================================
-- anon role: no access (Supabase default; ensure no accidental public access)
-- =============================================================================
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- Restore necessary anon grants for Supabase auth flow (login/register endpoints)
-- Auth is handled by Supabase Auth service directly; no table access needed for anon

-- =============================================================================
-- service_role: already has full access by default in Supabase
-- No additional grants needed for service_role
-- =============================================================================
