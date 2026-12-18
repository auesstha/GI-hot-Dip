-- =============================================================================
-- 001_tables.sql
-- AMA Metal GI Wire Factory — Full Schema
-- =============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =============================================================================
-- PROFILES
-- =============================================================================
CREATE TABLE IF NOT EXISTS profiles (
    id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email       text UNIQUE NOT NULL,
    full_name   text,
    role        text NOT NULL DEFAULT 'staff'
                    CHECK (role IN ('super_admin','admin','staff')),
    status      text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','active','inactive','deleted')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role   ON profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(status);
CREATE INDEX IF NOT EXISTS idx_profiles_email  ON profiles(email);

-- =============================================================================
-- PERMISSIONS
-- =============================================================================
CREATE TABLE IF NOT EXISTS permissions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module       text NOT NULL
                     CHECK (module IN (
                         'cashbook','production','stock','suppliers','customers',
                         'workers_payroll','outside_labour','trips','bhatti',
                         'loans','assets','reports','master_data'
                     )),
    can_view     bool NOT NULL DEFAULT false,
    can_create   bool NOT NULL DEFAULT false,
    can_edit     bool NOT NULL DEFAULT false,
    can_delete   bool NOT NULL DEFAULT false,
    can_backdate bool NOT NULL DEFAULT false,
    can_export   bool NOT NULL DEFAULT false,
    updated_by   uuid REFERENCES profiles(id),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, module)
);

CREATE INDEX IF NOT EXISTS idx_permissions_user_id ON permissions(user_id);

-- =============================================================================
-- AUDIT LOG
-- =============================================================================
CREATE TABLE IF NOT EXISTS audit_log (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    performed_by  uuid REFERENCES profiles(id),
    action        text NOT NULL,
    target_table  text,
    target_id     uuid,
    old_value     jsonb,
    new_value     jsonb,
    note          text,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_performed_by ON audit_log(performed_by);
CREATE INDEX IF NOT EXISTS idx_audit_log_target_table ON audit_log(target_table);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at   ON audit_log(created_at DESC);

-- =============================================================================
-- PARTIES
-- =============================================================================
CREATE TABLE IF NOT EXISTS parties (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    phone       text,
    address     text,
    type        text NOT NULL
                    CHECK (type IN (
                        'supplier','customer','worker','outside_labour',
                        'bhatti_owner','driver','lender','investor',
                        'borrower','internal'
                    )),
    opening_due  numeric NOT NULL DEFAULT 0,
    credit_limit numeric NOT NULL DEFAULT 0,
    status      text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','inactive')),
    created_by  uuid REFERENCES profiles(id),
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Case-insensitive unique index on parties.name
CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_name_ci ON parties(lower(name));
CREATE INDEX IF NOT EXISTS idx_parties_type   ON parties(type);
CREATE INDEX IF NOT EXISTS idx_parties_status ON parties(status);

-- =============================================================================
-- PRODUCTS
-- =============================================================================
CREATE TABLE IF NOT EXISTS products (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code                 text UNIQUE NOT NULL,
    name                 text NOT NULL,
    type                 text NOT NULL
                             CHECK (type IN (
                                 'black_wire','black_wire_pora','gi_wire',
                                 'jhar_wire','scrap'
                             )),
    size                 text,
    unit                 text NOT NULL DEFAULT 'KG',
    opening_qty          numeric NOT NULL DEFAULT 0,
    opening_rate         numeric NOT NULL DEFAULT 0,
    coating_kg_per_1000  numeric NOT NULL DEFAULT 0,
    status               text NOT NULL DEFAULT 'active'
                             CHECK (status IN ('active','inactive')),
    created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_type   ON products(type);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);

-- =============================================================================
-- MATERIALS
-- =============================================================================
CREATE TABLE IF NOT EXISTS materials (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text UNIQUE NOT NULL,
    unit         text NOT NULL DEFAULT 'KG',
    category     text NOT NULL
                     CHECK (category IN ('raw','packaging')),
    opening_qty  numeric NOT NULL DEFAULT 0,
    opening_rate numeric NOT NULL DEFAULT 0,
    status       text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active','inactive')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_materials_category ON materials(category);
CREATE INDEX IF NOT EXISTS idx_materials_status   ON materials(status);

-- =============================================================================
-- EXPENSE ITEMS
-- =============================================================================
CREATE TABLE IF NOT EXISTS expense_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text UNIQUE NOT NULL,
    pl_group   text NOT NULL
                   CHECK (pl_group IN (
                       'repairs_spares','utilities_rent','food','local_transport',
                       'truck','wages_expense','office_other','finance'
                   )),
    status     text NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active','inactive')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_items_pl_group ON expense_items(pl_group);
CREATE INDEX IF NOT EXISTS idx_expense_items_status   ON expense_items(status);

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
CREATE TABLE IF NOT EXISTS payment_accounts (
    id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name   text UNIQUE NOT NULL,
    type   text NOT NULL CHECK (type IN ('cash','bank')),
    status text NOT NULL DEFAULT 'active'
               CHECK (status IN ('active','inactive'))
);

-- =============================================================================
-- COST CENTERS
-- =============================================================================
CREATE TABLE IF NOT EXISTS cost_centers (
    id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name   text UNIQUE NOT NULL,
    status text NOT NULL DEFAULT 'active'
               CHECK (status IN ('active','inactive'))
);

-- =============================================================================
-- TRANSACTIONS  (Cashbook)
-- =============================================================================
CREATE TABLE IF NOT EXISTS transactions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    txn_no              text UNIQUE NOT NULL,
    entry_date          date NOT NULL,
    entry_type          text NOT NULL
                            CHECK (entry_type IN (
                                -- Receipt
                                'sale','customer_collection','customer_advance',
                                'other_receipt','other_income','opening_balance',
                                'loan_received',
                                -- Payment
                                'purchase','purchase_payment','supplier_advance',
                                'wage_payment','worker_advance','worker_bonus',
                                'worker_donation','outside_labour_advance',
                                'outside_labour_payment','expense',
                                'maintenance_expense','other_expense',
                                'loan_installment','other_payment',
                                'job_work_payment','sales_return',
                                -- Non-cash
                                'purchase_discount','sales_discount',
                                'worker_advance_adjustment','material_issue',
                                'job_work_issue','job_work_return'
                            )),
    party_id            uuid REFERENCES parties(id),
    product_id          uuid REFERENCES products(id),
    material_id         uuid REFERENCES materials(id),
    expense_item_id     uuid REFERENCES expense_items(id),
    qty_in_kg           numeric NOT NULL DEFAULT 0,
    qty_out_kg          numeric NOT NULL DEFAULT 0,
    rate                numeric,
    amount_input        numeric,
    discount            numeric NOT NULL DEFAULT 0,
    payment_account_id  uuid REFERENCES payment_accounts(id),
    reference           text,
    description         text,
    photo_url           text,
    cost_center_id      uuid REFERENCES cost_centers(id),
    bundle_count        integer NOT NULL DEFAULT 0,
    rate_status         text NOT NULL DEFAULT 'confirmed'
                            CHECK (rate_status IN ('confirmed','pending')),
    is_deleted          bool NOT NULL DEFAULT false,
    deleted_by          uuid REFERENCES profiles(id),
    deleted_at          timestamptz,
    created_by          uuid NOT NULL REFERENCES profiles(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_by          uuid REFERENCES profiles(id),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_txn_entry_date     ON transactions(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_txn_entry_type     ON transactions(entry_type);
CREATE INDEX IF NOT EXISTS idx_txn_party_id       ON transactions(party_id);
CREATE INDEX IF NOT EXISTS idx_txn_product_id     ON transactions(product_id);
CREATE INDEX IF NOT EXISTS idx_txn_material_id    ON transactions(material_id);
CREATE INDEX IF NOT EXISTS idx_txn_rate_status    ON transactions(rate_status);
CREATE INDEX IF NOT EXISTS idx_txn_is_deleted     ON transactions(is_deleted);
CREATE INDEX IF NOT EXISTS idx_txn_payment_acct   ON transactions(payment_account_id);
CREATE INDEX IF NOT EXISTS idx_txn_created_by     ON transactions(created_by);
CREATE INDEX IF NOT EXISTS idx_txn_no             ON transactions(txn_no);

-- =============================================================================
-- PRODUCTION LOG
-- =============================================================================
CREATE TABLE IF NOT EXISTS production_log (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date        date NOT NULL,
    product_id        uuid NOT NULL REFERENCES products(id),
    source_product_id uuid REFERENCES products(id),
    output_kg         numeric NOT NULL,
    lead_kg           numeric NOT NULL DEFAULT 0,
    note              text,
    created_by        uuid NOT NULL REFERENCES profiles(id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_by        uuid REFERENCES profiles(id),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (entry_date, product_id)
);

CREATE INDEX IF NOT EXISTS idx_prod_log_entry_date  ON production_log(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_prod_log_product_id  ON production_log(product_id);

-- =============================================================================
-- BHATTI LOG (outside bhatti)
-- =============================================================================
CREATE TABLE IF NOT EXISTS bhatti_log (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    send_date        date NOT NULL,
    bhatti_owner_id  uuid NOT NULL REFERENCES parties(id),
    product_id       uuid NOT NULL REFERENCES products(id),
    sent_kg          numeric NOT NULL,
    return_date      date,
    returned_kg      numeric NOT NULL DEFAULT 0,
    rate_per_kg      numeric,
    note             text,
    status           text NOT NULL DEFAULT 'open'
                         CHECK (status IN ('open','partial','closed')),
    created_by       uuid NOT NULL REFERENCES profiles(id),
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bhatti_log_send_date       ON bhatti_log(send_date DESC);
CREATE INDEX IF NOT EXISTS idx_bhatti_log_bhatti_owner_id ON bhatti_log(bhatti_owner_id);
CREATE INDEX IF NOT EXISTS idx_bhatti_log_status          ON bhatti_log(status);

-- =============================================================================
-- WORKERS
-- =============================================================================
CREATE TABLE IF NOT EXISTS workers (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id     uuid NOT NULL REFERENCES parties(id),
    designation  text,
    pay_type     text NOT NULL
                     CHECK (pay_type IN ('weekly','monthly')),
    team         text,
    status       text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active','inactive')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workers_party_id ON workers(party_id);
CREATE INDEX IF NOT EXISTS idx_workers_status   ON workers(status);
CREATE INDEX IF NOT EXISTS idx_workers_pay_type ON workers(pay_type);

-- =============================================================================
-- SALARY HISTORY
-- =============================================================================
CREATE TABLE IF NOT EXISTS salary_history (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id            uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    effective_from       date NOT NULL,
    salary               numeric NOT NULL,
    work_days_per_week   integer NOT NULL DEFAULT 6,
    paid_days_per_week   integer NOT NULL DEFAULT 6,
    created_by           uuid REFERENCES profiles(id),
    created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_salary_history_worker_id      ON salary_history(worker_id);
CREATE INDEX IF NOT EXISTS idx_salary_history_effective_from ON salary_history(effective_from DESC);

-- =============================================================================
-- ATTENDANCE WEEKLY
-- =============================================================================
CREATE TABLE IF NOT EXISTS attendance_weekly (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    week_start         date NOT NULL,
    week_end           date NOT NULL,
    worker_id          uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    days_worked        numeric NOT NULL DEFAULT 0,
    friday_extra_days  numeric NOT NULL DEFAULT 0,
    bonus              numeric NOT NULL DEFAULT 0,
    created_by         uuid REFERENCES profiles(id),
    created_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (worker_id, week_start)
);

CREATE INDEX IF NOT EXISTS idx_att_weekly_worker_id  ON attendance_weekly(worker_id);
CREATE INDEX IF NOT EXISTS idx_att_weekly_week_start ON attendance_weekly(week_start DESC);

-- =============================================================================
-- ATTENDANCE MONTHLY
-- =============================================================================
CREATE TABLE IF NOT EXISTS attendance_monthly (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    month        date NOT NULL,
    worker_id    uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    absent_days  numeric NOT NULL DEFAULT 0,
    bonus        numeric NOT NULL DEFAULT 0,
    created_by   uuid REFERENCES profiles(id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (worker_id, month)
);

CREATE INDEX IF NOT EXISTS idx_att_monthly_worker_id ON attendance_monthly(worker_id);
CREATE INDEX IF NOT EXISTS idx_att_monthly_month     ON attendance_monthly(month DESC);

-- =============================================================================
-- OUTSIDE LABOUR BILLS
-- =============================================================================
CREATE TABLE IF NOT EXISTS outside_labour_bills (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date        date NOT NULL,
    party_id          uuid NOT NULL REFERENCES parties(id),
    work_description  text,
    days              numeric NOT NULL DEFAULT 0,
    rate              numeric NOT NULL DEFAULT 0,
    lump_sum          numeric NOT NULL DEFAULT 0,
    cost_center_id    uuid REFERENCES cost_centers(id),
    created_by        uuid NOT NULL REFERENCES profiles(id),
    created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_olb_entry_date ON outside_labour_bills(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_olb_party_id   ON outside_labour_bills(party_id);

-- =============================================================================
-- TRIPS
-- =============================================================================
CREATE TABLE IF NOT EXISTS trips (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date     date NOT NULL,
    driver_id      uuid NOT NULL REFERENCES parties(id),
    vehicle        text,
    from_location  text,
    to_location    text,
    goods          text,
    weight_kg      numeric NOT NULL DEFAULT 0,
    trip_count     integer NOT NULL DEFAULT 1,
    fare_per_trip  numeric NOT NULL DEFAULT 0,
    cost_center_id uuid REFERENCES cost_centers(id),
    created_by     uuid NOT NULL REFERENCES profiles(id),
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trips_entry_date ON trips(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_trips_driver_id  ON trips(driver_id);

-- =============================================================================
-- LOANS
-- =============================================================================
CREATE TABLE IF NOT EXISTS loans (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_id  text UNIQUE NOT NULL,
    loan_type     text NOT NULL
                      CHECK (loan_type IN (
                          'received','given','samity','investor','security_deposit'
                      )),
    party_id      uuid REFERENCES parties(id),
    principal     numeric NOT NULL,
    interest_rate numeric NOT NULL DEFAULT 0,
    start_date    date,
    notes         text,
    status        text NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active','closed')),
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loans_party_id  ON loans(party_id);
CREATE INDEX IF NOT EXISTS idx_loans_status    ON loans(status);
CREATE INDEX IF NOT EXISTS idx_loans_loan_type ON loans(loan_type);

-- =============================================================================
-- ASSETS
-- =============================================================================
CREATE TABLE IF NOT EXISTS assets (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_id   text UNIQUE NOT NULL,
    name           text NOT NULL,
    category       text,
    qty            integer NOT NULL DEFAULT 1,
    location       text,
    status         text NOT NULL DEFAULT 'in_use'
                       CHECK (status IN ('in_use','stored','for_sale','sold','scrapped')),
    purchase_date  date,
    purchase_cost  numeric NOT NULL DEFAULT 0,
    sale_amount    numeric NOT NULL DEFAULT 0,
    notes          text,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assets_status   ON assets(status);
CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category);

-- =============================================================================
-- BOOKS CLOSED
-- =============================================================================
CREATE TABLE IF NOT EXISTS books_closed (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    closed_up_to  date NOT NULL,
    set_by        uuid REFERENCES profiles(id),
    set_at        timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- PHYSICAL STOCK COUNTS
-- =============================================================================
CREATE TABLE IF NOT EXISTS physical_stock_counts (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    count_date   date NOT NULL,
    item_type    text NOT NULL CHECK (item_type IN ('product','material')),
    product_id   uuid REFERENCES products(id),
    material_id  uuid REFERENCES materials(id),
    counted_qty  numeric NOT NULL,
    system_qty   numeric NOT NULL,
    difference   numeric GENERATED ALWAYS AS (counted_qty - system_qty) STORED,
    notes        text,
    created_by   uuid REFERENCES profiles(id),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_psc_count_date  ON physical_stock_counts(count_date DESC);
CREATE INDEX IF NOT EXISTS idx_psc_product_id  ON physical_stock_counts(product_id);
CREATE INDEX IF NOT EXISTS idx_psc_material_id ON physical_stock_counts(material_id);

-- =============================================================================
-- TRIGGERS: updated_at auto-update
-- =============================================================================
CREATE OR REPLACE FUNCTION trg_set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

-- profiles
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- permissions
DROP TRIGGER IF EXISTS trg_permissions_updated_at ON permissions;
CREATE TRIGGER trg_permissions_updated_at
    BEFORE UPDATE ON permissions
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- transactions
DROP TRIGGER IF EXISTS trg_transactions_updated_at ON transactions;
CREATE TRIGGER trg_transactions_updated_at
    BEFORE UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- production_log
DROP TRIGGER IF EXISTS trg_production_log_updated_at ON production_log;
CREATE TRIGGER trg_production_log_updated_at
    BEFORE UPDATE ON production_log
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =============================================================================
-- TRIGGER: txn_no auto-generation (TXN-YYYYMMDD-NNNN using Asia/Dhaka date)
-- =============================================================================
CREATE OR REPLACE FUNCTION trg_gen_txn_no()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_date_str  text;
    v_seq       int;
    v_txn_no    text;
BEGIN
    -- Use Asia/Dhaka timezone for the date portion
    v_date_str := to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYYMMDD');

    -- Count existing transactions for today (Dhaka date) to build sequence
    SELECT COUNT(*) + 1
      INTO v_seq
      FROM transactions
     WHERE txn_no LIKE 'TXN-' || v_date_str || '-%';

    v_txn_no := 'TXN-' || v_date_str || '-' || lpad(v_seq::text, 4, '0');

    -- Ensure uniqueness in case of race condition
    WHILE EXISTS (SELECT 1 FROM transactions WHERE txn_no = v_txn_no) LOOP
        v_seq    := v_seq + 1;
        v_txn_no := 'TXN-' || v_date_str || '-' || lpad(v_seq::text, 4, '0');
    END LOOP;

    NEW.txn_no := v_txn_no;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_txn_no ON transactions;
CREATE TRIGGER trg_transactions_txn_no
    BEFORE INSERT ON transactions
    FOR EACH ROW
    WHEN (NEW.txn_no IS NULL OR NEW.txn_no = '')
    EXECUTE FUNCTION trg_gen_txn_no();

-- =============================================================================
-- TRIGGER: super_admin guard on profiles
-- Only one super_admin allowed; email must be au.esstha@gmail.com
-- Cannot UPDATE role/status of super_admin row; cannot DELETE super_admin
-- =============================================================================
CREATE OR REPLACE FUNCTION trg_super_admin_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_existing_sa_id uuid;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.role = 'super_admin' THEN
            -- Must be the designated email
            IF NEW.email <> 'au.esstha@gmail.com' THEN
                RAISE EXCEPTION 'super_admin role is reserved for au.esstha@gmail.com';
            END IF;
            -- Only one super_admin
            SELECT id INTO v_existing_sa_id
              FROM profiles
             WHERE role = 'super_admin'
             LIMIT 1;
            IF v_existing_sa_id IS NOT NULL THEN
                RAISE EXCEPTION 'A super_admin already exists. Only one super_admin is allowed.';
            END IF;
        END IF;
        RETURN NEW;

    ELSIF TG_OP = 'UPDATE' THEN
        -- Protect the super_admin row: role and status cannot be changed
        IF OLD.role = 'super_admin' THEN
            IF NEW.role <> OLD.role THEN
                RAISE EXCEPTION 'Cannot change the role of super_admin.';
            END IF;
            IF NEW.status <> OLD.status THEN
                RAISE EXCEPTION 'Cannot change the status of super_admin.';
            END IF;
        END IF;
        -- Prevent promoting another user to super_admin
        IF NEW.role = 'super_admin' AND OLD.role <> 'super_admin' THEN
            RAISE EXCEPTION 'Cannot promote a user to super_admin.';
        END IF;
        RETURN NEW;

    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.role = 'super_admin' THEN
            RAISE EXCEPTION 'Cannot delete the super_admin profile.';
        END IF;
        RETURN OLD;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_super_admin_guard ON profiles;
CREATE TRIGGER trg_profiles_super_admin_guard
    BEFORE INSERT OR UPDATE OR DELETE ON profiles
    FOR EACH ROW EXECUTE FUNCTION trg_super_admin_guard();

-- =============================================================================
-- TRIGGER: auto-create profile on auth.users INSERT
-- =============================================================================
CREATE OR REPLACE FUNCTION trg_handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    INSERT INTO profiles (id, email, full_name, role, status)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
        CASE WHEN NEW.email = 'au.esstha@gmail.com' THEN 'super_admin' ELSE 'staff' END,
        CASE WHEN NEW.email = 'au.esstha@gmail.com' THEN 'active'      ELSE 'pending' END
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION trg_handle_new_user();
