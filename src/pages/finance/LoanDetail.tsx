import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface LoanSummary {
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

interface Schedule {
  id: string
  installment_no: number
  due_date: string
  principal_component: number
  interest_component: number
  total_amount: number
  status: string
  paid_date: string | null
  paid_principal: number
  paid_interest: number
  paid_total: number
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'বাকি', paid: 'পরিশোধ', partial: 'আংশিক', overdue: 'মেয়াদোত্তীর্ণ', waived: 'মওকুফ',
}
const STATUS_COLOR: Record<string, string> = {
  pending: 'bg-gray-100 text-gray-600',
  paid: 'bg-green-100 text-green-700',
  partial: 'bg-yellow-100 text-yellow-700',
  overdue: 'bg-red-100 text-red-700',
  waived: 'bg-purple-100 text-purple-700',
}
const LOAN_TYPE_BN: Record<string, string> = {
  received: 'ঋণ গ্রহণ', given: 'ঋণ প্রদান', samity: 'সমিতি', investor: 'বিনিয়োগকারী', security_deposit: 'জামানত',
}

export default function LoanDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [loan, setLoan] = useState<LoanSummary | null>(null)
  const [schedule, setSchedule] = useState<Schedule[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [loanRes, schedRes] = await Promise.all([
      supabase.from('v_loan_summary').select('*').eq('loan_id', id).single(),
      supabase.from('v_loan_schedule_view').select('*').eq('loan_id', id).order('installment_no'),
    ])
    if (loanRes.error) { setError(loanRes.error.message); setLoading(false); return }
    setLoan(loanRes.data as LoanSummary)
    setSchedule((schedRes.data ?? []) as Schedule[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  async function handleGenerateSchedule() {
    if (!isSuperAdmin || !loan) return
    setGenerating(true)
    const { data, error: err } = await supabase.rpc('fn_generate_loan_schedule', {
      p_loan_id: loan.loan_id,
      p_created_by: (await supabase.auth.getUser()).data.user?.id,
    })
    setGenerating(false)
    if (err) { showToast('সময়সূচী তৈরিতে সমস্যা: ' + err.message, false); return }
    showToast(`${data}টি কিস্তি তৈরি হয়েছে ✓`, true)
    fetchData()
  }

  if (loading) return (
    <MobileLayout>
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-rose-600 border-t-transparent rounded-full animate-spin" />
      </div>
    </MobileLayout>
  )

  if (error || !loan) return (
    <MobileLayout>
      <div className="min-h-screen flex items-center justify-center px-4 text-center">
        <div>
          <p className="text-red-500 text-sm">{error ?? 'ডেটা পাওয়া যায়নি'}</p>
          <button onClick={() => navigate(-1)} className="mt-4 text-xs text-blue-600 underline">ফিরে যান</button>
        </div>
      </div>
    </MobileLayout>
  )

  const progressPct = loan.schedule_count > 0 ? Math.round((loan.paid_count / loan.schedule_count) * 100) : 0

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {toast && <div className={`fixed top-4 inset-x-4 z-50 py-3 px-4 rounded-2xl text-white text-sm font-semibold text-center shadow-xl ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>{toast.msg}</div>}

        {/* Header */}
        <div className="bg-gradient-to-r from-rose-700 to-rose-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/finance/loans')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <div className="flex-1">
              <h1 className="text-base font-bold">{loan.lender_name}</h1>
              <p className="text-xs text-rose-200">{LOAN_TYPE_BN[loan.loan_type]} · {loan.reference_id}</p>
            </div>
            <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${loan.status === 'active' ? 'bg-green-400/30 text-green-100' : 'bg-gray-400/30 text-gray-200'}`}>
              {loan.status === 'active' ? 'সক্রিয়' : 'বন্ধ'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-3">
            <div className="bg-white/15 rounded-xl px-3 py-2">
              <p className="text-[10px] text-rose-200">মূল ঋণ</p>
              <p className="text-lg font-bold">{formatBDT(loan.principal)}</p>
            </div>
            <div className="bg-white/15 rounded-xl px-3 py-2">
              <p className="text-[10px] text-rose-200">বকেয়া মূলধন</p>
              <p className="text-lg font-bold">{formatBDT(loan.outstanding_principal)}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/15 rounded-xl px-2 py-2 text-center">
              <p className="text-[10px] text-rose-200">সুদ হার</p>
              <p className="text-xs font-bold">{loan.interest_rate}%</p>
            </div>
            <div className="bg-white/15 rounded-xl px-2 py-2 text-center">
              <p className="text-[10px] text-rose-200">পরিশোধিত</p>
              <p className="text-xs font-bold">{loan.paid_count}/{loan.schedule_count}</p>
            </div>
            <div className="bg-white/15 rounded-xl px-2 py-2 text-center">
              <p className="text-[10px] text-rose-200">মেয়াদোত্তীর্ণ</p>
              <p className={`text-xs font-bold ${loan.overdue_count > 0 ? 'text-orange-200' : ''}`}>{loan.overdue_count}টি</p>
            </div>
          </div>
        </div>

        {/* Progress */}
        {loan.schedule_count > 0 && (
          <div className="bg-white border-b border-gray-100 px-4 py-3">
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>পরিশোধের অগ্রগতি</span>
              <span>{progressPct}%</span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-2">
              <div className="bg-rose-600 h-2 rounded-full transition-all" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="flex justify-between text-[10px] text-gray-400 mt-1">
              <span>মূলধন পরিশোধ: {formatBDT(loan.total_principal_paid)}</span>
              <span>সুদ পরিশোধ: {formatBDT(loan.total_interest_paid)}</span>
            </div>
          </div>
        )}

        {/* Next due */}
        {loan.next_due_date && (
          <div className="mx-4 mt-3 bg-orange-50 border border-orange-100 rounded-2xl px-4 py-3 flex items-center justify-between">
            <span className="text-xs text-orange-700 font-semibold">⏰ পরবর্তী কিস্তি</span>
            <span className="text-xs font-bold text-orange-700">
              {new Date(loan.next_due_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })} · {formatBDT(loan.next_due_amount ?? 0)}
            </span>
          </div>
        )}

        {/* Generate schedule button */}
        {isSuperAdmin && schedule.length === 0 && loan.total_installments && loan.total_installments > 0 && (
          <div className="mx-4 mt-3">
            <button onClick={handleGenerateSchedule} disabled={generating}
              className="w-full bg-rose-700 text-white text-sm font-bold py-3 rounded-2xl disabled:opacity-50">
              {generating ? 'তৈরি হচ্ছে…' : '⚡ কিস্তির সময়সূচী তৈরি করুন'}
            </button>
          </div>
        )}

        {/* Schedule table */}
        <div className="px-4 mt-4">
          <h2 className="text-sm font-bold text-gray-700 mb-3">কিস্তির সময়সূচী</h2>

          {schedule.length === 0 ? (
            <div className="text-center py-10 text-gray-400">
              <p className="text-3xl mb-2">📅</p>
              <p className="text-sm">কোনো সময়সূচী নেই</p>
              {isSuperAdmin && loan.total_installments && loan.total_installments > 0 && (
                <p className="text-xs mt-1">উপরের বোতামে ক্লিক করে তৈরি করুন</p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {schedule.map(s => (
                <div key={s.id} className={`bg-white rounded-2xl border shadow-sm p-3 ${s.status === 'overdue' ? 'border-red-200' : 'border-gray-100'}`}>
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-gray-600 w-5 text-center">{s.installment_no}</span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_COLOR[s.status] ?? 'bg-gray-100 text-gray-500'}`}>
                        {STATUS_LABEL[s.status] ?? s.status}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-rose-700">{formatBDT(s.total_amount)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[10px] text-center border-t border-gray-100 pt-1.5">
                    <div>
                      <p className="text-gray-400">তারিখ</p>
                      <p className="font-semibold">{new Date(s.due_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })}</p>
                    </div>
                    <div>
                      <p className="text-gray-400">মূলধন</p>
                      <p className="font-semibold">{formatBDT(s.principal_component)}</p>
                    </div>
                    <div>
                      <p className="text-gray-400">সুদ</p>
                      <p className="font-semibold">{formatBDT(s.interest_component)}</p>
                    </div>
                  </div>
                  {s.paid_total > 0 && (
                    <div className="mt-1.5 bg-green-50 rounded-xl px-3 py-1 flex justify-between text-[10px]">
                      <span className="text-green-700 font-semibold">পরিশোধিত: {formatBDT(s.paid_total)}</span>
                      {s.paid_date && <span className="text-green-600">{new Date(s.paid_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </MobileLayout>
  )
}
