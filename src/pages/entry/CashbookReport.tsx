// src/pages/entry/CashbookReport.tsx
import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'

// ── Entry type label map ─────────────────────────────────────────────────────
const ENTRY_TYPE_LABELS: Record<string, string> = {
  sale:                     'বিক্রয়',
  purchase:                 'ক্রয়',
  customer_collection:      'ক্রেতা আদায়',
  customer_advance:         'ক্রেতা অগ্রিম',
  purchase_payment:         'সরবরাহকারী পরিশোধ',
  supplier_advance:         'সরবরাহকারী অগ্রিম',
  wage_payment:             'মজুরি প্রদান',
  worker_advance:           'শ্রমিক অগ্রিম',
  worker_bonus:             'শ্রমিক বোনাস',
  worker_donation:          'শ্রমিক অনুদান',
  expense:                  'ব্যয়',
  maintenance_expense:      'রক্ষণাবেক্ষণ ব্যয়',
  other_expense:            'অন্যান্য ব্যয়',
  other_payment:            'অন্যান্য পরিশোধ',
  other_receipt:            'অন্যান্য রসিদ',
  other_income:             'অন্যান্য আয়',
  opening_balance:          'প্রারম্ভিক ব্যালেন্স',
  loan_received:            'ঋণ গ্রহণ',
  loan_installment:         'ঋণ কিস্তি',
  purchase_discount:        'ক্রয় ছাড়',
  sales_discount:           'বিক্রয় ছাড়',
  sales_return:             'বিক্রয় ফেরত',
  material_issue:           'কাঁচামাল ইস্যু',
  job_work_payment:         'জব ওয়ার্ক পরিশোধ',
  job_work_issue:           'জব ওয়ার্ক ইস্যু',
  job_work_return:          'জব ওয়ার্ক ফেরত',
  outside_labour_payment:   'বাইরের শ্রম পরিশোধ',
  outside_labour_advance:   'বাইরের শ্রম অগ্রিম',
  worker_advance_adjustment:'শ্রমিক অগ্রিম সমন্বয়',
}

// Receipt entry types (increase balance)
const RECEIPT_TYPES = new Set([
  'sale', 'customer_collection', 'customer_advance', 'other_receipt',
  'other_income', 'opening_balance', 'loan_received',
])

// Payment entry types (decrease balance)
const PAYMENT_TYPES = new Set([
  'purchase', 'purchase_payment', 'supplier_advance', 'wage_payment',
  'worker_advance', 'worker_bonus', 'worker_donation', 'outside_labour_advance',
  'outside_labour_payment', 'expense', 'maintenance_expense', 'other_expense',
  'loan_installment', 'other_payment', 'job_work_payment', 'sales_return',
])

// ── Raw transaction shape from Supabase ──────────────────────────────────────
interface RawTxn {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  amount_input: number | null
  discount: number | null
  rate_status: string
  description: string | null
  reference: string | null
  payment_account_id: string | null
  parties: { name: string; type: string } | null
  products: { name: string } | null
  materials: { name: string } | null
  expense_items: { name: string } | null
  payment_accounts: { name: string; type: string } | null
  cost_centers: { name: string } | null
}

// ── Processed row for display ─────────────────────────────────────────────────
interface ReportRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  party_name: string
  description: string
  cost_center: string
  account_name: string
  cash_in: number
  cash_out: number
  balance: number
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function computeAmount(txn: RawTxn): number {
  if (txn.amount_input !== null && txn.amount_input !== undefined) {
    return Math.max(0, txn.amount_input - (txn.discount ?? 0))
  }
  const qty = Math.max(txn.qty_in_kg ?? 0, txn.qty_out_kg ?? 0)
  const rate = txn.rate ?? 0
  return Math.max(0, qty * rate - (txn.discount ?? 0))
}

function formatDateBD(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('bn-BD', { day: '2-digit', month: '2-digit', year: 'numeric' })
  } catch {
    return iso
  }
}

function formatDateISO(iso: string): string {
  try {
    const d = new Date(iso)
    return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`
  } catch {
    return iso
  }
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function CashbookReport() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const fromParam = searchParams.get('from') ?? ''
  const toParam   = searchParams.get('to')   ?? ''
  const acctParam = searchParams.get('acct') ?? 'all'   // 'all' | 'cash' | 'bank'

  const [rows, setRows]               = useState<ReportRow[]>([])
  const [openingBalance, setOpening]  = useState(0)
  const [loading, setLoading]         = useState(true)
  const [error, setError]             = useState<string | null>(null)
  const [generatedAt]                 = useState(() => new Date().toLocaleString('bn-BD'))

  // ── Fetch opening balance (all txns before `from`) ───────────────────────
  const fetchOpeningBalance = useCallback(async (): Promise<number> => {
    if (!fromParam) return 0

    let query = supabase
      .from('transactions')
      .select('entry_type, qty_in_kg, qty_out_kg, rate, amount_input, discount, payment_account_id, payment_accounts!inner(type)')
      .eq('is_deleted', false)
      .lt('entry_date', fromParam)
      .not('payment_account_id', 'is', null)

    if (acctParam === 'cash') {
      // Filter to cash-type accounts via the join
      query = supabase
        .from('transactions')
        .select('entry_type, qty_in_kg, qty_out_kg, rate, amount_input, discount, payment_account_id, payment_accounts!inner(type)')
        .eq('is_deleted', false)
        .lt('entry_date', fromParam)
        .not('payment_account_id', 'is', null)
        .eq('payment_accounts.type', 'cash')
    } else if (acctParam === 'bank') {
      query = supabase
        .from('transactions')
        .select('entry_type, qty_in_kg, qty_out_kg, rate, amount_input, discount, payment_account_id, payment_accounts!inner(type)')
        .eq('is_deleted', false)
        .lt('entry_date', fromParam)
        .not('payment_account_id', 'is', null)
        .eq('payment_accounts.type', 'bank')
    }

    const { data, error: err } = await query
    if (err || !data) return 0

    let bal = 0
    for (const t of data as unknown as RawTxn[]) {
      const amt = computeAmount(t)
      if (RECEIPT_TYPES.has(t.entry_type)) bal += amt
      else if (PAYMENT_TYPES.has(t.entry_type)) bal -= amt
    }
    return bal
  }, [fromParam, acctParam])

  // ── Fetch main transactions ───────────────────────────────────────────────
  const fetchTransactions = useCallback(async (): Promise<RawTxn[]> => {
    const selectStr = [
      'id', 'txn_no', 'entry_date', 'entry_type',
      'qty_in_kg', 'qty_out_kg', 'rate', 'amount_input', 'discount',
      'rate_status', 'description', 'reference', 'payment_account_id',
      'parties(name,type)',
      'products(name)',
      'materials(name)',
      'expense_items(name)',
      'payment_accounts(name,type)',
      'cost_centers(name)',
    ].join(',')

    let query = supabase
      .from('transactions')
      .select(selectStr)
      .eq('is_deleted', false)
      .order('entry_date', { ascending: true })
      .order('created_at', { ascending: true })

    if (fromParam) query = query.gte('entry_date', fromParam)
    if (toParam)   query = query.lte('entry_date', toParam)

    const { data, error: err } = await query
    if (err) throw new Error(err.message)
    return (data ?? []) as unknown as RawTxn[]
  }, [fromParam, toParam])

  // ── Load everything ───────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    async function load() {
      try {
        const [openBal, rawTxns] = await Promise.all([
          fetchOpeningBalance(),
          fetchTransactions(),
        ])
        if (cancelled) return

        // Filter by account type if requested
        let filtered = rawTxns
        if (acctParam === 'cash') {
          filtered = rawTxns.filter(t => t.payment_accounts?.type === 'cash')
        } else if (acctParam === 'bank') {
          filtered = rawTxns.filter(t => t.payment_accounts?.type === 'bank')
        }

        // Build report rows with running balance
        let runningBal = openBal
        const processed: ReportRow[] = filtered.map(t => {
          const amt = computeAmount(t)
          let cash_in = 0
          let cash_out = 0

          if (t.payment_account_id !== null) {
            if (RECEIPT_TYPES.has(t.entry_type))  cash_in  = amt
            else if (PAYMENT_TYPES.has(t.entry_type)) cash_out = amt
          }

          runningBal = runningBal + cash_in - cash_out

          const partyName = t.parties?.name ?? ''
          const desc = [
            t.products?.name ?? t.materials?.name ?? t.expense_items?.name ?? '',
            t.description ?? '',
            t.reference ? `রেফ: ${t.reference}` : '',
          ].filter(Boolean).join(' · ')

          return {
            id: t.id,
            txn_no: t.txn_no,
            entry_date: t.entry_date,
            entry_type: t.entry_type,
            party_name: partyName,
            description: desc,
            cost_center: t.cost_centers?.name ?? '',
            account_name: t.payment_accounts?.name ?? (t.payment_account_id ? '?' : 'ক্রেডিট'),
            cash_in,
            cash_out,
            balance: runningBal,
          }
        })

        setOpening(openBal)
        setRows(processed)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'অজানা ত্রুটি')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => { cancelled = true }
  }, [fetchOpeningBalance, fetchTransactions, acctParam])

  // ── Computed totals ───────────────────────────────────────────────────────
  const totalIn  = rows.reduce((s, r) => s + r.cash_in, 0)
  const totalOut = rows.reduce((s, r) => s + r.cash_out, 0)
  const closingBal = openingBalance + totalIn - totalOut

  // ── Account filter label ──────────────────────────────────────────────────
  const acctLabel =
    acctParam === 'cash' ? 'নগদ হিসাব' :
    acctParam === 'bank' ? 'ব্যাংক হিসাব' :
    'সমস্ত হিসাব'

  const periodLabel =
    fromParam && toParam ? `${formatDateISO(fromParam)} — ${formatDateISO(toParam)}` :
    fromParam            ? `${formatDateISO(fromParam)} থেকে` :
    toParam              ? `${formatDateISO(toParam)} পর্যন্ত` :
    'সমস্ত তারিখ'

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      {/* Print CSS */}
      <style>{`
        @media print {
          .no-print { display: none !important; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; }
          table { border-collapse: collapse; width: 100%; }
          body { margin: 0; }
          @page { margin: 15mm; size: A4 landscape; }
        }
      `}</style>

      {/* Controls bar — hidden on print */}
      <div className="no-print sticky top-0 z-10 bg-white border-b border-gray-200 px-4 py-2 flex items-center gap-3 flex-wrap shadow-sm">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900 px-3 py-1.5 rounded border border-gray-300 bg-white"
        >
          ← ফিরে যান
        </button>

        <div className="flex-1 min-w-0">
          <p className="text-xs text-gray-500 truncate">
            {periodLabel} · {acctLabel}
          </p>
        </div>

        {loading ? (
          <span className="text-sm text-blue-600 font-medium flex items-center gap-1.5">
            <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
            লোড হচ্ছে…
          </span>
        ) : null}

        <button
          onClick={() => window.print()}
          disabled={loading}
          className="px-4 py-1.5 bg-blue-700 text-white text-sm rounded font-medium disabled:opacity-40 hover:bg-blue-800"
        >
          🖨 প্রিন্ট করুন
        </button>
      </div>

      {/* Report body */}
      <div className="p-6 bg-white min-h-screen font-sans text-gray-900 print:p-0">
        {/* Company header */}
        <div className="text-center mb-4">
          <h1 className="text-xl font-bold tracking-wide">AMA METAL GI WIRE FACTORY</h1>
          <h2 className="text-base font-semibold mt-1">নগদ বই / ক্যাশবুক</h2>
          <p className="text-sm text-gray-600 mt-0.5">{periodLabel} · {acctLabel}</p>
          <p className="text-xs text-gray-400 mt-0.5">তৈরির তারিখ: {generatedAt}</p>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded p-3 mb-4 text-sm no-print">
            ত্রুটি: {error}
          </div>
        )}

        {/* Main table */}
        <table className="w-full border-collapse text-xs print:text-[10px]" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr className="bg-gray-100 border-b-2 border-gray-400">
              <th className="border border-gray-300 px-2 py-1.5 text-center whitespace-nowrap">ক্রমিক</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center whitespace-nowrap">তারিখ</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center whitespace-nowrap">ভাউচার নং</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center">লেনদেনের ধরন</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center">পক্ষ</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center">বিবরণ</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center whitespace-nowrap">বিভাগ</th>
              <th className="border border-gray-300 px-2 py-1.5 text-center whitespace-nowrap">হিসাব</th>
              <th className="border border-gray-300 px-2 py-1.5 text-right whitespace-nowrap">জমা ৳</th>
              <th className="border border-gray-300 px-2 py-1.5 text-right whitespace-nowrap">উত্তোলন ৳</th>
              <th className="border border-gray-300 px-2 py-1.5 text-right whitespace-nowrap">ব্যালেন্স ৳</th>
            </tr>
          </thead>
          <tbody>
            {/* Opening balance row */}
            <tr className="bg-blue-50 font-semibold">
              <td className="border border-gray-300 px-2 py-1.5 text-center">—</td>
              <td className="border border-gray-300 px-2 py-1.5 text-center whitespace-nowrap">
                {fromParam ? formatDateISO(fromParam) : '—'}
              </td>
              <td className="border border-gray-300 px-2 py-1.5 text-center">—</td>
              <td className="border border-gray-300 px-2 py-1.5" colSpan={5}>
                প্রারম্ভিক ব্যালেন্স
              </td>
              <td className="border border-gray-300 px-2 py-1.5 text-right">—</td>
              <td className="border border-gray-300 px-2 py-1.5 text-right">—</td>
              <td
                className="border border-gray-300 px-2 py-1.5 text-right font-bold"
                style={{ color: openingBalance < 0 ? 'red' : undefined }}
              >
                {formatBDT(openingBalance)}
              </td>
            </tr>

            {/* Transaction rows */}
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={11} className="border border-gray-300 px-4 py-6 text-center text-gray-400">
                  কোনো লেনদেন পাওয়া যায়নি
                </td>
              </tr>
            )}

            {rows.map((row, idx) => (
              <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                <td className="border border-gray-300 px-2 py-1 text-center">{idx + 1}</td>
                <td className="border border-gray-300 px-2 py-1 text-center whitespace-nowrap">
                  {formatDateBD(row.entry_date)}
                </td>
                <td className="border border-gray-300 px-2 py-1 text-center font-mono whitespace-nowrap">
                  {row.txn_no}
                </td>
                <td className="border border-gray-300 px-2 py-1">
                  {ENTRY_TYPE_LABELS[row.entry_type] ?? row.entry_type}
                </td>
                <td className="border border-gray-300 px-2 py-1">{row.party_name}</td>
                <td className="border border-gray-300 px-2 py-1 text-gray-600">{row.description}</td>
                <td className="border border-gray-300 px-2 py-1 text-gray-500 whitespace-nowrap">{row.cost_center}</td>
                <td className="border border-gray-300 px-2 py-1 whitespace-nowrap">{row.account_name}</td>
                <td className="border border-gray-300 px-2 py-1 text-right font-medium text-green-700">
                  {row.cash_in > 0 ? formatBDT(row.cash_in) : ''}
                </td>
                <td className="border border-gray-300 px-2 py-1 text-right font-medium text-red-700">
                  {row.cash_out > 0 ? formatBDT(row.cash_out) : ''}
                </td>
                <td
                  className="border border-gray-300 px-2 py-1 text-right font-semibold"
                  style={{ color: row.balance < 0 ? 'red' : undefined }}
                >
                  {formatBDT(row.balance)}
                </td>
              </tr>
            ))}

            {/* Footer totals row */}
            <tr className="bg-gray-200 font-bold border-t-2 border-gray-500">
              <td className="border border-gray-300 px-2 py-2 text-center" colSpan={8}>
                মোট
              </td>
              <td className="border border-gray-300 px-2 py-2 text-right text-green-700">
                {formatBDT(totalIn)}
              </td>
              <td className="border border-gray-300 px-2 py-2 text-right text-red-700">
                {formatBDT(totalOut)}
              </td>
              <td
                className="border border-gray-300 px-2 py-2 text-right"
                style={{ color: closingBal < 0 ? 'red' : undefined }}
              >
                {formatBDT(closingBal)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Summary line */}
        <div className="mt-3 text-sm font-semibold flex flex-wrap gap-4 justify-center">
          <span className="text-green-700">মোট জমা: {formatBDT(totalIn)}</span>
          <span className="text-gray-400">|</span>
          <span className="text-red-700">মোট উত্তোলন: {formatBDT(totalOut)}</span>
          <span className="text-gray-400">|</span>
          <span style={{ color: closingBal < 0 ? 'red' : 'inherit' }}>
            সমাপনী ব্যালেন্স: {formatBDT(closingBal)}
          </span>
        </div>

        {/* Signature section */}
        <div className="mt-10 flex justify-around text-sm border-t border-gray-300 pt-4">
          <div className="text-center">
            <div className="w-32 border-b border-gray-400 mb-1 mx-auto" />
            প্রস্তুতকারী
          </div>
          <div className="text-center">
            <div className="w-32 border-b border-gray-400 mb-1 mx-auto" />
            পরীক্ষক
          </div>
          <div className="text-center">
            <div className="w-32 border-b border-gray-400 mb-1 mx-auto" />
            অনুমোদনকারী
          </div>
        </div>
      </div>
    </>
  )
}
