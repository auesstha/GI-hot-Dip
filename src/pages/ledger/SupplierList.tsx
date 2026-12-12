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
  balance: number  // positive = we owe, negative = we have advance
}

export default function SupplierList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<SupplierSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)

    // Get supplier summaries from v_supplier_ledger grouped
    const { data: ledgerData } = await supabase
      .from('v_supplier_ledger')
      .select('party_id, party_name, debit, credit')

    // Get phone from parties
    const { data: partiesData } = await supabase
      .from('parties')
      .select('id, phone')
      .eq('type', 'supplier')
      .eq('status', 'active')

    const phoneMap: Record<string, string | null> = {}
    for (const p of (partiesData ?? [])) {
      phoneMap[p.id] = p.phone ?? null
    }

    // Aggregate per party
    const map: Record<string, SupplierSummary> = {}
    for (const row of (ledgerData ?? []) as { party_id: string; party_name: string; debit: number; credit: number }[]) {
      if (!map[row.party_id]) {
        map[row.party_id] = {
          party_id: row.party_id,
          party_name: row.party_name,
          phone: phoneMap[row.party_id] ?? null,
          total_debit: 0,
          total_credit: 0,
          balance: 0,
        }
      }
      map[row.party_id].total_debit += Number(row.debit ?? 0)
      map[row.party_id].total_credit += Number(row.credit ?? 0)
    }

    const result = Object.values(map).map(s => ({
      ...s,
      balance: s.total_debit - s.total_credit,
    })).sort((a, b) => a.party_name.localeCompare(b.party_name))

    setRows(result)
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const filtered = search
    ? rows.filter(r => r.party_name.toLowerCase().includes(search.toLowerCase()) || (r.phone ?? '').includes(search))
    : rows

  const totalBalance = filtered.reduce((s, r) => s + r.balance, 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">সরবরাহকারী</h1>
        <button
          onClick={() => navigate('/ledger/customers')}
          className="text-xs text-blue-200 border border-blue-500 px-2 py-1 rounded-lg"
        >
          ক্রেতা
        </button>
      </div>

      {/* Search */}
      <div className="bg-white border-b border-gray-200 px-4 py-3">
        <input
          type="search"
          placeholder="নাম বা ফোন দিয়ে খুঁজুন..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
        />
      </div>

      {/* Summary bar */}
      {!loading && filtered.length > 0 && (
        <div className="bg-orange-50 border-b border-orange-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">মোট বাকি (আমরা দেব): </span>
            <span className={`font-bold ${totalBalance > 0 ? 'text-red-700' : 'text-green-700'}`}>
              {formatBDT(Math.abs(totalBalance))}
            </span>
          </div>
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏭</p>
            <p className="text-sm">কোনো সরবরাহকারী নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const weOwe = r.balance > 0
            const advance = r.balance < 0
            return (
              <button
                key={r.party_id}
                onClick={() => navigate(`/ledger/supplier/${r.party_id}`)}
                className="w-full bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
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
