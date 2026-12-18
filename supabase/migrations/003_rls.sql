-- =============================================================================
-- 003_rls.sql
-- AMA Metal GI Wire Factory — Row Level Security Policies
-- Run AFTER 001_tables.sql and 002_functions.sql
-- Only references functions defined in 002_functions.sql — never references views.
-- =============================================================================

-- =============================================================================
-- Enable RLS on all tables
-- =============================================================================
ALTER TABLE profiles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log              ENABLE ROW LEVEL SECURITY;
ALTER TABLE parties                ENABLE ROW LEVEL SECURITY;
ALTER TABLE products               ENABLE ROW LEVEL SECURITY;
ALTER TABLE materials              ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_items          ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_accounts       ENABLE ROW LEVEL SECURITY;
ALTER TABLE cost_centers           ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE bhatti_log             ENABLE ROW LEVEL SECURITY;
ALTER TABLE workers                ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_history         ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_weekly      ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_monthly     ENABLE ROW LEVEL SECURITY;
ALTER TABLE outside_labour_bills   ENABLE ROW LEVEL SECURITY;
ALTER TABLE trips                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE loans                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE books_closed           ENABLE ROW LEVEL SECURITY;
ALTER TABLE physical_stock_counts  ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- PROFILES
-- =============================================================================
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON profiles;
DROP POLICY IF EXISTS "profiles_update_own"          ON profiles;
DROP POLICY IF EXISTS "profiles_insert_sa_only"      ON profiles;
DROP POLICY IF EXISTS "profiles_delete_admin"        ON profiles;

-- SELECT: own row OR admin
CREATE POLICY "profiles_select_own_or_admin"
    ON profiles FOR SELECT
    TO authenticated
    USING (
        auth.uid() = id
        OR fn_is_admin(auth.uid())
    );

-- UPDATE: own row (self can update name only; role/status protected by trigger)
--         admins can update others
CREATE POLICY "profiles_update_own"
    ON profiles FOR UPDATE
    TO authenticated
    USING (
        auth.uid() = id
        OR fn_is_admin(auth.uid())
    )
    WITH CHECK (
        auth.uid() = id
        OR fn_is_admin(auth.uid())
    );

-- INSERT: handled by trigger with SECURITY DEFINER; direct insert restricted to super_admin
CREATE POLICY "profiles_insert_sa_only"
    ON profiles FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_super_admin(auth.uid()));

-- DELETE: super_admin only (trigger blocks deletion of super_admin row itself)
CREATE POLICY "profiles_delete_admin"
    ON profiles FOR DELETE
    TO authenticated
    USING (fn_is_super_admin(auth.uid()));

-- =============================================================================
-- PERMISSIONS
-- =============================================================================
DROP POLICY IF EXISTS "permissions_select_own_or_admin" ON permissions;
DROP POLICY IF EXISTS "permissions_insert_admin"        ON permissions;
DROP POLICY IF EXISTS "permissions_update_admin"        ON permissions;
DROP POLICY IF EXISTS "permissions_delete_admin"        ON permissions;

CREATE POLICY "permissions_select_own_or_admin"
    ON permissions FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR fn_is_admin(auth.uid())
    );

CREATE POLICY "permissions_insert_admin"
    ON permissions FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "permissions_update_admin"
    ON permissions FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "permissions_delete_admin"
    ON permissions FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- AUDIT LOG
-- =============================================================================
DROP POLICY IF EXISTS "audit_log_select_admin"         ON audit_log;
DROP POLICY IF EXISTS "audit_log_insert_authenticated" ON audit_log;

-- SELECT: admin only
CREATE POLICY "audit_log_select_admin"
    ON audit_log FOR SELECT
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- INSERT: any active authenticated user (for their own actions)
CREATE POLICY "audit_log_insert_authenticated"
    ON audit_log FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND performed_by = auth.uid()
    );

-- No UPDATE or DELETE on audit_log (immutable)

-- =============================================================================
-- PARTIES
-- =============================================================================
DROP POLICY IF EXISTS "parties_select_active" ON parties;
DROP POLICY IF EXISTS "parties_insert_admin"  ON parties;
DROP POLICY IF EXISTS "parties_update_admin"  ON parties;
DROP POLICY IF EXISTS "parties_delete_admin"  ON parties;

CREATE POLICY "parties_select_active"
    ON parties FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "parties_insert_admin"
    ON parties FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "parties_update_admin"
    ON parties FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "parties_delete_admin"
    ON parties FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PRODUCTS
-- =============================================================================
DROP POLICY IF EXISTS "products_select_active" ON products;
DROP POLICY IF EXISTS "products_insert_admin"  ON products;
DROP POLICY IF EXISTS "products_update_admin"  ON products;
DROP POLICY IF EXISTS "products_delete_admin"  ON products;

CREATE POLICY "products_select_active"
    ON products FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "products_insert_admin"
    ON products FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "products_update_admin"
    ON products FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "products_delete_admin"
    ON products FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- MATERIALS
-- =============================================================================
DROP POLICY IF EXISTS "materials_select_active" ON materials;
DROP POLICY IF EXISTS "materials_insert_admin"  ON materials;
DROP POLICY IF EXISTS "materials_update_admin"  ON materials;
DROP POLICY IF EXISTS "materials_delete_admin"  ON materials;

CREATE POLICY "materials_select_active"
    ON materials FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "materials_insert_admin"
    ON materials FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "materials_update_admin"
    ON materials FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "materials_delete_admin"
    ON materials FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- EXPENSE ITEMS
-- =============================================================================
DROP POLICY IF EXISTS "expense_items_select_active" ON expense_items;
DROP POLICY IF EXISTS "expense_items_insert_admin"  ON expense_items;
DROP POLICY IF EXISTS "expense_items_update_admin"  ON expense_items;
DROP POLICY IF EXISTS "expense_items_delete_admin"  ON expense_items;

CREATE POLICY "expense_items_select_active"
    ON expense_items FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "expense_items_insert_admin"
    ON expense_items FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "expense_items_update_admin"
    ON expense_items FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "expense_items_delete_admin"
    ON expense_items FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
DROP POLICY IF EXISTS "payment_accounts_select_active" ON payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_insert_admin"  ON payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_update_admin"  ON payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_delete_admin"  ON payment_accounts;

CREATE POLICY "payment_accounts_select_active"
    ON payment_accounts FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "payment_accounts_insert_admin"
    ON payment_accounts FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "payment_accounts_update_admin"
    ON payment_accounts FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "payment_accounts_delete_admin"
    ON payment_accounts FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- COST CENTERS
-- =============================================================================
DROP POLICY IF EXISTS "cost_centers_select_active" ON cost_centers;
DROP POLICY IF EXISTS "cost_centers_insert_admin"  ON cost_centers;
DROP POLICY IF EXISTS "cost_centers_update_admin"  ON cost_centers;
DROP POLICY IF EXISTS "cost_centers_delete_admin"  ON cost_centers;

CREATE POLICY "cost_centers_select_active"
    ON cost_centers FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "cost_centers_insert_admin"
    ON cost_centers FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "cost_centers_update_admin"
    ON cost_centers FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "cost_centers_delete_admin"
    ON cost_centers FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- WORKERS
-- =============================================================================
DROP POLICY IF EXISTS "workers_select_active" ON workers;
DROP POLICY IF EXISTS "workers_insert_admin"  ON workers;
DROP POLICY IF EXISTS "workers_update_admin"  ON workers;
DROP POLICY IF EXISTS "workers_delete_admin"  ON workers;

CREATE POLICY "workers_select_active"
    ON workers FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "workers_insert_admin"
    ON workers FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "workers_update_admin"
    ON workers FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "workers_delete_admin"
    ON workers FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- SALARY HISTORY
-- =============================================================================
DROP POLICY IF EXISTS "salary_history_select_active" ON salary_history;
DROP POLICY IF EXISTS "salary_history_insert_admin"  ON salary_history;
DROP POLICY IF EXISTS "salary_history_update_admin"  ON salary_history;
DROP POLICY IF EXISTS "salary_history_delete_admin"  ON salary_history;

CREATE POLICY "salary_history_select_active"
    ON salary_history FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "salary_history_insert_admin"
    ON salary_history FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "salary_history_update_admin"
    ON salary_history FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "salary_history_delete_admin"
    ON salary_history FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- TRANSACTIONS
-- =============================================================================
DROP POLICY IF EXISTS "transactions_select_active" ON transactions;
DROP POLICY IF EXISTS "transactions_insert_active" ON transactions;
DROP POLICY IF EXISTS "transactions_update_admin"  ON transactions;
DROP POLICY IF EXISTS "transactions_delete_admin"  ON transactions;

-- SELECT: active users see non-deleted rows; admins see all including deleted
CREATE POLICY "transactions_select_active"
    ON transactions FOR SELECT
    TO authenticated
    USING (
        fn_is_active(auth.uid())
        AND (is_deleted = false OR fn_is_admin(auth.uid()))
    );

-- INSERT: active users with cashbook create permission; backdate requires explicit grant
CREATE POLICY "transactions_insert_active"
    ON transactions FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'cashbook', 'create')
        AND (
            fn_can_backdate(auth.uid())
            OR entry_date = fn_today_dhaka()
        )
    );

-- UPDATE: admin only (soft-delete is an UPDATE to is_deleted)
CREATE POLICY "transactions_update_admin"
    ON transactions FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

-- DELETE: admin only (prefer soft-delete via UPDATE)
CREATE POLICY "transactions_delete_admin"
    ON transactions FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PRODUCTION LOG
-- =============================================================================
DROP POLICY IF EXISTS "production_log_select_active" ON production_log;
DROP POLICY IF EXISTS "production_log_insert_active" ON production_log;
DROP POLICY IF EXISTS "production_log_update_admin"  ON production_log;
DROP POLICY IF EXISTS "production_log_delete_admin"  ON production_log;

CREATE POLICY "production_log_select_active"
    ON production_log FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "production_log_insert_active"
    ON production_log FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'production', 'create')
        AND (
            fn_can_backdate(auth.uid())
            OR entry_date = fn_today_dhaka()
        )
    );

CREATE POLICY "production_log_update_admin"
    ON production_log FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "production_log_delete_admin"
    ON production_log FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- BHATTI LOG
-- =============================================================================
DROP POLICY IF EXISTS "bhatti_log_select_active" ON bhatti_log;
DROP POLICY IF EXISTS "bhatti_log_insert_active" ON bhatti_log;
DROP POLICY IF EXISTS "bhatti_log_update_admin"  ON bhatti_log;
DROP POLICY IF EXISTS "bhatti_log_delete_admin"  ON bhatti_log;

CREATE POLICY "bhatti_log_select_active"
    ON bhatti_log FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "bhatti_log_insert_active"
    ON bhatti_log FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'bhatti', 'create')
        AND (
            fn_can_backdate(auth.uid())
            OR send_date = fn_today_dhaka()
        )
    );

CREATE POLICY "bhatti_log_update_admin"
    ON bhatti_log FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "bhatti_log_delete_admin"
    ON bhatti_log FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- ATTENDANCE WEEKLY
-- =============================================================================
DROP POLICY IF EXISTS "att_weekly_select_active" ON attendance_weekly;
DROP POLICY IF EXISTS "att_weekly_insert_active" ON attendance_weekly;
DROP POLICY IF EXISTS "att_weekly_update_admin"  ON attendance_weekly;
DROP POLICY IF EXISTS "att_weekly_delete_admin"  ON attendance_weekly;

CREATE POLICY "att_weekly_select_active"
    ON attendance_weekly FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "att_weekly_insert_active"
    ON attendance_weekly FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'workers_payroll', 'create')
    );

CREATE POLICY "att_weekly_update_admin"
    ON attendance_weekly FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "att_weekly_delete_admin"
    ON attendance_weekly FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- ATTENDANCE MONTHLY
-- =============================================================================
DROP POLICY IF EXISTS "att_monthly_select_active" ON attendance_monthly;
DROP POLICY IF EXISTS "att_monthly_insert_active" ON attendance_monthly;
DROP POLICY IF EXISTS "att_monthly_update_admin"  ON attendance_monthly;
DROP POLICY IF EXISTS "att_monthly_delete_admin"  ON attendance_monthly;

CREATE POLICY "att_monthly_select_active"
    ON attendance_monthly FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "att_monthly_insert_active"
    ON attendance_monthly FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'workers_payroll', 'create')
    );

CREATE POLICY "att_monthly_update_admin"
    ON attendance_monthly FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "att_monthly_delete_admin"
    ON attendance_monthly FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- OUTSIDE LABOUR BILLS
-- =============================================================================
DROP POLICY IF EXISTS "olb_select_active" ON outside_labour_bills;
DROP POLICY IF EXISTS "olb_insert_active" ON outside_labour_bills;
DROP POLICY IF EXISTS "olb_update_admin"  ON outside_labour_bills;
DROP POLICY IF EXISTS "olb_delete_admin"  ON outside_labour_bills;

CREATE POLICY "olb_select_active"
    ON outside_labour_bills FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "olb_insert_active"
    ON outside_labour_bills FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'outside_labour', 'create')
        AND (
            fn_can_backdate(auth.uid())
            OR entry_date = fn_today_dhaka()
        )
    );

CREATE POLICY "olb_update_admin"
    ON outside_labour_bills FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "olb_delete_admin"
    ON outside_labour_bills FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- TRIPS
-- =============================================================================
DROP POLICY IF EXISTS "trips_select_active" ON trips;
DROP POLICY IF EXISTS "trips_insert_active" ON trips;
DROP POLICY IF EXISTS "trips_update_admin"  ON trips;
DROP POLICY IF EXISTS "trips_delete_admin"  ON trips;

CREATE POLICY "trips_select_active"
    ON trips FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "trips_insert_active"
    ON trips FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'trips', 'create')
        AND (
            fn_can_backdate(auth.uid())
            OR entry_date = fn_today_dhaka()
        )
    );

CREATE POLICY "trips_update_admin"
    ON trips FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "trips_delete_admin"
    ON trips FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- LOANS
-- =============================================================================
DROP POLICY IF EXISTS "loans_select_active" ON loans;
DROP POLICY IF EXISTS "loans_insert_admin"  ON loans;
DROP POLICY IF EXISTS "loans_update_admin"  ON loans;
DROP POLICY IF EXISTS "loans_delete_admin"  ON loans;

CREATE POLICY "loans_select_active"
    ON loans FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "loans_insert_admin"
    ON loans FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "loans_update_admin"
    ON loans FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "loans_delete_admin"
    ON loans FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- ASSETS
-- =============================================================================
DROP POLICY IF EXISTS "assets_select_active" ON assets;
DROP POLICY IF EXISTS "assets_insert_admin"  ON assets;
DROP POLICY IF EXISTS "assets_update_admin"  ON assets;
DROP POLICY IF EXISTS "assets_delete_admin"  ON assets;

CREATE POLICY "assets_select_active"
    ON assets FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "assets_insert_admin"
    ON assets FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "assets_update_admin"
    ON assets FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "assets_delete_admin"
    ON assets FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- BOOKS CLOSED
-- =============================================================================
DROP POLICY IF EXISTS "books_closed_select_active" ON books_closed;
DROP POLICY IF EXISTS "books_closed_insert_admin"  ON books_closed;
DROP POLICY IF EXISTS "books_closed_update_admin"  ON books_closed;
DROP POLICY IF EXISTS "books_closed_delete_admin"  ON books_closed;

CREATE POLICY "books_closed_select_active"
    ON books_closed FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "books_closed_insert_admin"
    ON books_closed FOR INSERT
    TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "books_closed_update_admin"
    ON books_closed FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "books_closed_delete_admin"
    ON books_closed FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PHYSICAL STOCK COUNTS
-- =============================================================================
DROP POLICY IF EXISTS "psc_select_active" ON physical_stock_counts;
DROP POLICY IF EXISTS "psc_insert_active" ON physical_stock_counts;
DROP POLICY IF EXISTS "psc_update_admin"  ON physical_stock_counts;
DROP POLICY IF EXISTS "psc_delete_admin"  ON physical_stock_counts;

CREATE POLICY "psc_select_active"
    ON physical_stock_counts FOR SELECT
    TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "psc_insert_active"
    ON physical_stock_counts FOR INSERT
    TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'stock', 'create')
    );

CREATE POLICY "psc_update_admin"
    ON physical_stock_counts FOR UPDATE
    TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "psc_delete_admin"
    ON physical_stock_counts FOR DELETE
    TO authenticated
    USING (fn_is_admin(auth.uid()));
