import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface InvestorRow {
  investor_id: string
  party_id: string
  investor_name: string
  phone: string | null
  investor_code: string
  default_rate_per_lakh: number
  investment_start_date: string | null
  status: string
  current_capital: number
  capital_received: number
  capital_refunded: number
  outstanding_return: number
  total_return_paid: number
  default_weekly_return: number
  pending_bill_count: number
}

export default function InvestorList() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin = isSuperAdmin || profile?.role === 'admin'

  const [rows, setRows] = useState<InvestorRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('active')

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: err } = await supabase
      .from('v_investor_summary')
      .select('*')
    if (err) { setError(err.message); setLoading(false); return }
    setRows((data ?? []) as InvestorRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const processed = rows.filter(r => {
    if (filter !== 'all' && r.status !== filter) return false
    if (search) {
      const q = search.toLowerCase()
      return r.investor_name.toLowerCase().includes(q) ||
             r.investor_code.toLowerCase().includes(q) ||
             (r.phone ?? '').includes(q)
    }
    return true
  })

  const totalCapital = processed.reduce((s, r) => s + r.current_capital, 0)
  const totalOutstanding = processed.reduce((s, r) => s + Math.max(0, r.outstanding_return), 0)
  const totalWeekly = processed.reduce((s, r) => s + r.default_weekly_return, 0)

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {/* Header */}
        <div className="bg-gradient-to-r from-violet-700 to-violet-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/finance')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <h1 className="text-base font-bold flex-1">বিনিয়োগকারী তালিকা</h1>
            {isAdmin && (
              <button onClick={() => navigate('/finance/investor/new')}
                className="bg-white text-violet-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">
                + নতুন
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'মোট মূলধন',     value: formatBDT(totalCapital),      color: 'text-violet-100' },
              { label: 'বকেয়া রিটার্ন', value: formatBDT(totalOutstanding), color: 'text-orange-200' },
              { label: 'সাপ্তাহিক',    value: formatBDT(totalWeekly),       color: 'text-green-200' },
            ].map(c => (
              <div key={c.label} className="bg-white/15 rounded-xl px-2 py-2 text-center">
                <p className="text-[10px] text-violet-200">{c.label}</p>
                <p className={`text-xs font-bold ${c.color}`}>{c.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
          <input type="search" placeholder="নাম, কোড বা ফোন…" value={search} onChange={e => setSearch(e.target.value)}
            className="w-full h-10 bg-gray-50 border border-gray-200 rounded-2xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
          <div className="flex gap-2">
            {(['all','active','inactive'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold ${filter === f ? 'bg-violet-700 text-white' : 'bg-gray-100 text-gray-500'}`}>
                {f === 'all' ? 'সব' : f === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="px-4 py-3 space-y-3">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : error ? (
            <div className="text-center py-12">
              <p className="text-sm text-red-500 font-semibold">ডেটা লোড করা যায়নি</p>
              <p className="text-xs text-red-400 mt-1">{error}</p>
              <p className="text-xs text-gray-400 mt-2">মাইগ্রেশন 025 ও 026 চালান</p>
            </div>
          ) : processed.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">💼</p>
              <p className="text-sm">কোনো বিনিয়োগকারী নেই</p>
              {isAdmin && <button onClick={() => navigate('/finance/investor/new')} className="mt-3 px-4 py-2 bg-violet-700 text-white text-xs rounded-xl">নতুন বিনিয়োগকারী</button>}
            </div>
          ) : (
            processed.map(r => (
              <button key={r.investor_id} onClick={() => navigate(`/finance/investor/${r.investor_id}`)}
                className="w-full bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-left active:bg-gray-50">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <p className="text-sm font-bold text-gray-800">{r.investor_name}</p>
                    <p className="text-xs text-gray-400">
                      {r.investor_code}
                      {r.phone
                        ? <> · <a href={`tel:${r.phone}`} className="active:text-blue-600">📞 {r.phone}</a></>
                        : ' · —'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-violet-700">{formatBDT(r.current_capital)}</p>
                    <p className="text-[10px] text-gray-400">মূলধন</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-gray-100">
                  <div className="text-center">
                    <p className="text-[10px] text-gray-400">সাপ্তাহিক</p>
                    <p className="text-xs font-semibold text-green-700">{formatBDT(r.default_weekly_return)}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-gray-400">বকেয়া রিটার্ন</p>
                    <p className={`text-xs font-semibold ${r.outstanding_return > 0 ? 'text-orange-600' : 'text-gray-500'}`}>{formatBDT(r.outstanding_return)}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-gray-400">রেট/লাখ</p>
                    <p className="text-xs font-semibold text-gray-700">৳{r.default_rate_per_lakh}</p>
                  </div>
                </div>
                {r.pending_bill_count > 0 && (
                  <div className="mt-2 bg-orange-50 border border-orange-100 rounded-xl px-3 py-1.5 flex items-center gap-2">
                    <span className="text-[10px] text-orange-700 font-semibold">{r.pending_bill_count}টি বিল অনুমোদনের অপেক্ষায়</span>
                  </div>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </MobileLayout>
  )
}
