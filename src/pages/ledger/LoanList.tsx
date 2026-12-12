import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface LoanRow {
  id: string
  reference_id: string
  loan_type: string
  principal: number
  interest_rate: number
  start_date: string | null
  status: string
  notes: string | null
  party_name: string | null
}

const LOAN_TYPE_BN: Record<string, string> = {
  received: 'ঋণ নেওয়া',
  given: 'ঋণ দেওয়া',
  samity: 'সমিতি',
  investor: 'বিনিয়োগকারী',
  security_deposit: 'জামানত',
}

const LOAN_TYPE_ORDER = ['received', 'given', 'samity', 'investor', 'security_deposit']

export default function LoanList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<LoanRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('loans')
      .select('id, reference_id, loan_type, principal, interest_rate, start_date, status, notes, parties(name)')
      .order('start_date', { ascending: false })

    const mapped: LoanRow[] = (data ?? []).map((r: any) => ({
      id: r.id,
      reference_id: r.reference_id,
      loan_type: r.loan_type,
      principal: Number(r.principal ?? 0),
      interest_rate: Number(r.interest_rate ?? 0),
      start_date: r.start_date,
      status: r.status,
      notes: r.notes,
      party_name: r.parties?.name ?? null,
    }))

    setRows(mapped)
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // Group by loan_type
  const grouped = LOAN_TYPE_ORDER.map(lt => ({
    type: lt,
    label: LOAN_TYPE_BN[lt] ?? lt,
    items: rows.filter(r => r.loan_type === lt),
  })).filter(g => g.items.length > 0)

  const totalActive = rows
    .filter(r => r.status === 'active')
    .reduce((s, r) => s + r.principal, 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-rose-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-rose-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">ঋণ ও বিনিয়োগ</h1>
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-rose-50 border-b border-rose-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">সক্রিয় মোট: </span>
            <span className="font-bold text-rose-700">{formatBDT(totalActive)}</span>
          </div>
          <div>
            <span className="text-gray-400">মোট: </span>
            <span className="font-bold text-gray-700">{rows.length}টি</span>
          </div>
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-4">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-rose-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
          </div>
        ) : grouped.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">💰</p>
            <p className="text-sm">কোনো ঋণ নেই</p>
          </div>
        ) : (
          grouped.map(group => (
            <div key={group.type}>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2 px-1">{group.label}</p>
              <div className="space-y-2">
                {group.items.map(r => (
                  <button
                    key={r.id}
                    onClick={() => navigate(`/ledger/loan/${r.id}`)}
                    className="w-full bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-gray-800 truncate">
                          {r.party_name ?? r.reference_id}
                        </p>
                        <div className="flex gap-3 mt-1 text-xs text-gray-500">
                          {r.start_date && (
                            <span>{new Date(r.start_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          )}
                          {r.interest_rate > 0 && (
                            <span>সুদ: {r.interest_rate}%</span>
                          )}
                        </div>
                        {r.notes && (
                          <p className="text-xs text-gray-400 mt-1 truncate">{r.notes}</p>
                        )}
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-sm font-bold text-gray-800">{formatBDT(r.principal)}</p>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium mt-1 inline-block ${
                          r.status === 'active'
                            ? 'bg-green-100 text-green-700'
                            : 'bg-gray-100 text-gray-500'
                        }`}>
                          {r.status === 'active' ? 'সক্রিয়' : 'বন্ধ'}
                        </span>
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300 mt-1 ml-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </MobileLayout>
  )
}
