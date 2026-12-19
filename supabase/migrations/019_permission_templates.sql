-- 019_permission_templates.sql
-- Permission templates table + seed data

CREATE TABLE IF NOT EXISTS permission_templates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text UNIQUE NOT NULL,
  label_bn   text NOT NULL,
  keys       text[] NOT NULL,
  note       text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE permission_templates ENABLE ROW LEVEL SECURITY;

-- SELECT: all active users
CREATE POLICY "permission_templates_select"
  ON permission_templates
  FOR SELECT
  TO authenticated
  USING (fn_is_active(auth.uid()));

-- INSERT: super_admin only
CREATE POLICY "permission_templates_insert"
  ON permission_templates
  FOR INSERT
  TO authenticated
  WITH CHECK (fn_is_super_admin(auth.uid()));

-- UPDATE: super_admin only
CREATE POLICY "permission_templates_update"
  ON permission_templates
  FOR UPDATE
  TO authenticated
  USING (fn_is_super_admin(auth.uid()))
  WITH CHECK (fn_is_super_admin(auth.uid()));

-- DELETE: super_admin only
CREATE POLICY "permission_templates_delete"
  ON permission_templates
  FOR DELETE
  TO authenticated
  USING (fn_is_super_admin(auth.uid()));

-- Seed: 10 templates
INSERT INTO permission_templates (name, label_bn, keys) VALUES

  ('accounts_staff',
   'একাউন্টস স্টাফ',
   ARRAY[
     'cashbook.view',
     'cashbook.create',
     'cashbook.entry_expense',
     'cashbook.entry_other_payment',
     'cashbook.entry_other_receipt',
     'cashbook.view_balance',
     'reports.cashbook_report'
   ]
  ),

  ('sales_staff',
   'বিক্রয় স্টাফ',
   ARRAY[
     'sales.view',
     'sales.create',
     'customers.view',
     'customers.view_ledger',
     'cashbook.entry_sale',
     'cashbook.entry_customer_collection',
     'cashbook.entry_customer_advance'
   ]
  ),

  ('purchase_staff',
   'ক্রয় স্টাফ',
   ARRAY[
     'purchase.view',
     'purchase.create',
     'suppliers.view',
     'suppliers.view_ledger',
     'cashbook.entry_purchase',
     'cashbook.entry_purchase_payment',
     'cashbook.entry_supplier_advance'
   ]
  ),

  ('production_supervisor',
   'উৎপাদন সুপারভাইজার',
   ARRAY[
     'production.view',
     'production.create',
     'production.batch_entry',
     'stock.view',
     'stock.physical_count',
     'bhatti.view',
     'bhatti.create'
   ]
  ),

  ('payroll_manager',
   'পেরোল ম্যানেজার',
   ARRAY[
     'workers_payroll.view',
     'workers_payroll.create',
     'workers_payroll.view_attendance',
     'workers_payroll.edit_attendance',
     'workers_payroll.view_salary',
     'workers_payroll.process_payroll',
     'outside_labour.view',
     'outside_labour.create',
     'trips.view',
     'trips.create'
   ]
  ),

  ('storekeeper',
   'স্টোরকিপার',
   ARRAY[
     'stock.view',
     'stock.view_all_products',
     'stock.physical_count',
     'production.view',
     'purchase.view'
   ]
  ),

  ('attendance_operator',
   'হাজিরা অপারেটর',
   ARRAY[
     'workers_payroll.view',
     'workers_payroll.view_attendance',
     'workers_payroll.edit_attendance'
   ]
  ),

  ('transport_operator',
   'ট্রান্সপোর্ট অপারেটর',
   ARRAY[
     'trips.view',
     'trips.create',
     'trips.view_driver_ledger'
   ]
  ),

  ('readonly_auditor',
   'শুধু পড়ার অ্যাক্সেস',
   ARRAY[
     'cashbook.view',
     'sales.view',
     'purchase.view',
     'production.view',
     'stock.view',
     'suppliers.view',
     'customers.view',
     'workers_payroll.view',
     'reports.view'
   ]
  ),

  ('data_entry_basic',
   'বেসিক ডেটা এন্ট্রি',
   ARRAY[
     'cashbook.view',
     'cashbook.create',
     'cashbook.entry_sale',
     'cashbook.entry_purchase',
     'cashbook.entry_expense'
   ]
  )

ON CONFLICT (name) DO NOTHING;
