import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface InvestorRow {
  party_id: string
  party_name: string
  phone: string | null
  capital: number
  total_paid: number
  balance: number
}

export default function InvestorList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<InvestorRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    setLoading(true)

    // Get all investors from parties
    const { data: parties } = await supabase
      .from('parties')
      .select('id, name, phone')
      .eq('type', 'investor')
      .eq('status', 'active')

    if (!parties || parties.length === 0) {
      setRows([])
      setLoading(false)
      return
    }

    const partyIds = parties.map((p: any) => p.id)

    // Get loan records for investors (capital)
    const { data: loans } = await supabase
      .from('loans')
      .select('party_id, principal')
      .in('party_id', partyIds)
      .eq('loan_type', 'investor')

    // Get payments made to investors
    const { data: txns } = await supabase
      .from('transactions')
      .select('party_id, amount_input, qty_in_kg, qty_out_kg, rate, discount, entry_type')
      .in('party_id', partyIds)
      .in('entry_type', ['loan_installment', 'other_payment', 'other_expense'])
      .eq('is_deleted', false)

    // Build maps
    const capitalMap: Record<string, number> = {}
    for (const l of (loans ?? []) as any[]) {
      capitalMap[l.party_id] = (capitalMap[l.party_id] ?? 0) + Number(l.principal ?? 0)
    }

    const paidMap: Record<string, number> = {}
    for (const t of (txns ?? []) as any[]) {
      const amt = Number(
        t.amount_input ??
        (t.rate != null ? Math.max(Number(t.qty_in_kg ?? 0), Number(t.qty_out_kg ?? 0)) * Number(t.rate) : 0)
      ) - Number(t.discount ?? 0)
      paidMap[t.party_id] = (paidMap[t.party_id] ?? 0) + amt
    }

    const result: InvestorRow[] = (parties as any[]).map(p => {
      const capital = capitalMap[p.id] ?? 0
      const total_paid = paidMap[p.id] ?? 0
      return {
        party_id: p.id,
        party_name: p.name,
        phone: p.phone ?? null,
        capital,
        total_paid,
        balance: capital - total_paid,
      }
    }).sort((a, b) => a.party_name.localeCompare(b.party_name))

    setRows(result)
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const totalCapital = rows.reduce((s, r) => s + r.capital, 0)
  const totalBalance = rows.reduce((s, r) => s + r.balance, 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-purple-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-purple-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">বিনিয়োগকারী</h1>
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-purple-50 border-b border-purple-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">মোট মূলধন: </span>
            <span className="font-bold text-purple-700">{formatBDT(totalCapital)}</span>
          </div>
          <div>
            <span className="text-gray-400">মোট বকেয়া: </span>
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
            <div className="w-8 h-8 border-4 border-purple-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">💼</p>
            <p className="text-sm">কোনো বিনিয়োগকারী নেই</p>
          </div>
        ) : (
          rows.map(r => (
            <button
              key={r.party_id}
              onClick={() => navigate(`/ledger/investor/${r.party_id}`)}
              className="w-full bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                  {r.phone && (
                    <a href={`tel:${r.phone}`} className="text-xs text-gray-400 mt-0.5 active:text-blue-600">
                      📞 {r.phone}
                    </a>
                  )}
                  <div className="flex gap-3 mt-2 text-xs text-gray-500">
                    <span>মূলধন: {formatBDT(r.capital)}</span>
                    <span>পরিশোধ: {formatBDT(r.total_paid)}</span>
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className={`text-sm font-bold ${r.balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                    {formatBDT(Math.abs(r.balance))}
                  </p>
                  {r.balance > 0 && (
                    <p className="text-[10px] mt-0.5 text-red-500">বকেয়া</p>
                  )}
                  {r.balance <= 0 && (
                    <p className="text-[10px] mt-0.5 text-green-500">পরিশোধিত</p>
                  )}
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300 mt-1 ml-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </MobileLayout>
  )
}
