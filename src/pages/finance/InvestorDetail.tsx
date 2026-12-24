import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface InvestorLedger {
  investor_id: string
  investor_name: string
  investor_code: string
  phone: string | null
  default_rate_per_lakh: number
  opening_capital: number
  current_capital: number
  capital_received: number
  capital_refunded: number
  opening_unpaid_return: number
  outstanding_return: number
  total_return_billed: number
  total_return_paid: number
  status: string
  notes: string | null
}

interface WeeklyBill {
  id: string
  bill_no: string
  week_start: string
  week_end: string
  capital_basis: number
  applicable_rate: number
  calculated_amount: number
  adjustment_amount: number
  final_amount: number
  status: string
  total_paid: number
  outstanding: number
  factory_status: string | null
  approved_at: string | null
}

function statusBadge(status: string) {
  const map: Record<string, { label: string; color: string }> = {
    draft:           { label: 'খসড়া',          color: 'bg-gray-100 text-gray-600' },
    pending_approval:{ label: 'অনুমোদন বাকি',  color: 'bg-orange-100 text-orange-700' },
    approved:        { label: 'অনুমোদিত',       color: 'bg-blue-100 text-blue-700' },
    partially_paid:  { label: 'আংশিক পরিশোধ', color: 'bg-yellow-100 text-yellow-700' },
    paid:            { label: 'পরিশোধিত',       color: 'bg-green-100 text-green-700' },
    waived:          { label: 'মওকুফ',          color: 'bg-purple-100 text-purple-700' },
    cancelled:       { label: 'বাতিল',          color: 'bg-red-100 text-red-700' },
  }
  const m = map[status] ?? { label: status, color: 'bg-gray-100 text-gray-500' }
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${m.color}`}>{m.label}</span>
}

function formatWeek(start: string, end: string) {
  const s = new Date(start).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
  const e = new Date(end).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
  return `${s} – ${e}`
}

export default function InvestorDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [ledger, setLedger] = useState<InvestorLedger | null>(null)
  const [bills, setBills] = useState<WeeklyBill[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'bills' | 'capital'>('bills')
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    const [ledgerRes, billsRes] = await Promise.all([
      supabase.from('v_investor_ledger').select('*').eq('investor_id', id).maybeSingle(),
      supabase.from('v_investor_weekly_bills').select('*').eq('investor_id', id).order('week_start', { ascending: false }).limit(52),
    ])
    if (ledgerRes.error) { setError(ledgerRes.error.message); setLoading(false); return }
    setLedger(ledgerRes.data as InvestorLedger | null)
    setBills((billsRes.data ?? []) as WeeklyBill[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  async function handleApprove(billId: string) {
    setActionLoading(billId + '_approve')
    const { error: err } = await supabase.rpc('fn_approve_investor_bill', { p_bill_id: billId, p_note: null })
    setActionLoading(null)
    if (err) { showToast('অনুমোদন ব্যর্থ: ' + err.message, false); return }
    showToast('বিল অনুমোদিত হয়েছে ✓', true)
    fetchData()
  }

  async function handleWaive(billId: string) {
    const reason = window.prompt('মওকুফের কারণ লিখুন:')
    if (!reason) return
    setActionLoading(billId + '_waive')
    const { error: err } = await supabase.rpc('fn_waive_investor_bill', { p_bill_id: billId, p_reason: reason })
    setActionLoading(null)
    if (err) { showToast('মওকুফ ব্যর্থ: ' + err.message, false); return }
    showToast('বিল মওকুফ হয়েছে', true)
    fetchData()
  }

  if (loading) return (
    <MobileLayout>
      <div className="flex justify-center py-24"><div className="w-8 h-8 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" /></div>
    </MobileLayout>
  )

  if (error || !ledger) return (
    <MobileLayout>
      <div className="p-6 text-center">
        <p className="text-red-500 text-sm">{error ?? 'বিনিয়োগকারী পাওয়া যায়নি'}</p>
        <button onClick={() => navigate('/finance/investors')} className="mt-3 text-violet-700 text-sm">← ফিরে যান</button>
      </div>
    </MobileLayout>
  )

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {toast && (
          <div className={`fixed top-4 inset-x-4 z-50 py-3 px-4 rounded-2xl text-white text-sm font-semibold text-center shadow-xl ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>{toast.msg}</div>
        )}

        {/* Header */}
        <div className="bg-gradient-to-r from-violet-700 to-violet-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/finance/investors')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <div className="flex-1">
              <h1 className="text-base font-bold">{ledger.investor_name}</h1>
              <p className="text-xs text-violet-200">
                {ledger.investor_code}
                {ledger.phone
                  ? <> · <a href={`tel:${ledger.phone}`} className="active:text-white">📞 {ledger.phone}</a></>
                  : ' · —'}
              </p>
            </div>
            <span className={`text-xs px-2 py-1 rounded-full font-semibold ${ledger.status === 'active' ? 'bg-green-400/30 text-green-100' : 'bg-gray-400/30 text-gray-200'}`}>
              {ledger.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
            </span>
          </div>

          {/* Capital summary */}
          <div className="grid grid-cols-2 gap-2 mb-2">
            <div className="bg-white/15 rounded-xl p-3">
              <p className="text-[10px] text-violet-200">বর্তমান মূলধন</p>
              <p className="text-lg font-bold">{formatBDT(ledger.current_capital)}</p>
              <p className="text-[10px] text-violet-300">প্রারম্ভিক: {formatBDT(ledger.opening_capital)}</p>
            </div>
            <div className="bg-white/15 rounded-xl p-3">
              <p className="text-[10px] text-violet-200">বকেয়া রিটার্ন</p>
              <p className={`text-lg font-bold ${ledger.outstanding_return > 0 ? 'text-orange-200' : 'text-green-200'}`}>{formatBDT(ledger.outstanding_return)}</p>
              <p className="text-[10px] text-violet-300">মোট বিল: {formatBDT(ledger.total_return_billed)}</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white/10 rounded-xl px-2 py-2 text-center">
              <p className="text-[10px] text-violet-300">রেট/লাখ</p>
              <p className="text-xs font-bold">৳{ledger.default_rate_per_lakh}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-2 text-center">
              <p className="text-[10px] text-violet-300">মূলধন পাওয়া</p>
              <p className="text-xs font-bold">{formatBDT(ledger.capital_received)}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-2 text-center">
              <p className="text-[10px] text-violet-300">মূলধন ফেরত</p>
              <p className="text-xs font-bold">{formatBDT(ledger.capital_refunded)}</p>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex bg-white border-b border-gray-200 sticky top-0 z-10">
          {(['bills','capital'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)}
              className={`flex-1 py-3 text-sm font-semibold border-b-2 ${tab === t ? 'border-violet-600 text-violet-700' : 'border-transparent text-gray-500'}`}>
              {t === 'bills' ? 'সাপ্তাহিক বিল' : 'মূলধন লেনদেন'}
            </button>
          ))}
        </div>

        {/* Bills tab */}
        {tab === 'bills' && (
          <div className="px-4 py-3 space-y-3">
            {bills.length === 0 ? (
              <p className="text-center text-sm text-gray-400 py-12">কোনো বিল নেই</p>
            ) : bills.map(b => (
              <div key={b.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <p className="text-xs font-semibold text-gray-700">{formatWeek(b.week_start, b.week_end)}</p>
                    <p className="text-[10px] text-gray-400 mt-0.5">{b.bill_no}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {statusBadge(b.status)}
                    <span className="text-sm font-bold text-violet-700">{formatBDT(b.final_amount)}</span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1 text-center text-[10px] border-t border-gray-100 pt-2">
                  <div><p className="text-gray-400">ভিত্তি মূলধন</p><p className="font-semibold">{formatBDT(b.capital_basis)}</p></div>
                  <div><p className="text-gray-400">রেট/লাখ</p><p className="font-semibold">৳{b.applicable_rate}</p></div>
                  <div><p className="text-gray-400">বকেয়া</p><p className={`font-semibold ${b.outstanding > 0 ? 'text-orange-600' : 'text-green-600'}`}>{formatBDT(b.outstanding)}</p></div>
                </div>
                {b.adjustment_amount !== 0 && (
                  <p className="text-[10px] text-gray-500 mt-1.5">সমন্বয়: {formatBDT(b.adjustment_amount)}</p>
                )}
                {/* Actions — super_admin only */}
                {isSuperAdmin && b.status === 'draft' && (
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => handleApprove(b.id)} disabled={!!actionLoading}
                      className="flex-1 bg-violet-600 text-white text-xs font-semibold py-2 rounded-xl disabled:opacity-50">
                      {actionLoading === b.id + '_approve' ? '…' : 'অনুমোদন করুন'}
                    </button>
                    <button onClick={() => handleWaive(b.id)} disabled={!!actionLoading}
                      className="flex-1 border border-gray-300 text-gray-600 text-xs font-semibold py-2 rounded-xl disabled:opacity-50">
                      মওকুফ করুন
                    </button>
                  </div>
                )}
                {isSuperAdmin && b.status === 'approved' && (
                  <button onClick={() => navigate(`/finance/investor/${id}/pay-bill/${b.id}`)}
                    className="w-full mt-3 bg-green-600 text-white text-xs font-semibold py-2 rounded-xl">
                    পরিশোধ নথিভুক্ত করুন
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Capital tab */}
        {tab === 'capital' && (
          <div className="px-4 py-3">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">প্রারম্ভিক মূলধন</span>
                <span className="font-semibold">{formatBDT(ledger.opening_capital)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">মোট গৃহীত মূলধন</span>
                <span className="font-semibold text-green-700">+{formatBDT(ledger.capital_received)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">মোট ফেরত মূলধন</span>
                <span className="font-semibold text-red-700">-{formatBDT(ledger.capital_refunded)}</span>
              </div>
              <div className="flex justify-between text-sm border-t border-gray-200 pt-3">
                <span className="font-bold text-gray-800">বর্তমান মূলধন</span>
                <span className="font-bold text-violet-700">{formatBDT(ledger.current_capital)}</span>
              </div>
              <div className="flex justify-between text-sm border-t border-gray-200 pt-3">
                <span className="text-gray-500">প্রারম্ভিক বকেয়া রিটার্ন</span>
                <span className="font-semibold">{formatBDT(ledger.opening_unpaid_return)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">মোট অনুমোদিত রিটার্ন</span>
                <span className="font-semibold">{formatBDT(ledger.total_return_billed)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">মোট পরিশোধিত রিটার্ন</span>
                <span className="font-semibold text-green-700">-{formatBDT(ledger.total_return_paid)}</span>
              </div>
              <div className="flex justify-between text-sm border-t border-gray-200 pt-3">
                <span className="font-bold text-gray-800">বকেয়া রিটার্ন</span>
                <span className={`font-bold ${ledger.outstanding_return > 0 ? 'text-orange-600' : 'text-green-600'}`}>{formatBDT(ledger.outstanding_return)}</span>
              </div>
            </div>
            {/* Notes */}
            {ledger.notes && (
              <div className="mt-3 bg-gray-50 border border-gray-200 rounded-xl p-3">
                <p className="text-xs text-gray-500 font-semibold mb-1">নোট</p>
                <p className="text-sm text-gray-700">{ledger.notes}</p>
              </div>
            )}
          </div>
        )}

        {/* FAB for new capital txn */}
        {isSuperAdmin && (
          <div className="fixed bottom-24 right-4 flex flex-col gap-2 z-30">
            <button onClick={() => navigate(`/finance/investor/${id}/new-bill`)}
              className="bg-violet-600 text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-lg active:opacity-80">
              + বিল তৈরি
            </button>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
