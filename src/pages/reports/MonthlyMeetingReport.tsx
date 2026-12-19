// src/pages/reports/MonthlyMeetingReport.tsx
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'
import MobileLayout from '../../components/layout/MobileLayout'

// ── Types ─────────────────────────────────────────────────────────────────────

interface DashboardRow {
  cash_in_hand: number | null
  bank_main: number | null
  bank_other: number | null
  today_sales: number | null
  today_production: number | null
  receivables_total: number | null
  payables_total: number | null
  raw_stock_value: number | null
  wire_stock_value: number | null
  pending_rate_count: number | null
  net_position: number | null
  pl_net_profit: number | null
  integrity_diff: number | null
}

interface CashbookViewRow {
  entry_type: string
  cash_in: number | null
  cash_out: number | null
  entry_date: string
}

interface SupplierSummaryRow {
  id: string
  name: string
  balance: number | null
}

interface CustomerSummaryRow {
  id: string
  name: string
  balance: number | null
  credit_limit: number | null
}

interface ProductStockRow {
  product_id: string
  product_name: string
  factory_stock: number | null
  at_bhatti: number | null
  total_stock: number | null
  stock_value: number | null
  avg_purchase_rate: number | null
}

interface MaterialStockRow {
  material_id: string
  material_name: string
  stock: number | null
  value: number | null
  weighted_avg_cost: number | null
}

interface PayrollRow {
  worker_name: string
  week_start: string
  bill: number | null
  cash_paid: number | null
  advance: number | null
  balance: number | null
}

interface ProductionRow {
  entry_date: string
  product_name: string
  output_kg: number | null
  bw_used: number | null
  lead_used: number | null
  total_production_cost: number | null
}

interface PendingRateRow {
  txn_no: string
  entry_date: string
  party_name: string
  product_name: string
  qty_out_kg: number | null
  days_pending: number | null
}

interface ReportData {
  dashboard: DashboardRow | null
  cashbook: CashbookViewRow[]
  prevCashbook: CashbookViewRow[]
  suppliers: SupplierSummaryRow[]
  customers: CustomerSummaryRow[]
  productStock: ProductStockRow[]
  materialStock: MaterialStockRow[]
  payroll: PayrollRow[]
  production: ProductionRow[]
  pendingRates: PendingRateRow[]
}

// ── Section IDs ───────────────────────────────────────────────────────────────
const SECTIONS = [
  { id: 'financial',  label: 'আর্থিক সারসংক্ষেপ' },
  { id: 'cashbook',   label: 'ক্যাশবুক বিবরণী' },
  { id: 'buysell',    label: 'ক্রয় ও বিক্রয়' },
  { id: 'parties',    label: 'সরবরাহকারী ও ক্রেতা' },
  { id: 'production', label: 'উৎপাদন' },
  { id: 'stock',      label: 'মজুদ' },
  { id: 'wages',      label: 'মজুরি ও শ্রমিক' },
  { id: 'pending',    label: 'অমীমাংসিত দর' },
] as const

type SectionId = (typeof SECTIONS)[number]['id']

// ── Date helpers ──────────────────────────────────────────────────────────────
function getMonthBounds(year: number, month: number): { from: string; to: string } {
  const from = `${year}-${String(month).padStart(2, '0')}-01`
  const lastDay = new Date(year, month, 0).getDate()
  const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  return { from, to }
}

function prevMonthOf(year: number, month: number): { year: number; month: number } {
  if (month === 1) return { year: year - 1, month: 12 }
  return { year, month: month - 1 }
}

function monthLabel(year: number, month: number): string {
  const d = new Date(year, month - 1, 1)
  return d.toLocaleDateString('bn-BD', { year: 'numeric', month: 'long' })
}

function formatDateBD(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('bn-BD', { day: '2-digit', month: '2-digit', year: 'numeric' })
  } catch {
    return iso
  }
}

// ── Receipt / payment type sets (same as CashbookReport) ─────────────────────
const RECEIPT_TYPES = new Set([
  'sale', 'customer_collection', 'customer_advance', 'other_receipt',
  'other_income', 'opening_balance', 'loan_received',
])
const PAYMENT_TYPES = new Set([
  'purchase', 'purchase_payment', 'supplier_advance', 'wage_payment',
  'worker_advance', 'worker_bonus', 'worker_donation', 'outside_labour_advance',
  'outside_labour_payment', 'expense', 'maintenance_expense', 'other_expense',
  'loan_installment', 'other_payment', 'job_work_payment', 'sales_return',
])

// ── Opening balance from transactions table ───────────────────────────────────
async function fetchOpeningBalance(before: string): Promise<number> {
  const { data, error } = await supabase
    .from('transactions')
    .select('entry_type, qty_in_kg, qty_out_kg, rate, amount_input, discount')
    .eq('is_deleted', false)
    .lt('entry_date', before)
    .not('payment_account_id', 'is', null)

  if (error || !data) return 0

  let bal = 0
  for (const t of data as unknown as { entry_type: string; qty_in_kg: number | null; qty_out_kg: number | null; rate: number | null; amount_input: number | null; discount: number | null }[]) {
    const qty = Math.max(t.qty_in_kg ?? 0, t.qty_out_kg ?? 0)
    const amt = t.amount_input !== null
      ? Math.max(0, t.amount_input - (t.discount ?? 0))
      : Math.max(0, qty * (t.rate ?? 0) - (t.discount ?? 0))
    if (RECEIPT_TYPES.has(t.entry_type))  bal += amt
    else if (PAYMENT_TYPES.has(t.entry_type)) bal -= amt
  }
  return bal
}

// ── Cashbook summary helpers ──────────────────────────────────────────────────
function sumBy(rows: CashbookViewRow[], type: string): number {
  return rows.filter(r => r.entry_type === type)
    .reduce((s, r) => s + (r.cash_in ?? 0) + (r.cash_out ?? 0), 0)
}
function totalIn(rows: CashbookViewRow[]): number {
  return rows.reduce((s, r) => s + (r.cash_in ?? 0), 0)
}
function totalOut(rows: CashbookViewRow[]): number {
  return rows.reduce((s, r) => s + (r.cash_out ?? 0), 0)
}

// ── Comparison cell ───────────────────────────────────────────────────────────
function CompareCell({ cur, prev }: { cur: number; prev: number }) {
  const diff = cur - prev
  const pct = prev !== 0 ? ((diff / Math.abs(prev)) * 100).toFixed(1) : null
  return (
    <span className={diff >= 0 ? 'text-green-700' : 'text-red-700'}>
      {diff >= 0 ? '+' : ''}{formatBDT(diff)}
      {pct !== null ? ` (${pct}%)` : ''}
    </span>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function MonthlyMeetingReport() {
  const { profile } = useAuth()

  const now = new Date()
  const [selYear,  setSelYear]  = useState(now.getFullYear())
  const [selMonth, setSelMonth] = useState(now.getMonth() + 1)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo,   setCustomTo]   = useState('')
  const useCustom = customFrom !== '' && customTo !== ''

  // Section selection
  const [selected, setSelected] = useState<Set<SectionId>>(
    () => new Set(SECTIONS.map(s => s.id))
  )

  // Data
  const [data,    setData]    = useState<ReportData | null>(null)
  const [opening, setOpening] = useState(0)
  const [prevOpening, setPrevOpening] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [loaded,  setLoaded]  = useState(false)

  const [generatedAt] = useState(() => new Date().toLocaleString('bn-BD'))

  // Derived dates
  const { from: periodFrom, to: periodTo } = useCustom
    ? { from: customFrom, to: customTo }
    : getMonthBounds(selYear, selMonth)

  const { year: prevYear, month: prevMonth } = prevMonthOf(selYear, selMonth)
  const { from: prevFrom, to: prevTo } = getMonthBounds(prevYear, prevMonth)

  // ── Toggle helpers ────────────────────────────────────────────────────────
  function toggleSection(id: SectionId) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function selectAll()  { setSelected(new Set(SECTIONS.map(s => s.id))) }
  function deselectAll(){ setSelected(new Set()) }

  // ── Go to previous month ──────────────────────────────────────────────────
  function goPrev() {
    setCustomFrom('')
    setCustomTo('')
    const { year, month } = prevMonthOf(selYear, selMonth)
    setSelYear(year)
    setSelMonth(month)
    setLoaded(false)
    setData(null)
  }

  // ── Load data ─────────────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    setLoaded(false)

    try {
      // 1. Opening balances
      const [openBal, prevOpenBal] = await Promise.all([
        fetchOpeningBalance(periodFrom),
        fetchOpeningBalance(prevFrom),
      ])

      // 2. Dashboard (single row view)
      const { data: dashData } = await supabase
        .from('v_dashboard')
        .select('*')
        .maybeSingle()

      // 3. Cashbook view — current period
      const { data: cbData, error: cbErr } = await supabase
        .from('v_cashbook')
        .select('entry_type, cash_in, cash_out, entry_date')
        .gte('entry_date', periodFrom)
        .lte('entry_date', periodTo)
        .eq('is_deleted', false)

      if (cbErr) throw new Error(cbErr.message)

      // 4. Cashbook view — previous period
      const { data: prevCbData } = await supabase
        .from('v_cashbook')
        .select('entry_type, cash_in, cash_out, entry_date')
        .gte('entry_date', prevFrom)
        .lte('entry_date', prevTo)
        .eq('is_deleted', false)

      // 5. Supplier summary (from view, columns: id, name, balance)
      const { data: suppData } = await supabase
        .from('v_supplier_summary')
        .select('id, name, balance')

      // 6. Customer summary
      const { data: custData } = await supabase
        .from('v_customer_summary')
        .select('id, name, balance, credit_limit')

      // 7. Product stock
      const { data: prodStockData } = await supabase
        .from('v_product_stock')
        .select('product_id, product_name, factory_stock, at_bhatti, total_stock, stock_value, avg_purchase_rate')

      // 8. Material stock
      const { data: matStockData } = await supabase
        .from('v_material_stock')
        .select('material_id, material_name, stock, value, weighted_avg_cost')

      // 9. Weekly payroll — current period
      const { data: payrollData } = await supabase
        .from('v_weekly_payroll')
        .select('worker_name, week_start, bill, cash_paid, advance, balance')
        .gte('week_start', periodFrom)
        .lte('week_start', periodTo)

      // 10. Production daily — current period
      const { data: prodData } = await supabase
        .from('v_production_daily')
        .select('entry_date, product_name, output_kg, bw_used, lead_used, total_production_cost')
        .gte('entry_date', periodFrom)
        .lte('entry_date', periodTo)
        .order('entry_date', { ascending: true })

      // 11. Pending rates
      const { data: pendingData } = await supabase
        .from('v_pending_rates')
        .select('txn_no, entry_date, party_name, product_name, qty_out_kg, days_pending')
        .order('days_pending', { ascending: false })

      setOpening(openBal)
      setPrevOpening(prevOpenBal)
      setData({
        dashboard:    (dashData as unknown as DashboardRow | null),
        cashbook:     (cbData      ?? []) as unknown as CashbookViewRow[],
        prevCashbook: (prevCbData  ?? []) as unknown as CashbookViewRow[],
        suppliers:    (suppData    ?? []) as unknown as SupplierSummaryRow[],
        customers:    (custData    ?? []) as unknown as CustomerSummaryRow[],
        productStock: (prodStockData ?? []) as unknown as ProductStockRow[],
        materialStock:(matStockData  ?? []) as unknown as MaterialStockRow[],
        payroll:      (payrollData ?? []) as unknown as PayrollRow[],
        production:   (prodData   ?? []) as unknown as ProductionRow[],
        pendingRates: (pendingData ?? []) as unknown as PendingRateRow[],
      })
      setLoaded(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'অজানা ত্রুটি')
    } finally {
      setLoading(false)
    }
  }, [periodFrom, periodTo, prevFrom, prevTo])

  // ── Derived values ────────────────────────────────────────────────────────
  const cb     = data?.cashbook     ?? []
  const prevCb = data?.prevCashbook ?? []

  const curIn   = totalIn(cb)
  const curOut  = totalOut(cb)
  const curClose = opening + curIn - curOut

  const prevIn   = totalIn(prevCb)
  const prevOut  = totalOut(prevCb)
  const prevClose = prevOpening + prevIn - prevOut

  const curSales      = sumBy(cb, 'sale')
  const prevSales     = sumBy(prevCb, 'sale')
  const curPurchases  = sumBy(cb, 'purchase')
  const prevPurchases = sumBy(prevCb, 'purchase')
  const curCollections = sumBy(cb, 'customer_collection')
  const prevCollections = sumBy(prevCb, 'customer_collection')
  const curSuppPay    = sumBy(cb, 'purchase_payment')
  const prevSuppPay   = sumBy(prevCb, 'purchase_payment')

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  // ── Section render helpers ─────────────────────────────────────────────────

  // Financial Summary
  function SectionFinancial() {
    const rows: { label: string; cur: number; prev: number }[] = [
      { label: 'প্রারম্ভিক ব্যালেন্স',   cur: opening,      prev: prevOpening },
      { label: 'মোট জমা (রসিদ)',         cur: curIn,        prev: prevIn },
      { label: 'মোট উত্তোলন (পরিশোধ)',  cur: curOut,       prev: prevOut },
      { label: 'সমাপনী ব্যালেন্স',       cur: curClose,     prev: prevClose },
      { label: 'বিক্রয়',                 cur: curSales,     prev: prevSales },
      { label: 'ক্রয়',                   cur: curPurchases, prev: prevPurchases },
      { label: 'ক্রেতা আদায়',            cur: curCollections, prev: prevCollections },
      { label: 'সরবরাহকারী পরিশোধ',      cur: curSuppPay,   prev: prevSuppPay },
    ]
    return (
      <div>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-gray-300 px-3 py-2 text-left">বিবরণ</th>
              <th className="border border-gray-300 px-3 py-2 text-right">চলতি মাস</th>
              <th className="border border-gray-300 px-3 py-2 text-right">আগের মাস</th>
              <th className="border border-gray-300 px-3 py-2 text-right">পরিবর্তন</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                <td className="border border-gray-300 px-3 py-1.5">{r.label}</td>
                <td className={`border border-gray-300 px-3 py-1.5 text-right font-medium ${r.cur < 0 ? 'text-red-700' : ''}`}>
                  {formatBDT(r.cur)}
                </td>
                <td className={`border border-gray-300 px-3 py-1.5 text-right text-gray-500 ${r.prev < 0 ? 'text-red-500' : ''}`}>
                  {formatBDT(r.prev)}
                </td>
                <td className="border border-gray-300 px-3 py-1.5 text-right text-xs">
                  <CompareCell cur={r.cur} prev={r.prev} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.dashboard && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="bg-blue-50 rounded p-2">
              <div className="text-gray-500">প্রাপ্য (Receivables)</div>
              <div className="font-bold text-blue-800">{formatBDT(data.dashboard.receivables_total ?? 0)}</div>
            </div>
            <div className="bg-orange-50 rounded p-2">
              <div className="text-gray-500">দেনা (Payables)</div>
              <div className="font-bold text-orange-800">{formatBDT(data.dashboard.payables_total ?? 0)}</div>
            </div>
            <div className="bg-green-50 rounded p-2">
              <div className="text-gray-500">নেট পজিশন</div>
              <div className="font-bold text-green-800">{formatBDT(data.dashboard.net_position ?? 0)}</div>
            </div>
            <div className="bg-purple-50 rounded p-2">
              <div className="text-gray-500">নেট মুনাফা</div>
              <div className="font-bold text-purple-800">{formatBDT(data.dashboard.pl_net_profit ?? 0)}</div>
            </div>
          </div>
        )}
      </div>
    )
  }

  // Cashbook Detail
  function SectionCashbook() {
    type GroupEntry = { label: string; cash_in: number; cash_out: number; count: number }
    const groups: Record<string, GroupEntry> = {}
    for (const r of cb) {
      if (!groups[r.entry_type]) groups[r.entry_type] = { label: r.entry_type, cash_in: 0, cash_out: 0, count: 0 }
      groups[r.entry_type].cash_in  += r.cash_in  ?? 0
      groups[r.entry_type].cash_out += r.cash_out ?? 0
      groups[r.entry_type].count++
    }
    const entries = Object.entries(groups).sort((a, b) => (b[1].cash_in + b[1].cash_out) - (a[1].cash_in + a[1].cash_out))
    return (
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="bg-gray-100">
            <th className="border border-gray-300 px-3 py-2 text-left">ধরন</th>
            <th className="border border-gray-300 px-3 py-2 text-right">এন্ট্রি সংখ্যা</th>
            <th className="border border-gray-300 px-3 py-2 text-right">জমা</th>
            <th className="border border-gray-300 px-3 py-2 text-right">উত্তোলন</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([type, g], i) => (
            <tr key={type} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="border border-gray-300 px-3 py-1.5">{type}</td>
              <td className="border border-gray-300 px-3 py-1.5 text-right text-gray-500">{g.count}</td>
              <td className="border border-gray-300 px-3 py-1.5 text-right text-green-700">
                {g.cash_in > 0 ? formatBDT(g.cash_in) : ''}
              </td>
              <td className="border border-gray-300 px-3 py-1.5 text-right text-red-700">
                {g.cash_out > 0 ? formatBDT(g.cash_out) : ''}
              </td>
            </tr>
          ))}
          <tr className="bg-gray-200 font-bold">
            <td className="border border-gray-300 px-3 py-2">মোট</td>
            <td className="border border-gray-300 px-3 py-2 text-right">{cb.length}</td>
            <td className="border border-gray-300 px-3 py-2 text-right text-green-700">{formatBDT(curIn)}</td>
            <td className="border border-gray-300 px-3 py-2 text-right text-red-700">{formatBDT(curOut)}</td>
          </tr>
        </tbody>
      </table>
    )
  }

  // Purchases & Sales
  function SectionBuySell() {
    const purchaseRows = cb.filter(r => r.entry_type === 'purchase')
    const saleRows     = cb.filter(r => r.entry_type === 'sale')
    const totalPurchase = purchaseRows.reduce((s, r) => s + (r.cash_out ?? 0), 0)
    const totalSale     = saleRows.reduce((s, r) => s + (r.cash_in ?? 0), 0)
    return (
      <div className="space-y-4">
        <div>
          <h4 className="font-semibold text-sm mb-1">বিক্রয় (Sale)</h4>
          <div className="text-sm bg-green-50 p-3 rounded flex justify-between">
            <span>মোট বিক্রয় ({saleRows.length} টি)</span>
            <span className="font-bold text-green-700">{formatBDT(totalSale)}</span>
          </div>
        </div>
        <div>
          <h4 className="font-semibold text-sm mb-1">ক্রয় (Purchase)</h4>
          <div className="text-sm bg-orange-50 p-3 rounded flex justify-between">
            <span>মোট ক্রয় ({purchaseRows.length} টি)</span>
            <span className="font-bold text-orange-700">{formatBDT(totalPurchase)}</span>
          </div>
        </div>
        <div className="text-sm bg-blue-50 p-3 rounded flex justify-between">
          <span>গ্রস মার্জিন</span>
          <span className={`font-bold ${(totalSale - totalPurchase) >= 0 ? 'text-blue-700' : 'text-red-700'}`}>
            {formatBDT(totalSale - totalPurchase)}
          </span>
        </div>
      </div>
    )
  }

  // Suppliers & Customers
  function SectionParties() {
    const suppliers = data?.suppliers ?? []
    const customers = data?.customers ?? []
    const totalSupplierDue = suppliers.reduce((s, r) => s + (r.balance ?? 0), 0)
    const totalCustDue     = customers.reduce((s, r) => s + (r.balance ?? 0), 0)
    return (
      <div className="space-y-4">
        {/* Suppliers */}
        <div>
          <h4 className="font-semibold text-sm mb-1">সরবরাহকারী ({suppliers.length} জন)</h4>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1 text-left">নাম</th>
                <th className="border border-gray-300 px-2 py-1 text-right">ব্যালেন্স</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.slice(0, 20).map((s, i) => (
                <tr key={s.id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="border border-gray-300 px-2 py-1">{s.name}</td>
                  <td className={`border border-gray-300 px-2 py-1 text-right ${(s.balance ?? 0) < 0 ? 'text-green-700' : 'text-red-700'}`}>
                    {formatBDT(s.balance ?? 0)}
                  </td>
                </tr>
              ))}
              <tr className="bg-gray-200 font-bold">
                <td className="border border-gray-300 px-2 py-1">মোট</td>
                <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalSupplierDue)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {/* Customers */}
        <div>
          <h4 className="font-semibold text-sm mb-1">ক্রেতা ({customers.length} জন)</h4>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1 text-left">নাম</th>
                <th className="border border-gray-300 px-2 py-1 text-right">ব্যালেন্স</th>
                <th className="border border-gray-300 px-2 py-1 text-right">ক্রেডিট লিমিট</th>
              </tr>
            </thead>
            <tbody>
              {customers.slice(0, 20).map((c, i) => (
                <tr key={c.id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="border border-gray-300 px-2 py-1">{c.name}</td>
                  <td className={`border border-gray-300 px-2 py-1 text-right ${(c.balance ?? 0) > 0 ? 'text-orange-700' : 'text-green-700'}`}>
                    {formatBDT(c.balance ?? 0)}
                  </td>
                  <td className="border border-gray-300 px-2 py-1 text-right text-gray-500">
                    {c.credit_limit ? formatBDT(c.credit_limit) : '—'}
                  </td>
                </tr>
              ))}
              <tr className="bg-gray-200 font-bold">
                <td className="border border-gray-300 px-2 py-1" colSpan={2}>মোট প্রাপ্য</td>
                <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalCustDue)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  // Production
  function SectionProduction() {
    const prod = data?.production ?? []
    const totalOutput = prod.reduce((s, r) => s + (r.output_kg ?? 0), 0)
    const totalBW     = prod.reduce((s, r) => s + (r.bw_used   ?? 0), 0)
    const totalCost   = prod.reduce((s, r) => s + (r.total_production_cost ?? 0), 0)
    return (
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-gray-100">
            <th className="border border-gray-300 px-2 py-1 text-left">তারিখ</th>
            <th className="border border-gray-300 px-2 py-1 text-left">পণ্য</th>
            <th className="border border-gray-300 px-2 py-1 text-right">আউটপুট (কেজি)</th>
            <th className="border border-gray-300 px-2 py-1 text-right">BW ব্যবহৃত</th>
            <th className="border border-gray-300 px-2 py-1 text-right">উৎপাদন খরচ</th>
          </tr>
        </thead>
        <tbody>
          {prod.map((r, i) => (
            <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="border border-gray-300 px-2 py-1 whitespace-nowrap">{formatDateBD(r.entry_date)}</td>
              <td className="border border-gray-300 px-2 py-1">{r.product_name}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">{(r.output_kg ?? 0).toLocaleString('en-IN')}</td>
              <td className="border border-gray-300 px-2 py-1 text-right text-gray-500">{(r.bw_used ?? 0).toLocaleString('en-IN')}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(r.total_production_cost ?? 0)}</td>
            </tr>
          ))}
          <tr className="bg-gray-200 font-bold">
            <td className="border border-gray-300 px-2 py-1" colSpan={2}>মোট</td>
            <td className="border border-gray-300 px-2 py-1 text-right">{totalOutput.toLocaleString('en-IN')}</td>
            <td className="border border-gray-300 px-2 py-1 text-right">{totalBW.toLocaleString('en-IN')}</td>
            <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalCost)}</td>
          </tr>
        </tbody>
      </table>
    )
  }

  // Stock
  function SectionStock() {
    const ps = data?.productStock  ?? []
    const ms = data?.materialStock ?? []
    const totalWireValue = ps.reduce((s, r) => s + (r.stock_value ?? 0), 0)
    const totalMatValue  = ms.reduce((s, r) => s + (r.value ?? 0), 0)
    return (
      <div className="space-y-4">
        <div>
          <h4 className="font-semibold text-sm mb-1">পণ্য মজুদ</h4>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1 text-left">পণ্য</th>
                <th className="border border-gray-300 px-2 py-1 text-right">ফ্যাক্টরি</th>
                <th className="border border-gray-300 px-2 py-1 text-right">ভাট্টিতে</th>
                <th className="border border-gray-300 px-2 py-1 text-right">মোট (কেজি)</th>
                <th className="border border-gray-300 px-2 py-1 text-right">মূল্য</th>
              </tr>
            </thead>
            <tbody>
              {ps.map((r, i) => (
                <tr key={r.product_id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="border border-gray-300 px-2 py-1">{r.product_name}</td>
                  <td className="border border-gray-300 px-2 py-1 text-right">{(r.factory_stock ?? 0).toLocaleString('en-IN')}</td>
                  <td className="border border-gray-300 px-2 py-1 text-right text-gray-500">{(r.at_bhatti ?? 0).toLocaleString('en-IN')}</td>
                  <td className="border border-gray-300 px-2 py-1 text-right font-medium">{(r.total_stock ?? 0).toLocaleString('en-IN')}</td>
                  <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(r.stock_value ?? 0)}</td>
                </tr>
              ))}
              <tr className="bg-gray-200 font-bold">
                <td className="border border-gray-300 px-2 py-1" colSpan={4}>মোট পণ্য মূল্য</td>
                <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalWireValue)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <h4 className="font-semibold text-sm mb-1">কাঁচামাল মজুদ</h4>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1 text-left">উপাদান</th>
                <th className="border border-gray-300 px-2 py-1 text-right">মজুদ (কেজি)</th>
                <th className="border border-gray-300 px-2 py-1 text-right">গড় দর</th>
                <th className="border border-gray-300 px-2 py-1 text-right">মূল্য</th>
              </tr>
            </thead>
            <tbody>
              {ms.map((r, i) => (
                <tr key={r.material_id} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="border border-gray-300 px-2 py-1">{r.material_name}</td>
                  <td className={`border border-gray-300 px-2 py-1 text-right ${(r.stock ?? 0) < 0 ? 'text-red-600' : ''}`}>
                    {(r.stock ?? 0).toLocaleString('en-IN')}
                  </td>
                  <td className="border border-gray-300 px-2 py-1 text-right text-gray-500">{formatBDT(r.weighted_avg_cost ?? 0)}</td>
                  <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(r.value ?? 0)}</td>
                </tr>
              ))}
              <tr className="bg-gray-200 font-bold">
                <td className="border border-gray-300 px-2 py-1" colSpan={3}>মোট কাঁচামাল মূল্য</td>
                <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalMatValue)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  // Wages
  function SectionWages() {
    const pay = data?.payroll ?? []
    const totalBill = pay.reduce((s, r) => s + (r.bill ?? 0), 0)
    const totalPaid = pay.reduce((s, r) => s + (r.cash_paid ?? 0), 0)
    const totalAdv  = pay.reduce((s, r) => s + (r.advance ?? 0), 0)
    return (
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-gray-100">
            <th className="border border-gray-300 px-2 py-1 text-left">শ্রমিক</th>
            <th className="border border-gray-300 px-2 py-1 text-left">সপ্তাহ</th>
            <th className="border border-gray-300 px-2 py-1 text-right">বিল</th>
            <th className="border border-gray-300 px-2 py-1 text-right">প্রদত্ত</th>
            <th className="border border-gray-300 px-2 py-1 text-right">অগ্রিম</th>
            <th className="border border-gray-300 px-2 py-1 text-right">বাকি</th>
          </tr>
        </thead>
        <tbody>
          {pay.map((r, i) => (
            <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="border border-gray-300 px-2 py-1">{r.worker_name}</td>
              <td className="border border-gray-300 px-2 py-1 text-gray-500 whitespace-nowrap">{formatDateBD(r.week_start)}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(r.bill ?? 0)}</td>
              <td className="border border-gray-300 px-2 py-1 text-right text-green-700">{formatBDT(r.cash_paid ?? 0)}</td>
              <td className="border border-gray-300 px-2 py-1 text-right text-orange-600">{formatBDT(r.advance ?? 0)}</td>
              <td className={`border border-gray-300 px-2 py-1 text-right ${(r.balance ?? 0) > 0 ? 'text-red-700' : 'text-green-700'}`}>
                {formatBDT(r.balance ?? 0)}
              </td>
            </tr>
          ))}
          <tr className="bg-gray-200 font-bold">
            <td className="border border-gray-300 px-2 py-1" colSpan={2}>মোট</td>
            <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalBill)}</td>
            <td className="border border-gray-300 px-2 py-1 text-right text-green-700">{formatBDT(totalPaid)}</td>
            <td className="border border-gray-300 px-2 py-1 text-right text-orange-600">{formatBDT(totalAdv)}</td>
            <td className="border border-gray-300 px-2 py-1 text-right">{formatBDT(totalBill - totalPaid - totalAdv)}</td>
          </tr>
        </tbody>
      </table>
    )
  }

  // Pending rates
  function SectionPending() {
    const pending = data?.pendingRates ?? []
    return (
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-gray-100">
            <th className="border border-gray-300 px-2 py-1 text-left">ভাউচার</th>
            <th className="border border-gray-300 px-2 py-1 text-left">তারিখ</th>
            <th className="border border-gray-300 px-2 py-1 text-left">পক্ষ</th>
            <th className="border border-gray-300 px-2 py-1 text-left">পণ্য</th>
            <th className="border border-gray-300 px-2 py-1 text-right">পরিমাণ</th>
            <th className="border border-gray-300 px-2 py-1 text-right">বকেয়া দিন</th>
          </tr>
        </thead>
        <tbody>
          {pending.length === 0 ? (
            <tr>
              <td colSpan={6} className="border border-gray-300 px-3 py-4 text-center text-gray-400">
                কোনো অমীমাংসিত দর নেই ✓
              </td>
            </tr>
          ) : pending.map((r, i) => (
            <tr key={r.txn_no} className={i % 2 === 0 ? 'bg-white' : 'bg-yellow-50'}>
              <td className="border border-gray-300 px-2 py-1 font-mono">{r.txn_no}</td>
              <td className="border border-gray-300 px-2 py-1 whitespace-nowrap">{formatDateBD(r.entry_date)}</td>
              <td className="border border-gray-300 px-2 py-1">{r.party_name}</td>
              <td className="border border-gray-300 px-2 py-1">{r.product_name}</td>
              <td className="border border-gray-300 px-2 py-1 text-right">
                {r.qty_out_kg != null ? `${r.qty_out_kg.toLocaleString('en-IN')} কেজি` : '—'}
              </td>
              <td className={`border border-gray-300 px-2 py-1 text-right ${(r.days_pending ?? 0) > 7 ? 'text-red-700 font-bold' : ''}`}>
                {r.days_pending ?? '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  const SECTION_CONTENT: Record<SectionId, () => JSX.Element> = {
    financial:  SectionFinancial,
    cashbook:   SectionCashbook,
    buysell:    SectionBuySell,
    parties:    SectionParties,
    production: SectionProduction,
    stock:      SectionStock,
    wages:      SectionWages,
    pending:    SectionPending,
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <MobileLayout>
      {/* Controls — hidden on print */}
      <div className="print:hidden p-4 space-y-4">
        {/* Header */}
        <div>
          <h1 className="text-lg font-bold text-gray-900">মাসিক সভার রিপোর্ট</h1>
          <p className="text-xs text-gray-500">Monthly Meeting Report</p>
        </div>

        {/* Month navigation */}
        <div className="flex items-center gap-3">
          <button
            onClick={goPrev}
            className="px-3 py-1.5 border border-gray-300 rounded text-sm text-gray-700 bg-white"
          >
            ← আগের মাস
          </button>
          <div className="flex-1 text-center">
            <select
              value={selMonth}
              onChange={e => { setSelMonth(Number(e.target.value)); setLoaded(false); setData(null) }}
              className="border border-gray-300 rounded px-2 py-1 text-sm mr-1"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                <option key={m} value={m}>
                  {new Date(2000, m - 1, 1).toLocaleDateString('bn-BD', { month: 'long' })}
                </option>
              ))}
            </select>
            <select
              value={selYear}
              onChange={e => { setSelYear(Number(e.target.value)); setLoaded(false); setData(null) }}
              className="border border-gray-300 rounded px-2 py-1 text-sm"
            >
              {[now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Custom date range */}
        <details className="text-sm">
          <summary className="cursor-pointer text-blue-600 font-medium">কাস্টম তারিখ পরিসর</summary>
          <div className="mt-2 flex gap-2 items-center">
            <input
              type="date"
              value={customFrom}
              onChange={e => { setCustomFrom(e.target.value); setLoaded(false); setData(null) }}
              className="border border-gray-300 rounded px-2 py-1 text-sm flex-1"
            />
            <span>—</span>
            <input
              type="date"
              value={customTo}
              onChange={e => { setCustomTo(e.target.value); setLoaded(false); setData(null) }}
              className="border border-gray-300 rounded px-2 py-1 text-sm flex-1"
            />
            {useCustom && (
              <button
                onClick={() => { setCustomFrom(''); setCustomTo(''); setLoaded(false); setData(null) }}
                className="text-red-600 text-xs px-2"
              >
                ✕
              </button>
            )}
          </div>
        </details>

        {/* Section selection */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="text-sm font-semibold text-gray-700">বিভাগ নির্বাচন করুন</span>
            <button onClick={selectAll}  className="text-xs text-blue-600 underline">সব নির্বাচন</button>
            <button onClick={deselectAll} className="text-xs text-red-600 underline">সব বাদ</button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {SECTIONS.map(s => (
              <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={selected.has(s.id)}
                  onChange={() => toggleSection(s.id)}
                  className="w-4 h-4 accent-blue-600"
                />
                {s.label}
              </label>
            ))}
          </div>
        </div>

        {/* Load button */}
        <button
          onClick={loadData}
          disabled={loading || selected.size === 0}
          className="w-full py-2.5 bg-blue-700 text-white font-semibold rounded-lg disabled:opacity-40 text-sm"
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              লোড হচ্ছে…
            </span>
          ) : 'রিপোর্ট লোড করুন'}
        </button>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded p-3 text-sm">
            ত্রুটি: {error}
          </div>
        )}

        {loaded && (
          <button
            onClick={() => window.print()}
            className="w-full py-2.5 bg-green-700 text-white font-semibold rounded-lg text-sm"
          >
            🖨 প্রিন্ট করুন
          </button>
        )}
      </div>

      {/* ── Report content (shown inline + printed) ── */}
      {loaded && data && (
        <div className="p-4 print:p-6 space-y-6 bg-white">
          {/* Print header */}
          <div className="text-center hidden print:block mb-4">
            <h1 className="text-xl font-bold">AMA METAL GI WIRE FACTORY</h1>
            <h2 className="text-base font-semibold mt-1">মাসিক সভার রিপোর্ট</h2>
            <p className="text-sm text-gray-600 mt-0.5">
              {useCustom ? `${periodFrom} — ${periodTo}` : monthLabel(selYear, selMonth)}
            </p>
            <p className="text-xs text-gray-400 mt-0.5">তৈরির তারিখ: {generatedAt}</p>
          </div>

          {/* Screen period banner */}
          <div className="print:hidden bg-blue-50 rounded-lg p-3 text-center">
            <p className="text-sm font-semibold text-blue-800">
              {useCustom ? `${periodFrom} — ${periodTo}` : monthLabel(selYear, selMonth)}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              তুলনা: {monthLabel(prevYear, prevMonth)} · তৈরি: {generatedAt}
            </p>
          </div>

          {/* Sections */}
          {SECTIONS.filter(s => selected.has(s.id)).map(s => {
            const Content = SECTION_CONTENT[s.id]
            return (
              <div key={s.id} className="print:break-inside-avoid">
                <h3 className="text-base font-bold text-gray-800 border-b-2 border-gray-300 pb-1 mb-3">
                  {s.label}
                </h3>
                <Content />
              </div>
            )
          })}

          {/* Signature section */}
          <div className="mt-10 flex justify-around text-sm border-t border-gray-300 pt-4">
            <div className="text-center">
              <div className="w-28 border-b border-gray-400 mb-1 mx-auto" />
              প্রস্তুতকারী
            </div>
            <div className="text-center">
              <div className="w-28 border-b border-gray-400 mb-1 mx-auto" />
              পরীক্ষক
            </div>
            <div className="text-center">
              <div className="w-28 border-b border-gray-400 mb-1 mx-auto" />
              অনুমোদনকারী
            </div>
          </div>

          {/* Print footer button (screen only) */}
          <div className="print:hidden pt-2">
            <button
              onClick={() => window.print()}
              className="w-full py-2.5 bg-green-700 text-white font-semibold rounded-lg text-sm"
            >
              🖨 প্রিন্ট করুন
            </button>
          </div>
        </div>
      )}

      {!loaded && !loading && !error && (
        <div className="p-8 text-center text-gray-400 text-sm">
          উপরের বাটনে ক্লিক করুন রিপোর্ট লোড করতে
        </div>
      )}
    </MobileLayout>
  )
}
