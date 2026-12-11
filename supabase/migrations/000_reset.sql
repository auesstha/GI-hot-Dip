-- ============================================================
-- 000_reset.sql
-- DROP everything so migrations can run cleanly from scratch
-- RUN THIS FIRST if you get "already exists" errors
-- Safe to re-run — uses IF EXISTS throughout
-- ============================================================

-- Views
drop view if exists v_integrity_checks        cascade;
drop view if exists v_dashboard               cascade;
drop view if exists v_production_monthly      cascade;
drop view if exists v_production_daily        cascade;
drop view if exists v_bhatti_statement        cascade;
drop view if exists v_worker_ledger           cascade;
drop view if exists v_customer_ledger         cascade;
drop view if exists v_supplier_ledger         cascade;
drop view if exists v_pending_rates           cascade;
drop view if exists v_material_stock          cascade;
drop view if exists v_product_stock           cascade;
drop view if exists v_production_derived      cascade;
drop view if exists v_material_avg_cost       cascade;
drop view if exists v_product_avg_cost        cascade;
drop view if exists v_cash_position           cascade;
drop view if exists v_cashbook                cascade;

-- Functions
drop function if exists fn_pl_summary(date, date)  cascade;
drop function if exists fn_net_position()           cascade;
drop function if exists fn_today_dhaka()            cascade;
drop function if exists fn_is_active(uuid)          cascade;
drop function if exists fn_is_super_admin(uuid)     cascade;
drop function if exists fn_is_admin(uuid)           cascade;
drop function if exists fn_has_permission(uuid, text, text) cascade;
drop function if exists fn_can_backdate(uuid)       cascade;
drop function if exists handle_new_user()           cascade;
drop function if exists guard_super_admin()         cascade;
drop function if exists set_txn_no()                cascade;

-- Triggers (dropped automatically with functions above, but explicit is safer)
drop trigger if exists on_auth_user_created       on auth.users;
drop trigger if exists tg_guard_super_admin       on profiles;
drop trigger if exists tg_set_txn_no              on transactions;

-- Tables (reverse FK order)
drop table if exists physical_stock_counts  cascade;
drop table if exists books_closed           cascade;
drop table if exists assets                 cascade;
drop table if exists loans                  cascade;
drop table if exists bhatti_fire_log        cascade;
drop table if exists trips                  cascade;
drop table if exists outside_labour_bills   cascade;
drop table if exists attendance_monthly     cascade;
drop table if exists attendance_weekly      cascade;
drop table if exists salary_history         cascade;
drop table if exists workers                cascade;
drop table if exists bhatti_log             cascade;
drop table if exists production_log         cascade;
drop table if exists transactions           cascade;
drop table if exists expense_items          cascade;
drop table if exists materials              cascade;
drop table if exists products               cascade;
drop table if exists parties                cascade;
drop table if exists cost_centers           cascade;
drop table if exists payment_accounts       cascade;
drop table if exists audit_log              cascade;
drop table if exists permissions            cascade;
drop table if exists profiles               cascade;

-- Sequences
drop sequence if exists txn_seq cascade;

select 'Reset complete — now run 001 through 005 in order' as status;
