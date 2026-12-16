import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  rate_status: string
  debit: number
  credit: number
}

interface TxnDetail {
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  discount: number | null
  bundle_count: number | null
  payment_account: string | null
  product_name: string | null
  product_code: string | null
  reference: string | null
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
  opening_due: number
}

type FilterType = 'all' | 'purchase' | 'payment' | 'opening_balance'

// ── Constants ─────────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  purchase:          'ক্রয়',
  purchase_payment:  'পরিশোধ',
  supplier_advance:  'অগ্রিম',
  purchase_discount: 'ক্রয় ছাড়',
  opening_balance:   'প্রারম্ভিক',
}

const ROW_BG: Record<string, string> = {
  purchase:          'bg-red-50',
  purchase_payment:  'bg-green-50',
  supplier_advance:  'bg-blue-50',
  purchase_discount: 'bg-purple-50',
  opening_balance:   'bg-gray-50',
}

const ROW_TEXT: Record<string, string> = {
  purchase:          'text-red-700',
  purchase_payment:  'text-green-700',
  supplier_advance:  'text-blue-700',
  purchase_discount: 'text-purple-700',
  opening_balance:   'text-gray-500',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: '2-digit', month: 'short', year: 'numeric' })
}

function fmtNum(n: number | null | undefined) {
  if (n == null || n === 0) return '—'
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function SupplierDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party,   setParty]   = useState<PartyInfo | null>(null)
  const [rows,    setRows]    = useState<LedgerRow[]>([])
  const [details, setDetails] = useState<Record<string, TxnDetail>>({})
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [filter,  setFilter]  = useState<FilterType>('all')

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    const [{ data: partyData, error: partyErr }, { data: ledgerData, error: ledgerErr }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, opening_due').eq('id', id).single(),
      supabase
        .from('v_supplier_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true })
        .order('txn_no',     { ascending: true }),
    ])

    if (partyErr)  { setError(partyErr.message);  setLoading(false); return }
    if (ledgerErr) { setError(ledgerErr.message); setLoading(false); return }
    if (partyData) setParty(partyData as PartyInfo)

    const fetchedRows = (ledgerData ?? []) as LedgerRow[]
    setRows(fetchedRows)

    // Bulk-fetch transaction details
    const txnIds = fetchedRows.filter(r => r.entry_type !== 'opening_balance').map(r => r.id)
    if (txnIds.length > 0) {
      const { data: txnData } = await supabase
        .from('transactions')
        .select('id, qty_in_kg, qty_out_kg, rate, discount, bundle_count, reference, payment_accounts(name), products(name,code)')
        .in('id', txnIds)
      if (txnData) {
        const map: Record<string, TxnDetail> = {}
        for (const d of txnData) {
          map[d.id] = {
            qty_in_kg:       d.qty_in_kg,
            qty_out_kg:      d.qty_out_kg,
            rate:            d.rate,
            discount:        d.discount,
            bundle_count:    d.bundle_count,
            reference:       d.reference,
            payment_account: (d.payment_accounts as unknown as { name: string } | null)?.name ?? null,
            product_name:    (d.products as unknown as { name: string; code: string } | null)?.name ?? null,
            product_code:    (d.products as unknown as { name: string; code: string } | null)?.code ?? null,
          }
        }
        setDetails(map)
      }
    }
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Derived totals ──────────────────────────────────────────────────────────

  const totalPurchases  = rows.filter(r => r.entry_type === 'purchase').reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalPayments   = rows.filter(r => r.entry_type === 'purchase_payment').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDiscounts  = rows.filter(r => r.entry_type === 'purchase_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalAdvance    = rows.filter(r => r.entry_type === 'supplier_advance').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDebit      = rows.reduce((s, r) => s + Number(r.debit  ?? 0), 0)
  const totalCredit     = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance         = totalDebit - totalCredit

  const totalKgPurchased = Object.values(details)
    .reduce((s, d) => s + Number(d.qty_in_kg ?? 0), 0)

  const datedRows = rows.filter(r => r.entry_type !== 'opening_balance')
  const firstDate = datedRows.length > 0 ? datedRows[0].entry_date : null
  const lastDate  = datedRows.length > 0 ? datedRows[datedRows.length - 1].entry_date : null

  // ── Running balance + filter ────────────────────────────────────────────────

  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const filtered = rowsWithBalance.filter(r => {
    if (filter === 'all')             return true
    if (filter === 'purchase')        return r.entry_type === 'purchase'
    if (filter === 'payment')         return ['purchase_payment', 'supplier_advance', 'purchase_discount'].includes(r.entry_type)
    if (filter === 'opening_balance') return r.entry_type === 'opening_balance'
    return true
  })

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Sticky header ── */}
      <div className="sticky top-0 z-20">
        <div className="bg-gradient-to-br from-orange-700 via-orange-600 to-orange-500 text-white px-4 pt-5 pb-4">

          {/* Title row */}
          <div className="flex items-center gap-3 mb-3">
            <button
              onClick={() => navigate('/ledger/suppliers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-orange-200 uppercase tracking-wider font-semibold">সাপ্লায়ার স্টেটমেন্ট</p>
              <h1 className="text-base font-extrabold truncate leading-tight">{party?.name ?? '…'}</h1>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {party?.phone && (
                  <span className="text-xs text-orange-200">{party.phone}</span>
                )}
                {party?.address && (
                  <span className="text-xs text-orange-200 truncate">• {party.address}</span>
                )}
              </div>
            </div>
          </div>

          {/* Summary grid — matches spreadsheet header */}
          {!loading && (
            <div className="bg-white/10 rounded-2xl p-3 space-y-1.5">
              <SummaryRow label="মোট ক্রয়"          value={formatBDT(totalPurchases)} valueClass="text-red-200 font-black" />
              <SummaryRow label="মোট পরিশোধ"        value={formatBDT(totalPayments)}  valueClass="text-green-200 font-black" />
              <SummaryRow label="ক্রয় ছাড়"          value={totalDiscounts > 0 ? formatBDT(totalDiscounts) : '—'} valueClass="text-purple-200 font-semibold" />
              <SummaryRow label="সাপ্লায়ার অগ্রিম"  value={totalAdvance > 0 ? formatBDT(totalAdvance) : '—'}    valueClass="text-blue-200 font-semibold" />
              <div className="border-t border-white/20 my-1" />
              <SummaryRow
                label="বর্তমান বকেয়া"
                value={balance === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(balance))} ${balance > 0 ? '(আমরা দেব)' : '(অগ্রিম)'}`}
                valueClass={balance > 0 ? 'text-red-200 font-black text-base' : 'text-green-200 font-black text-base'}
              />
              <div className="border-t border-white/20 my-1" />
              <SummaryRow label="মোট ক্রয় (কেজি)"  value={totalKgPurchased > 0 ? `${fmtNum(totalKgPurchased)} কেজি` : '—'} valueClass="text-orange-200 font-semibold" />
              <SummaryRow label="প্রথম লেনদেন"       value={firstDate ? fmtDate(firstDate) : '—'} valueClass="text-orange-200" />
              <SummaryRow label="শেষ লেনদেন"         value={lastDate  ? fmtDate(lastDate)  : '—'} valueClass="text-orange-200" />
              <SummaryRow label="মোট লেনদেন"         value={`${rows.length}টি`}                   valueClass="text-orange-200" />
            </div>
          )}
        </div>

        {/* Filter tabs */}
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ['all',             'সব'],
            ['purchase',        'ক্রয়'],
            ['payment',         'পরিশোধ'],
            ['opening_balance', 'প্রারম্ভিক'],
          ] as [FilterType, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                filter === k
                  ? 'bg-orange-600 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-500 active:bg-gray-200'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* ── Body ── */}
      <div className="pb-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-orange-600 text-white text-xs rounded-xl">
              আবার চেষ্টা করুন
            </button>
          </div>

        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>

        ) : (
          <>
            {/* ── Scrollable statement table ── */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse" style={{ minWidth: '900px' }}>

                {/* Header */}
                <thead>
                  <tr className="bg-gray-800 text-white text-[11px]">
                    <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">তারিখ</th>
                    <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">TXN নং</th>
                    <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">ধরন</th>
                    <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">পণ্য / আইটেম</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">পরিমাণ (কেজি)</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">রেট</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">মোট পরিমাণ</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">ছাড়</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">নিট পরিমাণ</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">নগদ/ব্যাংক</th>
                    <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">রেফারেন্স</th>
                    <th className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">বিবরণ</th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">চলমান ব্যালেন্স</th>
                    <th className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">অবস্থা</th>
                  </tr>
                </thead>

                <tbody>
                  {filtered.map((r, idx) => {
                    const det      = details[r.id]
                    const qty      = det?.qty_in_kg ?? det?.qty_out_kg ?? null
                    const rate     = det?.rate ?? null
                    const gross    = (qty != null && rate != null) ? qty * rate : null
                    const discount = det?.discount ?? null
                    const net      = Number(r.debit || 0) + Number(r.credit || 0)
                    const cashOut  = det?.payment_account ? net : null
                    const weOwe    = r.running_balance > 0
                    const isEven   = idx % 2 === 0

                    // Month divider
                    const showMonthDivider = idx > 0 &&
                      new Date(filtered[idx - 1].entry_date).getMonth() !== new Date(r.entry_date).getMonth()

                    return (
                      <>
                        {showMonthDivider && (
                          <tr key={`div-${r.id}`}>
                            <td colSpan={14} className="bg-orange-50 px-3 py-1.5 text-[10px] font-bold text-orange-700 uppercase tracking-wide border-y border-orange-100">
                              {new Date(r.entry_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })}
                            </td>
                          </tr>
                        )}
                        <tr
                          key={r.id}
                          className={`border-b border-gray-100 ${isEven ? 'bg-white' : 'bg-gray-50/60'} hover:bg-orange-50/40 transition-colors`}
                        >
                          {/* Date */}
                          <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">{fmtDate(r.entry_date)}</td>

                          {/* TXN No */}
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-gray-400 text-[10px]">{r.txn_no}</td>

                          {/* Entry type */}
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${ROW_BG[r.entry_type] ?? 'bg-gray-100'} ${ROW_TEXT[r.entry_type] ?? 'text-gray-600'}`}>
                              {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                            </span>
                            {r.rate_status === 'pending' && (
                              <span className="ml-1 text-[9px] bg-amber-100 text-amber-700 font-bold px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                            )}
                          </td>

                          {/* Product */}
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {det?.product_name
                              ? <span className="font-semibold text-gray-800">{det.product_name}{det.product_code ? <span className="text-gray-400 font-normal"> · {det.product_code}</span> : null}</span>
                              : <span className="text-gray-300">—</span>
                            }
                          </td>

                          {/* Qty */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap text-gray-700">
                            {qty != null && qty > 0 ? <span className="font-semibold">{fmtNum(qty)}</span> : <span className="text-gray-300">—</span>}
                          </td>

                          {/* Rate */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap text-gray-700">
                            {rate != null ? formatBDT(rate) : <span className="text-gray-300">—</span>}
                          </td>

                          {/* Gross */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap text-gray-700">
                            {gross != null ? formatBDT(gross) : <span className="text-gray-300">—</span>}
                          </td>

                          {/* Discount */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {discount != null && discount > 0
                              ? <span className="text-purple-700 font-semibold">− {formatBDT(discount)}</span>
                              : <span className="text-gray-300">—</span>
                            }
                          </td>

                          {/* Net amount */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap font-bold">
                            {Number(r.debit) > 0
                              ? <span className="text-red-700">{formatBDT(r.debit)}</span>
                              : <span className="text-green-700">{formatBDT(r.credit)}</span>
                            }
                          </td>

                          {/* Cash/Bank out */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {cashOut != null
                              ? <span className="text-green-700 font-semibold">{formatBDT(cashOut)}</span>
                              : <span className="text-gray-300">—</span>
                            }
                            {det?.payment_account && (
                              <div className="text-[9px] text-gray-400">{det.payment_account}</div>
                            )}
                          </td>

                          {/* Reference */}
                          <td className="px-3 py-2.5 whitespace-nowrap text-gray-500">
                            {det?.reference ?? <span className="text-gray-300">—</span>}
                          </td>

                          {/* Description */}
                          <td className="px-3 py-2.5 text-gray-500 max-w-[160px]">
                            <span className="block truncate">{r.description ?? <span className="text-gray-300">—</span>}</span>
                          </td>

                          {/* Running balance */}
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <span className={`font-black text-sm ${weOwe ? 'text-red-700' : 'text-green-700'}`}>
                              {formatBDT(Math.abs(r.running_balance))}
                            </span>
                          </td>

                          {/* Status */}
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${weOwe ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                              {weOwe ? 'দেনা' : 'অগ্রিম'}
                            </span>
                          </td>
                        </tr>
                      </>
                    )
                  })}
                </tbody>

                {/* Totals footer */}
                <tfoot>
                  <tr className="bg-gray-800 text-white font-bold text-[11px]">
                    <td colSpan={4} className="px-3 py-3 text-left">সমাপনী ব্যালেন্স</td>
                    <td className="px-3 py-3 text-right">{totalKgPurchased > 0 ? fmtNum(totalKgPurchased) : '—'}</td>
                    <td className="px-3 py-3"></td>
                    <td className="px-3 py-3 text-right">{formatBDT(totalPurchases)}</td>
                    <td className="px-3 py-3 text-right text-purple-300">{totalDiscounts > 0 ? formatBDT(totalDiscounts) : '—'}</td>
                    <td className="px-3 py-3 text-right text-red-300">{formatBDT(totalDebit)}</td>
                    <td className="px-3 py-3 text-right text-green-300">{formatBDT(totalCredit)}</td>
                    <td colSpan={2} className="px-3 py-3"></td>
                    <td className={`px-3 py-3 text-right text-base ${balance > 0 ? 'text-red-300' : 'text-green-300'}`}>
                      {formatBDT(Math.abs(balance))}
                    </td>
                    <td className="px-3 py-3 text-center text-sm">
                      {balance > 0 ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম' : 'পরিশোধিত'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>
    </MobileLayout>
  )
}

// ── Sub-component ─────────────────────────────────────────────────────────────

function SummaryRow({ label, value, valueClass = 'text-white' }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-orange-200">{label}</span>
      <span className={`text-xs text-right ${valueClass}`}>{value}</span>
    </div>
  )
}
