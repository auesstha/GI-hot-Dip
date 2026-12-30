export type EntryType =
  // Receipt
  | 'sale' | 'customer_collection' | 'customer_advance'
  | 'other_receipt' | 'other_income' | 'opening_balance' | 'loan_received'
  | 'investor_capital_receipt'
  // Payment
  | 'purchase' | 'material_purchase' | 'purchase_payment' | 'supplier_advance'
  | 'wage_payment' | 'worker_advance' | 'worker_bonus' | 'worker_donation'
  | 'outside_labour_advance' | 'outside_labour_payment'
  | 'expense' | 'maintenance_expense' | 'other_expense'
  | 'loan_installment' | 'other_payment' | 'job_work_payment' | 'sales_return'
  | 'investor_capital_refund' | 'investor_return_payment'
  // Returns
  | 'purchase_return'
  // Non-cash
  | 'purchase_discount' | 'sales_discount' | 'worker_advance_adjustment'
  | 'material_issue' | 'job_work_issue' | 'job_work_return'

export type EntryCategory = 'receipt' | 'payment' | 'noncash'

export interface EntryTypeMeta {
  key: EntryType
  label: string
  category: EntryCategory
  needsParty?: 'supplier' | 'customer' | 'worker' | 'outside_labour' | 'driver' | 'bhatti_owner' | 'lender' | 'any'
  needsProduct?: boolean
  needsMaterial?: boolean
  needsExpenseItem?: boolean
  needsQty?: boolean
  needsRate?: boolean
  needsAccount?: boolean   // payment_account required
  accountOptional?: boolean // credit allowed (account = null)
  needsCostCenter?: boolean
  rateCanBePending?: boolean // sale/purchase with qty can be pending
}

export const ENTRY_TYPES: EntryTypeMeta[] = [
  // ── RECEIPTS ────────────────────────────────────────────────
  { key: 'sale',                label: 'বিক্রয়',               category: 'receipt',  needsParty: 'customer', needsProduct: true,  needsQty: true,  needsRate: true,  needsAccount: true, accountOptional: true,  rateCanBePending: true },
  { key: 'customer_collection', label: 'ক্রেতা আদায়',          category: 'receipt',  needsParty: 'customer', needsAccount: true },
  { key: 'customer_advance',    label: 'ক্রেতা অগ্রিম',         category: 'receipt',  needsParty: 'customer', needsAccount: true },
  { key: 'loan_received',              label: 'ঋণ গ্রহণ',              category: 'receipt',  needsParty: 'lender',   needsAccount: true },
  { key: 'investor_capital_receipt',   label: 'বিনিয়োগ মূলধন গ্রহণ',  category: 'receipt',  needsParty: 'any',      needsAccount: true },
  { key: 'other_income',        label: 'অন্যান্য আয়',          category: 'receipt',  needsAccount: true },
  { key: 'other_receipt',       label: 'অন্যান্য রসিদ',         category: 'receipt',  needsAccount: true },
  { key: 'opening_balance',     label: 'প্রারম্ভিক ব্যালেন্স',  category: 'receipt',  needsAccount: true },
  // ── PAYMENTS ────────────────────────────────────────────────
  { key: 'purchase',            label: 'ক্রয়',                 category: 'payment',  needsParty: 'supplier', needsProduct: true,   needsQty: true,  needsRate: true,  needsAccount: true, accountOptional: true,  rateCanBePending: true },
  { key: 'material_purchase',   label: 'কাঁচামাল ক্রয়',        category: 'payment',  needsParty: 'supplier', needsMaterial: true,  needsQty: true,  needsRate: true,  needsAccount: true, accountOptional: true },
  { key: 'purchase_payment',    label: 'সরবরাহকারী পরিশোধ',    category: 'payment',  needsParty: 'supplier', needsAccount: true },
  { key: 'supplier_advance',    label: 'সরবরাহকারী অগ্রিম',    category: 'payment',  needsParty: 'supplier', needsAccount: true },
  { key: 'wage_payment',        label: 'মজুরি প্রদান',          category: 'payment',  needsParty: 'worker',   needsAccount: true },
  { key: 'worker_advance',      label: 'শ্রমিক অগ্রিম',         category: 'payment',  needsParty: 'worker',   needsAccount: true },
  { key: 'worker_bonus',        label: 'শ্রমিক বোনাস',          category: 'payment',  needsParty: 'worker',   needsAccount: true },
  { key: 'worker_donation',     label: 'শ্রমিক অনুদান',         category: 'payment',  needsParty: 'worker',   needsAccount: true },
  { key: 'outside_labour_payment', label: 'বাইরের শ্রম পরিশোধ', category: 'payment', needsParty: 'outside_labour', needsAccount: true },
  { key: 'outside_labour_advance', label: 'বাইরের শ্রম অগ্রিম', category: 'payment', needsParty: 'outside_labour', needsAccount: true },
  { key: 'expense',             label: 'ব্যয়',                  category: 'payment',  needsExpenseItem: true, needsAccount: true, needsCostCenter: true },
  { key: 'maintenance_expense', label: 'রক্ষণাবেক্ষণ ব্যয়',   category: 'payment',  needsExpenseItem: true, needsAccount: true, needsCostCenter: true },
  { key: 'other_expense',       label: 'অন্যান্য ব্যয়',         category: 'payment',  needsAccount: true },
  { key: 'loan_installment',           label: 'ঋণ কিস্তি',             category: 'payment',  needsParty: 'lender',   needsAccount: true },
  { key: 'investor_capital_refund',    label: 'বিনিয়োগ মূলধন ফেরত',  category: 'payment',  needsParty: 'any',      needsAccount: true },
  { key: 'investor_return_payment',    label: 'বিনিয়োগকারী রিটার্ন পরিশোধ', category: 'payment', needsParty: 'any', needsAccount: true },
  { key: 'sales_return',        label: 'বিক্রয় ফেরত',           category: 'payment',  needsParty: 'customer', needsProduct: true, needsQty: true, needsRate: true, needsAccount: true, accountOptional: true },
  { key: 'purchase_return',     label: 'ক্রয় ফেরত',             category: 'payment',  needsParty: 'supplier', needsProduct: true, needsQty: true, needsRate: true, needsAccount: true, accountOptional: true },
  { key: 'job_work_payment',    label: 'জব ওয়ার্ক পরিশোধ',    category: 'payment',  needsParty: 'any',      needsAccount: true },
  { key: 'other_payment',       label: 'অন্যান্য পরিশোধ',       category: 'payment',  needsAccount: true },
  // ── NON-CASH ────────────────────────────────────────────────
  { key: 'purchase_discount',   label: 'ক্রয় ছাড়',             category: 'noncash',  needsParty: 'supplier' },
  { key: 'sales_discount',      label: 'বিক্রয় ছাড়',           category: 'noncash',  needsParty: 'customer' },
  { key: 'worker_advance_adjustment', label: 'অগ্রিম সমন্বয়', category: 'noncash',  needsParty: 'worker' },
  { key: 'material_issue',      label: 'কাঁচামাল ইস্যু',        category: 'noncash',  needsMaterial: true,  needsQty: true },
  { key: 'job_work_issue',      label: 'জব ওয়ার্ক ইস্যু',      category: 'noncash',  needsParty: 'any',    needsProduct: true, needsQty: true },
  { key: 'job_work_return',     label: 'জব ওয়ার্ক ফেরত',       category: 'noncash',  needsParty: 'any',    needsProduct: true, needsQty: true },
]

export const ENTRY_TYPE_MAP = Object.fromEntries(ENTRY_TYPES.map(e => [e.key, e])) as Record<EntryType, EntryTypeMeta>

// ── Category Groups for Category-Wise Cashbook ───────────────────────────────
// Groups entry_types into business categories for the category filter view.
export interface CashbookCategoryGroup {
  key: string
  label: string
  icon: string
  color: string        // Tailwind bg class for chip (selected)
  textColor: string    // Tailwind text class (selected)
  chipBg: string       // Tailwind bg class for chip (unselected)
  types: EntryType[]
  description?: string
}

export const CASHBOOK_CATEGORY_GROUPS: CashbookCategoryGroup[] = [
  {
    key: 'sales',
    label: 'বিক্রয়',
    icon: '📦',
    color: 'bg-green-700',
    textColor: 'text-white',
    chipBg: 'bg-green-50 text-green-800 border border-green-200',
    types: ['sale', 'sales_discount', 'sales_return'],
    description: 'পণ্য বিক্রয়, ছাড় ও বিক্রয় ফেরত',
  },
  {
    key: 'collection',
    label: 'ক্রেতা আদায়',
    icon: '💰',
    color: 'bg-emerald-700',
    textColor: 'text-white',
    chipBg: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    types: ['customer_collection', 'customer_advance'],
    description: 'ক্রেতার কাছ থেকে নগদ / অগ্রিম আদায়',
  },
  {
    key: 'purchase',
    label: 'পণ্য ক্রয়',
    icon: '🏭',
    color: 'bg-blue-700',
    textColor: 'text-white',
    chipBg: 'bg-blue-50 text-blue-800 border border-blue-200',
    types: ['purchase', 'purchase_discount', 'purchase_return'],
    description: 'তার ক্রয়, ছাড় ও ক্রয় ফেরত',
  },
  {
    key: 'material_purchase',
    label: 'কাঁচামাল ক্রয়',
    icon: '⚗️',
    color: 'bg-cyan-700',
    textColor: 'text-white',
    chipBg: 'bg-cyan-50 text-cyan-800 border border-cyan-200',
    types: ['material_purchase', 'material_issue'],
    description: 'জিঙ্ক, সীসা, অ্যালুমিনিয়াম, ভুষি ও অন্যান্য কাঁচামাল',
  },
  {
    key: 'supplier',
    label: 'সরবরাহকারী',
    icon: '🤝',
    color: 'bg-indigo-700',
    textColor: 'text-white',
    chipBg: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
    types: ['purchase_payment', 'supplier_advance'],
    description: 'সরবরাহকারী পরিশোধ ও অগ্রিম',
  },
  {
    key: 'wages',
    label: 'মজুরি',
    icon: '👷',
    color: 'bg-yellow-700',
    textColor: 'text-white',
    chipBg: 'bg-yellow-50 text-yellow-800 border border-yellow-200',
    types: ['wage_payment', 'worker_advance', 'worker_bonus', 'worker_donation', 'worker_advance_adjustment'],
    description: 'সাপ্তাহিক মজুরি, অগ্রিম ও বোনাস',
  },
  {
    key: 'outside_labour',
    label: 'বাইরের শ্রম',
    icon: '🔧',
    color: 'bg-orange-700',
    textColor: 'text-white',
    chipBg: 'bg-orange-50 text-orange-800 border border-orange-200',
    types: ['outside_labour_payment', 'outside_labour_advance'],
    description: 'বাহ্যিক শ্রমিক পরিশোধ ও অগ্রিম',
  },
  {
    key: 'expense',
    label: 'কারখানা ব্যয়',
    icon: '🏭',
    color: 'bg-red-700',
    textColor: 'text-white',
    chipBg: 'bg-red-50 text-red-800 border border-red-200',
    types: ['expense', 'maintenance_expense'],
    description: 'বিদ্যুৎ, ভাড়া, মেরামত ও কারখানা পরিচালন ব্যয়',
  },
  {
    key: 'transport',
    label: 'পরিবহন',
    icon: '🚚',
    color: 'bg-slate-700',
    textColor: 'text-white',
    chipBg: 'bg-slate-50 text-slate-800 border border-slate-200',
    types: ['job_work_payment', 'job_work_issue', 'job_work_return'],
    description: 'পরিবহন ও ট্রিপ সংক্রান্ত লেনদেন',
  },
  {
    key: 'finance',
    label: 'আর্থিক',
    icon: '🏦',
    color: 'bg-violet-700',
    textColor: 'text-white',
    chipBg: 'bg-violet-50 text-violet-800 border border-violet-200',
    types: ['loan_received', 'loan_installment', 'investor_capital_receipt', 'investor_capital_refund', 'investor_return_payment'],
    description: 'ঋণ গ্রহণ, কিস্তি ও বিনিয়োগ',
  },
  {
    key: 'other',
    label: 'অন্যান্য',
    icon: '📋',
    color: 'bg-gray-700',
    textColor: 'text-white',
    chipBg: 'bg-gray-50 text-gray-800 border border-gray-200',
    types: ['other_receipt', 'other_income', 'other_expense', 'other_payment', 'opening_balance'],
    description: 'অন্যান্য রসিদ, আয়, ব্যয় ও প্রারম্ভিক ব্যালেন্স',
  },
]

// Map: entry_type → category group key
export const ENTRY_TYPE_TO_CATEGORY: Record<string, string> = {}
CASHBOOK_CATEGORY_GROUPS.forEach(g => {
  g.types.forEach(t => { ENTRY_TYPE_TO_CATEGORY[t] = g.key })
})

export const ENTRY_CATEGORIES = [
  {
    key: 'receipt' as EntryCategory,
    label: 'রসিদ / আয়',
    color: 'bg-green-50 border-green-200',
    textColor: 'text-green-700',
    badgeColor: 'bg-green-600',
    icon: '↓',
  },
  {
    key: 'payment' as EntryCategory,
    label: 'পরিশোধ / ব্যয়',
    color: 'bg-red-50 border-red-200',
    textColor: 'text-red-700',
    badgeColor: 'bg-red-600',
    icon: '↑',
  },
  {
    key: 'noncash' as EntryCategory,
    label: 'নন-ক্যাশ',
    color: 'bg-purple-50 border-purple-200',
    textColor: 'text-purple-700',
    badgeColor: 'bg-purple-600',
    icon: '⇄',
  },
]
