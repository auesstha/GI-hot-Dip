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
  total_debit: number  // sales + opening
  total_credit: number // received + discounts + returns
  balance: number      // positive = customer owes us
}

export default function CustomerList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<CustomerSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)

    const [{ data: ledgerData }, { data: partiesData }] = await Promise.all([
      supabase.from('v_customer_ledger').select('party_id, party_name, debit, credit'),
      supabase.from('parties').select('id, phone, credit_limit').eq('type', 'customer').eq('status', 'active'),
    ])

    const partyMeta: Record<string, { phone: string | null; credit_limit: number }> = {}
    for (const p of (partiesData ?? [])) {
      partyMeta[p.id] = { phone: p.phone ?? null, credit_limit: Number(p.credit_limit ?? 0) }
    }

    const map: Record<string, CustomerSummary> = {}
    for (const row of (ledgerData ?? []) as { party_id: string; party_name: string; debit: number; credit: number }[]) {
      if (!map[row.party_id]) {
        map[row.party_id] = {
          party_id: row.party_id,
          party_name: row.party_name,
          phone: partyMeta[row.party_id]?.phone ?? null,
          credit_limit: partyMeta[row.party_id]?.credit_limit ?? 0,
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

  const totalReceivable = filtered.reduce((s, r) => s + Math.max(0, r.balance), 0)
  const overLimitCount = filtered.filter(r => r.credit_limit > 0 && r.balance > r.credit_limit).length

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">ক্রেতা</h1>
        <button
          onClick={() => navigate('/ledger/suppliers')}
          className="text-xs text-blue-200 border border-blue-500 px-2 py-1 rounded-lg"
        >
          সরবরাহকারী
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

      {/* Summary */}
      {!loading && filtered.length > 0 && (
        <div className="bg-green-50 border-b border-green-100 px-4 py-2 flex items-center gap-6 text-xs">
          <div>
            <span className="text-gray-400">মোট পাওনা: </span>
            <span className="font-bold text-green-700">{formatBDT(totalReceivable)}</span>
          </div>
          {overLimitCount > 0 && (
            <div className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
              <span className="text-red-600 font-medium">{overLimitCount}জন লিমিট অতিক্রম</span>
            </div>
          )}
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
            <p className="text-4xl mb-3">🛒</p>
            <p className="text-sm">কোনো ক্রেতা নেই</p>
          </div>
        ) : (
          filtered.map(r => {
            const overLimit = r.credit_limit > 0 && r.balance > r.credit_limit
            const usedPct = r.credit_limit > 0 ? Math.min(100, (r.balance / r.credit_limit) * 100) : 0

            return (
              <button
                key={r.party_id}
                onClick={() => navigate(`/ledger/customer/${r.party_id}`)}
                className={`w-full bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50 ${overLimit ? 'border border-red-200' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                      {overLimit && (
                        <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full flex-shrink-0">লিমিট অতিক্রম</span>
                      )}
                    </div>
                    {r.phone && <p className="text-xs text-gray-400 mt-0.5">{r.phone}</p>}
                    <div className="flex gap-3 mt-2 text-xs text-gray-500">
                      <span>বিক্রয়: {formatBDT(r.total_debit)}</span>
                      <span>আদায়: {formatBDT(r.total_credit)}</span>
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
