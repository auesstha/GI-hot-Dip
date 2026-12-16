import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ────────────────────────────────────────────────────────────────────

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
  id: string
  qty_in_kg: number | null
  qty_out_kg: number | null
  rate: number | null
  amount_input: number | null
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

const ENTRY_TYPE_COLOR: Record<string, string> = {
  purchase:          'bg-red-500',
  purchase_payment:  'bg-green-500',
  supplier_advance:  'bg-blue-500',
  purchase_discount: 'bg-purple-500',
  opening_balance:   'bg-gray-400',
}

const ENTRY_TYPE_ICON: Record<string, string> = {
  purchase:          '📦',
  purchase_payment:  '💳',
  supplier_advance:  '💰',
  purchase_discount: '🏷️',
  opening_balance:   '📂',
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
}

function formatDateShort(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'short',
  })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function SupplierDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party,    setParty]    = useState<PartyInfo | null>(null)
  const [rows,     setRows]     = useState<LedgerRow[]>([])
  const [details,  setDetails]  = useState<Record<string, TxnDetail>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const [filter,   setFilter]   = useState<FilterType>('all')

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)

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
    const rows = (ledgerData ?? []) as LedgerRow[]
    setRows(rows)

    // Bulk-load details for all non-opening rows so they show inline
    const txnIds = rows.filter(r => r.entry_type !== 'opening_balance').map(r => r.id)
    if (txnIds.length > 0) {
      const { data: txnData } = await supabase
        .from('transactions')
        .select(`
          id, qty_in_kg, qty_out_kg, rate, amount_input, discount, bundle_count, reference,
          payment_accounts ( name ),
          products ( name, code )
        `)
        .in('id', txnIds)
      if (txnData) {
        const detailMap: Record<string, TxnDetail> = {}
        for (const d of txnData) {
          detailMap[d.id] = {
            id:              d.id,
            qty_in_kg:       d.qty_in_kg,
            qty_out_kg:      d.qty_out_kg,
            rate:            d.rate,
            amount_input:    d.amount_input,
            discount:        d.discount,
            bundle_count:    d.bundle_count,
            reference:       d.reference,
            payment_account: (d.payment_accounts as { name: string } | null)?.name ?? null,
            product_name:    (d.products as { name: string; code: string } | null)?.name ?? null,
            product_code:    (d.products as { name: string; code: string } | null)?.code ?? null,
          }
        }
        setDetails(detailMap)
      }
    }

    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // Lazy-load detail for a single transaction row (not opening_balance rows)
  const loadDetail = useCallback(async (txnId: string, entryType: string) => {
    if (entryType === 'opening_balance' || details[txnId]) return
    const { data } = await supabase
      .from('transactions')
      .select(`
        id, qty_in_kg, qty_out_kg, rate, amount_input, discount, bundle_count, reference,
        payment_accounts ( name ),
        products ( name, code )
      `)
      .eq('id', txnId)
      .single()
    if (data) {
      setDetails(prev => ({
        ...prev,
        [txnId]: {
          id:              data.id,
          qty_in_kg:       data.qty_in_kg,
          qty_out_kg:      data.qty_out_kg,
          rate:            data.rate,
          amount_input:    data.amount_input,
          discount:        data.discount,
          bundle_count:    data.bundle_count,
          reference:       data.reference,
          payment_account: (data.payment_accounts as { name: string } | null)?.name ?? null,
          product_name:    (data.products as { name: string; code: string } | null)?.name ?? null,
          product_code:    (data.products as { name: string; code: string } | null)?.code ?? null,
        } as TxnDetail,
      }))
    }
  }, [details])

  const handleExpand = (row: LedgerRow) => {
    if (expanded === row.id) { setExpanded(null); return }
    setExpanded(row.id)
    loadDetail(row.id, row.entry_type)
  }

  // Running balance
  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const totalDebit  = rows.reduce((s, r) => s + Number(r.debit  ?? 0), 0)
  const totalCredit = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance     = totalDebit - totalCredit
  const purchaseCount = rows.filter(r => r.entry_type === 'purchase').length

  // Filter
  const filtered = rowsWithBalance.filter(r => {
    if (filter === 'all')             return true
    if (filter === 'purchase')        return r.entry_type === 'purchase'
    if (filter === 'payment')         return ['purchase_payment','supplier_advance','purchase_discount'].includes(r.entry_type)
    if (filter === 'opening_balance') return r.entry_type === 'opening_balance'
    return true
  })

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Sticky Header ── */}
      <div className="sticky top-0 z-20">

        {/* Top bar */}
        <div className="bg-gradient-to-br from-orange-700 via-orange-600 to-orange-500 text-white px-4 pt-5 pb-3">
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
              <h1 className="text-base font-extrabold truncate leading-tight">{party?.name ?? '…'}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                {party?.phone && (
                  <span className="text-xs text-orange-200 flex items-center gap-1">
                    <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                      <path d="M2 3a1 1 0 011-1h2.153a1 1 0 01.986.836l.74 4.435a1 1 0 01-.54 1.06l-1.548.773a11.037 11.037 0 006.105 6.105l.774-1.548a1 1 0 011.059-.54l4.435.74a1 1 0 01.836.986V17a1 1 0 01-1 1h-2C7.82 18 2 12.18 2 5V3z" />
                    </svg>
                    {party.phone}
                  </span>
                )}
                {party?.address && (
                  <span className="text-xs text-orange-200 truncate">• {party.address}</span>
                )}
              </div>
            </div>
            <div className="bg-white/20 rounded-xl px-3 py-1.5 text-center flex-shrink-0">
              <p className="text-[10px] text-orange-200">ক্রয়</p>
              <p className="text-sm font-bold">{purchaseCount}</p>
            </div>
          </div>

          {/* Summary strip */}
          {!loading && (
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                <p className="text-[10px] text-orange-200 mb-0.5">মোট ক্রয়</p>
                <p className="text-sm font-black">{formatBDT(totalDebit)}</p>
              </div>
              <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                <p className="text-[10px] text-orange-200 mb-0.5">পরিশোধ</p>
                <p className="text-sm font-black">{formatBDT(totalCredit)}</p>
              </div>
              <div className={`rounded-2xl px-3 py-2.5 text-center ${balance > 0 ? 'bg-red-500/40' : balance < 0 ? 'bg-green-500/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-orange-200 mb-0.5">
                  {balance > 0 ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম' : 'পরিশোধিত'}
                </p>
                <p className={`text-sm font-black ${balance === 0 ? 'text-white' : ''}`}>
                  {balance === 0 ? '—' : formatBDT(Math.abs(balance))}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Filter tabs */}
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ['all',             'সব লেনদেন'],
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
      <div className="px-4 py-3 space-y-2 pb-6">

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
            {/* Row count label */}
            <p className="text-xs text-gray-400 px-1 pb-1">
              {filtered.length}টি লেনদেন
            </p>

            {filtered.map((r, idx) => {
              const isExpanded   = expanded === r.id
              const isDebit      = Number(r.debit)  > 0
              const weOwe        = r.running_balance > 0
              const det          = details[r.id]
              const qty          = det?.qty_in_kg ?? det?.qty_out_kg ?? null
              const accentColor  = ENTRY_TYPE_COLOR[r.entry_type] ?? 'bg-gray-400'

              return (
                <div key={r.id}>

                  {/* Month separator */}
                  {(idx === 0 || formatDate(filtered[idx - 1].entry_date).split(' ').slice(1).join(' ') !==
                    formatDate(r.entry_date).split(' ').slice(1).join(' ')) && (
                    <div className="flex items-center gap-2 my-3 first:mt-0">
                      <div className="flex-1 h-px bg-gray-100" />
                      <span className="text-[10px] text-gray-400 font-medium px-2">
                        {new Date(r.entry_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })}
                      </span>
                      <div className="flex-1 h-px bg-gray-100" />
                    </div>
                  )}

                  {/* Card */}
                  <button
                    onClick={() => handleExpand(r)}
                    className={`w-full text-left bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${
                      isExpanded ? 'border-orange-200 shadow-md' : 'border-gray-100 active:bg-gray-50'
                    }`}
                  >
                    {/* Top row */}
                    <div className="flex items-stretch">
                      {/* Left accent */}
                      <div className={`w-1 flex-shrink-0 ${accentColor}`} />

                      <div className="flex-1 px-4 py-3">
                        <div className="flex items-start gap-3">
                          {/* Icon */}
                          <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-lg ${accentColor} bg-opacity-10`}
                            style={{ background: `color-mix(in srgb, currentColor 10%, white)` }}>
                            <span className="text-base">{ENTRY_TYPE_ICON[r.entry_type] ?? '📄'}</span>
                          </div>

                          {/* Middle: type + date + description + inline details */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-gray-800">
                                {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                              </span>
                              {r.rate_status === 'pending' && (
                                <span className="text-[9px] bg-amber-100 text-amber-700 font-bold px-1.5 py-0.5 rounded-full">
                                  রেট বাকি
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-400 mt-0.5">{formatDate(r.entry_date)}</p>
                            {/* Inline detail chips */}
                            {det && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {det.product_name && (
                                  <span className="text-[10px] bg-orange-50 text-orange-700 font-semibold px-2 py-0.5 rounded-full border border-orange-100">
                                    {det.product_name}{det.product_code ? ` · ${det.product_code}` : ''}
                                  </span>
                                )}
                                {qty != null && qty > 0 && (
                                  <span className="text-[10px] bg-blue-50 text-blue-700 font-semibold px-2 py-0.5 rounded-full border border-blue-100">
                                    {qty.toLocaleString('bn-BD')} কেজি
                                  </span>
                                )}
                                {det.rate != null && (
                                  <span className="text-[10px] bg-gray-50 text-gray-600 font-semibold px-2 py-0.5 rounded-full border border-gray-100">
                                    {formatBDT(det.rate)}/কেজি
                                  </span>
                                )}
                                {det.payment_account && (
                                  <span className="text-[10px] bg-green-50 text-green-700 font-semibold px-2 py-0.5 rounded-full border border-green-100">
                                    {det.payment_account}
                                  </span>
                                )}
                                {det.bundle_count != null && det.bundle_count > 0 && (
                                  <span className="text-[10px] bg-purple-50 text-purple-700 font-semibold px-2 py-0.5 rounded-full border border-purple-100">
                                    {det.bundle_count}টি বান্ডেল
                                  </span>
                                )}
                              </div>
                            )}
                            {r.description && (
                              <p className="text-xs text-gray-500 mt-0.5 truncate">{r.description}</p>
                            )}
                            <p className="text-[10px] text-gray-300 mt-0.5 font-mono">{r.txn_no}</p>
                          </div>

                          {/* Right: amount + balance */}
                          <div className="text-right flex-shrink-0">
                            {isDebit ? (
                              <p className="text-sm font-black text-red-600">{formatBDT(r.debit)}</p>
                            ) : (
                              <p className="text-sm font-black text-green-600">{formatBDT(r.credit)}</p>
                            )}
                            <p className="text-[9px] text-gray-400 mt-0.5">
                              {isDebit ? 'ডেবিট' : 'ক্রেডিট'}
                            </p>
                            <div className={`mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold inline-block ${
                              weOwe ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'
                            }`}>
                              {formatBDT(Math.abs(r.running_balance))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Expand chevron */}
                      {r.entry_type !== 'opening_balance' && (
                        <div className="flex items-center pr-3 pl-1">
                          <svg
                            className={`w-4 h-4 text-gray-300 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                            fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      )}
                    </div>

                    {/* Expanded detail panel */}
                    {isExpanded && (
                      <div className="border-t border-orange-100 bg-orange-50/50 px-4 py-3">
                        {!det ? (
                          <div className="flex items-center gap-2 justify-center py-2">
                            <div className="w-4 h-4 border-2 border-orange-400 border-t-transparent rounded-full animate-spin" />
                            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {/* Product */}
                            {det.product_name && (
                              <DetailRow label="পণ্য" value={`${det.product_name}${det.product_code ? ` (${det.product_code})` : ''}`} />
                            )}
                            {/* Qty */}
                            {qty != null && qty > 0 && (
                              <DetailRow label="পরিমাণ" value={`${qty.toLocaleString('bn-BD')} কেজি`} />
                            )}
                            {/* Rate */}
                            {det.rate != null && (
                              <DetailRow label="রেট" value={`${formatBDT(det.rate)} / কেজি`} />
                            )}
                            {/* Gross */}
                            {qty != null && det.rate != null && (
                              <DetailRow
                                label="মোট (qty × rate)"
                                value={formatBDT(qty * det.rate)}
                                subtle
                              />
                            )}
                            {/* Discount */}
                            {det.discount != null && det.discount > 0 && (
                              <DetailRow label="ছাড়" value={`− ${formatBDT(det.discount)}`} accent="text-purple-600" />
                            )}
                            {/* Amount */}
                            <div className="border-t border-orange-200 pt-2 mt-1">
                              <DetailRow
                                label="নিট পরিমাণ"
                                value={formatBDT(isDebit ? r.debit : r.credit)}
                                bold
                                accent={isDebit ? 'text-red-700' : 'text-green-700'}
                              />
                            </div>
                            {/* Bundle */}
                            {det.bundle_count != null && det.bundle_count > 0 && (
                              <DetailRow label="বান্ডেল" value={`${det.bundle_count}টি`} />
                            )}
                            {/* Payment account */}
                            {det.payment_account && (
                              <DetailRow label="পরিশোধ মাধ্যম" value={det.payment_account} />
                            )}
                            {/* Reference */}
                            {det.reference && (
                              <DetailRow label="রেফারেন্স" value={det.reference} />
                            )}
                            {/* Running balance */}
                            <div className={`rounded-xl px-3 py-2 mt-2 flex justify-between items-center ${
                              weOwe ? 'bg-red-100' : 'bg-green-100'
                            }`}>
                              <span className="text-xs text-gray-600">এই এন্ট্রির পর ব্যালেন্স</span>
                              <div className="text-right">
                                <p className={`text-sm font-black ${weOwe ? 'text-red-700' : 'text-green-700'}`}>
                                  {formatBDT(Math.abs(r.running_balance))}
                                </p>
                                <p className={`text-[10px] ${weOwe ? 'text-red-500' : 'text-green-500'}`}>
                                  {weOwe ? 'আমরা দেব' : 'অগ্রিম'}
                                </p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                </div>
              )
            })}

            {/* ── Closing balance ── */}
            <div className={`rounded-2xl p-4 mt-4 ${
              balance > 0 ? 'bg-red-50 border border-red-100' :
              balance < 0 ? 'bg-green-50 border border-green-100' :
              'bg-gray-50 border border-gray-200'
            }`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 font-medium">সমাপনী ব্যালেন্স</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">{filtered.length}টি লেনদেন</p>
                </div>
                <div className="text-right">
                  <p className={`text-xl font-black ${
                    balance > 0 ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'
                  }`}>
                    {balance === 0 ? '—' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${
                    balance > 0 ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'
                  }`}>
                    {balance > 0 ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম আছে' : 'পরিশোধিত'}
                  </p>
                </div>
              </div>

              {/* Mini breakdown */}
              <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-gray-200">
                <div className="bg-white rounded-xl px-3 py-2">
                  <p className="text-[10px] text-gray-400">মোট ক্রয়</p>
                  <p className="text-sm font-bold text-red-600">{formatBDT(totalDebit)}</p>
                </div>
                <div className="bg-white rounded-xl px-3 py-2">
                  <p className="text-[10px] text-gray-400">মোট পরিশোধ</p>
                  <p className="text-sm font-bold text-green-600">{formatBDT(totalCredit)}</p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </MobileLayout>
  )
}

// ── Sub-component ─────────────────────────────────────────────────────────────

function DetailRow({
  label, value, bold = false, subtle = false, accent = 'text-gray-800',
}: {
  label: string
  value: string
  bold?: boolean
  subtle?: boolean
  accent?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className={`text-xs ${subtle ? 'text-gray-400' : 'text-gray-500'}`}>{label}</span>
      <span className={`text-xs text-right ${bold ? `font-black ${accent}` : subtle ? `text-gray-500` : accent}`}>
        {value}
      </span>
    </div>
  )
}
