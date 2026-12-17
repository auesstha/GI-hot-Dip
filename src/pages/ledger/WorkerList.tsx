import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface WorkerSummary {
  worker_id: string
  worker_name: string
  pay_type: string
  total_bill: number
  total_paid: number
  total_advance: number
  balance: number
}

export default function WorkerList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<WorkerSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_worker_ledger')
      .select('worker_id, worker_name, pay_type, total_bill, total_paid, total_advance, balance')
    setRows(((data ?? []) as WorkerSummary[]).sort((a, b) => a.worker_name.localeCompare(b.worker_name)))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const filtered = search
    ? rows.filter(r => r.worker_name.toLowerCase().includes(search.toLowerCase()))
    : rows

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-purple-800 to-purple-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/dashboard')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-base font-bold flex-1">শ্রমিক</h1>
          {!loading && rows.length > 0 && <span className="bg-white/20 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>}
          <button onClick={() => navigate('/entry/daily-attendance')} className="text-xs bg-white/15 text-white px-3 py-1.5 rounded-full active:bg-white/30">
            + হাজিরা
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="bg-white border-b border-gray-100 px-4 py-3">
        <input type="search" placeholder="নাম দিয়ে খুঁজুন…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-10 bg-gray-50 border border-gray-200 rounded-2xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 focus:border-transparent" />
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-purple-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">👷</p>
            <p className="text-sm">কোনো শ্রমিক নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const workerGets = Number(r.balance) > 0
            return (
              <button
                key={r.worker_id}
                onClick={() => navigate(`/ledger/worker/${r.worker_id}`)}
                className="w-full bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-gray-800 truncate">{r.worker_name}</p>
                      <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded-full flex-shrink-0">
                        {r.pay_type === 'weekly' ? 'সাপ্তাহিক' : 'মাসিক'}
                      </span>
                    </div>
                    <div className="flex gap-3 mt-2 text-xs text-gray-500">
                      <span>বিল: {formatBDT(Number(r.total_bill ?? 0))}</span>
                      <span>পরিশোধ: {formatBDT(Number(r.total_paid ?? 0))}</span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`text-sm font-bold ${workerGets ? 'text-red-700' : Number(r.balance) < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                      {formatBDT(Math.abs(Number(r.balance ?? 0)))}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${workerGets ? 'text-red-500' : Number(r.balance) < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                      {workerGets ? 'শ্রমিক পাবে' : Number(r.balance) < 0 ? 'কোম্পানি পাবে' : 'পরিশোধিত'}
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
