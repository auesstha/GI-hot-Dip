import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface SupplierSummary {
  party_id: string
  party_name: string
  phone: string | null
  total_debit: number
  total_credit: number
  balance: number
}

export default function SupplierList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<SupplierSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_supplier_summary')
      .select('party_id, party_name, phone, total_debit, total_credit, balance')
      .eq('status', 'active')
      .order('party_name', { ascending: true })
    setRows((data ?? []) as SupplierSummary[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const filtered = search
    ? rows.filter(r =>
        r.party_name.toLowerCase().includes(search.toLowerCase()) ||
        (r.phone ?? '').includes(search)
      )
    : rows

  const totalPayable = filtered.reduce((s, r) => s + Math.max(0, r.balance), 0)
  const totalAdvance = filtered.reduce((s, r) => s + Math.max(0, -r.balance), 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-orange-700 to-orange-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/dashboard')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-base font-bold flex-1">সরবরাহকারী</h1>
          {!loading && rows.length > 0 && (
            <span className="bg-white/20 text-xs font-bold px-2.5 py-1 rounded-full">{rows.length}</span>
          )}
          <button onClick={() => navigate('/ledger/customers')} className="text-xs bg-white/15 text-white px-3 py-1.5 rounded-full active:bg-white/30">
            ক্রেতা →
          </button>
        </div>
        {!loading && filtered.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2 text-xs"><p className="text-orange-100 mb-0.5">আমরা দেব</p><p className="font-bold">{formatBDT(totalPayable)}</p></div>
            {totalAdvance > 0 && <div className="bg-white/15 rounded-xl px-3 py-2 text-xs"><p className="text-orange-100 mb-0.5">অগ্রিম</p><p className="font-bold">{formatBDT(totalAdvance)}</p></div>}
          </div>
        )}
      </div>

      {/* Search */}
      <div className="bg-white border-b border-gray-100 px-4 py-3">
        <input type="search" placeholder="নাম বা ফোন দিয়ে খুঁজুন…" value={search} onChange={e => setSearch(e.target.value)}
          className="w-full h-10 bg-gray-50 border border-gray-200 rounded-2xl px-4 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 focus:border-transparent" />
      </div>

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏭</p>
            <p className="text-sm">{search ? 'কোনো ফলাফল নেই' : 'কোনো সরবরাহকারী নেই'}</p>
          </div>
        ) : (
          filtered.map(r => {
            const weOwe  = r.balance > 0
            const advance = r.balance < 0
            return (
              <button
                key={r.party_id}
                onClick={() => navigate(`/ledger/supplier/${r.party_id}`)}
                className="w-full bg-white rounded-2xl shadow-sm p-4 text-left press border border-gray-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                    {r.phone && <p className="text-xs text-gray-400 mt-0.5">{r.phone}</p>}
                    <div className="flex gap-3 mt-2 text-xs text-gray-500">
                      <span>ক্রয়: {formatBDT(r.total_debit)}</span>
                      <span>পরিশোধ: {formatBDT(r.total_credit)}</span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`text-sm font-bold ${weOwe ? 'text-red-700' : advance ? 'text-green-700' : 'text-gray-500'}`}>
                      {formatBDT(Math.abs(r.balance))}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${weOwe ? 'text-red-500' : advance ? 'text-green-500' : 'text-gray-400'}`}>
                      {weOwe ? 'আমরা দেব' : advance ? 'অগ্রিম' : 'পরিশোধিত'}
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
