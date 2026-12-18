-- =============================================================================
-- 002_functions.sql
-- AMA Metal GI Wire Factory — Helper Functions & RPC Functions
-- Run AFTER 001_tables.sql
-- Dependency order: utility functions first, complex functions last.
-- =============================================================================

-- =============================================================================
-- fn_today_dhaka() → date
-- Returns the current date in Asia/Dhaka timezone
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_today_dhaka()
RETURNS date
LANGUAGE sql
STABLE
AS $$
    SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date;
$$;

-- =============================================================================
-- fn_is_active(uid uuid) → bool
-- Returns true if the user's profile status = 'active'
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_is_active(uid uuid)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM profiles
         WHERE id     = uid
           AND status = 'active'
    );
$$;

-- =============================================================================
-- fn_is_admin(uid uuid) → bool
-- Returns true if role is super_admin or admin AND profile is active
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_is_admin(uid uuid)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM profiles
         WHERE id     = uid
           AND role   IN ('super_admin','admin')
           AND status = 'active'
    );
$$;

-- =============================================================================
-- fn_is_super_admin(uid uuid) → bool
-- Returns true if role is super_admin AND profile is active
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_is_super_admin(uid uuid)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM profiles
         WHERE id     = uid
           AND role   = 'super_admin'
           AND status = 'active'
    );
$$;

-- =============================================================================
-- fn_can_backdate(uid uuid) → bool
-- Returns true if admin/super_admin OR has explicit can_backdate permission
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_can_backdate(uid uuid)
RETURNS bool
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT
        fn_is_admin(uid)
        OR EXISTS (
            SELECT 1
              FROM permissions
             WHERE user_id      = uid
               AND can_backdate = true
        );
$$;

-- =============================================================================
-- fn_has_permission(uid uuid, p_module text, p_action text) → bool
-- Checks a specific permission for a user. Admins/super_admins pass all checks.
-- p_action: 'view' | 'create' | 'edit' | 'delete' | 'backdate' | 'export'
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_has_permission(uid uuid, p_module text, p_action text)
RETURNS bool
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
    v_is_admin bool;
    v_perm     permissions%ROWTYPE;
BEGIN
    -- Admins bypass all permission checks
    v_is_admin := fn_is_admin(uid);
    IF v_is_admin THEN
        RETURN true;
    END IF;

    -- Must be active
    IF NOT fn_is_active(uid) THEN
        RETURN false;
    END IF;

    SELECT * INTO v_perm
      FROM permissions
     WHERE user_id = uid
       AND module  = p_module;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    RETURN CASE p_action
        WHEN 'view'     THEN v_perm.can_view
        WHEN 'create'   THEN v_perm.can_create
        WHEN 'edit'     THEN v_perm.can_edit
        WHEN 'delete'   THEN v_perm.can_delete
        WHEN 'backdate' THEN v_perm.can_backdate
        WHEN 'export'   THEN v_perm.can_export
        ELSE false
    END;
END;
$$;

-- =============================================================================
-- fn_pl_summary(p_start date, p_end date)
-- Returns one row summarising the P&L for the given date range.
-- All amounts in BDT.  Queries tables directly (no view dependencies).
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_pl_summary(p_start date, p_end date)
RETURNS TABLE (
    -- Income
    gross_sales               numeric,
    sales_discount            numeric,
    sales_returns             numeric,
    other_income              numeric,
    purchase_discount_income  numeric,
    net_income                numeric,
    total_sales_kg            numeric,
    -- Production cost
    bw_production_cost        numeric,
    lead_production_cost      numeric,
    material_issue_cost       numeric,
    direct_material_cost      numeric,
    worker_bill_cost          numeric,
    staff_bill_cost           numeric,
    outside_labour_cost       numeric,
    bhatti_bill_cost          numeric,
    total_production_cost     numeric,
    -- Opex
    opex_repairs              numeric,
    opex_utilities            numeric,
    opex_food                 numeric,
    opex_local_transport      numeric,
    opex_truck                numeric,
    opex_wages_expense        numeric,
    opex_office_other         numeric,
    total_opex                numeric,
    -- Finance
    finance_cost              numeric,
    -- Profit
    gross_profit              numeric,
    net_profit                numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
    v_gross_sales              numeric := 0;
    v_sales_discount           numeric := 0;
    v_sales_returns            numeric := 0;
    v_other_income             numeric := 0;
    v_purchase_discount_income numeric := 0;
    v_total_sales_kg           numeric := 0;

    v_bw_production_cost       numeric := 0;
    v_lead_production_cost     numeric := 0;
    v_material_issue_cost      numeric := 0;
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
BEGIN
    -- -------------------------------------------------------------------------
    -- Gross sales
    -- -------------------------------------------------------------------------
    SELECT
        COALESCE(SUM(
            CASE WHEN amount_input IS NOT NULL THEN amount_input
                 ELSE COALESCE(qty_out_kg, 0) * COALESCE(rate, 0)
            END
        ), 0),
        COALESCE(SUM(COALESCE(qty_out_kg, 0)), 0)
    INTO v_gross_sales, v_total_sales_kg
    FROM transactions
    WHERE entry_type = 'sale'
      AND entry_date BETWEEN p_start AND p_end
      AND is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Sales discount
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN amount_input IS NOT NULL THEN amount_input
             ELSE COALESCE(qty_out_kg, 0) * COALESCE(rate, 0)
        END
    ), 0)
    INTO v_sales_discount
    FROM transactions
    WHERE entry_type = 'sales_discount'
      AND entry_date BETWEEN p_start AND p_end
      AND is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Sales returns
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN amount_input IS NOT NULL THEN amount_input
             ELSE COALESCE(qty_in_kg, 0) * COALESCE(rate, 0)
        END
    ), 0)
    INTO v_sales_returns
    FROM transactions
    WHERE entry_type = 'sales_return'
      AND entry_date BETWEEN p_start AND p_end
      AND is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Other income
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN amount_input IS NOT NULL THEN amount_input
             ELSE COALESCE(qty_in_kg, 0) * COALESCE(rate, 0)
        END
    ), 0)
    INTO v_other_income
    FROM transactions
    WHERE entry_type IN ('other_income','other_receipt')
      AND entry_date BETWEEN p_start AND p_end
      AND is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Purchase discount income
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN amount_input IS NOT NULL THEN amount_input
             ELSE COALESCE(qty_in_kg, 0) * COALESCE(rate, 0)
        END
    ), 0)
    INTO v_purchase_discount_income
    FROM transactions
    WHERE entry_type = 'purchase_discount'
      AND entry_date BETWEEN p_start AND p_end
      AND is_deleted = false;

    -- -------------------------------------------------------------------------
    -- BW production cost: bw_used_kg × weighted avg purchase rate of source BW
    -- bw_used_kg = output_kg*(1 - coating/1000) for gi_wire,
    --              output_kg - lead_kg for jhar_wire
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE
            WHEN p.type = 'gi_wire'
                THEN pl.output_kg * (1.0 - COALESCE(p.coating_kg_per_1000, 0) / 1000.0)
            WHEN p.type = 'jhar_wire'
                THEN pl.output_kg - COALESCE(pl.lead_kg, 0)
            ELSE 0
        END
        * COALESCE(src_avg.avg_purchase_rate, 0)
    ), 0)
    INTO v_bw_production_cost
    FROM production_log pl
    JOIN products p ON p.id = pl.product_id
    LEFT JOIN (
        SELECT
            t.product_id,
            CASE
                WHEN SUM(COALESCE(t.qty_in_kg, 0)) > 0
                THEN SUM(COALESCE(t.qty_in_kg, 0) * COALESCE(t.rate, 0))
                     / SUM(COALESCE(t.qty_in_kg, 0))
                ELSE 0
            END AS avg_purchase_rate
        FROM transactions t
        WHERE t.entry_type = 'purchase'
          AND t.is_deleted = false
        GROUP BY t.product_id
    ) src_avg ON src_avg.product_id = pl.source_product_id
    WHERE pl.entry_date BETWEEN p_start AND p_end;

    -- -------------------------------------------------------------------------
    -- Lead production cost: lead_kg × avg purchase rate for Lead material
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        pl.lead_kg * COALESCE(mat_avg.avg_rate, 0)
    ), 0)
    INTO v_lead_production_cost
    FROM production_log pl
    JOIN products p ON p.id = pl.product_id
    LEFT JOIN (
        SELECT
            CASE
                WHEN SUM(COALESCE(t.qty_in_kg, 0)) > 0
                THEN SUM(COALESCE(t.qty_in_kg, 0) * COALESCE(t.rate, 0))
                     / SUM(COALESCE(t.qty_in_kg, 0))
                ELSE 0
            END AS avg_rate
        FROM transactions t
        JOIN materials m ON m.id = t.material_id
        WHERE t.entry_type = 'purchase'
          AND lower(m.name) LIKE '%lead%'
          AND t.is_deleted = false
    ) mat_avg ON true
    WHERE pl.entry_date BETWEEN p_start AND p_end
      AND pl.lead_kg > 0;

    -- -------------------------------------------------------------------------
    -- Material issue cost
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN amount_input IS NOT NULL THEN amount_input
             ELSE COALESCE(qty_out_kg, 0) * COALESCE(rate, 0)
        END
    ), 0)
    INTO v_material_issue_cost
    FROM transactions
    WHERE entry_type = 'material_issue'
      AND entry_date BETWEEN p_start AND p_end
      AND is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Weekly worker bill cost
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        (sh.salary / NULLIF(sh.work_days_per_week, 0))
        * (aw.days_worked + aw.friday_extra_days)
        + aw.bonus
    ), 0)
    INTO v_worker_bill_cost
    FROM attendance_weekly aw
    JOIN workers w ON w.id = aw.worker_id
    JOIN salary_history sh ON sh.id = (
        SELECT s2.id FROM salary_history s2
         WHERE s2.worker_id      = aw.worker_id
           AND s2.effective_from <= aw.week_end
         ORDER BY s2.effective_from DESC
         LIMIT 1
    )
    WHERE w.pay_type = 'weekly'
      AND aw.week_end BETWEEN p_start AND p_end;

    -- -------------------------------------------------------------------------
    -- Monthly staff bill cost
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        sh.salary
        - (am.absent_days * sh.salary / 30.0)
        + am.bonus
    ), 0)
    INTO v_staff_bill_cost
    FROM attendance_monthly am
    JOIN workers w ON w.id = am.worker_id
    JOIN salary_history sh ON sh.id = (
        SELECT s2.id FROM salary_history s2
         WHERE s2.worker_id      = am.worker_id
           AND s2.effective_from <= (am.month + interval '1 month' - interval '1 day')::date
         ORDER BY s2.effective_from DESC
         LIMIT 1
    )
    WHERE w.pay_type = 'monthly'
      AND am.month BETWEEN p_start AND p_end;

    -- -------------------------------------------------------------------------
    -- Outside labour cost
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN lump_sum > 0 THEN lump_sum ELSE days * rate END
    ), 0)
    INTO v_outside_labour_cost
    FROM outside_labour_bills
    WHERE entry_date BETWEEN p_start AND p_end;

    -- -------------------------------------------------------------------------
    -- Bhatti bill cost
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        COALESCE(rate_per_kg, 0) * COALESCE(returned_kg, 0)
    ), 0)
    INTO v_bhatti_bill_cost
    FROM bhatti_log
    WHERE return_date BETWEEN p_start AND p_end
      AND status IN ('partial','closed');

    -- -------------------------------------------------------------------------
    -- Opex: grouped by expense_item pl_group
    -- -------------------------------------------------------------------------
    SELECT
        COALESCE(SUM(CASE WHEN ei.pl_group = 'repairs_spares'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN ei.pl_group = 'utilities_rent'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN ei.pl_group = 'food'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN ei.pl_group = 'local_transport'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN ei.pl_group = 'truck'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN ei.pl_group = 'wages_expense'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN ei.pl_group = 'office_other'
            THEN CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
                      ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0) END
            ELSE 0 END), 0)
    INTO
        v_opex_repairs,
        v_opex_utilities,
        v_opex_food,
        v_opex_local_transport,
        v_opex_truck,
        v_opex_wages_expense,
        v_opex_office_other
    FROM transactions t
    JOIN expense_items ei ON ei.id = t.expense_item_id
    WHERE t.entry_type IN ('expense','maintenance_expense','other_expense')
      AND t.entry_date BETWEEN p_start AND p_end
      AND t.is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Finance cost
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        CASE WHEN t.amount_input IS NOT NULL THEN t.amount_input
             ELSE COALESCE(t.qty_out_kg, 0) * COALESCE(t.rate, 0)
        END
    ), 0)
    INTO v_finance_cost
    FROM transactions t
    JOIN expense_items ei ON ei.id = t.expense_item_id
    WHERE t.entry_type IN ('expense','maintenance_expense','other_expense')
      AND ei.pl_group = 'finance'
      AND t.entry_date BETWEEN p_start AND p_end
      AND t.is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Build result row
    -- -------------------------------------------------------------------------
    gross_sales               := v_gross_sales;
    sales_discount            := v_sales_discount;
    sales_returns             := v_sales_returns;
    other_income              := v_other_income;
    purchase_discount_income  := v_purchase_discount_income;
    net_income                := v_gross_sales - v_sales_discount - v_sales_returns
                                 + v_other_income + v_purchase_discount_income;
    total_sales_kg            := v_total_sales_kg;

    bw_production_cost        := v_bw_production_cost;
    lead_production_cost      := v_lead_production_cost;
    material_issue_cost       := v_material_issue_cost;
    direct_material_cost      := v_bw_production_cost + v_lead_production_cost
                                 + v_material_issue_cost;
    worker_bill_cost          := v_worker_bill_cost;
    staff_bill_cost           := v_staff_bill_cost;
    outside_labour_cost       := v_outside_labour_cost;
    bhatti_bill_cost          := v_bhatti_bill_cost;
    total_production_cost     := v_bw_production_cost + v_lead_production_cost
                                 + v_material_issue_cost + v_worker_bill_cost
                                 + v_staff_bill_cost + v_outside_labour_cost
                                 + v_bhatti_bill_cost;

    opex_repairs              := v_opex_repairs;
    opex_utilities            := v_opex_utilities;
    opex_food                 := v_opex_food;
    opex_local_transport      := v_opex_local_transport;
    opex_truck                := v_opex_truck;
    opex_wages_expense        := v_opex_wages_expense;
    opex_office_other         := v_opex_office_other;
    total_opex                := v_opex_repairs + v_opex_utilities + v_opex_food
                                 + v_opex_local_transport + v_opex_truck
                                 + v_opex_wages_expense + v_opex_office_other;

    finance_cost              := v_finance_cost;
    gross_profit              := net_income - total_production_cost;
    net_profit                := net_income - total_production_cost
                                 - total_opex - finance_cost;

    RETURN NEXT;
END;
$$;

-- =============================================================================
-- fn_net_position() → numeric
-- Assets (cash + stock value + receivables) − Liabilities (payables + loans)
-- Queries tables directly to avoid view dependencies.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_net_position()
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
    v_cash_total        numeric := 0;
    v_stock_value       numeric := 0;
    v_receivables       numeric := 0;
    v_payables          numeric := 0;
    v_loans_outstanding numeric := 0;
BEGIN
    -- -------------------------------------------------------------------------
    -- Cash: sum of all cash movements across payment accounts
    -- -------------------------------------------------------------------------
    SELECT COALESCE(
        SUM(
            CASE
                WHEN t.entry_type IN (
                    'sale','customer_collection','customer_advance','other_receipt',
                    'other_income','opening_balance','loan_received'
                ) AND t.payment_account_id IS NOT NULL
                THEN COALESCE(t.amount_input,
                     CASE
                         WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                         WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                         ELSE 0
                     END)
                ELSE 0
            END
            -
            CASE
                WHEN t.entry_type IN (
                    'purchase','purchase_payment','supplier_advance','wage_payment',
                    'worker_advance','worker_bonus','worker_donation',
                    'outside_labour_advance','outside_labour_payment','expense',
                    'maintenance_expense','other_expense','loan_installment',
                    'other_payment','job_work_payment','sales_return'
                ) AND t.payment_account_id IS NOT NULL
                THEN COALESCE(t.amount_input,
                     CASE
                         WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                         WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                         ELSE 0
                     END)
                ELSE 0
            END
        ), 0)
    INTO v_cash_total
    FROM transactions t
    WHERE t.is_deleted = false;

    -- -------------------------------------------------------------------------
    -- Stock value: inline calculation (products)
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        (
            p.opening_qty
            + COALESCE(pur.qty_in,  0)
            + COALESCE(po.kg,       0)
            + COALESCE(br.kg,       0)
            + COALESCE(sr.kg,       0)
            - COALESCE(sal.qty_out, 0)
            - COALESCE(bu.kg,       0)
            - COALESCE(bs.kg,       0)
        )
        * CASE
            WHEN (p.opening_qty + COALESCE(pur.qty_in, 0)) > 0
            THEN (p.opening_qty * p.opening_rate + COALESCE(apc.total_purchase_value, 0))
                 / (p.opening_qty + COALESCE(pur.qty_in, 0))
            ELSE p.opening_rate
          END
    ), 0)
    INTO v_stock_value
    FROM products p
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg) AS qty_in
        FROM transactions
        WHERE entry_type = 'purchase' AND is_deleted = false
        GROUP BY product_id
    ) pur ON pur.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_out_kg) AS qty_out
        FROM transactions
        WHERE entry_type = 'sale' AND is_deleted = false
        GROUP BY product_id
    ) sal ON sal.product_id = p.id
    LEFT JOIN (
        SELECT
            pl.source_product_id AS product_id,
            SUM(
                CASE
                    WHEN pr.type = 'gi_wire'
                    THEN pl.output_kg * (1.0 - COALESCE(pr.coating_kg_per_1000, 0) / 1000.0)
                    WHEN pr.type = 'jhar_wire'
                    THEN pl.output_kg - COALESCE(pl.lead_kg, 0)
                    ELSE 0
                END
            ) AS kg
        FROM production_log pl
        JOIN products pr ON pr.id = pl.product_id
        WHERE pl.source_product_id IS NOT NULL
        GROUP BY pl.source_product_id
    ) bu ON bu.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(output_kg) AS kg
        FROM production_log
        GROUP BY product_id
    ) po ON po.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(sent_kg) AS kg
        FROM bhatti_log
        GROUP BY product_id
    ) bs ON bs.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(returned_kg) AS kg
        FROM bhatti_log
        GROUP BY product_id
    ) br ON br.product_id = p.id
    LEFT JOIN (
        SELECT product_id, SUM(qty_in_kg) AS kg
        FROM transactions
        WHERE entry_type = 'sales_return' AND is_deleted = false
        GROUP BY product_id
    ) sr ON sr.product_id = p.id
    LEFT JOIN (
        SELECT product_id,
            SUM(qty_in_kg * COALESCE(rate, 0)) AS total_purchase_value
        FROM transactions
        WHERE entry_type = 'purchase' AND is_deleted = false AND qty_in_kg > 0
        GROUP BY product_id
    ) apc ON apc.product_id = p.id
    WHERE p.status = 'active';

    -- -------------------------------------------------------------------------
    -- Receivables: net customer balance (they owe us); positive only
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(sal.total,  0)
        - COALESCE(rec.total,  0)
        - COALESCE(disc.total, 0)
        - COALESCE(ret.total,  0),
        0
    )), 0)
    INTO v_receivables
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions
        WHERE entry_type = 'sale' AND is_deleted = false
        GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type IN ('customer_collection','customer_advance')
          AND is_deleted = false
        GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type = 'sales_discount' AND is_deleted = false
        GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions
        WHERE entry_type = 'sales_return' AND is_deleted = false
        GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer'
      AND p.status = 'active';

    -- -------------------------------------------------------------------------
    -- Payables: net supplier balance (we owe them); positive only
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(pur.total,  0)
        - COALESCE(pay.total,  0)
        - COALESCE(disc.total, 0),
        0
    )), 0)
    INTO v_payables
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions
        WHERE entry_type = 'purchase' AND is_deleted = false
        GROUP BY party_id
    ) pur ON pur.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type IN ('purchase_payment','supplier_advance')
          AND is_deleted = false
        GROUP BY party_id
    ) pay ON pay.party_id = p.id
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type = 'purchase_discount' AND is_deleted = false
        GROUP BY party_id
    ) disc ON disc.party_id = p.id
    WHERE p.type = 'supplier'
      AND p.status = 'active';

    -- -------------------------------------------------------------------------
    -- Loans outstanding (loans received that we must repay)
    -- -------------------------------------------------------------------------
    SELECT COALESCE(SUM(
        l.principal - COALESCE(repaid.total_repaid, 0)
    ), 0)
    INTO v_loans_outstanding
    FROM loans l
    LEFT JOIN (
        SELECT reference,
            SUM(COALESCE(amount_input, 0)) AS total_repaid
        FROM transactions
        WHERE entry_type = 'loan_installment' AND is_deleted = false
        GROUP BY reference
    ) repaid ON repaid.reference = l.reference_id
    WHERE l.loan_type IN ('received','samity')
      AND l.status = 'active';

    RETURN v_cash_total + v_stock_value + v_receivables
           - v_payables - v_loans_outstanding;
END;
$$;

-- =============================================================================
-- Admin RPCs (called from UserPanel / ApproveModal)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.approve_user_by_admin(
  p_user_id    uuid,
  p_role       text,
  p_permissions jsonb,
  p_admin_id   uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  perm jsonb;
BEGIN
  UPDATE profiles SET role = p_role, status = 'active', updated_at = now()
  WHERE id = p_user_id;

  DELETE FROM permissions WHERE user_id = p_user_id;

  FOR perm IN SELECT * FROM jsonb_array_elements(p_permissions) LOOP
    INSERT INTO permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_backdate, can_export, updated_by)
    VALUES (
      p_user_id,
      perm->>'module',
      COALESCE((perm->>'can_view')::bool, false),
      COALESCE((perm->>'can_create')::bool, false),
      COALESCE((perm->>'can_edit')::bool, false),
      COALESCE((perm->>'can_delete')::bool, false),
      COALESCE((perm->>'can_backdate')::bool, false),
      COALESCE((perm->>'can_export')::bool, false),
      p_admin_id
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_profiles_for_admin()
RETURNS SETOF profiles LANGUAGE sql SECURITY DEFINER AS $$
  SELECT * FROM profiles ORDER BY created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.get_permissions_for_admin(p_user_ids uuid[])
RETURNS SETOF permissions LANGUAGE sql SECURITY DEFINER AS $$
  SELECT * FROM permissions WHERE user_id = ANY(p_user_ids);
$$;
