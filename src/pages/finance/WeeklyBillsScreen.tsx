import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface BillRow {
  id: string
  bill_no: string
  investor_id: string
  investor_name: string
  investor_code: string
  week_start: string
  week_end: string
  capital_basis: number
  applicable_rate: number
  calculated_amount: number
  final_amount: number
  status: string
  total_paid: number
  outstanding: number
  factory_status: string | null
}

function dhakaWeekStart(): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  const dow = d.getDay()
  const offset = dow === 6 ? 0 : -(dow + 1)
  d.setDate(d.getDate() + offset)
  return d.toLocaleDateString('en-CA')
}

function statusBadge(status: string) {
  const map: Record<string, string> = {
    draft: 'bg-gray-100 text-gray-600',
    pending_approval: 'bg-orange-100 text-orange-700',
    approved: 'bg-blue-100 text-blue-700',
    partially_paid: 'bg-yellow-100 text-yellow-700',
    paid: 'bg-green-100 text-green-700',
    waived: 'bg-purple-100 text-purple-700',
    cancelled: 'bg-red-100 text-red-700',
  }
  const labels: Record<string, string> = {
    draft: 'খসড়া', pending_approval: 'অনুমোদন বাকি', approved: 'অনুমোদিত',
    partially_paid: 'আংশিক', paid: 'পরিশোধিত', waived: 'মওকুফ', cancelled: 'বাতিল',
  }
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${map[status] ?? 'bg-gray-100 text-gray-500'}`}>{labels[status] ?? status}</span>
}

export default function WeeklyBillsScreen() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [bills, setBills] = useState<BillRow[]>([])
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)
  const [selectedWeek, setSelectedWeek] = useState(() => dhakaWeekStart())
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  const fetchBills = useCallback(async () => {
    setLoading(true)
    setError(null)
    let q = supabase.from('v_investor_weekly_bills').select('*').order('week_start', { ascending: false }).order('investor_name')
    if (selectedWeek) q = q.eq('week_start', selectedWeek)
    const { data, error: err } = await q
    if (err) { setError(err.message); setLoading(false); return }
    setBills((data ?? []) as BillRow[])
    setLoading(false)
  }, [selectedWeek])

  useEffect(() => { fetchBills() }, [fetchBills])

  async function handleGenerate() {
    if (!isSuperAdmin) return
    setGenerating(true)
    const { data, error: err } = await supabase.rpc('fn_generate_weekly_investor_bills', {
      p_week_start: selectedWeek,
    })
    setGenerating(false)
    if (err) { showToast('বিল তৈরিতে সমস্যা: ' + err.message, false); return }
    showToast(`${data}টি নতুন বিল তৈরি হয়েছে ✓`, true)
    fetchBills()
  }

  async function handleApproveAll() {
    if (!isSuperAdmin) return
    const draftBills = bills.filter(b => b.status === 'draft')
    if (draftBills.length === 0) { showToast('অনুমোদনযোগ্য কোনো বিল নেই', false); return }
    setActionLoading('bulk_approve')
    let approved = 0
    for (const b of draftBills) {
      const { error: err } = await supabase.rpc('fn_approve_investor_bill', { p_bill_id: b.id, p_note: 'বাল্ক অনুমোদন' })
      if (!err) approved++
    }
    setActionLoading(null)
    showToast(`${approved}টি বিল অনুমোদিত হয়েছে ✓`, true)
    fetchBills()
  }

  async function handleApproveSingle(billId: string) {
    setActionLoading(billId)
    const { error: err } = await supabase.rpc('fn_approve_investor_bill', { p_bill_id: billId, p_note: null })
    setActionLoading(null)
    if (err) { showToast('অনুমোদন ব্যর্থ: ' + err.message, false); return }
    showToast('বিল অনুমোদিত ✓', true)
    fetchBills()
  }

  const filtered = filterStatus === 'all' ? bills : bills.filter(b => b.status === filterStatus)
  const totalBilled = filtered.reduce((s, b) => s + b.final_amount, 0)
  const totalPaid = filtered.reduce((s, b) => s + b.total_paid, 0)
  const totalOutstanding = filtered.reduce((s, b) => s + b.outstanding, 0)

  // Previous weeks (Saturday start)
  function prevWeek(wk: string) {
    const d = new Date(wk)
    d.setDate(d.getDate() - 7)
    return d.toLocaleDateString('en-CA')
  }
  function nextWeek(wk: string) {
    const d = new Date(wk)
    d.setDate(d.getDate() + 7)
    return d.toLocaleDateString('en-CA')
  }
  function weekLabel(wk: string) {
    const s = new Date(wk)
    const e = new Date(wk); e.setDate(e.getDate() + 6)
    return s.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) + ' – ' +
           e.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
  }

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {toast && <div className={`fixed top-4 inset-x-4 z-50 py-3 px-4 rounded-2xl text-white text-sm font-semibold text-center shadow-xl ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>{toast.msg}</div>}

        {/* Header */}
        <div className="bg-gradient-to-r from-violet-700 to-violet-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/finance')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <h1 className="text-base font-bold flex-1">সাপ্তাহিক বিনিয়োগকারী বিল</h1>
          </div>

          {/* Week navigator */}
          <div className="flex items-center justify-between bg-white/15 rounded-xl px-3 py-2 mb-3">
            <button onClick={() => setSelectedWeek(prevWeek(selectedWeek))} className="text-white/70 p-1 active:text-white">◀</button>
            <span className="text-sm font-semibold">{weekLabel(selectedWeek)}</span>
            <button onClick={() => setSelectedWeek(nextWeek(selectedWeek))} className="text-white/70 p-1 active:text-white">▶</button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'মোট বিল',    value: formatBDT(totalBilled),      color: '' },
              { label: 'পরিশোধিত',  value: formatBDT(totalPaid),        color: 'text-green-200' },
              { label: 'বকেয়া',    value: formatBDT(totalOutstanding), color: 'text-orange-200' },
            ].map(c => (
              <div key={c.label} className="bg-white/15 rounded-xl px-2 py-2 text-center">
                <p className="text-[10px] text-violet-200">{c.label}</p>
                <p className={`text-xs font-bold ${c.color}`}>{c.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Controls */}
        <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
          <div className="flex gap-2 overflow-x-auto scrollbar-none">
            {(['all','draft','approved','partially_paid','paid','waived'] as const).map(s => (
              <button key={s} onClick={() => setFilterStatus(s)}
                className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-semibold ${filterStatus === s ? 'bg-violet-700 text-white' : 'bg-gray-100 text-gray-600'}`}>
                {s === 'all' ? 'সব' : s === 'draft' ? 'খসড়া' : s === 'approved' ? 'অনুমোদিত' : s === 'partially_paid' ? 'আংশিক' : s === 'paid' ? 'পরিশোধিত' : 'মওকুফ'}
              </button>
            ))}
          </div>

          {isSuperAdmin && (
            <div className="flex gap-2">
              <button onClick={handleGenerate} disabled={generating || loading}
                className="flex-1 bg-violet-700 text-white text-xs font-bold py-2 rounded-xl disabled:opacity-50">
                {generating ? 'তৈরি হচ্ছে…' : '⚡ এই সপ্তাহের বিল তৈরি করুন'}
              </button>
              {bills.some(b => b.status === 'draft') && (
                <button onClick={handleApproveAll} disabled={!!actionLoading}
                  className="flex-1 bg-green-600 text-white text-xs font-bold py-2 rounded-xl disabled:opacity-50">
                  {actionLoading === 'bulk_approve' ? '…' : '✓ সব অনুমোদন করুন'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bills list */}
        <div className="px-4 py-3 space-y-3">
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" /></div>
          ) : error ? (
            <div className="text-center py-12">
              <p className="text-sm text-red-500">{error}</p>
              <p className="text-xs text-gray-400 mt-1">মাইগ্রেশন 025–027 চালান</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <p className="text-4xl mb-3">📋</p>
              <p className="text-sm">কোনো বিল নেই</p>
              {isSuperAdmin && <p className="text-xs mt-1">উপরের বোতামে ক্লিক করে বিল তৈরি করুন</p>}
            </div>
          ) : filtered.map(b => (
            <div key={b.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <p className="text-sm font-bold text-gray-800">{b.investor_name}</p>
                  <p className="text-[10px] text-gray-400">{b.investor_code} · {b.bill_no}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {statusBadge(b.status)}
                  <span className="text-sm font-bold text-violet-700">{formatBDT(b.final_amount)}</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1 text-center text-[10px] border-t border-gray-100 pt-2">
                <div><p className="text-gray-400">ভিত্তি মূলধন</p><p className="font-semibold">{formatBDT(b.capital_basis)}</p></div>
                <div><p className="text-gray-400">রেট/লাখ</p><p className="font-semibold">৳{b.applicable_rate}</p></div>
                <div><p className="text-gray-400">বকেয়া</p><p className={`font-semibold ${b.outstanding > 0 ? 'text-orange-600' : 'text-gray-500'}`}>{formatBDT(b.outstanding)}</p></div>
              </div>
              {isSuperAdmin && b.status === 'draft' && (
                <button onClick={() => handleApproveSingle(b.id)} disabled={!!actionLoading}
                  className="w-full mt-3 bg-violet-600 text-white text-xs font-bold py-2 rounded-xl disabled:opacity-50">
                  {actionLoading === b.id ? '…' : 'অনুমোদন করুন'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </MobileLayout>
  )
}
