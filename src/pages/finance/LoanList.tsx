import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface LoanRow {
  loan_id: string
  reference_id: string
  loan_type: string
  status: string
  lender_name: string
  phone: string | null
  principal: number
  opening_outstanding: number
  interest_rate: number
  start_date: string | null
  total_installments: number | null
  installment_amount: number | null
  total_principal_paid: number
  total_interest_paid: number
  outstanding_principal: number
  schedule_count: number
  paid_count: number
  overdue_count: number
  next_due_date: string | null
  next_due_amount: number | null
}

const LOAN_TYPE_BN: Record<string, string> = {
  received: 'ঋণ গ্রহণ',
  given: 'ঋণ প্রদান',
  samity: 'সমিতি',
  investor: 'বিনিয়োগকারী',
  security_deposit: 'জামানত',
}

export default function LoanList() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [rows, setRows] = useState<LoanRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'active' | 'closed'>('active')
  const [typeFilter, setTypeFilter] = useState<string>('all')

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: err } = await supabase.from('v_loan_summary').select('*')
    if (err) { setError(err.message); setLoading(false); return }
    setRows((data ?? []) as LoanRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const processed = rows.filter(r => {
    if (filter !== 'all' && r.status !== filter) return false
    if (typeFilter !== 'all' && r.loan_type !== typeFilter) return false
    return true
  })

  const totalOutstanding = processed.reduce((s, r) => s + r.outstanding_principal, 0)
  const overdueCount = processed.reduce((s, r) => s + (r.overdue_count ?? 0), 0)

  const isOverdue = (r: LoanRow) => (r.next_due_date && new Date(r.next_due_date) < new Date())

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {/* Header */}
        <div className="bg-gradient-to-r from-rose-700 to-rose-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/finance')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <h1 className="text-base font-bold flex-1">ঋণ ব্যবস্থাপনা</h1>
            {isAdmin && (
              <button onClick={() => navigate('/finance/loan/new')} className="bg-white text-rose-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">
                + নতুন
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-white/15 rounded-xl px-3 py-2">
              <p className="text-[10px] text-rose-200">মোট বকেয়া</p>
              <p className="text-lg font-bold">{formatBDT(totalOutstanding)}</p>
            </div>
            <div className="bg-white/15 rounded-xl px-3 py-2">
              <p className="text-[10px] text-rose-200">মেয়াদোত্তীর্ণ কিস্তি</p>
              <p className={`text-lg font-bold ${overdueCount > 0 ? 'text-orange-200' : ''}`}>{overdueCount}টি</p>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
          <div className="flex gap-2">
            {(['all','active','closed'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold ${filter === f ? 'bg-rose-700 text-white' : 'bg-gray-100 text-gray-500'}`}>
                {f === 'all' ? 'সব' : f === 'active' ? 'সক্রিয়' : 'বন্ধ'}
              </button>
            ))}
          </div>
          <div className="flex gap-2 overflow-x-auto scrollbar-none">
            {(['all','received','given','samity','investor','security_deposit'] as const).map(t => (
              <button key={t} onClick={() => setTypeFilter(t)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold ${typeFilter === t ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-gray-100 text-gray-500'}`}>
                {t === 'all' ? 'সব ধরন' : LOAN_TYPE_BN[t]}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="px-4 py-3 space-y-3">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-rose-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : error ? (
            <div className="text-center py-12">
              <p className="text-sm text-red-500">{error}</p>
              <p className="text-xs text-gray-400 mt-1">মাইগ্রেশন 025 ও 026 চালান</p>
            </div>
          ) : processed.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">🏦</p>
              <p className="text-sm">কোনো ঋণ নেই</p>
            </div>
          ) : processed.map(r => (
            <button key={r.loan_id} onClick={() => navigate(`/finance/loan/${r.loan_id}`)}
              className="w-full bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-left active:bg-gray-50">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <p className="text-sm font-bold text-gray-800">{r.lender_name}</p>
                  <p className="text-xs text-gray-400">{LOAN_TYPE_BN[r.loan_type]} · {r.reference_id}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-rose-700">{formatBDT(r.outstanding_principal)}</p>
                  <p className="text-[10px] text-gray-400">বকেয়া</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1 text-center text-[10px] border-t border-gray-100 pt-2">
                <div><p className="text-gray-400">মূল ঋণ</p><p className="font-semibold">{formatBDT(r.principal)}</p></div>
                <div><p className="text-gray-400">সুদ হার</p><p className="font-semibold">{r.interest_rate}%</p></div>
                <div><p className="text-gray-400">কিস্তি পরিশোধ</p><p className="font-semibold">{r.paid_count ?? 0}/{r.schedule_count ?? 0}</p></div>
              </div>
              {r.next_due_date && (
                <div className={`mt-2 rounded-xl px-3 py-1.5 text-[10px] font-semibold flex items-center justify-between ${isOverdue(r) ? 'bg-red-50 text-red-700' : 'bg-orange-50 text-orange-700'}`}>
                  <span>{isOverdue(r) ? '⚠ মেয়াদোত্তীর্ণ' : '⏰ পরবর্তী কিস্তি'}</span>
                  <span>{new Date(r.next_due_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })} · {formatBDT(r.next_due_amount ?? 0)}</span>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>
    </MobileLayout>
  )
}
