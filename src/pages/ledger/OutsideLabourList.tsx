import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface Row {
  party_id: string
  party_name: string
  total_bill: number
  total_paid: number
  balance: number
}

export default function OutsideLabourList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_outside_labour_ledger')
      .select('party_id, party_name, total_bill, total_paid, balance')
    setRows(((data ?? []) as Row[]).sort((a, b) => a.party_name.localeCompare(b.party_name)))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const filtered = search
    ? rows.filter(r => r.party_name.toLowerCase().includes(search.toLowerCase()))
    : rows

  return (
    <MobileLayout>
      <div className="bg-yellow-700 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-yellow-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">বাইরের শ্রমিক</h1>
        <button
          onClick={() => navigate('/entry/outside-labour')}
          className="text-xs text-yellow-200 border border-yellow-500 px-2 py-1 rounded-lg"
        >
          + বিল
        </button>
      </div>

      <div className="bg-white border-b border-gray-200 px-4 py-3">
        <input
          type="search"
          placeholder="নাম দিয়ে খুঁজুন..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-yellow-400"
        />
      </div>

      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-yellow-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🔨</p>
            <p className="text-sm">কোনো বাইরের শ্রমিক নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const owes = Number(r.balance) > 0
            return (
              <button
                key={r.party_id}
                onClick={() => navigate(`/ledger/outside-labour/${r.party_id}`)}
                className="w-full bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                    <div className="flex gap-3 mt-2 text-xs text-gray-500">
                      <span>বিল: {formatBDT(Number(r.total_bill ?? 0))}</span>
                      <span>পরিশোধ: {formatBDT(Number(r.total_paid ?? 0))}</span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`text-sm font-bold ${owes ? 'text-red-700' : Number(r.balance) < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                      {formatBDT(Math.abs(Number(r.balance ?? 0)))}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${owes ? 'text-red-500' : Number(r.balance) < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                      {owes ? 'আমরা দেব' : Number(r.balance) < 0 ? 'অগ্রিম' : 'পরিশোধিত'}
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
