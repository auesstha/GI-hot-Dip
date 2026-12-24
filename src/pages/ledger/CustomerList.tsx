import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface CustomerSummary {
  party_id: string
  party_name: string
  phone: string | null
  status: string
  credit_limit: number
  balance: number
  // derived / unavailable in current view — kept for compat
  total_debit: number
  total_credit: number
  last_txn_date: string | null
  active_orders: number
}

type SortKey = 'balance' | 'name' | 'recent' | 'orders'
type BalanceFilter = 'all' | 'owing' | 'advance' | 'settled' | 'over_limit' | 'active_orders'

function relativeDate(iso: string | null): string {
  if (!iso) return '—'
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
  if (days === 0) return 'আজ'
  if (days === 1) return 'গতকাল'
  if (days < 7)  return `${days} দিন আগে`
  if (days < 30) return `${Math.floor(days / 7)} সপ্তাহ আগে`
  if (days < 365) return `${Math.floor(days / 30)} মাস আগে`
  return `${Math.floor(days / 365)} বছর আগে`
}

export default function CustomerList() {
  const navigate = useNavigate()

  const [rows,    setRows]    = useState<CustomerSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [search,  setSearch]  = useState('')
  const [sort,    setSort]    = useState<SortKey>('balance')
  const [filter,  setFilter]  = useState<BalanceFilter>('all')

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: fetchErr } = await supabase
      .from('v_customer_summary')
      .select('party_id,party_name,phone,status,credit_limit,balance')
      .eq('status', 'active')
    if (fetchErr) { setError(fetchErr.message); setLoading(false); return }
    // Normalize to CustomerSummary — columns not in view default to 0/null
    setRows((data ?? []).map((r: Record<string, unknown>) => ({
      party_id:     r.party_id as string,
      party_name:   r.party_name as string,
      phone:        r.phone as string | null,
      status:       r.status as string,
      credit_limit: Number(r.credit_limit ?? 0),
      balance:      Number(r.balance ?? 0),
      total_debit:  0,
      total_credit: 0,
      last_txn_date: null,
      active_orders: 0,
    })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Filter + sort ──────────────────────────────────────────────────────────
  const processed = rows
    .filter(r => {
      if (search) {
        const q = search.toLowerCase()
        if (!r.party_name.toLowerCase().includes(q) && !(r.phone ?? '').includes(q)) return false
      }
      if (filter === 'owing')         return r.balance > 0
      if (filter === 'advance')       return r.balance < 0
      if (filter === 'settled')       return r.balance === 0
      if (filter === 'over_limit')    return r.credit_limit > 0 && r.balance > r.credit_limit
      if (filter === 'active_orders') return r.active_orders > 0
      return true
    })
    .sort((a, b) => {
      if (sort === 'balance') return Math.abs(b.balance) - Math.abs(a.balance)
      if (sort === 'recent')  return (b.last_txn_date ?? '').localeCompare(a.last_txn_date ?? '')
      if (sort === 'orders')  return b.active_orders - a.active_orders
      return a.party_name.localeCompare(b.party_name)
    })

  // ── Totals ─────────────────────────────────────────────────────────────────
  const totalReceivable = processed.reduce((s, r) => s + Math.max(0,  r.balance), 0)
  const totalAdvance    = processed.reduce((s, r) => s + Math.max(0, -r.balance), 0)
  const overLimitCount  = processed.filter(r => r.credit_limit > 0 && r.balance > r.credit_limit).length
  const activeOrdersCount = processed.filter(r => r.active_orders > 0).length

  // ── Filter chip definitions ────────────────────────────────────────────────
  const filterChips: { key: BalanceFilter; label: string; count?: number; alert?: boolean }[] = [
    { key: 'all',           label: 'সব' },
    { key: 'owing',         label: 'পাওনা',       count: processed.filter(r => r.balance > 0).length },
    { key: 'active_orders', label: 'অর্ডার আছে', count: activeOrdersCount },
    { key: 'over_limit',    label: 'লিমিট অতিক্রম', count: overLimitCount, alert: true },
    { key: 'advance',       label: 'অগ্রিম',       count: processed.filter(r => r.balance < 0).length },
    { key: 'settled',       label: 'পরিশোধিত' },
  ]

  return (
    <MobileLayout>
      {/* ── Header ── */}
      <div className="bg-gradient-to-r from-cyan-700 to-cyan-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">ক্রেতা</h1>
          {!loading && (
            <span className="bg-white/20 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>
          )}
          <button onClick={() => navigate('/ledger/suppliers')}
            className="text-xs bg-white/15 px-3 py-1.5 rounded-full active:bg-white/30">
            সরবরাহকারী →
          </button>
        </div>

        {/* Summary strip */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-cyan-100 mb-0.5">মোট পাওনা</p>
              <p className="font-bold text-sm">{formatBDT(totalReceivable)}</p>
              <p className="text-cyan-200 text-[10px]">{processed.filter(r=>r.balance>0).length} ক্রেতা</p>
            </div>
            <div className={`rounded-xl px-3 py-2 text-xs ${overLimitCount > 0 ? 'bg-red-500/70' : 'bg-white/15'}`}>
              <p className={`mb-0.5 ${overLimitCount > 0 ? 'text-red-100' : 'text-cyan-100'}`}>লিমিট অতিক্রম</p>
              <p className="font-bold text-sm">{overLimitCount}জন</p>
            </div>
            <div className={`rounded-xl px-3 py-2 text-xs ${activeOrdersCount > 0 ? 'bg-indigo-500/50' : 'bg-white/15'}`}>
              <p className={`mb-0.5 ${activeOrdersCount > 0 ? 'text-indigo-100' : 'text-cyan-100'}`}>সক্রিয় অর্ডার</p>
              <p className="font-bold text-sm">{activeOrdersCount}জন</p>
              {totalAdvance > 0 && <p className="text-cyan-200 text-[10px]">অগ্রিম: {formatBDT(totalAdvance)}</p>}
            </div>
          </div>
        )}
      </div>

      {/* ── Search + controls ── */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2 sticky top-[148px] z-10">
        <input type="search" placeholder="নাম বা ফোন…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-9 bg-gray-50 border border-gray-200 rounded-xl px-4 text-sm focus:outline-none focus:border-cyan-400" />

        <div className="flex gap-2 items-center">
          {/* Balance filter chips */}
          <div className="flex gap-1 flex-1 overflow-x-auto no-scrollbar">
            {filterChips.map(chip => (
              <button key={chip.key} onClick={() => setFilter(chip.key)}
                className={`flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                  filter === chip.key
                    ? chip.alert ? 'bg-red-600 text-white' : 'bg-cyan-600 text-white'
                    : chip.alert ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-500'
                }`}>
                {chip.label}
                {chip.count !== undefined && chip.count > 0 && (
                  <span className={`text-[10px] font-black px-1 rounded-full ${
                    filter === chip.key ? 'bg-white/30 text-white' : chip.alert ? 'bg-red-100 text-red-700' : 'bg-gray-200 text-gray-600'
                  }`}>
                    {chip.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Sort */}
          <select value={sort} onChange={e => setSort(e.target.value as SortKey)}
            className="text-xs border border-gray-200 rounded-xl px-2 py-1.5 bg-gray-50 text-gray-600 focus:outline-none flex-shrink-0">
            <option value="balance">বাকি অনুযায়ী</option>
            <option value="name">নাম অনুযায়ী</option>
            <option value="recent">সাম্প্রতিক</option>
            <option value="orders">অর্ডার অনুযায়ী</option>
          </select>
        </div>
      </div>

      {/* ── List ── */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="text-center py-16 px-4 text-red-500">
            <p className="text-sm font-medium mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
          </div>
        ) : processed.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🛒</p>
            <p className="text-sm">{search || filter !== 'all' ? 'কোনো ফলাফল নেই' : 'কোনো ক্রেতা নেই'}</p>
          </div>
        ) : (
          processed.map(r => {
            const owes      = r.balance > 0
            const advance   = r.balance < 0
            const settled   = r.balance === 0
            const overLimit = r.credit_limit > 0 && r.balance > r.credit_limit
            const usedPct   = r.credit_limit > 0 ? Math.min(100, (r.balance / r.credit_limit) * 100) : 0

            return (
              <button key={r.party_id}
                onClick={() => navigate(`/ledger/customer/${r.party_id}`)}
                className={`w-full bg-white rounded-2xl shadow-sm text-left active:bg-gray-50 overflow-hidden flex border ${
                  overLimit ? 'border-red-200' : 'border-gray-100'
                }`}>

                {/* Left accent strip */}
                <div className={`w-1 flex-shrink-0 ${
                  overLimit ? 'bg-red-500' : owes ? 'bg-blue-400' : advance ? 'bg-orange-400' : 'bg-gray-200'
                }`} />

                <div className="flex-1 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    {/* Left */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                        {overLimit && (
                          <span className="text-[10px] bg-red-100 text-red-700 font-bold px-1.5 py-0.5 rounded-full flex-shrink-0">
                            লিমিট অতিক্রম
                          </span>
                        )}
                        {r.active_orders > 0 && (
                          <span className="text-[10px] bg-indigo-100 text-indigo-700 font-bold px-1.5 py-0.5 rounded-full flex-shrink-0">
                            {r.active_orders}টি অর্ডার
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-0.5">
                        {r.phone && (
                          <a href={`tel:${r.phone}`} className="text-xs text-gray-400 active:text-blue-600">
                            📞 {r.phone}
                          </a>
                        )}
                        {r.last_txn_date && (
                          <p className="text-[10px] text-gray-300">{relativeDate(r.last_txn_date)}</p>
                        )}
                      </div>

                      {/* Stats row */}
                      <div className="flex gap-3 mt-2 text-xs text-gray-500">
                        <span>বিক্রয়: <span className="font-medium text-gray-700">{formatBDT(r.total_debit)}</span></span>
                        <span>আদায়: <span className="font-medium text-gray-700">{formatBDT(r.total_credit)}</span></span>
                      </div>

                      {/* Credit limit bar */}
                      {r.credit_limit > 0 && (
                        <div className="mt-2">
                          <div className="flex justify-between text-[10px] text-gray-400 mb-0.5">
                            <span>ক্রেডিট লিমিট</span>
                            <span>{formatBDT(r.balance)} / {formatBDT(r.credit_limit)}</span>
                          </div>
                          <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-500' : 'bg-green-500'
                              }`}
                              style={{ width: `${usedPct}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right: balance */}
                    <div className="text-right flex-shrink-0">
                      <p className={`text-base font-black ${
                        owes ? 'text-blue-700' : advance ? 'text-orange-600' : 'text-gray-400'
                      }`}>
                        {settled ? '—' : formatBDT(Math.abs(r.balance))}
                      </p>
                      <p className={`text-[10px] mt-0.5 font-semibold ${
                        owes ? 'text-blue-400' : advance ? 'text-orange-400' : 'text-gray-400'
                      }`}>
                        {owes ? 'পাওনা' : advance ? 'অগ্রিম' : 'পরিশোধিত'}
                      </p>
                      <svg className="w-4 h-4 text-gray-300 mt-1 ml-auto" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
                      </svg>
                    </div>
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
    </MobileLayout>
  )
}
