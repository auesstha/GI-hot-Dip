import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import PrintStatement from '../../components/print/PrintStatement'
import PrintFilterModal from '../../components/print/PrintFilterModal'
import EvidenceViewer from '../../components/evidence/EvidenceViewer'
import PartyDiary from '../../components/diary/PartyDiary'
import type { PrintColumn, PrintRow, SummaryItem } from '../../components/print/PrintStatement'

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
  credit_limit: number
}

type FilterType = 'all' | 'sale' | 'payment' | 'opening_balance'

// ── Constants ─────────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  sale:                 'বিক্রয়',
  customer_collection:  'আদায়',
  cash_sale_collection: 'নগদ আদায়',
  customer_advance:     'অগ্রিম',
  sales_discount:       'বিক্রয় ছাড়',
  sales_return:         'বিক্রয় ফেরত',
  opening_balance:      'প্রারম্ভিক',
}

const TYPE_STYLE: Record<string, { bg: string; text: string; border: string; accent: string; icon: string }> = {
  sale:                 { bg: 'bg-blue-50',   text: 'text-blue-700',   border: 'border-blue-200',   accent: 'bg-blue-500',   icon: '🛒' },
  customer_collection:  { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  accent: 'bg-green-500',  icon: '💳' },
  cash_sale_collection: { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  accent: 'bg-green-500',  icon: '💵' },
  customer_advance:     { bg: 'bg-teal-50',   text: 'text-teal-700',   border: 'border-teal-200',   accent: 'bg-teal-500',   icon: '💰' },
  sales_discount:       { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', accent: 'bg-purple-500', icon: '🏷️' },
  sales_return:         { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', accent: 'bg-orange-500', icon: '↩️' },
  opening_balance:      { bg: 'bg-gray-50',   text: 'text-gray-600',   border: 'border-gray-200',   accent: 'bg-gray-400',   icon: '📂' },
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function CustomerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party,   setParty]   = useState<PartyInfo | null>(null)
  const [rows,    setRows]    = useState<LedgerRow[]>([])
  const [details, setDetails] = useState<Record<string, TxnDetail>>({})
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [filter,       setFilter]       = useState<FilterType>('all')
  const [activeTab,    setActiveTab]    = useState<'ledger' | 'diary'>('ledger')
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [printFromDate,  setPrintFromDate]  = useState<string | null>(null)
  const [printToDate,    setPrintToDate]    = useState<string | null>(null)
  const [printTypes,     setPrintTypes]     = useState<string[] | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    const [{ data: partyData, error: partyErr }, { data: ledgerData, error: ledgerErr }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, opening_due, credit_limit').eq('id', id).single(),
      supabase
        .from('v_customer_ledger')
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

    const txnIds = fetchedRows.map(r => r.id).filter((id): id is string => !!id)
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

  const totalSales      = rows.filter(r => r.entry_type === 'sale').reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalCollected  = rows.filter(r => r.entry_type === 'customer_collection' || r.entry_type === 'cash_sale_collection').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDiscounts  = rows.filter(r => r.entry_type === 'sales_discount').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalAdvance    = rows.filter(r => r.entry_type === 'customer_advance').reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const totalDebit      = rows.reduce((s, r) => s + Number(r.debit  ?? 0), 0)
  const totalCredit     = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance         = totalDebit - totalCredit
  const totalKg         = Object.values(details).reduce((s, d) => s + Number(d.qty_out_kg ?? 0), 0)
  const creditLimit     = Number(party?.credit_limit ?? 0)
  const overLimit       = creditLimit > 0 && balance > creditLimit
  const usedPct         = creditLimit > 0 ? Math.min(100, (balance / creditLimit) * 100) : 0
  const datedRows       = rows.filter(r => r.entry_type !== 'opening_balance')
  const firstDate       = datedRows[0]?.entry_date ?? null
  const lastDate        = datedRows[datedRows.length - 1]?.entry_date ?? null

  // ── Running balance + filter ────────────────────────────────────────────────

  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const filtered = rowsWithBalance.filter(r => {
    if (filter === 'all')             return true
    if (filter === 'sale')            return r.entry_type === 'sale'
    if (filter === 'payment')         return ['customer_collection', 'cash_sale_collection', 'customer_advance', 'sales_discount', 'sales_return'].includes(r.entry_type)
    if (filter === 'opening_balance') return r.entry_type === 'opening_balance'
    return true
  })

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Scrollable header ── */}
      <div>

        {/* Title + summary */}
        <div className="bg-gradient-to-br from-blue-800 via-blue-700 to-blue-600 text-white px-4 pt-5 pb-4">

          {/* Back + name */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/customers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-blue-200 uppercase tracking-widest font-semibold mb-0.5">ক্রেতা স্টেটমেন্ট</p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{party?.name ?? '…'}</h1>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {party?.phone && (
                  <a href={`tel:${party.phone}`} className="text-xs text-blue-200 active:text-white">
                    📞 {party.phone}
                  </a>
                )}
                {party?.address && <span className="text-xs text-blue-200 truncate">📍 {party.address}</span>}
              </div>
            </div>
            {!loading && (
              <button
                onClick={() => setPrintModalOpen(true)}
                className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
                title="প্রিন্ট করুন"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
                </svg>
              </button>
            )}
          </div>

          {/* Balance hero */}
          {!loading && (
            <>
              <div className={`rounded-2xl p-4 mb-3 ${balance > 0 ? 'bg-blue-500/30 border border-blue-400/30' : balance < 0 ? 'bg-green-500/30 border border-green-400/30' : 'bg-white/10'}`}>
                <p className="text-xs text-blue-200 mb-1">বর্তমান বকেয়া</p>
                <p className={`text-3xl font-black tracking-tight ${balance > 0 ? 'text-blue-100' : balance < 0 ? 'text-green-200' : 'text-white'}`}>
                  {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                </p>
                <p className={`text-xs font-semibold mt-0.5 ${balance > 0 ? 'text-blue-300' : balance < 0 ? 'text-green-300' : 'text-blue-200'}`}>
                  {balance > 0 ? 'পাওনা' : balance < 0 ? 'অগ্রিম আছে' : ''}
                </p>
              </div>

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট বিক্রয়"  value={formatBDT(totalSales)}     sub={totalKg > 0 ? `${fmtNum(totalKg)} কেজি` : undefined} color="text-blue-100" />
                <StatTile label="আদায়"         value={formatBDT(totalCollected)} color="text-green-200" />
                <StatTile label="বিক্রয় ছাড়"  value={totalDiscounts > 0 ? formatBDT(totalDiscounts) : '—'} color="text-purple-200" />
                <StatTile label="অগ্রিম"        value={totalAdvance > 0 ? formatBDT(totalAdvance) : '—'}    color="text-teal-200" />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-blue-300 px-1">
                <span>{rows.length}টি লেনদেন</span>
                {firstDate && lastDate && (
                  <span>{fmtDate(firstDate)} – {fmtDate(lastDate)}</span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Credit limit bar */}
        {!loading && creditLimit > 0 && (
          <div className={`px-4 py-2 border-b ${overLimit ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
            {overLimit && (
              <p className="text-xs font-bold text-red-700 mb-1">⚠️ ক্রেডিট লিমিট অতিক্রম!</p>
            )}
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>ক্রেডিট ব্যবহার</span>
              <span className={overLimit ? 'text-red-600 font-bold' : ''}>{formatBDT(balance)} / {formatBDT(creditLimit)}</span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-400' : 'bg-green-500'}`}
                style={{ width: `${usedPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Ledger / Diary tab switcher */}
        <div className="bg-white border-b border-gray-200 px-4 flex">
          <button
            onClick={() => setActiveTab('ledger')}
            className={`flex-1 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'ledger'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-gray-400 active:text-gray-600'
            }`}
          >
            📋 লেজার
          </button>
          <button
            onClick={() => setActiveTab('diary')}
            className={`flex-1 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'diary'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-gray-400 active:text-gray-600'
            }`}
          >
            📒 ডায়েরি
          </button>
        </div>

        {/* Filter tabs — only on ledger tab */}
        {activeTab === 'ledger' && (
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ['all',             'সব'],
            ['sale',            'বিক্রয়'],
            ['payment',         'আদায়'],
            ['opening_balance', 'প্রারম্ভিক'],
          ] as [FilterType, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                filter === k ? 'bg-blue-700 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        )}
      </div>

      {/* ── Diary tab ── */}
      {activeTab === 'diary' && id && (
        <PartyDiary
          partyId={id}
          txnRows={rows.map(r => ({
            id: r.id,
            txn_no: r.txn_no,
            entry_date: r.entry_date,
            entry_type: r.entry_type,
            debit: Number(r.debit ?? 0),
            credit: Number(r.credit ?? 0),
            description: r.description,
          }))}
        />
      )}

      {/* ── Ledger Body ── */}
      {activeTab === 'ledger' && (
      <div className="px-3 pt-3 pb-8 space-y-2">

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-blue-700 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>

        ) : (
          <>
            {filtered.map((r, idx) => {
              const det      = details[r.id]
              const qty      = det?.qty_out_kg ?? det?.qty_in_kg ?? null
              const rate     = det?.rate ?? null
              const gross    = qty != null && rate != null ? qty * rate : null
              const discount = det?.discount ?? null
              const isDebit  = Number(r.debit) > 0
              const theyOwe  = r.running_balance > 0
              const style    = TYPE_STYLE[r.entry_type] ?? TYPE_STYLE.opening_balance

              const prevRow  = idx > 0 ? filtered[idx - 1] : null
              const showMonth = !prevRow || fmtMonth(prevRow.entry_date) !== fmtMonth(r.entry_date)

              return (
                <div key={r.id}>

                  {/* Month divider */}
                  {showMonth && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {fmtMonth(r.entry_date)}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  {/* ── Transaction card ── */}
                  <div className={`rounded-2xl border overflow-hidden shadow-sm ${style.border} bg-white`}>

                    {/* Card header strip */}
                    <div className={`${style.bg} px-4 py-2.5 flex items-center justify-between gap-3`}>
                      <div className="flex items-center gap-2">
                        <span className="text-base">{style.icon}</span>
                        <div>
                          <span className={`text-xs font-bold ${style.text}`}>
                            {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                          </span>
                          {r.rate_status === 'pending' && (
                            <span className="ml-2 text-[9px] bg-amber-100 text-amber-700 font-bold px-1.5 py-0.5 rounded-full">রেট বাকি</span>
                          )}
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.entry_date)}</p>
                        </div>
                      </div>
                      <p className="text-[10px] font-mono text-gray-400">{r.txn_no}</p>
                    </div>

                    {/* Card body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Product + qty row */}
                      {(det?.product_name || (qty != null && qty > 0)) && (
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            {det?.product_name && (
                              <p className="text-sm font-bold text-gray-800">
                                {det.product_name}
                                {det.product_code && <span className="text-gray-400 font-normal text-xs"> · {det.product_code}</span>}
                              </p>
                            )}
                            {det?.bundle_count != null && det.bundle_count > 0 && (
                              <p className="text-xs text-gray-400 mt-0.5">{fmtNum(det.bundle_count)}টি বান্ডেল</p>
                            )}
                          </div>
                          {qty != null && qty > 0 && (
                            <span className="flex-shrink-0 bg-blue-50 text-blue-700 text-xs font-bold px-3 py-1 rounded-full border border-blue-100">
                              {fmtNum(qty)} কেজি
                            </span>
                          )}
                        </div>
                      )}

                      {/* Calculation breakdown */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        {gross != null && (
                          <CalcRow
                            label={`${fmtNum(qty!)} কেজি × ${formatBDT(rate!)}`}
                            value={formatBDT(gross)}
                            valueClass="text-gray-700"
                          />
                        )}
                        {discount != null && discount > 0 && (
                          <CalcRow label="ছাড়" value={`− ${formatBDT(discount)}`} valueClass="text-purple-600 font-semibold" />
                        )}
                        {(gross != null || discount != null) && (
                          <div className="border-t border-gray-200 pt-1.5 mt-1">
                            <CalcRow
                              label="নিট পরিমাণ"
                              value={formatBDT(isDebit ? r.debit : r.credit)}
                              valueClass={`font-black text-sm ${isDebit ? 'text-blue-700' : 'text-green-700'}`}
                              labelClass="font-semibold text-gray-700"
                            />
                          </div>
                        )}
                        {!(gross != null || (discount != null && discount > 0)) && (
                          <CalcRow
                            label={isDebit ? 'ডেবিট' : 'ক্রেডিট'}
                            value={formatBDT(isDebit ? r.debit : r.credit)}
                            valueClass={`font-black text-sm ${isDebit ? 'text-blue-700' : 'text-green-700'}`}
                            labelClass="font-semibold text-gray-700"
                          />
                        )}
                      </div>

                      {/* Payment + reference row */}
                      {(det?.payment_account || det?.reference || r.description) && (
                        <div className="flex flex-wrap gap-1.5">
                          {det?.payment_account && (
                            <span className="text-[10px] bg-green-50 text-green-700 font-semibold px-2.5 py-1 rounded-full border border-green-100">
                              💳 {det.payment_account}
                            </span>
                          )}
                          {det?.reference && (
                            <span className="text-[10px] bg-gray-100 text-gray-600 font-semibold px-2.5 py-1 rounded-full">
                              # {det.reference}
                            </span>
                          )}
                          {r.description && (
                            <span className="text-[10px] bg-blue-50 text-blue-700 px-2.5 py-1 rounded-full border border-blue-100 max-w-full truncate">
                              {r.description}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Evidence / documents */}
                      {r.id && (
                        <EvidenceViewer module="cashbook" recordId={r.id} className="mt-1" />
                      )}

                      {/* Running balance footer */}
                      <div className={`flex items-center justify-between pt-2 border-t ${theyOwe ? 'border-blue-100' : 'border-green-100'}`}>
                        <p className="text-[10px] text-gray-400">এই এন্ট্রির পর ব্যালেন্স</p>
                        <div className="text-right">
                          <span className={`text-sm font-black ${theyOwe ? 'text-blue-700' : 'text-green-700'}`}>
                            {formatBDT(Math.abs(r.running_balance))}
                          </span>
                          <span className={`ml-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${theyOwe ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'}`}>
                            {theyOwe ? 'পাওনা' : 'অগ্রিম'}
                          </span>
                        </div>
                      </div>

                    </div>
                  </div>
                </div>
              )
            })}

            {/* ── Closing balance card ── */}
            <div className={`rounded-2xl p-4 mt-2 border ${overLimit ? 'bg-red-50 border-red-200' : balance > 0 ? 'bg-blue-50 border-blue-200' : balance < 0 ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
              <p className="text-xs text-gray-500 font-semibold mb-3">সমাপনী হিসাব</p>
              <div className="space-y-1.5 mb-3">
                <CalcRow label="মোট বিক্রয়"   value={formatBDT(totalSales)}        valueClass="text-blue-700 font-bold" />
                <CalcRow label="মোট আদায়"     value={`− ${formatBDT(totalCollected)}`} valueClass="text-green-700 font-semibold" />
                {totalDiscounts > 0 && <CalcRow label="বিক্রয় ছাড়" value={`− ${formatBDT(totalDiscounts)}`} valueClass="text-purple-700 font-semibold" />}
                {totalAdvance   > 0 && <CalcRow label="অগ্রিম"       value={`− ${formatBDT(totalAdvance)}`}   valueClass="text-teal-700 font-semibold" />}
              </div>
              <div className={`border-t pt-3 flex items-center justify-between ${balance > 0 ? 'border-blue-200' : 'border-green-200'}`}>
                <div>
                  <p className={`text-xl font-black ${balance > 0 ? 'text-blue-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${balance > 0 ? 'text-blue-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {balance > 0 ? 'পাওনা' : balance < 0 ? 'অগ্রিম আছে' : ''}
                  </p>
                </div>
                {totalKg > 0 && (
                  <div className="text-right">
                    <p className="text-sm font-bold text-gray-700">{fmtNum(totalKg)} কেজি</p>
                    <p className="text-[10px] text-gray-400">মোট বিক্রয়</p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      )}

      {/* ── Print filter modal ── */}
      <PrintFilterModal
        open={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        allRows={rows as unknown as import('../../components/print/PrintFilterModal').PrintFilterRow[]}
        firstDate={firstDate}
        lastDate={lastDate}
        accentColor="blue"
        typeOptions={[
          { key: 'sale',                label: 'বিক্রয়' },
          { key: 'customer_collection', label: 'আদায়' },
          { key: 'cash_sale_collection',label: 'নগদ আদায়' },
          { key: 'customer_advance',    label: 'অগ্রিম' },
          { key: 'sales_discount',      label: 'বিক্রয় ছাড়' },
          { key: 'sales_return',        label: 'বিক্রয় ফেরত' },
          { key: 'opening_balance',     label: 'প্রারম্ভিক' },
        ]}
        onPrint={(from, to, types) => {
          setPrintFromDate(from)
          setPrintToDate(to)
          setPrintTypes(types)
          setTimeout(() => window.print(), 100)
        }}
      />

      {/* ── Print area (hidden on screen, shown on print) ── */}
      {!loading && party && (() => {
        // Apply print filters
        const pFrom  = printFromDate
        const pTo    = printToDate
        const pTypes = printTypes ? new Set(printTypes) : null
        const printableRows = rowsWithBalance.filter(r =>
          (!pFrom  || r.entry_date >= pFrom) &&
          (!pTo    || r.entry_date <= pTo) &&
          (!pTypes || pTypes.has(r.entry_type))
        )
        const pDebit  = printableRows.reduce((s,r) => s + Number(r.debit  ?? 0), 0)
        const pCredit = printableRows.reduce((s,r) => s + Number(r.credit ?? 0), 0)
        const pBal    = pDebit - pCredit
        const dateRange = pFrom && pTo ? `${pFrom} থেকে ${pTo}` : ''

        const printSummary: SummaryItem[] = [
          { label: 'মোট বিক্রয়',      value: formatBDT(printableRows.filter(r=>r.entry_type==='sale').reduce((s,r)=>s+Number(r.debit??0),0)) },
          { label: 'আদায়',              value: formatBDT(printableRows.filter(r=>['customer_collection','cash_sale_collection'].includes(r.entry_type)).reduce((s,r)=>s+Number(r.credit??0),0)) },
          { label: 'মোট লেনদেন',        value: `${printableRows.length}টি` },
          ...(dateRange ? [{ label: 'তারিখের সীমা', value: dateRange }] : []),
          { label: 'প্রথম লেনদেন',      value: printableRows[0]?.entry_date ? fmtDate(printableRows[0].entry_date) : '—' },
          { label: 'শেষ লেনদেন',        value: printableRows[printableRows.length-1]?.entry_date ? fmtDate(printableRows[printableRows.length-1].entry_date) : '—' },
          {
            label: 'এই পিরিয়ডের ব্যালেন্স',
            value: pBal === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(pBal))} (${pBal > 0 ? 'পাওনা' : 'অগ্রিম'})`,
            highlight: true,
          },
        ]

        const printCols: PrintColumn[] = [
          { label: 'তারিখ',           align: 'left',   width: '8%'  },
          { label: 'TXN নং',          align: 'left',   width: '9%'  },
          { label: 'ধরন',             align: 'left',   width: '7%'  },
          { label: 'পণ্য / আইটেম',   align: 'left',   width: '10%' },
          { label: 'পরিমাণ KG',      align: 'right',  width: '7%'  },
          { label: 'রেট',             align: 'right',  width: '7%'  },
          { label: 'মোট পরিমাণ',     align: 'right',  width: '8%'  },
          { label: 'ছাড়',             align: 'right',  width: '6%'  },
          { label: 'নিট পরিমাণ',     align: 'right',  width: '8%'  },
          { label: 'নগদ/ব্যাংক',     align: 'right',  width: '8%'  },
          { label: 'রেফারেন্স',      align: 'left',   width: '7%'  },
          { label: 'বিবরণ',           align: 'left',   width: '9%'  },
          { label: 'চলমান ব্যালেন্স', align: 'right',  width: '8%'  },
          { label: 'অবস্থা',          align: 'center', width: '5%'  },
        ]

        const printRows: PrintRow[] = []
        let prevMonth = ''
        printableRows.forEach((r, idx) => {
          const month = fmtMonth(r.entry_date)
          if (month !== prevMonth) {
            printRows.push({ cells: [month], divider: true })
            prevMonth = month
          }
          const det   = details[r.id]
          const qty   = det?.qty_out_kg ?? det?.qty_in_kg ?? null
          const rate  = det?.rate ?? null
          const gross = qty != null && rate != null ? qty * rate : null
          const disc  = det?.discount ?? null
          const isD   = Number(r.debit) > 0
          const owe   = r.running_balance > 0
          printRows.push({
            shade: idx % 2 === 0,
            cells: [
              fmtDate(r.entry_date),
              r.txn_no,
              ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type,
              det?.product_name ? `${det.product_name}${det.product_code ? ` (${det.product_code})` : ''}` : null,
              qty != null && qty > 0 ? fmtNum(qty) : null,
              rate != null ? formatBDT(rate) : null,
              gross != null ? formatBDT(gross) : null,
              disc != null && disc > 0 ? formatBDT(disc) : null,
              formatBDT(isD ? r.debit : r.credit),
              det?.payment_account ?? null,
              det?.reference ?? null,
              r.description ?? null,
              formatBDT(Math.abs(r.running_balance)),
              owe ? 'পাওনা' : 'অগ্রিম',
            ],
          })
        })

        const pTotalKg   = Object.values(details).filter((_,i) => printableRows[i]).reduce((s,d) => s + Number(d.qty_out_kg ?? 0), 0)
        const printFooter = [
          'সমাপনী', '', '', '',
          pTotalKg > 0 ? fmtNum(pTotalKg) : '',
          '',
          formatBDT(printableRows.filter(r=>r.entry_type==='sale').reduce((s,r)=>s+Number(r.debit??0),0)),
          '',
          formatBDT(pDebit),
          formatBDT(pCredit),
          '', '',
          formatBDT(Math.abs(pBal)),
          pBal > 0 ? 'পাওনা' : 'অগ্রিম',
        ]

        return (
          <PrintStatement
            title="কাস্টমার স্টেটমেন্ট"
            partyName={party.name}
            partyPhone={party.phone}
            partyAddress={party.address}
            summaryItems={printSummary}
            columns={printCols}
            rows={printRows}
            footerCells={printFooter}
          />
        )
      })()}
    </MobileLayout>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatTile({ label, value, sub, color = 'text-white' }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="bg-white/15 rounded-xl px-3 py-2.5">
      <p className="text-[10px] text-blue-200 mb-0.5">{label}</p>
      <p className={`text-sm font-black ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-blue-300 mt-0.5">{sub}</p>}
    </div>
  )
}

function CalcRow({ label, value, valueClass = 'text-gray-700', labelClass = 'text-gray-500' }: {
  label: string; value: string; valueClass?: string; labelClass?: string
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={`text-xs ${labelClass}`}>{label}</span>
      <span className={`text-xs text-right ${valueClass}`}>{value}</span>
    </div>
  )
}
