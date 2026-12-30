// Permission key registry for AMA METAL GI Wire Factory RBAC system.
// Keys are formatted as "module.action".
// Bengali labels are used throughout the UI.
//
// Module order follows the app navigation flow:
//   Dashboard → Cashbook → Sales → Orders → Purchase →
//   Customers → Suppliers → Production → Stock →
//   Workers → Outside Labour → Trips → Bhatti →
//   Loans → Investors → Assets →
//   Tasks → Reports → Documents → Master Data → Admin

export interface PermissionDef {
  key: string
  labelBn: string
  group: 'দেখা' | 'এন্ট্রি' | 'সম্পাদনা' | 'আর্থিক' | 'অনুমোদন' | 'রিপোর্ট'
}

export interface ModuleDef {
  key: string
  labelBn: string
  icon: string
  permissions: PermissionDef[]
}

// ---------------------------------------------------------------------------
// Module definitions
// ---------------------------------------------------------------------------

export const PERMISSION_MODULES: ModuleDef[] = [

  // ── Dashboard ─────────────────────────────────────────────────────────────
  {
    key: 'dashboard',
    labelBn: 'ড্যাশবোর্ড',
    icon: '🏠',
    permissions: [
      { key: 'dashboard.view',              labelBn: 'ড্যাশবোর্ড দেখা',         group: 'দেখা' },
      { key: 'dashboard.view_production',   labelBn: 'আজকের উৎপাদন দেখা',      group: 'দেখা' },
      { key: 'dashboard.view_tasks',        labelBn: 'টাস্ক সারাংশ দেখা',      group: 'দেখা' },
      { key: 'dashboard.view_cash_balance', labelBn: 'নগদ ব্যালেন্স দেখা',      group: 'আর্থিক' },
      { key: 'dashboard.view_bank_balance', labelBn: 'ব্যাংক ব্যালেন্স দেখা',  group: 'আর্থিক' },
      { key: 'dashboard.view_receivables',  labelBn: 'পাওনা (দেনাদার) দেখা',   group: 'আর্থিক' },
      { key: 'dashboard.view_payables',     labelBn: 'দেনা (পাওনাদার) দেখা',   group: 'আর্থিক' },
      { key: 'dashboard.view_stock_value',  labelBn: 'স্টক মূল্য দেখা',        group: 'আর্থিক' },
      { key: 'dashboard.view_pl',           labelBn: 'লাভ-ক্ষতি সারাংশ দেখা', group: 'আর্থিক' },
    ],
  },

  // ── Cashbook ──────────────────────────────────────────────────────────────
  {
    key: 'cashbook',
    labelBn: 'ক্যাশবুক',
    icon: '📒',
    permissions: [
      // দেখা
      { key: 'cashbook.view',                      labelBn: 'ক্যাশবুক দেখা',              group: 'দেখা' },
      { key: 'cashbook.view_rate',                 labelBn: 'হার দেখা',                   group: 'দেখা' },
      { key: 'cashbook.view_balance',              labelBn: 'ক্যাশ ব্যালেন্স দেখা',      group: 'আর্থিক' },
      // এন্ট্রি — general
      { key: 'cashbook.create',                    labelBn: 'এন্ট্রি তৈরি (সাধারণ)',      group: 'এন্ট্রি' },
      { key: 'cashbook.entry_sale',                labelBn: 'বিক্রয় এন্ট্রি',            group: 'এন্ট্রি' },
      { key: 'cashbook.entry_sale_return',         labelBn: 'বিক্রয় ফেরত এন্ট্রি',       group: 'এন্ট্রি' },
      { key: 'cashbook.entry_purchase',            labelBn: 'ক্রয় এন্ট্রি',              group: 'এন্ট্রি' },
      { key: 'cashbook.entry_purchase_return',     labelBn: 'ক্রয় ফেরত এন্ট্রি',         group: 'এন্ট্রি' },
      { key: 'cashbook.entry_material_purchase',   labelBn: 'কাঁচামাল ক্রয় এন্ট্রি',    group: 'এন্ট্রি' },
      { key: 'cashbook.entry_customer_collection', labelBn: 'গ্রাহক আদায় এন্ট্রি',       group: 'এন্ট্রি' },
      { key: 'cashbook.entry_customer_advance',    labelBn: 'গ্রাহক অগ্রিম এন্ট্রি',     group: 'এন্ট্রি' },
      { key: 'cashbook.entry_purchase_payment',    labelBn: 'সরবরাহকারী পরিশোধ এন্ট্রি', group: 'এন্ট্রি' },
      { key: 'cashbook.entry_supplier_advance',    labelBn: 'সরবরাহকারী অগ্রিম এন্ট্রি', group: 'এন্ট্রি' },
      { key: 'cashbook.entry_expense',             labelBn: 'খরচ এন্ট্রি',               group: 'এন্ট্রি' },
      { key: 'cashbook.entry_wage_payment',        labelBn: 'মজুরি প্রদান এন্ট্রি',      group: 'এন্ট্রি' },
      { key: 'cashbook.entry_worker_advance',      labelBn: 'শ্রমিক অগ্রিম এন্ট্রি',    group: 'এন্ট্রি' },
      { key: 'cashbook.entry_job_work',            labelBn: 'জব-ওয়ার্ক এন্ট্রি',         group: 'এন্ট্রি' },
      { key: 'cashbook.entry_loan',                labelBn: 'ঋণ সম্পর্কিত এন্ট্রি',      group: 'এন্ট্রি' },
      { key: 'cashbook.entry_other_receipt',       labelBn: 'অন্যান্য রশিদ এন্ট্রি',     group: 'এন্ট্রি' },
      { key: 'cashbook.entry_other_payment',       labelBn: 'অন্যান্য পরিশোধ এন্ট্রি',  group: 'এন্ট্রি' },
      // সম্পাদনা
      { key: 'cashbook.edit',                      labelBn: 'এন্ট্রি সম্পাদনা',          group: 'সম্পাদনা' },
      { key: 'cashbook.delete',                    labelBn: 'এন্ট্রি মুছা',              group: 'সম্পাদনা' },
      { key: 'cashbook.backdate',                  labelBn: 'পুরনো তারিখে এন্ট্রি',      group: 'সম্পাদনা' },
      // অনুমোদন
      { key: 'cashbook.direct_post',               labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)', group: 'অনুমোদন' },
      { key: 'cashbook.update_pending_rate',        labelBn: 'পেন্ডিং রেট আপডেট',        group: 'অনুমোদন' },
      // রিপোর্ট
      { key: 'cashbook.print_voucher',             labelBn: 'ভাউচার প্রিন্ট',             group: 'রিপোর্ট' },
      { key: 'cashbook.export',                    labelBn: 'ক্যাশবুক এক্সপোর্ট',         group: 'রিপোর্ট' },
    ],
  },

  // ── Smart Sales (Orders / Invoices) ───────────────────────────────────────
  {
    key: 'sales',
    labelBn: 'স্মার্ট বিক্রয়',
    icon: '🧾',
    permissions: [
      { key: 'sales.view',           labelBn: 'বিক্রয় ইনভয়েস দেখা',          group: 'দেখা' },
      { key: 'sales.view_rate',      labelBn: 'বিক্রয় হার দেখা',              group: 'দেখা' },
      { key: 'sales.view_discount',  labelBn: 'ছাড় দেখা',                     group: 'দেখা' },
      { key: 'sales.create',         labelBn: 'ইনভয়েস তৈরি',                  group: 'এন্ট্রি' },
      { key: 'sales.edit',           labelBn: 'ইনভয়েস সম্পাদনা',              group: 'সম্পাদনা' },
      { key: 'sales.delete',         labelBn: 'ইনভয়েস মুছা',                  group: 'সম্পাদনা' },
      { key: 'sales.backdate',       labelBn: 'পুরনো তারিখে বিক্রয়',          group: 'সম্পাদনা' },
      { key: 'sales.set_discount',   labelBn: 'ছাড় নির্ধারণ',                 group: 'আর্থিক' },
      { key: 'sales.direct_post',    labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)', group: 'অনুমোদন' },
      { key: 'sales.print',          labelBn: 'ইনভয়েস প্রিন্ট',              group: 'রিপোর্ট' },
      { key: 'sales.export',         labelBn: 'বিক্রয় এক্সপোর্ট',             group: 'রিপোর্ট' },
    ],
  },

  // ── Market Orders ─────────────────────────────────────────────────────────
  {
    key: 'orders',
    labelBn: 'মার্কেট অর্ডার',
    icon: '🛒',
    permissions: [
      { key: 'orders.view',             labelBn: 'অর্ডার দেখা',                group: 'দেখা' },
      { key: 'orders.view_all',         labelBn: 'সব অর্ডার দেখা (সব ব্যবহারকারীর)', group: 'দেখা' },
      { key: 'orders.create',           labelBn: 'অর্ডার তৈরি',                group: 'এন্ট্রি' },
      { key: 'orders.edit',             labelBn: 'অর্ডার সম্পাদনা',            group: 'সম্পাদনা' },
      { key: 'orders.delete',           labelBn: 'অর্ডার মুছা',                group: 'সম্পাদনা' },
      { key: 'orders.add_delivery',     labelBn: 'ডেলিভারি যোগ করা',           group: 'এন্ট্রি' },
      { key: 'orders.view_delivery',    labelBn: 'ডেলিভারি ইতিহাস দেখা',       group: 'দেখা' },
      { key: 'orders.approve',          labelBn: 'অর্ডার অনুমোদন',             group: 'অনুমোদন' },
      { key: 'orders.export',           labelBn: 'অর্ডার এক্সপোর্ট',            group: 'রিপোর্ট' },
      { key: 'orders.print',            labelBn: 'অর্ডার প্রিন্ট',              group: 'রিপোর্ট' },
    ],
  },

  // ── Smart Purchase ────────────────────────────────────────────────────────
  {
    key: 'purchase',
    labelBn: 'স্মার্ট ক্রয়',
    icon: '📦',
    permissions: [
      { key: 'purchase.view',          labelBn: 'ক্রয় ইনভয়েস দেখা',           group: 'দেখা' },
      { key: 'purchase.view_rate',     labelBn: 'ক্রয় হার দেখা',              group: 'দেখা' },
      { key: 'purchase.view_discount', labelBn: 'ক্রয় ছাড় দেখা',             group: 'দেখা' },
      { key: 'purchase.create',        labelBn: 'ক্রয় ইনভয়েস তৈরি',           group: 'এন্ট্রি' },
      { key: 'purchase.edit',          labelBn: 'ক্রয় ইনভয়েস সম্পাদনা',       group: 'সম্পাদনা' },
      { key: 'purchase.delete',        labelBn: 'ক্রয় ইনভয়েস মুছা',           group: 'সম্পাদনা' },
      { key: 'purchase.backdate',      labelBn: 'পুরনো তারিখে ক্রয়',           group: 'সম্পাদনা' },
      { key: 'purchase.set_discount',  labelBn: 'ক্রয় ছাড় নির্ধারণ',          group: 'আর্থিক' },
      { key: 'purchase.direct_post',   labelBn: 'সরাসরি পোস্ট (অনুমোদন ছাড়া)', group: 'অনুমোদন' },
      { key: 'purchase.print',         labelBn: 'ক্রয় ইনভয়েস প্রিন্ট',        group: 'রিপোর্ট' },
      { key: 'purchase.export',        labelBn: 'ক্রয় এক্সপোর্ট',              group: 'রিপোর্ট' },
    ],
  },

  // ── Customers ─────────────────────────────────────────────────────────────
  {
    key: 'customers',
    labelBn: 'গ্রাহক',
    icon: '👤',
    permissions: [
      { key: 'customers.view',             labelBn: 'গ্রাহক তালিকা দেখা',       group: 'দেখা' },
      { key: 'customers.view_ledger',      labelBn: 'গ্রাহক লেজার দেখা',       group: 'দেখা' },
      { key: 'customers.view_contact',     labelBn: 'যোগাযোগ তথ্য দেখা',       group: 'দেখা' },
      { key: 'customers.view_outstanding', labelBn: 'বকেয়া পাওনা দেখা',        group: 'আর্থিক' },
      { key: 'customers.create',           labelBn: 'গ্রাহক তৈরি',              group: 'এন্ট্রি' },
      { key: 'customers.edit',             labelBn: 'গ্রাহক তথ্য সম্পাদনা',    group: 'সম্পাদনা' },
      { key: 'customers.delete',           labelBn: 'গ্রাহক মুছা',              group: 'সম্পাদনা' },
      { key: 'customers.set_credit_limit', labelBn: 'ক্রেডিট সীমা নির্ধারণ',   group: 'আর্থিক' },
      { key: 'customers.export',           labelBn: 'গ্রাহক তালিকা এক্সপোর্ট', group: 'রিপোর্ট' },
    ],
  },

  // ── Suppliers ─────────────────────────────────────────────────────────────
  {
    key: 'suppliers',
    labelBn: 'সরবরাহকারী',
    icon: '🏪',
    permissions: [
      { key: 'suppliers.view',             labelBn: 'সরবরাহকারী তালিকা দেখা',       group: 'দেখা' },
      { key: 'suppliers.view_ledger',      labelBn: 'সরবরাহকারী লেজার দেখা',       group: 'দেখা' },
      { key: 'suppliers.view_contact',     labelBn: 'যোগাযোগ তথ্য দেখা',           group: 'দেখা' },
      { key: 'suppliers.view_outstanding', labelBn: 'বকেয়া দেনা দেখা',             group: 'আর্থিক' },
      { key: 'suppliers.create',           labelBn: 'সরবরাহকারী তৈরি',              group: 'এন্ট্রি' },
      { key: 'suppliers.edit',             labelBn: 'সরবরাহকারী তথ্য সম্পাদনা',    group: 'সম্পাদনা' },
      { key: 'suppliers.delete',           labelBn: 'সরবরাহকারী মুছা',              group: 'সম্পাদনা' },
      { key: 'suppliers.export',           labelBn: 'সরবরাহকারী তালিকা এক্সপোর্ট', group: 'রিপোর্ট' },
    ],
  },

  // ── Production ────────────────────────────────────────────────────────────
  {
    key: 'production',
    labelBn: 'উৎপাদন',
    icon: '🏭',
    permissions: [
      { key: 'production.view',                      labelBn: 'উৎপাদন লগ দেখা',              group: 'দেখা' },
      { key: 'production.view_batches',              labelBn: 'ব্যাচ ইতিহাস দেখা',            group: 'দেখা' },
      { key: 'production.view_cost',                 labelBn: 'উৎপাদন খরচ দেখা',             group: 'আর্থিক' },
      { key: 'production.view_material_consumption', labelBn: 'কাঁচামাল খরচ বিশ্লেষণ দেখা', group: 'আর্থিক' },
      { key: 'production.create',                    labelBn: 'উৎপাদন এন্ট্রি (লেগ্যাসি)',   group: 'এন্ট্রি' },
      { key: 'production.batch_entry',               labelBn: 'ব্যাচ এন্ট্রি (নতুন)',         group: 'এন্ট্রি' },
      { key: 'production.edit',                      labelBn: 'উৎপাদন সম্পাদনা',             group: 'সম্পাদনা' },
      { key: 'production.delete',                    labelBn: 'উৎপাদন মুছা',                 group: 'সম্পাদনা' },
      { key: 'production.backdate',                  labelBn: 'পুরনো তারিখে উৎপাদন',         group: 'সম্পাদনা' },
      { key: 'production.direct_post',               labelBn: 'ব্যাচ সরাসরি পোস্ট',          group: 'অনুমোদন' },
      { key: 'production.export',                    labelBn: 'উৎপাদন এক্সপোর্ট',             group: 'রিপোর্ট' },
    ],
  },

  // ── Stock ─────────────────────────────────────────────────────────────────
  {
    key: 'stock',
    labelBn: 'স্টক',
    icon: '📦',
    permissions: [
      { key: 'stock.view',              labelBn: 'পণ্য স্টক দেখা',            group: 'দেখা' },
      { key: 'stock.view_all_products', labelBn: 'সকল পণ্যের বিস্তারিত দেখা', group: 'দেখা' },
      { key: 'stock.view_materials',    labelBn: 'কাঁচামাল স্টক দেখা',       group: 'দেখা' },
      { key: 'stock.pending_rates',     labelBn: 'পেন্ডিং রেট তালিকা দেখা',  group: 'দেখা' },
      { key: 'stock.view_avg_cost',     labelBn: 'গড় ক্রয়মূল্য দেখা',       group: 'আর্থিক' },
      { key: 'stock.physical_count',    labelBn: 'ফিজিক্যাল গণনা এন্ট্রি',   group: 'এন্ট্রি' },
      { key: 'stock.edit',              labelBn: 'স্টক সম্পাদনা',             group: 'সম্পাদনা' },
      { key: 'stock.delete',            labelBn: 'স্টক এন্ট্রি মুছা',         group: 'সম্পাদনা' },
      { key: 'stock.export',            labelBn: 'স্টক রিপোর্ট এক্সপোর্ট',    group: 'রিপোর্ট' },
    ],
  },

  // ── Workers & Payroll ─────────────────────────────────────────────────────
  {
    key: 'workers_payroll',
    labelBn: 'শ্রমিক ও মজুরি',
    icon: '👷',
    permissions: [
      { key: 'workers_payroll.view',             labelBn: 'শ্রমিক তালিকা দেখা',      group: 'দেখা' },
      { key: 'workers_payroll.view_attendance',  labelBn: 'হাজিরা দেখা',              group: 'দেখা' },
      { key: 'workers_payroll.view_advances',    labelBn: 'অগ্রিম তালিকা দেখা',      group: 'দেখা' },
      { key: 'workers_payroll.view_salary',      labelBn: 'বেতন/মজুরি হার দেখা',    group: 'আর্থিক' },
      { key: 'workers_payroll.salary_history',   labelBn: 'বেতন ইতিহাস দেখা',       group: 'আর্থিক' },
      { key: 'workers_payroll.create',           labelBn: 'শ্রমিক তৈরি',              group: 'এন্ট্রি' },
      { key: 'workers_payroll.edit_attendance',  labelBn: 'হাজিরা সম্পাদনা',          group: 'এন্ট্রি' },
      { key: 'workers_payroll.edit',             labelBn: 'শ্রমিক তথ্য সম্পাদনা',    group: 'সম্পাদনা' },
      { key: 'workers_payroll.delete',           labelBn: 'শ্রমিক মুছা',              group: 'সম্পাদনা' },
      { key: 'workers_payroll.edit_salary',      labelBn: 'বেতন/মজুরি পরিবর্তন',    group: 'আর্থিক' },
      { key: 'workers_payroll.salary_increment', labelBn: 'বেতন বৃদ্ধি অনুমোদন',    group: 'অনুমোদন' },
      { key: 'workers_payroll.process_payroll',  labelBn: 'মজুরি বিল প্রসেস',        group: 'অনুমোদন' },
      { key: 'workers_payroll.export',           labelBn: 'পেরোল এক্সপোর্ট',          group: 'রিপোর্ট' },
    ],
  },

  // ── Outside Labour ────────────────────────────────────────────────────────
  {
    key: 'outside_labour',
    labelBn: 'বাইরের শ্রম',
    icon: '🔧',
    permissions: [
      { key: 'outside_labour.view',        labelBn: 'বাইরের শ্রম বিল দেখা',   group: 'দেখা' },
      { key: 'outside_labour.view_ledger', labelBn: 'পার্টি লেজার দেখা',      group: 'দেখা' },
      { key: 'outside_labour.create',      labelBn: 'বিল তৈরি',               group: 'এন্ট্রি' },
      { key: 'outside_labour.edit',        labelBn: 'বিল সম্পাদনা',           group: 'সম্পাদনা' },
      { key: 'outside_labour.delete',      labelBn: 'বিল মুছা',               group: 'সম্পাদনা' },
      { key: 'outside_labour.backdate',    labelBn: 'পুরনো তারিখে এন্ট্রি',  group: 'সম্পাদনা' },
      { key: 'outside_labour.direct_post', labelBn: 'সরাসরি পোস্ট',           group: 'অনুমোদন' },
      { key: 'outside_labour.export',      labelBn: 'এক্সপোর্ট',               group: 'রিপোর্ট' },
    ],
  },

  // ── Trips / Drivers ───────────────────────────────────────────────────────
  {
    key: 'trips',
    labelBn: 'ট্রিপ ও ড্রাইভার',
    icon: '🚚',
    permissions: [
      { key: 'trips.view',               labelBn: 'ট্রিপ তালিকা দেখা',      group: 'দেখা' },
      { key: 'trips.view_driver_ledger', labelBn: 'ড্রাইভার লেজার দেখা',    group: 'দেখা' },
      { key: 'trips.view_fare',          labelBn: 'ভাড়া/রেট দেখা',          group: 'আর্থিক' },
      { key: 'trips.create',             labelBn: 'ট্রিপ এন্ট্রি',           group: 'এন্ট্রি' },
      { key: 'trips.edit',               labelBn: 'ট্রিপ সম্পাদনা',          group: 'সম্পাদনা' },
      { key: 'trips.delete',             labelBn: 'ট্রিপ মুছা',              group: 'সম্পাদনা' },
      { key: 'trips.backdate',           labelBn: 'পুরনো তারিখে ট্রিপ',      group: 'সম্পাদনা' },
      { key: 'trips.export',             labelBn: 'ট্রিপ এক্সপোর্ট',          group: 'রিপোর্ট' },
    ],
  },

  // ── Bhatti (Furnace) ──────────────────────────────────────────────────────
  {
    key: 'bhatti',
    labelBn: 'ভাট্টি (ভাটা)',
    icon: '🔥',
    permissions: [
      { key: 'bhatti.view',              labelBn: 'ভাট্টি লগ দেখা',         group: 'দেখা' },
      { key: 'bhatti.view_owner_ledger', labelBn: 'মালিক লেজার দেখা',       group: 'দেখা' },
      { key: 'bhatti.view_loss_data',    labelBn: 'ক্ষতি/অপচয় তথ্য দেখা', group: 'আর্থিক' },
      { key: 'bhatti.create',            labelBn: 'পাঠানো/ফেরত এন্ট্রি',    group: 'এন্ট্রি' },
      { key: 'bhatti.edit',              labelBn: 'ভাট্টি এন্ট্রি সম্পাদনা', group: 'সম্পাদনা' },
      { key: 'bhatti.delete',            labelBn: 'ভাট্টি এন্ট্রি মুছা',     group: 'সম্পাদনা' },
      { key: 'bhatti.backdate',          labelBn: 'পুরনো তারিখে এন্ট্রি',   group: 'সম্পাদনা' },
      { key: 'bhatti.export',            labelBn: 'ভাট্টি রিপোর্ট এক্সপোর্ট', group: 'রিপোর্ট' },
    ],
  },

  // ── Finance / Loans ───────────────────────────────────────────────────────
  {
    key: 'loans',
    labelBn: 'ঋণ ও অর্থায়ন',
    icon: '💳',
    permissions: [
      { key: 'loans.view',              labelBn: 'ঋণ তালিকা দেখা',          group: 'দেখা' },
      { key: 'loans.view_installments', labelBn: 'কিস্তি ইতিহাস দেখা',      group: 'দেখা' },
      { key: 'loans.view_outstanding',  labelBn: 'বকেয়া ঋণ দেখা',          group: 'আর্থিক' },
      { key: 'loans.create',            labelBn: 'ঋণ এন্ট্রি তৈরি',         group: 'এন্ট্রি' },
      { key: 'loans.create_lender',     labelBn: 'ঋণদাতা পার্টি তৈরি',      group: 'এন্ট্রি' },
      { key: 'loans.edit',              labelBn: 'ঋণ সম্পাদনা',              group: 'সম্পাদনা' },
      { key: 'loans.delete',            labelBn: 'ঋণ মুছা',                 group: 'সম্পাদনা' },
      { key: 'loans.export',            labelBn: 'ঋণ রিপোর্ট এক্সপোর্ট',    group: 'রিপোর্ট' },
    ],
  },

  // ── Investors ─────────────────────────────────────────────────────────────
  {
    key: 'investors',
    labelBn: 'বিনিয়োগকারী',
    icon: '💰',
    permissions: [
      { key: 'investors.view',               labelBn: 'বিনিয়োগকারী তালিকা দেখা',  group: 'দেখা' },
      { key: 'investors.view_weekly_bills',  labelBn: 'সাপ্তাহিক রিটার্ন বিল দেখা', group: 'দেখা' },
      { key: 'investors.view_capital',       labelBn: 'মূলধন পরিমাণ দেখা',        group: 'আর্থিক' },
      { key: 'investors.view_rate',          labelBn: 'রিটার্ন হার দেখা',          group: 'আর্থিক' },
      { key: 'investors.create',             labelBn: 'বিনিয়োগকারী তৈরি',          group: 'এন্ট্রি' },
      { key: 'investors.create_weekly_bill', labelBn: 'সাপ্তাহিক বিল তৈরি',        group: 'এন্ট্রি' },
      { key: 'investors.edit',               labelBn: 'বিনিয়োগকারী সম্পাদনা',      group: 'সম্পাদনা' },
      { key: 'investors.export',             labelBn: 'বিনিয়োগ রিপোর্ট এক্সপোর্ট', group: 'রিপোর্ট' },
    ],
  },

  // ── Assets ────────────────────────────────────────────────────────────────
  {
    key: 'assets',
    labelBn: 'সম্পদ ও যন্ত্রপাতি',
    icon: '🏗️',
    permissions: [
      { key: 'assets.view',              labelBn: 'সম্পদ তালিকা দেখা',      group: 'দেখা' },
      { key: 'assets.view_depreciation', labelBn: 'অবচয় তথ্য দেখা',         group: 'আর্থিক' },
      { key: 'assets.create',            labelBn: 'সম্পদ এন্ট্রি তৈরি',      group: 'এন্ট্রি' },
      { key: 'assets.edit',              labelBn: 'সম্পদ সম্পাদনা',           group: 'সম্পাদনা' },
      { key: 'assets.delete',            labelBn: 'সম্পদ মুছা',              group: 'সম্পাদনা' },
      { key: 'assets.adjust_value',      labelBn: 'সম্পদ মূল্য সমন্বয়',     group: 'আর্থিক' },
      { key: 'assets.export',            labelBn: 'সম্পদ রিপোর্ট এক্সপোর্ট', group: 'রিপোর্ট' },
    ],
  },

  // ── Tasks & Calendar ──────────────────────────────────────────────────────
  {
    key: 'tasks',
    labelBn: 'কাজ ও ক্যালেন্ডার',
    icon: '✅',
    permissions: [
      { key: 'tasks.view',          labelBn: 'নিজের কাজ দেখা',             group: 'দেখা' },
      { key: 'tasks.view_all',      labelBn: 'সব ব্যবহারকারীর কাজ দেখা',  group: 'দেখা' },
      { key: 'tasks.view_calendar', labelBn: 'ক্যালেন্ডার দেখা',           group: 'দেখা' },
      { key: 'tasks.create',        labelBn: 'কাজ তৈরি',                   group: 'এন্ট্রি' },
      { key: 'tasks.assign_others', labelBn: 'অন্যকে কাজ নির্ধারণ',        group: 'এন্ট্রি' },
      { key: 'tasks.edit',          labelBn: 'কাজ সম্পাদনা',               group: 'সম্পাদনা' },
      { key: 'tasks.delete',        labelBn: 'কাজ মুছা',                   group: 'সম্পাদনা' },
    ],
  },

  // ── Reports ───────────────────────────────────────────────────────────────
  {
    key: 'reports',
    labelBn: 'রিপোর্ট',
    icon: '📊',
    permissions: [
      // দেখা
      { key: 'reports.view',               labelBn: 'রিপোর্ট বিভাগ দেখা',         group: 'দেখা' },
      { key: 'reports.view_rate_history',  labelBn: 'হার পরিবর্তন ইতিহাস দেখা',   group: 'দেখা' },
      { key: 'reports.view_pending_rates', labelBn: 'পেন্ডিং হার তালিকা দেখা',    group: 'দেখা' },
      // রিপোর্ট
      { key: 'reports.cashbook_report',    labelBn: 'ক্যাশবুক রিপোর্ট',           group: 'রিপোর্ট' },
      { key: 'reports.pl_summary',         labelBn: 'লাভ-ক্ষতি (P&L) রিপোর্ট',   group: 'রিপোর্ট' },
      { key: 'reports.production_report',  labelBn: 'উৎপাদন রিপোর্ট',             group: 'রিপোর্ট' },
      { key: 'reports.stock_report',       labelBn: 'স্টক রিপোর্ট',               group: 'রিপোর্ট' },
      { key: 'reports.party_ledger',       labelBn: 'পার্টি লেজার রিপোর্ট',       group: 'রিপোর্ট' },
      { key: 'reports.worker_report',      labelBn: 'শ্রমিক রিপোর্ট',             group: 'রিপোর্ট' },
      { key: 'reports.payroll_report',     labelBn: 'পেরোল রিপোর্ট',              group: 'রিপোর্ট' },
      { key: 'reports.bhatti_report',      labelBn: 'ভাট্টি রিপোর্ট',             group: 'রিপোর্ট' },
      { key: 'reports.trip_report',        labelBn: 'ট্রিপ রিপোর্ট',              group: 'রিপোর্ট' },
      { key: 'reports.assets_report',      labelBn: 'সম্পদ রিপোর্ট',              group: 'রিপোর্ট' },
      { key: 'reports.investor_report',    labelBn: 'বিনিয়োগকারী রিপোর্ট',        group: 'রিপোর্ট' },
      { key: 'reports.loan_report',        labelBn: 'ঋণ রিপোর্ট',                group: 'রিপোর্ট' },
      { key: 'reports.order_report',       labelBn: 'মার্কেট অর্ডার রিপোর্ট',     group: 'রিপোর্ট' },
      // আর্থিক (সংবেদনশীল)
      { key: 'reports.view_cost_analysis', labelBn: 'খরচ বিশ্লেষণ দেখা',         group: 'আর্থিক' },
      // এক্সপোর্ট
      { key: 'reports.export_excel',       labelBn: 'রিপোর্ট এক্সেল এক্সপোর্ট',   group: 'রিপোর্ট' },
    ],
  },

  // ── Documents ─────────────────────────────────────────────────────────────
  {
    key: 'documents',
    labelBn: 'ডকুমেন্ট',
    icon: '📁',
    permissions: [
      { key: 'documents.view',    labelBn: 'ডকুমেন্ট দেখা',           group: 'দেখা' },
      { key: 'documents.upload',  labelBn: 'ডকুমেন্ট আপলোড',          group: 'এন্ট্রি' },
      { key: 'documents.delete',  labelBn: 'ডকুমেন্ট মুছা',           group: 'সম্পাদনা' },
      { key: 'documents.share',   labelBn: 'ডকুমেন্ট শেয়ার',          group: 'সম্পাদনা' },
      { key: 'documents.export',  labelBn: 'ডকুমেন্ট ডাউনলোড',        group: 'রিপোর্ট' },
    ],
  },

  // ── Master Data ───────────────────────────────────────────────────────────
  {
    key: 'master_data',
    labelBn: 'মাস্টার ডেটা',
    icon: '🗂️',
    permissions: [
      { key: 'master_data.view',               labelBn: 'মাস্টার ডেটা দেখা',           group: 'দেখা' },
      { key: 'master_data.create_party',        labelBn: 'পার্টি তৈরি',                 group: 'এন্ট্রি' },
      { key: 'master_data.create_product',      labelBn: 'পণ্য তৈরি',                   group: 'এন্ট্রি' },
      { key: 'master_data.create_material',     labelBn: 'কাঁচামাল তৈরি',               group: 'এন্ট্রি' },
      { key: 'master_data.create_expense_item', labelBn: 'খরচের আইটেম তৈরি',           group: 'এন্ট্রি' },
      { key: 'master_data.edit_party',          labelBn: 'পার্টি সম্পাদনা',             group: 'সম্পাদনা' },
      { key: 'master_data.edit_product',        labelBn: 'পণ্য সম্পাদনা',               group: 'সম্পাদনা' },
      { key: 'master_data.edit_material',       labelBn: 'কাঁচামাল সম্পাদনা',           group: 'সম্পাদনা' },
      { key: 'master_data.import_wizard',       labelBn: 'ইমপোর্ট উইজার্ড ব্যবহার',     group: 'সম্পাদনা' },
      { key: 'master_data.export_backup',       labelBn: 'পূর্ণ ডেটা ব্যাকআপ এক্সপোর্ট', group: 'রিপোর্ট' },
    ],
  },

  // ── Admin Panel ───────────────────────────────────────────────────────────
  // These permissions gate access to admin-only screens. Super-admin always has all.
  {
    key: 'admin',
    labelBn: 'অ্যাডমিন প্যানেল',
    icon: '⚙️',
    permissions: [
      // দেখা
      { key: 'admin.view_users',        labelBn: 'ব্যবহারকারী তালিকা দেখা',     group: 'দেখা' },
      { key: 'admin.view_audit_log',    labelBn: 'অডিট লগ দেখা',                group: 'দেখা' },
      { key: 'admin.view_transactions', labelBn: 'সব ট্রানজেকশন দেখা (অ্যাডমিন)', group: 'দেখা' },
      { key: 'admin.view_integrity',    labelBn: 'ইন্টেগ্রিটি চেক দেখা',         group: 'দেখা' },
      { key: 'admin.view_pending_approvals', labelBn: 'অনুমোদন অপেক্ষামাণ দেখা', group: 'দেখা' },
      // সম্পাদনা
      { key: 'admin.edit_transactions', labelBn: 'ট্রানজেকশন সম্পাদনা (অ্যাডমিন)', group: 'সম্পাদনা' },
      { key: 'admin.delete_transactions', labelBn: 'ট্রানজেকশন মুছা (অ্যাডমিন)', group: 'সম্পাদনা' },
      { key: 'admin.set_books_closed',  labelBn: 'বই বন্ধ তারিখ নির্ধারণ',       group: 'সম্পাদনা' },
      // অনুমোদন
      { key: 'admin.approve_users',     labelBn: 'ব্যবহারকারী অনুমোদন',           group: 'অনুমোদন' },
      { key: 'admin.edit_permissions',  labelBn: 'অনুমতি সম্পাদনা',              group: 'অনুমোদন' },
      { key: 'admin.approve_entries',   labelBn: 'এন্ট্রি অনুমোদন (অ্যাপ্রুভাল সেন্টার)', group: 'অনুমোদন' },
      // রিপোর্ট
      { key: 'admin.export_backup',     labelBn: 'সম্পূর্ণ ব্যাকআপ ডাউনলোড',     group: 'রিপোর্ট' },
    ],
  },
]

// ---------------------------------------------------------------------------
// Flat exports derived from PERMISSION_MODULES
// ---------------------------------------------------------------------------

/** All permission key strings, e.g. "cashbook.view", "sales.create", … */
export const PERMISSION_KEYS: string[] = PERMISSION_MODULES.flatMap(
  mod => mod.permissions.map(p => p.key)
)

/** Record<permissionKey, bengaliLabel> for quick label lookup */
export const PERMISSION_KEY_LABELS: Record<string, string> = Object.fromEntries(
  PERMISSION_MODULES.flatMap(mod => mod.permissions.map(p => [p.key, p.labelBn]))
)

// ---------------------------------------------------------------------------
// Permission Templates
// Role-based starting points — applied as a full replacement, not a delta.
// ---------------------------------------------------------------------------

export interface PermissionTemplate {
  name: string
  labelBn: string
  description: string
  keys: string[]
}

export const PERMISSION_TEMPLATES: PermissionTemplate[] = [

  // ── হিসাবরক্ষক ────────────────────────────────────────────────────────────
  {
    name: 'accountant',
    labelBn: 'হিসাবরক্ষক',
    description: 'ক্যাশবুক, ক্রয়-বিক্রয়, লেজার, রিপোর্ট',
    keys: [
      // Dashboard
      'dashboard.view', 'dashboard.view_cash_balance', 'dashboard.view_bank_balance',
      'dashboard.view_receivables', 'dashboard.view_payables',
      // Cashbook — full entry
      'cashbook.view', 'cashbook.view_balance', 'cashbook.view_rate',
      'cashbook.create', 'cashbook.print_voucher', 'cashbook.export',
      'cashbook.entry_sale', 'cashbook.entry_sale_return',
      'cashbook.entry_purchase', 'cashbook.entry_purchase_return',
      'cashbook.entry_material_purchase',
      'cashbook.entry_customer_collection', 'cashbook.entry_customer_advance',
      'cashbook.entry_purchase_payment', 'cashbook.entry_supplier_advance',
      'cashbook.entry_expense',
      'cashbook.entry_loan',
      'cashbook.entry_other_receipt', 'cashbook.entry_other_payment',
      // Sales & Purchase
      'sales.view', 'sales.view_rate', 'sales.create', 'sales.print',
      'purchase.view', 'purchase.view_rate', 'purchase.create', 'purchase.print',
      // Orders
      'orders.view', 'orders.view_delivery',
      // Customers & Suppliers
      'customers.view', 'customers.view_ledger', 'customers.view_outstanding',
      'suppliers.view', 'suppliers.view_ledger', 'suppliers.view_outstanding',
      // Loans & Investors
      'loans.view', 'loans.view_installments', 'loans.view_outstanding',
      'investors.view', 'investors.view_capital',
      // Stock (read only)
      'stock.view', 'stock.view_all_products', 'stock.view_avg_cost', 'stock.pending_rates',
      // Reports
      'reports.view', 'reports.cashbook_report', 'reports.pl_summary',
      'reports.party_ledger', 'reports.stock_report',
      'reports.loan_report', 'reports.investor_report',
      'reports.view_pending_rates', 'reports.export_excel',
    ],
  },

  // ── কারখানা ম্যানেজার ─────────────────────────────────────────────────────
  {
    name: 'factory_manager',
    labelBn: 'কারখানা ম্যানেজার',
    description: 'উৎপাদন, স্টক, শ্রমিক, ভাট্টি, ট্রিপ',
    keys: [
      // Dashboard
      'dashboard.view', 'dashboard.view_production', 'dashboard.view_tasks',
      'dashboard.view_stock_value',
      // Cashbook (limited — expense & wage entry)
      'cashbook.view', 'cashbook.create',
      'cashbook.entry_expense', 'cashbook.entry_wage_payment', 'cashbook.entry_worker_advance',
      'cashbook.entry_job_work',
      // Production — full control
      'production.view', 'production.view_batches', 'production.view_cost',
      'production.view_material_consumption',
      'production.create', 'production.batch_entry', 'production.edit', 'production.export',
      // Stock — full control
      'stock.view', 'stock.view_all_products', 'stock.view_materials',
      'stock.view_avg_cost', 'stock.physical_count', 'stock.pending_rates', 'stock.export',
      // Workers & Payroll
      'workers_payroll.view', 'workers_payroll.view_attendance', 'workers_payroll.view_advances',
      'workers_payroll.view_salary', 'workers_payroll.salary_history',
      'workers_payroll.create', 'workers_payroll.edit', 'workers_payroll.edit_attendance',
      'workers_payroll.process_payroll', 'workers_payroll.export',
      // Outside Labour
      'outside_labour.view', 'outside_labour.view_ledger',
      'outside_labour.create', 'outside_labour.edit',
      // Trips
      'trips.view', 'trips.view_driver_ledger', 'trips.view_fare',
      'trips.create', 'trips.edit',
      // Bhatti
      'bhatti.view', 'bhatti.view_owner_ledger', 'bhatti.view_loss_data',
      'bhatti.create', 'bhatti.edit',
      // Reports
      'reports.view', 'reports.production_report', 'reports.stock_report',
      'reports.worker_report', 'reports.payroll_report',
      'reports.bhatti_report', 'reports.trip_report',
      // Tasks
      'tasks.view', 'tasks.create', 'tasks.assign_others',
    ],
  },

  // ── স্টোরকিপার ────────────────────────────────────────────────────────────
  {
    name: 'store_keeper',
    labelBn: 'স্টোরকিপার',
    description: 'স্টক, কাঁচামাল, ক্রয় ও উৎপাদন দেখা',
    keys: [
      // Dashboard
      'dashboard.view', 'dashboard.view_stock_value',
      // Stock — full entry
      'stock.view', 'stock.view_all_products', 'stock.view_materials',
      'stock.view_avg_cost', 'stock.pending_rates', 'stock.physical_count', 'stock.export',
      // Purchase (limited)
      'purchase.view', 'purchase.view_rate', 'purchase.create',
      // Cashbook (material purchase only)
      'cashbook.view', 'cashbook.entry_material_purchase', 'cashbook.entry_purchase',
      // Production (view only)
      'production.view', 'production.view_batches', 'production.view_material_consumption',
      // Reports
      'reports.view', 'reports.stock_report', 'reports.production_report',
    ],
  },

  // ── ক্যাশিয়ার ────────────────────────────────────────────────────────────
  {
    name: 'cashier',
    labelBn: 'ক্যাশিয়ার',
    description: 'ক্যাশ গ্রহণ ও প্রদান, ভাউচার প্রিন্ট',
    keys: [
      // Dashboard
      'dashboard.view', 'dashboard.view_cash_balance',
      // Cashbook — cash transactions only
      'cashbook.view', 'cashbook.view_balance', 'cashbook.create',
      'cashbook.print_voucher',
      'cashbook.entry_customer_collection', 'cashbook.entry_customer_advance',
      'cashbook.entry_purchase_payment', 'cashbook.entry_supplier_advance',
      'cashbook.entry_wage_payment', 'cashbook.entry_worker_advance',
      'cashbook.entry_expense',
      'cashbook.entry_other_receipt', 'cashbook.entry_other_payment',
      // Customers (view only for name lookup)
      'customers.view',
      // Suppliers (view only)
      'suppliers.view',
    ],
  },

  // ── এইচআর ও পেরোল ────────────────────────────────────────────────────────
  {
    name: 'hr_payroll',
    labelBn: 'এইচআর ও পেরোল',
    description: 'শ্রমিক, হাজিরা, মজুরি ও বাইরের শ্রম',
    keys: [
      // Dashboard
      'dashboard.view', 'dashboard.view_tasks',
      // Workers — full control
      'workers_payroll.view', 'workers_payroll.view_attendance', 'workers_payroll.view_advances',
      'workers_payroll.view_salary', 'workers_payroll.salary_history',
      'workers_payroll.create', 'workers_payroll.edit', 'workers_payroll.edit_attendance',
      'workers_payroll.process_payroll', 'workers_payroll.export',
      // Outside Labour — full
      'outside_labour.view', 'outside_labour.view_ledger',
      'outside_labour.create', 'outside_labour.edit', 'outside_labour.export',
      // Cashbook — wage & advance only
      'cashbook.view',
      'cashbook.entry_wage_payment', 'cashbook.entry_worker_advance',
      // Reports
      'reports.view', 'reports.worker_report', 'reports.payroll_report',
      // Tasks
      'tasks.view', 'tasks.create',
    ],
  },

  // ── মার্কেটিং অফিসার ─────────────────────────────────────────────────────
  {
    name: 'marketing',
    labelBn: 'মার্কেটিং অফিসার',
    description: 'বিক্রয়, গ্রাহক, অর্ডার, লেজার দেখা',
    keys: [
      // Dashboard
      'dashboard.view', 'dashboard.view_receivables',
      // Sales — full
      'sales.view', 'sales.view_rate', 'sales.view_discount',
      'sales.create', 'sales.edit', 'sales.print', 'sales.export',
      // Orders — full
      'orders.view', 'orders.view_all', 'orders.view_delivery',
      'orders.create', 'orders.edit', 'orders.add_delivery',
      'orders.print', 'orders.export',
      // Cashbook (collection only)
      'cashbook.view',
      'cashbook.entry_customer_collection', 'cashbook.entry_customer_advance',
      'cashbook.print_voucher',
      // Customers — full
      'customers.view', 'customers.view_ledger', 'customers.view_outstanding',
      'customers.view_contact', 'customers.create', 'customers.edit',
      // Stock (view to check availability)
      'stock.view', 'stock.view_all_products',
      // Reports
      'reports.view', 'reports.party_ledger', 'reports.order_report',
      'reports.cashbook_report',
      // Tasks
      'tasks.view', 'tasks.create',
    ],
  },

  // ── ডেটা এন্ট্রি অপারেটর ─────────────────────────────────────────────────
  {
    name: 'data_entry',
    labelBn: 'ডেটা এন্ট্রি অপারেটর',
    description: 'শুধু তৈরি করার অনুমতি — সম্পাদনা নেই',
    keys: [
      // Dashboard
      'dashboard.view',
      // Cashbook — basic entries
      'cashbook.view', 'cashbook.create',
      'cashbook.entry_sale', 'cashbook.entry_purchase',
      'cashbook.entry_customer_collection',
      'cashbook.entry_expense',
      'cashbook.entry_other_receipt', 'cashbook.entry_other_payment',
      // Production
      'production.view', 'production.create', 'production.batch_entry',
      // Stock (view only)
      'stock.view',
      // Orders
      'orders.view', 'orders.create',
      // Tasks
      'tasks.view', 'tasks.create',
    ],
  },

  // ── ব্যবসায়িক অংশীদার (Partner) ────────────────────────────────────────────
  // Full financial visibility — zero write access.
  // Backdate & rate-edit are Super Admin only; not included here.
  {
    name: 'partner',
    labelBn: 'অংশীদার',
    description: 'ব্যবসায়িক অংশীদার — শুধু দেখার অনুমতি, কোনো পরিবর্তন নেই',
    keys: [
      // ── Dashboard — সম্পূর্ণ আর্থিক চিত্র ────────────────────────────────
      'dashboard.view',
      'dashboard.view_production',
      'dashboard.view_cash_balance',
      'dashboard.view_bank_balance',
      'dashboard.view_receivables',
      'dashboard.view_payables',
      'dashboard.view_stock_value',
      'dashboard.view_pl',

      // ── Cashbook — শুধু দেখা (রেট সহ) ────────────────────────────────────
      'cashbook.view',
      'cashbook.view_balance',
      'cashbook.view_rate',
      'cashbook.print_voucher',
      'cashbook.export',

      // ── Sales — দেখা, হার দেখা, প্রিন্ট ──────────────────────────────────
      'sales.view',
      'sales.view_rate',
      'sales.view_discount',
      'sales.print',
      'sales.export',

      // ── Orders — দেখা ─────────────────────────────────────────────────────
      'orders.view',
      'orders.view_all',
      'orders.view_delivery',
      'orders.print',

      // ── Purchase — দেখা, হার দেখা ─────────────────────────────────────────
      'purchase.view',
      'purchase.view_rate',
      'purchase.view_discount',
      'purchase.print',
      'purchase.export',

      // ── Customers — লেজার ও বকেয়া দেখা ──────────────────────────────────
      'customers.view',
      'customers.view_ledger',
      'customers.view_outstanding',
      'customers.export',

      // ── Suppliers — লেজার ও বকেয়া দেখা ──────────────────────────────────
      'suppliers.view',
      'suppliers.view_ledger',
      'suppliers.view_outstanding',
      'suppliers.export',

      // ── Production — সম্পূর্ণ দেখা (খরচ সহ) ──────────────────────────────
      'production.view',
      'production.view_batches',
      'production.view_cost',
      'production.view_material_consumption',
      'production.export',

      // ── Stock — সম্পূর্ণ দেখা (মূল্য সহ) ────────────────────────────────
      'stock.view',
      'stock.view_all_products',
      'stock.view_materials',
      'stock.view_avg_cost',
      'stock.pending_rates',
      'stock.export',

      // ── Workers — মজুরি ও উপস্থিতি দেখা ─────────────────────────────────
      'workers_payroll.view',
      'workers_payroll.view_attendance',
      'workers_payroll.view_advances',
      'workers_payroll.view_salary',
      'workers_payroll.salary_history',
      'workers_payroll.export',

      // ── Outside Labour — দেখা ─────────────────────────────────────────────
      'outside_labour.view',
      'outside_labour.view_ledger',
      'outside_labour.export',

      // ── Trips — দেখা ──────────────────────────────────────────────────────
      'trips.view',
      'trips.view_driver_ledger',
      'trips.view_fare',
      'trips.export',

      // ── Bhatti — দেখা (ক্ষতি তথ্য সহ) ───────────────────────────────────
      'bhatti.view',
      'bhatti.view_owner_ledger',
      'bhatti.view_loss_data',
      'bhatti.export',

      // ── Loans — সম্পূর্ণ দেখা ────────────────────────────────────────────
      'loans.view',
      'loans.view_installments',
      'loans.view_outstanding',
      'loans.export',

      // ── Investors — মূলধন ও রিটার্ন দেখা ────────────────────────────────
      'investors.view',
      'investors.view_weekly_bills',
      'investors.view_capital',
      'investors.view_rate',
      'investors.export',

      // ── Assets — সম্পদ ও অবচয় দেখা ──────────────────────────────────────
      'assets.view',
      'assets.view_depreciation',
      'assets.export',

      // ── Reports — সব রিপোর্ট + আর্থিক বিশ্লেষণ ──────────────────────────
      'reports.view',
      'reports.cashbook_report',
      'reports.pl_summary',
      'reports.production_report',
      'reports.stock_report',
      'reports.party_ledger',
      'reports.worker_report',
      'reports.payroll_report',
      'reports.bhatti_report',
      'reports.trip_report',
      'reports.assets_report',
      'reports.investor_report',
      'reports.loan_report',
      'reports.order_report',
      'reports.view_cost_analysis',
      'reports.view_rate_history',
      'reports.view_pending_rates',
      'reports.export_excel',

      // ── Documents — দেখা ও ডাউনলোড ───────────────────────────────────────
      'documents.view',
      'documents.export',
    ],
  },

  // ── শুধু পড়া ──────────────────────────────────────────────────────────────
  {
    name: 'read_only',
    labelBn: 'শুধু পড়া',
    description: 'সব মডিউল দেখা — কোনো পরিবর্তন নেই',
    keys: [
      'dashboard.view',
      'cashbook.view',
      'sales.view', 'orders.view', 'purchase.view',
      'customers.view', 'customers.view_ledger',
      'suppliers.view', 'suppliers.view_ledger',
      'production.view', 'production.view_batches',
      'stock.view', 'stock.view_all_products', 'stock.view_materials',
      'workers_payroll.view', 'workers_payroll.view_attendance',
      'outside_labour.view', 'trips.view', 'bhatti.view',
      'loans.view', 'investors.view', 'assets.view',
      'reports.view', 'tasks.view', 'documents.view',
    ],
  },
]
