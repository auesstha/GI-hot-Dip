import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface SupplierSummary {
  party_id: string
  party_name: string
  phone: string | null
  status: string
  total_debit: number
  total_credit: number
  balance: number
  last_txn_date: string | null
  purchase_count: number
}

type SortKey = 'balance' | 'name' | 'recent'
type BalanceFilter = 'all' | 'owing' | 'advance' | 'settled'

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

export default function SupplierList() {
  const navigate = useNavigate()

  const [rows,    setRows]    = useState<SupplierSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [search,  setSearch]  = useState('')
  const [sort,    setSort]    = useState<SortKey>('balance')
  const [filter,  setFilter]  = useState<BalanceFilter>('all')

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: fetchErr } = await supabase
      .from('v_supplier_summary')
      .select('party_id,party_name,phone,status,total_debit,total_credit,balance,last_txn_date,purchase_count')
      .eq('status', 'active')
    if (fetchErr) setError(fetchErr.message)
    setRows((data ?? []) as SupplierSummary[])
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
      if (filter === 'owing')   return r.balance > 0
      if (filter === 'advance') return r.balance < 0
      if (filter === 'settled') return r.balance === 0
      return true
    })
    .sort((a, b) => {
      if (sort === 'balance') return Math.abs(b.balance) - Math.abs(a.balance)
      if (sort === 'recent')  return (b.last_txn_date ?? '').localeCompare(a.last_txn_date ?? '')
      return a.party_name.localeCompare(b.party_name)
    })

  // ── Totals ──────────────────────────────────────────────────────────────────
  const totalPayable = processed.reduce((s, r) => s + Math.max(0,  r.balance), 0)
  const totalAdvance = processed.reduce((s, r) => s + Math.max(0, -r.balance), 0)
  const owingCount   = processed.filter(r => r.balance > 0).length

  return (
    <MobileLayout>
      {/* ── Header ── */}
      <div className="bg-gradient-to-r from-orange-700 to-orange-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">সরবরাহকারী</h1>
          {!loading && (
            <span className="bg-white/20 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>
          )}
          <button onClick={() => navigate('/ledger/customers')}
            className="text-xs bg-white/15 px-3 py-1.5 rounded-full active:bg-white/30">
            ক্রেতা →
          </button>
        </div>

        {/* Summary strip */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-orange-100 mb-0.5">আমরা দেব</p>
              <p className="font-bold text-sm">{formatBDT(totalPayable)}</p>
              <p className="text-orange-200 text-[10px]">{owingCount} সরবরাহকারী</p>
            </div>
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
              <p className="text-orange-100 mb-0.5">মোট ক্রয়</p>
              <p className="font-bold text-sm">{formatBDT(processed.reduce((s,r) => s+r.total_debit, 0))}</p>
            </div>
            {totalAdvance > 0
              ? <div className="bg-green-500/40 rounded-xl px-3 py-2 text-xs">
                  <p className="text-green-100 mb-0.5">অগ্রিম</p>
                  <p className="font-bold text-sm">{formatBDT(totalAdvance)}</p>
                </div>
              : <div className="bg-white/15 rounded-xl px-3 py-2 text-xs">
                  <p className="text-orange-100 mb-0.5">মোট পরিশোধ</p>
                  <p className="font-bold text-sm">{formatBDT(processed.reduce((s,r) => s+r.total_credit, 0))}</p>
                </div>
            }
          </div>
        )}
      </div>

      {/* ── Search + controls ── */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2 sticky top-[136px] z-10">
        <input type="search" placeholder="নাম বা ফোন…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-9 bg-gray-50 border border-gray-200 rounded-xl px-4 text-sm focus:outline-none focus:border-orange-400" />

        <div className="flex gap-2 items-center">
          {/* Balance filter */}
          <div className="flex gap-1 flex-1 overflow-x-auto no-scrollbar">
            {([
              ['all',     'সব'],
              ['owing',   'বাকি'],
              ['advance', 'অগ্রিম'],
              ['settled', 'পরিশোধিত'],
            ] as [BalanceFilter, string][]).map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)}
                className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                  filter === k ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-500'
                }`}>
                {l}
              </button>
            ))}
          </div>

          {/* Sort */}
          <select value={sort} onChange={e => setSort(e.target.value as SortKey)}
            className="text-xs border border-gray-200 rounded-xl px-2 py-1.5 bg-gray-50 text-gray-600 focus:outline-none flex-shrink-0">
            <option value="balance">বাকি অনুযায়ী</option>
            <option value="name">নাম অনুযায়ী</option>
            <option value="recent">সাম্প্রতিক</option>
          </select>
        </div>
      </div>

      {/* ── List ── */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="text-center py-16 px-4 text-red-500">
            <p className="text-sm font-medium mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
          </div>
        ) : processed.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏭</p>
            <p className="text-sm">{search || filter !== 'all' ? 'কোনো ফলাফল নেই' : 'কোনো সরবরাহকারী নেই'}</p>
          </div>
        ) : (
          processed.map(r => {
            const weOwe   = r.balance > 0
            const advance = r.balance < 0
            const settled = r.balance === 0

            return (
              <button key={r.party_id}
                onClick={() => navigate(`/ledger/supplier/${r.party_id}`)}
                className="w-full bg-white rounded-2xl shadow-sm text-left active:bg-gray-50 border border-gray-100 overflow-hidden flex">

                {/* Left accent strip */}
                <div className={`w-1 flex-shrink-0 ${weOwe ? 'bg-red-400' : advance ? 'bg-green-400' : 'bg-gray-200'}`} />

                <div className="flex-1 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    {/* Left: name + meta */}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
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
                        <span>ক্রয়: <span className="font-medium text-gray-700">{formatBDT(r.total_debit)}</span></span>
                        <span>পরিশোধ: <span className="font-medium text-gray-700">{formatBDT(r.total_credit)}</span></span>
                      </div>
                    </div>

                    {/* Right: balance */}
                    <div className="text-right flex-shrink-0">
                      <p className={`text-base font-black ${weOwe ? 'text-red-600' : advance ? 'text-green-600' : 'text-gray-400'}`}>
                        {settled ? '—' : formatBDT(Math.abs(r.balance))}
                      </p>
                      <p className={`text-[10px] mt-0.5 font-semibold ${weOwe ? 'text-red-400' : advance ? 'text-green-500' : 'text-gray-400'}`}>
                        {weOwe ? 'আমরা দেব' : advance ? 'অগ্রিম' : 'পরিশোধিত'}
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
