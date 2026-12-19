// Permission key registry for AMA METAL GI Wire Factory RBAC system.
// All keys are formatted as "module.action".
// Bengali labels are used throughout the UI.

export interface PermissionDef {
  key: string
  labelBn: string
  group: 'দেখা' | 'এন্ট্রি' | 'সম্পাদনা' | 'আর্থিক' | 'অনুমোদন' | 'রিপোর্ট'
}

export interface ModuleDef {
  key: string
  labelBn: string
  permissions: PermissionDef[]
}

// ---------------------------------------------------------------------------
// Module definitions
// ---------------------------------------------------------------------------

export const PERMISSION_MODULES: ModuleDef[] = [
  {
    key: 'cashbook',
    labelBn: 'ক্যাশবুক',
    permissions: [
      { key: 'cashbook.view',                     labelBn: 'ক্যাশবুক দেখা',              group: 'দেখা' },
      { key: 'cashbook.create',                   labelBn: 'এন্ট্রি তৈরি',               group: 'এন্ট্রি' },
      { key: 'cashbook.edit',                     labelBn: 'এন্ট্রি সম্পাদনা',           group: 'সম্পাদনা' },
      { key: 'cashbook.delete',                   labelBn: 'এন্ট্রি মুছা',               group: 'সম্পাদনা' },
      { key: 'cashbook.backdate',                 labelBn: 'পুরনো তারিখে এন্ট্রি',       group: 'সম্পাদনা' },
      { key: 'cashbook.export',                   labelBn: 'ক্যাশবুক এক্সপোর্ট',         group: 'রিপোর্ট' },
      { key: 'cashbook.view_balance',             labelBn: 'ব্যালেন্স দেখা',             group: 'দেখা' },
      { key: 'cashbook.view_rate',                labelBn: 'হার দেখা',                   group: 'দেখা' },
      { key: 'cashbook.entry_sale',               labelBn: 'বিক্রয় এন্ট্রি',            group: 'এন্ট্রি' },
      { key: 'cashbook.entry_purchase',           labelBn: 'ক্রয় এন্ট্রি',              group: 'এন্ট্রি' },
      { key: 'cashbook.entry_sale_return',        labelBn: 'বিক্রয় ফেরত এন্ট্রি',       group: 'এন্ট্রি' },
      { key: 'cashbook.entry_customer_collection',labelBn: 'গ্রাহক আদায় এন্ট্রি',       group: 'এন্ট্রি' },
      { key: 'cashbook.entry_customer_advance',   labelBn: 'গ্রাহক অগ্রিম এন্ট্রি',     group: 'এন্ট্রি' },
      { key: 'cashbook.entry_purchase_payment',   labelBn: 'ক্রয় পরিশোধ এন্ট্রি',      group: 'এন্ট্রি' },
      { key: 'cashbook.entry_supplier_advance',   labelBn: 'সাপ্লায়ার অগ্রিম এন্ট্রি', group: 'এন্ট্রি' },
      { key: 'cashbook.entry_expense',            labelBn: 'খরচ এন্ট্রি',               group: 'এন্ট্রি' },
      { key: 'cashbook.entry_wage_payment',       labelBn: 'মজুরি প্রদান এন্ট্রি',      group: 'এন্ট্রি' },
      { key: 'cashbook.entry_worker_advance',     labelBn: 'শ্রমিক অগ্রিম এন্ট্রি',    group: 'এন্ট্রি' },
      { key: 'cashbook.entry_other_receipt',      labelBn: 'অন্যান্য রশিদ এন্ট্রি',     group: 'এন্ট্রি' },
      { key: 'cashbook.entry_other_payment',      labelBn: 'অন্যান্য পরিশোধ এন্ট্রি',  group: 'এন্ট্রি' },
      { key: 'cashbook.direct_post',              labelBn: 'সরাসরি পোস্ট',              group: 'অনুমোদন' },
    ],
  },
  {
    key: 'sales',
    labelBn: 'বিক্রয়',
    permissions: [
      { key: 'sales.view',          labelBn: 'বিক্রয় দেখা',             group: 'দেখা' },
      { key: 'sales.create',        labelBn: 'বিক্রয় তৈরি',             group: 'এন্ট্রি' },
      { key: 'sales.edit',          labelBn: 'বিক্রয় সম্পাদনা',         group: 'সম্পাদনা' },
      { key: 'sales.delete',        labelBn: 'বিক্রয় মুছা',             group: 'সম্পাদনা' },
      { key: 'sales.backdate',      labelBn: 'পুরনো তারিখে বিক্রয়',     group: 'সম্পাদনা' },
      { key: 'sales.export',        labelBn: 'বিক্রয় এক্সপোর্ট',         group: 'রিপোর্ট' },
      { key: 'sales.view_rate',     labelBn: 'বিক্রয় হার দেখা',         group: 'দেখা' },
      { key: 'sales.view_discount', labelBn: 'ছাড় দেখা',                group: 'দেখা' },
      { key: 'sales.set_discount',  labelBn: 'ছাড় নির্ধারণ',            group: 'আর্থিক' },
      { key: 'sales.direct_post',   labelBn: 'সরাসরি পোস্ট',            group: 'অনুমোদন' },
    ],
  },
  {
    key: 'purchase',
    labelBn: 'ক্রয়',
    permissions: [
      { key: 'purchase.view',          labelBn: 'ক্রয় দেখা',              group: 'দেখা' },
      { key: 'purchase.create',        labelBn: 'ক্রয় তৈরি',              group: 'এন্ট্রি' },
      { key: 'purchase.edit',          labelBn: 'ক্রয় সম্পাদনা',          group: 'সম্পাদনা' },
      { key: 'purchase.delete',        labelBn: 'ক্রয় মুছা',              group: 'সম্পাদনা' },
      { key: 'purchase.backdate',      labelBn: 'পুরনো তারিখে ক্রয়',      group: 'সম্পাদনা' },
      { key: 'purchase.export',        labelBn: 'ক্রয় এক্সপোর্ট',          group: 'রিপোর্ট' },
      { key: 'purchase.view_rate',     labelBn: 'ক্রয় হার দেখা',          group: 'দেখা' },
      { key: 'purchase.view_discount', labelBn: 'ক্রয় ছাড় দেখা',         group: 'দেখা' },
      { key: 'purchase.set_discount',  labelBn: 'ক্রয় ছাড় নির্ধারণ',     group: 'আর্থিক' },
      { key: 'purchase.direct_post',   labelBn: 'সরাসরি পোস্ট',           group: 'অনুমোদন' },
    ],
  },
  {
    key: 'production',
    labelBn: 'উৎপাদন',
    permissions: [
      { key: 'production.view',                       labelBn: 'উৎপাদন দেখা',               group: 'দেখা' },
      { key: 'production.create',                     labelBn: 'উৎপাদন এন্ট্রি',             group: 'এন্ট্রি' },
      { key: 'production.edit',                       labelBn: 'উৎপাদন সম্পাদনা',            group: 'সম্পাদনা' },
      { key: 'production.delete',                     labelBn: 'উৎপাদন মুছা',                group: 'সম্পাদনা' },
      { key: 'production.backdate',                   labelBn: 'পুরনো তারিখে উৎপাদন',        group: 'সম্পাদনা' },
      { key: 'production.export',                     labelBn: 'উৎপাদন এক্সপোর্ট',            group: 'রিপোর্ট' },
      { key: 'production.view_cost',                  labelBn: 'উৎপাদন খরচ দেখা',            group: 'আর্থিক' },
      { key: 'production.view_material_consumption',  labelBn: 'কাঁচামাল খরচ দেখা',          group: 'দেখা' },
      { key: 'production.batch_entry',                labelBn: 'ব্যাচ এন্ট্রি',               group: 'এন্ট্রি' },
      { key: 'production.direct_post',                labelBn: 'সরাসরি পোস্ট',               group: 'অনুমোদন' },
    ],
  },
  {
    key: 'stock',
    labelBn: 'স্টক',
    permissions: [
      { key: 'stock.view',              labelBn: 'স্টক দেখা',               group: 'দেখা' },
      { key: 'stock.create',            labelBn: 'স্টক এন্ট্রি',             group: 'এন্ট্রি' },
      { key: 'stock.edit',              labelBn: 'স্টক সম্পাদনা',            group: 'সম্পাদনা' },
      { key: 'stock.delete',            labelBn: 'স্টক মুছা',               group: 'সম্পাদনা' },
      { key: 'stock.export',            labelBn: 'স্টক এক্সপোর্ট',           group: 'রিপোর্ট' },
      { key: 'stock.physical_count',    labelBn: 'ফিজিক্যাল গণনা',          group: 'এন্ট্রি' },
      { key: 'stock.view_avg_cost',     labelBn: 'গড় ক্রয়মূল্য দেখা',      group: 'আর্থিক' },
      { key: 'stock.view_all_products', labelBn: 'সকল পণ্য দেখা',           group: 'দেখা' },
    ],
  },
  {
    key: 'suppliers',
    labelBn: 'সাপ্লায়ার',
    permissions: [
      { key: 'suppliers.view',            labelBn: 'সাপ্লায়ার দেখা',         group: 'দেখা' },
      { key: 'suppliers.create',          labelBn: 'সাপ্লায়ার তৈরি',         group: 'এন্ট্রি' },
      { key: 'suppliers.edit',            labelBn: 'সাপ্লায়ার সম্পাদনা',     group: 'সম্পাদনা' },
      { key: 'suppliers.delete',          labelBn: 'সাপ্লায়ার মুছা',         group: 'সম্পাদনা' },
      { key: 'suppliers.export',          labelBn: 'সাপ্লায়ার এক্সপোর্ট',     group: 'রিপোর্ট' },
      { key: 'suppliers.view_ledger',     labelBn: 'সাপ্লায়ার লেজার দেখা',   group: 'দেখা' },
      { key: 'suppliers.view_outstanding',labelBn: 'বকেয়া দেখা',             group: 'আর্থিক' },
      { key: 'suppliers.view_contact',    labelBn: 'যোগাযোগ তথ্য দেখা',     group: 'দেখা' },
      { key: 'suppliers.set_credit_limit',labelBn: 'ক্রেডিট সীমা নির্ধারণ', group: 'আর্থিক' },
    ],
  },
  {
    key: 'customers',
    labelBn: 'গ্রাহক',
    permissions: [
      { key: 'customers.view',            labelBn: 'গ্রাহক দেখা',            group: 'দেখা' },
      { key: 'customers.create',          labelBn: 'গ্রাহক তৈরি',            group: 'এন্ট্রি' },
      { key: 'customers.edit',            labelBn: 'গ্রাহক সম্পাদনা',        group: 'সম্পাদনা' },
      { key: 'customers.delete',          labelBn: 'গ্রাহক মুছা',            group: 'সম্পাদনা' },
      { key: 'customers.export',          labelBn: 'গ্রাহক এক্সপোর্ট',        group: 'রিপোর্ট' },
      { key: 'customers.view_ledger',     labelBn: 'গ্রাহক লেজার দেখা',      group: 'দেখা' },
      { key: 'customers.view_outstanding',labelBn: 'বকেয়া দেখা',             group: 'আর্থিক' },
      { key: 'customers.view_contact',    labelBn: 'যোগাযোগ তথ্য দেখা',     group: 'দেখা' },
      { key: 'customers.set_credit_limit',labelBn: 'ক্রেডিট সীমা নির্ধারণ', group: 'আর্থিক' },
    ],
  },
  {
    key: 'workers_payroll',
    labelBn: 'শ্রমিক ও মজুরি',
    permissions: [
      { key: 'workers_payroll.view',             labelBn: 'শ্রমিক তালিকা দেখা',    group: 'দেখা' },
      { key: 'workers_payroll.create',           labelBn: 'শ্রমিক এন্ট্রি',         group: 'এন্ট্রি' },
      { key: 'workers_payroll.edit',             labelBn: 'শ্রমিক তথ্য সম্পাদনা',  group: 'সম্পাদনা' },
      { key: 'workers_payroll.delete',           labelBn: 'শ্রমিক মুছা',            group: 'সম্পাদনা' },
      { key: 'workers_payroll.export',           labelBn: 'পেরোল এক্সপোর্ট',         group: 'রিপোর্ট' },
      { key: 'workers_payroll.view_salary',      labelBn: 'বেতন/মজুরি দেখা',       group: 'আর্থিক' },
      { key: 'workers_payroll.edit_salary',      labelBn: 'বেতন/মজুরি পরিবর্তন',  group: 'আর্থিক' },
      { key: 'workers_payroll.view_advances',    labelBn: 'অগ্রিম দেখা',           group: 'আর্থিক' },
      { key: 'workers_payroll.view_attendance',  labelBn: 'হাজিরা দেখা',           group: 'দেখা' },
      { key: 'workers_payroll.edit_attendance',  labelBn: 'হাজিরা সম্পাদনা',       group: 'সম্পাদনা' },
      { key: 'workers_payroll.process_payroll',  labelBn: 'মজুরি বিল প্রসেস',      group: 'অনুমোদন' },
    ],
  },
  {
    key: 'outside_labour',
    labelBn: 'বাইরের শ্রম',
    permissions: [
      { key: 'outside_labour.view',         labelBn: 'বাইরের শ্রম দেখা',       group: 'দেখা' },
      { key: 'outside_labour.create',       labelBn: 'বিল তৈরি',               group: 'এন্ট্রি' },
      { key: 'outside_labour.edit',         labelBn: 'বিল সম্পাদনা',           group: 'সম্পাদনা' },
      { key: 'outside_labour.delete',       labelBn: 'বিল মুছা',               group: 'সম্পাদনা' },
      { key: 'outside_labour.export',       labelBn: 'বাইরের শ্রম এক্সপোর্ট',   group: 'রিপোর্ট' },
      { key: 'outside_labour.backdate',     labelBn: 'পুরনো তারিখে এন্ট্রি',   group: 'সম্পাদনা' },
      { key: 'outside_labour.view_ledger',  labelBn: 'লেজার দেখা',             group: 'দেখা' },
      { key: 'outside_labour.direct_post',  labelBn: 'সরাসরি পোস্ট',           group: 'অনুমোদন' },
    ],
  },
  {
    key: 'trips',
    labelBn: 'ট্রিপ',
    permissions: [
      { key: 'trips.view',               labelBn: 'ট্রিপ দেখা',              group: 'দেখা' },
      { key: 'trips.create',             labelBn: 'ট্রিপ এন্ট্রি',            group: 'এন্ট্রি' },
      { key: 'trips.edit',               labelBn: 'ট্রিপ সম্পাদনা',          group: 'সম্পাদনা' },
      { key: 'trips.delete',             labelBn: 'ট্রিপ মুছা',              group: 'সম্পাদনা' },
      { key: 'trips.export',             labelBn: 'ট্রিপ এক্সপোর্ট',          group: 'রিপোর্ট' },
      { key: 'trips.backdate',           labelBn: 'পুরনো তারিখে ট্রিপ',      group: 'সম্পাদনা' },
      { key: 'trips.view_driver_ledger', labelBn: 'ড্রাইভার লেজার দেখা',    group: 'দেখা' },
    ],
  },
  {
    key: 'bhatti',
    labelBn: 'ভাট্টি',
    permissions: [
      { key: 'bhatti.view',             labelBn: 'ভাট্টি দেখা',             group: 'দেখা' },
      { key: 'bhatti.create',           labelBn: 'ভাট্টি এন্ট্রি',          group: 'এন্ট্রি' },
      { key: 'bhatti.edit',             labelBn: 'ভাট্টি সম্পাদনা',         group: 'সম্পাদনা' },
      { key: 'bhatti.delete',           labelBn: 'ভাট্টি মুছা',             group: 'সম্পাদনা' },
      { key: 'bhatti.export',           labelBn: 'ভাট্টি এক্সপোর্ট',         group: 'রিপোর্ট' },
      { key: 'bhatti.backdate',         labelBn: 'পুরনো তারিখে এন্ট্রি',   group: 'সম্পাদনা' },
      { key: 'bhatti.view_owner_ledger',labelBn: 'মালিক লেজার দেখা',       group: 'দেখা' },
    ],
  },
  {
    key: 'loans',
    labelBn: 'ঋণ',
    permissions: [
      { key: 'loans.view',             labelBn: 'ঋণ দেখা',                group: 'দেখা' },
      { key: 'loans.create',           labelBn: 'ঋণ এন্ট্রি',              group: 'এন্ট্রি' },
      { key: 'loans.edit',             labelBn: 'ঋণ সম্পাদনা',             group: 'সম্পাদনা' },
      { key: 'loans.delete',           labelBn: 'ঋণ মুছা',                group: 'সম্পাদনা' },
      { key: 'loans.export',           labelBn: 'ঋণ এক্সপোর্ট',            group: 'রিপোর্ট' },
      { key: 'loans.view_outstanding', labelBn: 'বকেয়া ঋণ দেখা',         group: 'আর্থিক' },
      { key: 'loans.create_lender',    labelBn: 'ঋণদাতা তৈরি',            group: 'এন্ট্রি' },
      { key: 'loans.create_borrower',  labelBn: 'ঋণগ্রহীতা তৈরি',         group: 'এন্ট্রি' },
    ],
  },
  {
    key: 'assets',
    labelBn: 'সম্পদ',
    permissions: [
      { key: 'assets.view',             labelBn: 'সম্পদ দেখা',              group: 'দেখা' },
      { key: 'assets.create',           labelBn: 'সম্পদ এন্ট্রি',           group: 'এন্ট্রি' },
      { key: 'assets.edit',             labelBn: 'সম্পদ সম্পাদনা',          group: 'সম্পাদনা' },
      { key: 'assets.delete',           labelBn: 'সম্পদ মুছা',              group: 'সম্পাদনা' },
      { key: 'assets.export',           labelBn: 'সম্পদ এক্সপোর্ট',          group: 'রিপোর্ট' },
      { key: 'assets.view_depreciation',labelBn: 'অবচয় দেখা',              group: 'আর্থিক' },
      { key: 'assets.adjust_value',     labelBn: 'মূল্য সমন্বয়',            group: 'আর্থিক' },
    ],
  },
  {
    key: 'reports',
    labelBn: 'রিপোর্ট',
    permissions: [
      { key: 'reports.view',               labelBn: 'রিপোর্ট দেখা',                group: 'দেখা' },
      { key: 'reports.pl_summary',         labelBn: 'লাভ-ক্ষতি রিপোর্ট',          group: 'রিপোর্ট' },
      { key: 'reports.cashbook_report',    labelBn: 'ক্যাশবুক রিপোর্ট',            group: 'রিপোর্ট' },
      { key: 'reports.stock_report',       labelBn: 'স্টক রিপোর্ট',               group: 'রিপোর্ট' },
      { key: 'reports.party_ledger',       labelBn: 'পার্টি লেজার রিপোর্ট',       group: 'রিপোর্ট' },
      { key: 'reports.worker_report',      labelBn: 'শ্রমিক রিপোর্ট',             group: 'রিপোর্ট' },
      { key: 'reports.production_report',  labelBn: 'উৎপাদন রিপোর্ট',             group: 'রিপোর্ট' },
      { key: 'reports.export_excel',       labelBn: 'এক্সেল এক্সপোর্ট',            group: 'রিপোর্ট' },
      { key: 'reports.view_rate_history',  labelBn: 'হার ইতিহাস দেখা',            group: 'দেখা' },
      { key: 'reports.view_cost_analysis', labelBn: 'খরচ বিশ্লেষণ দেখা',         group: 'আর্থিক' },
      { key: 'reports.view_pending_rates', labelBn: 'পেন্ডিং হার দেখা',           group: 'দেখা' },
      { key: 'reports.admin_summary',      labelBn: 'অ্যাডমিন সারাংশ দেখা',       group: 'দেখা' },
    ],
  },
  {
    key: 'master_data',
    labelBn: 'মাস্টার ডেটা',
    permissions: [
      { key: 'master_data.view',               labelBn: 'মাস্টার ডেটা দেখা',         group: 'দেখা' },
      { key: 'master_data.create_party',        labelBn: 'পার্টি তৈরি',               group: 'এন্ট্রি' },
      { key: 'master_data.edit_party',          labelBn: 'পার্টি সম্পাদনা',           group: 'সম্পাদনা' },
      { key: 'master_data.create_product',      labelBn: 'পণ্য তৈরি',                 group: 'এন্ট্রি' },
      { key: 'master_data.edit_product',        labelBn: 'পণ্য সম্পাদনা',             group: 'সম্পাদনা' },
      { key: 'master_data.create_material',     labelBn: 'কাঁচামাল তৈরি',             group: 'এন্ট্রি' },
      { key: 'master_data.create_expense_item', labelBn: 'খরচের আইটেম তৈরি',         group: 'এন্ট্রি' },
      { key: 'master_data.import_wizard',       labelBn: 'ইমপোর্ট উইজার্ড',           group: 'সম্পাদনা' },
    ],
  },
  {
    key: 'approvals',
    labelBn: 'অনুমোদন',
    permissions: [
      { key: 'approvals.view_queue',           labelBn: 'অনুমোদন কিউ দেখা',         group: 'দেখা' },
      { key: 'approvals.approve_transaction',  labelBn: 'লেনদেন অনুমোদন',           group: 'অনুমোদন' },
      { key: 'approvals.reject_transaction',   labelBn: 'লেনদেন বাতিল',             group: 'অনুমোদন' },
      { key: 'approvals.view_history',         labelBn: 'অনুমোদন ইতিহাস দেখা',     group: 'দেখা' },
      { key: 'approvals.bulk_approve',         labelBn: 'একসাথে অনুমোদন',           group: 'অনুমোদন' },
    ],
  },
  {
    key: 'admin',
    labelBn: 'অ্যাডমিন',
    permissions: [
      { key: 'admin.view_users',      labelBn: 'ব্যবহারকারী দেখা',         group: 'দেখা' },
      { key: 'admin.approve_users',   labelBn: 'ব্যবহারকারী অনুমোদন',     group: 'অনুমোদন' },
      { key: 'admin.edit_permissions',labelBn: 'অনুমতি সম্পাদনা',          group: 'সম্পাদনা' },
      { key: 'admin.deactivate_users',labelBn: 'ব্যবহারকারী নিষ্ক্রিয়',  group: 'সম্পাদনা' },
      { key: 'admin.view_audit_log',  labelBn: 'অডিট লগ দেখা',            group: 'দেখা' },
      { key: 'admin.close_books',     labelBn: 'হিসাব বন্ধ করা',          group: 'অনুমোদন' },
      { key: 'admin.export_backup',   labelBn: 'ব্যাকআপ এক্সপোর্ট',       group: 'রিপোর্ট' },
      { key: 'admin.integrity_check', labelBn: 'ইন্টেগ্রিটি যাচাই',       group: 'দেখা' },
      { key: 'admin.preview_as_user', labelBn: 'ব্যবহারকারী হিসেবে দেখা', group: 'দেখা' },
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
