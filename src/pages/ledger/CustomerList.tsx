import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface CustomerSummary {
  party_id: string
  party_name: string
  phone: string | null
  credit_limit: number
  total_debit: number
  total_credit: number
  balance: number
}

export default function CustomerList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<CustomerSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_customer_summary')
      .select('party_id, party_name, phone, credit_limit, total_debit, total_credit, balance')
      .eq('status', 'active')
      .order('party_name', { ascending: true })
    setRows((data ?? []) as CustomerSummary[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const filtered = search
    ? rows.filter(r =>
        r.party_name.toLowerCase().includes(search.toLowerCase()) ||
        (r.phone ?? '').includes(search)
      )
    : rows

  const totalReceivable = filtered.reduce((s, r) => s + Math.max(0, r.balance), 0)
  const overLimitCount  = filtered.filter(r => r.credit_limit > 0 && r.balance > r.credit_limit).length

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-cyan-700 to-cyan-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-base font-bold flex-1">ক্রেতা</h1>
          {!loading && rows.length > 0 && (
            <span className="bg-white/20 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>
          )}
          <button onClick={() => navigate('/ledger/suppliers')} className="text-xs bg-white/15 text-white px-3 py-1.5 rounded-full active:bg-white/30">
            সরবরাহকারী →
          </button>
        </div>
        {!loading && filtered.length > 0 && (
          <div className="flex gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs flex-1"><p className="text-cyan-100 mb-0.5">মোট পাওনা</p><p className="font-bold">{formatBDT(totalReceivable)}</p></div>
            {overLimitCount > 0 && <div className="bg-red-500/80 rounded-xl px-3 py-2 text-xs"><p className="text-red-100 mb-0.5">লিমিট অতিক্রম</p><p className="font-bold">{overLimitCount}জন</p></div>}
          </div>
        )}
      </div>

      {/* Search */}
      <div className="bg-white border-b border-gray-100 px-4 py-3">
        <input type="search" placeholder="নাম বা ফোন দিয়ে খুঁজুন…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-10 bg-gray-50 border border-gray-200 rounded-2xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-transparent" />
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🛒</p>
            <p className="text-sm">{search ? 'কোনো ফলাফল নেই' : 'কোনো ক্রেতা নেই'}</p>
          </div>
        ) : (
          filtered.map(r => {
            const overLimit = r.credit_limit > 0 && r.balance > r.credit_limit
            const usedPct   = r.credit_limit > 0 ? Math.min(100, (r.balance / r.credit_limit) * 100) : 0
            return (
              <button
                key={r.party_id}
                onClick={() => navigate(`/ledger/customer/${r.party_id}`)}
                className={`w-full bg-white rounded-2xl shadow-sm p-4 text-left press ${overLimit ? 'border border-red-200' : 'border border-gray-50'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                      {overLimit && (
                        <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full flex-shrink-0">
                          লিমিট অতিক্রম
                        </span>
                      )}
                    </div>
                    {r.phone && <p className="text-xs text-gray-400 mt-0.5">{r.phone}</p>}
                    <div className="flex gap-3 mt-2 text-xs text-gray-500">
                      <span>বিক্রয়: {formatBDT(r.total_debit)}</span>
                      <span>আদায়: {formatBDT(r.total_credit)}</span>
                    </div>
                    {r.credit_limit > 0 && (
                      <div className="mt-2">
                        <div className="flex justify-between text-[10px] text-gray-400 mb-0.5">
                          <span>ক্রেডিট লিমিট</span>
                          <span>{formatBDT(r.balance)} / {formatBDT(r.credit_limit)}</span>
                        </div>
                        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-500' : 'bg-green-500'}`}
                            style={{ width: `${usedPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`text-sm font-bold ${r.balance > 0 ? 'text-blue-700' : r.balance < 0 ? 'text-orange-600' : 'text-gray-500'}`}>
                      {formatBDT(Math.abs(r.balance))}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${r.balance > 0 ? 'text-blue-400' : r.balance < 0 ? 'text-orange-400' : 'text-gray-400'}`}>
                      {r.balance > 0 ? 'পাওনা' : r.balance < 0 ? 'অগ্রিম' : 'পরিশোধিত'}
                    </p>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300 mt-1 ml-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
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
