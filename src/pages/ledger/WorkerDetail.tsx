import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import PartyDiary from '../../components/diary/PartyDiary'

// ── Types ─────────────────────────────────────────────────────────────────────

interface WorkerProfile {
  worker_id:      string
  party_id:       string
  worker_name:    string
  pay_type:       string
  designation:    string | null
  team:           string | null
  status:         string
  total_bill:     number
  cash_paid:      number
  advance_given:  number
  balance:        number
}

interface WorkerDetails {
  section:                  string | null
  joining_date:             string | null
  default_duty_minutes:     number | null
  overtime_rate_multiplier: number | null
}

interface WeekRow {
  week_start:           string
  week_end:             string
  daily_rate:           number
  total_days:           number
  bonus:                number
  gross_wage:           number
  regular_wage:         number
  overtime_wage:        number
  total_paid:           number
  advance_deduction:    number
  outstanding:          number
  advance_balance_total: number
  sat_minutes:          number
  sun_minutes:          number
  mon_minutes:          number
  tue_minutes:          number
  wed_minutes:          number
  thu_minutes:          number
  fri_minutes:          number
  regular_minutes:      number
  overtime_minutes:     number
}

interface MonthRow {
  month:         string
  salary:        number
  absent_deduct: number
  bonus:         number
  bill:          number
  cash_paid:     number
  balance:       number
}

interface SalaryHistoryRow {
  id:                  string
  effective_from:      string
  effective_end_date:  string | null
  salary:              number
  prev_salary:         number | null
  increment_amount:    number | null
  increment_pct:       number | null
  work_days_per_week:  number
  paid_days_per_week:  number
  reason:              string | null
  revision_type:       string
  approved_by:         string | null
  created_at:          string
  approver_name:       string | null
  created_by_name:     string | null
}

interface PaymentRow {
  entry_date:  string
  entry_type:  string
  amount_input: number
  description: string | null
  txn_no:      string
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}
function fmtNum(n: number | string) {
  return Number(n).toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

type TabKey = 'payroll' | 'salary_history' | 'payments' | 'diary'

// ── Component ─────────────────────────────────────────────────────────────────

export default function WorkerDetail() {
  const navigate          = useNavigate()
  const { id }            = useParams<{ id: string }>()
  const { profile }       = useAuth()
  const isSuperAdmin      = profile?.role === 'super_admin'

  const [activeTab, setActiveTab]           = useState<TabKey>('payroll')
  const [workerProfile, setWorkerProfile]   = useState<WorkerProfile | null>(null)
  const [workerDetails, setWorkerDetails]   = useState<WorkerDetails | null>(null)
  const [weekRows,  setWeekRows]            = useState<WeekRow[]>([])
  const [monthRows, setMonthRows]           = useState<MonthRow[]>([])
  const [salaryRows, setSalaryRows]         = useState<SalaryHistoryRow[]>([])
  const [paymentRows, setPaymentRows]       = useState<PaymentRow[]>([])
  const [loading,   setLoading]             = useState(true)
  const [error,     setError]               = useState<string | null>(null)

  // Increment modal state
  const [showIncrModal, setShowIncrModal]   = useState(false)
  const [incrSaving,    setIncrSaving]      = useState(false)
  const [incrErr,       setIncrErr]         = useState<string | null>(null)
  const [incrForm, setIncrForm] = useState({
    new_daily_wage:     '',
    effective_from:     new Date().toISOString().split('T')[0],
    work_days_per_week: '6',
    reason:             '',
    revision_type:      'increment' as string,
  })

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    const [
      { data: ledgerRows, error: ledgerErr },
      { data: wdetRows },
      { data: weeks },
      { data: months },
      { data: salary },
      { data: payments },
    ] = await Promise.all([
      supabase.from('v_worker_ledger')
        .select('worker_id, party_id, worker_name, pay_type, designation, team, status, total_bill, cash_paid, advance_given, balance')
        .eq('worker_id', id).limit(1),
      supabase.from('workers')
        .select('section, joining_date, default_duty_minutes, overtime_rate_multiplier')
        .eq('id', id).limit(1),
      supabase.from('v_weekly_wage_bill')
        .select('week_start, week_end, daily_rate, total_days, bonus, gross_wage, regular_wage, overtime_wage, total_paid, advance_deduction, outstanding, advance_balance_total, sat_minutes, sun_minutes, mon_minutes, tue_minutes, wed_minutes, thu_minutes, fri_minutes, regular_minutes, overtime_minutes')
        .eq('worker_id', id).order('week_start', { ascending: true }).limit(1000),
      supabase.from('v_monthly_payroll')
        .select('month, salary, absent_deduct, bonus, bill, cash_paid, balance')
        .eq('worker_id', id).order('month', { ascending: true }).limit(500),
      supabase.from('salary_history')
        .select(`
          id, effective_from, effective_end_date, salary, prev_salary,
          increment_amount, increment_pct, work_days_per_week, paid_days_per_week,
          reason, revision_type, approved_by, created_at,
          approver:approved_by(full_name),
          creator:created_by(full_name)
        `)
        .eq('worker_id', id)
        .order('effective_from', { ascending: false })
        .limit(100),
      // payments fetched via useEffect after ledger (needs party_id)
      Promise.resolve({ data: [] as PaymentRow[], error: null }),
    ])

    if (ledgerErr) { setError(ledgerErr.message); setLoading(false); return }

    const ledger = Array.isArray(ledgerRows) ? ledgerRows[0] ?? null : ledgerRows
    const wdet   = Array.isArray(wdetRows)   ? wdetRows[0]   ?? null : wdetRows

    setWorkerProfile(ledger as WorkerProfile)
    if (wdet) setWorkerDetails(wdet as WorkerDetails)
    setWeekRows((weeks ?? []) as WeekRow[])
    setMonthRows((months ?? []) as MonthRow[])

    // Normalize salary history (Supabase returns joined objects)
    const salaryNorm: SalaryHistoryRow[] = (salary ?? []).map((r: any) => ({
      ...r,
      approver_name:    r.approver?.full_name ?? null,
      created_by_name:  r.creator?.full_name  ?? null,
    }))
    setSalaryRows(salaryNorm)

    setPaymentRows((payments ?? []) as PaymentRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // Fetch payment transactions once we have party_id from the ledger view
  useEffect(() => {
    const partyId = (workerProfile as any)?.party_id
    if (!partyId) return
    supabase.from('transactions')
      .select('entry_date, entry_type, amount_input, description, txn_no')
      .eq('party_id', partyId)
      .in('entry_type', ['wage_payment', 'worker_advance', 'worker_bonus', 'worker_donation', 'worker_advance_adjustment'])
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })
      .limit(500)
      .then(({ data }) => { if (data) setPaymentRows(data as PaymentRow[]) })
  }, [workerProfile])

  // ── Derived ──────────────────────────────────────────────────────────────────

  const payType     = workerProfile?.pay_type ?? 'weekly'
  const balance     = Number(workerProfile?.balance ?? 0)
  const workerGets  = balance > 0
  const totalBill   = Number(workerProfile?.total_bill ?? 0)
  const totalPaid   = Number(workerProfile?.cash_paid ?? 0)
  const totalAdv    = Number(workerProfile?.advance_given ?? 0)
  const currentSalary = salaryRows.length > 0 ? salaryRows[0].salary : null

  // ── Increment save ────────────────────────────────────────────────────────────

  async function handleSaveIncrement() {
    if (!id || !workerProfile) return
    const workDays = parseInt(incrForm.work_days_per_week) || 6
    const newDaily = parseFloat(incrForm.new_daily_wage)
    if (isNaN(newDaily) || newDaily <= 0) { setIncrErr('সঠিক দৈনিক মজুরি দিন'); return }
    if (!incrForm.effective_from)          { setIncrErr('কার্যকর তারিখ দিন'); return }

    const newWeeklySal = newDaily * workDays
    setIncrSaving(true); setIncrErr(null)

    // Update previous row's effective_end_date
    if (salaryRows.length > 0) {
      const prevEffEnd = new Date(incrForm.effective_from)
      prevEffEnd.setDate(prevEffEnd.getDate() - 1)
      await supabase.from('salary_history')
        .update({ effective_end_date: prevEffEnd.toISOString().split('T')[0] })
        .eq('id', salaryRows[0].id)
    }

    const { error: insertErr } = await supabase.from('salary_history').insert({
      worker_id:          id,
      effective_from:     incrForm.effective_from,
      salary:             newWeeklySal,
      prev_salary:        currentSalary,
      work_days_per_week: workDays,
      paid_days_per_week: workDays,
      reason:             incrForm.reason || null,
      revision_type:      incrForm.revision_type,
      approved_by:        profile?.id ?? null,
      created_by:         profile?.id ?? null,
    })

    if (insertErr) { setIncrErr(insertErr.message); setIncrSaving(false); return }

    setIncrSaving(false)
    setShowIncrModal(false)
    setIncrForm({ new_daily_wage: '', effective_from: new Date().toISOString().split('T')[0], work_days_per_week: '6', reason: '', revision_type: 'increment' })
    fetchData()
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'payroll',        label: payType === 'weekly' ? 'সাপ্তাহিক' : 'মাসিক' },
    { key: 'salary_history', label: 'বেতন ইতিহাস', count: salaryRows.length },
    { key: 'payments',       label: 'পেমেন্ট', count: paymentRows.length },
    { key: 'diary',          label: '📒 ডায়েরি' },
  ]

  return (
    <MobileLayout>

      {/* ── Sticky header ── */}
      <div className="sticky top-0 z-20">

        <div className="bg-gradient-to-br from-indigo-800 via-indigo-700 to-indigo-600 text-white px-4 pt-5 pb-4">

          {/* Back + name + actions */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/workers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-indigo-200 uppercase tracking-widest font-semibold mb-0.5">
                {payType === 'weekly' ? 'শ্রমিক স্টেটমেন্ট' : 'কর্মী স্টেটমেন্ট'}
              </p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{workerProfile?.worker_name ?? '…'}</h1>
              <p className="text-xs text-indigo-200 mt-0.5">
                {payType === 'weekly' ? '👷 সাপ্তাহিক শ্রমিক' : '🧑‍💼 মাসিক কর্মী'}
                {workerProfile?.designation ? ` · ${workerProfile.designation}` : ''}
              </p>
            </div>
            <div className="flex gap-2 flex-shrink-0">
              {isSuperAdmin && !loading && (
                <button
                  onClick={() => setShowIncrModal(true)}
                  className="h-8 px-3 bg-amber-400 text-amber-900 rounded-full text-[11px] font-bold active:bg-amber-300 whitespace-nowrap"
                >
                  বেতন বৃদ্ধি
                </button>
              )}
            </div>
          </div>

          {/* Balance hero */}
          {!loading && workerProfile && (
            <>
              <div className={`rounded-2xl p-4 mb-3 ${workerGets ? 'bg-red-500/30 border border-red-400/30' : balance < 0 ? 'bg-green-500/30 border border-green-400/30' : 'bg-white/10'}`}>
                <p className="text-xs text-indigo-200 mb-1">বর্তমান বকেয়া</p>
                <p className={`text-3xl font-black tracking-tight ${workerGets ? 'text-red-200' : balance < 0 ? 'text-green-200' : 'text-white'}`}>
                  {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                </p>
                <p className={`text-xs font-semibold mt-0.5 ${workerGets ? 'text-red-300' : balance < 0 ? 'text-green-300' : 'text-indigo-200'}`}>
                  {workerGets ? 'শ্রমিক পাবে' : balance < 0 ? 'কোম্পানি পাবে' : ''}
                </p>
              </div>

              <div className="grid grid-cols-4 gap-2 mb-3">
                <StatTile label="মোট বিল"    value={formatBDT(totalBill)} color="text-red-200" />
                <StatTile label="পরিশোধিত"   value={formatBDT(totalPaid)} color="text-green-200" />
                <StatTile label="অগ্রিম"      value={totalAdv > 0 ? formatBDT(totalAdv) : '—'} color="text-blue-200" />
                {currentSalary ? (
                  <StatTile label="বর্তমান বেতন" value={formatBDT(currentSalary)} color="text-amber-200" />
                ) : (
                  <StatTile label="বকেয়া" value={balance !== 0 ? formatBDT(Math.abs(balance)) : '—'} color={workerGets ? 'text-red-200' : 'text-green-200'} />
                )}
              </div>
            </>
          )}
        </div>

        {/* Tab bar */}
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {tabs.map(t => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              className={`flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                activeTab === t.key
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-500'
              }`}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className={`text-[10px] ${activeTab === t.key ? 'text-indigo-200' : 'text-gray-400'}`}>
                  ({t.count})
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* ── Body ── */}
      <div className="px-3 pt-3 pb-8 space-y-2">

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-indigo-600 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : activeTab === 'payroll' ? (
          payType === 'weekly' ? (
            <WeeklyPayrollTab weekRows={weekRows} balance={balance} workerGets={workerGets} totalBill={totalBill} totalPaid={totalPaid} />
          ) : (
            <MonthlyPayrollTab monthRows={monthRows} balance={balance} workerGets={workerGets} totalBill={totalBill} totalPaid={totalPaid} />
          )

        ) : activeTab === 'salary_history' ? (
          <SalaryHistoryTab rows={salaryRows} isSuperAdmin={isSuperAdmin} onAddIncrement={() => setShowIncrModal(true)} />

        ) : activeTab === 'diary' ? (
          <PartyDiary partyId={workerProfile?.party_id ?? ''} accentColor="indigo" contextLabel="শ্রমিক" partyName={workerProfile?.worker_name} />

        ) : (
          <PaymentsTab rows={paymentRows} />
        )}
      </div>

      {/* ── Salary Increment Modal (full-screen) ── */}
      {showIncrModal && workerProfile && (() => {
        const workDays       = parseInt(incrForm.work_days_per_week) || 6
        const curDaily       = currentSalary ? currentSalary / (salaryRows[0]?.work_days_per_week || 6) : 0
        const curWeekly      = currentSalary ?? 0
        const newDaily       = parseFloat(incrForm.new_daily_wage) || 0
        const newWeekly      = newDaily * workDays
        const dailyDiff      = newDaily - curDaily
        const pct            = curDaily > 0 ? (dailyDiff / curDaily * 100) : 0
        const weeklyExtra    = newWeekly - curWeekly
        const hasStats       = newDaily > 0 && curDaily > 0

        return (
          <div className="fixed inset-0 z-[70] bg-white overflow-y-auto flex flex-col">

            {/* Blue header */}
            <div className="bg-gradient-to-r from-blue-700 to-blue-500 text-white px-4 pt-5 pb-4 flex-shrink-0">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => { setShowIncrModal(false); setIncrErr(null) }}
                  className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <h1 className="text-base font-bold">বেতন বৃদ্ধি করুন</h1>
              </div>
            </div>

            <div className="flex-1 px-4 py-4 space-y-4">

              {/* Worker info card */}
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
                <div className="flex items-start gap-3">
                  <div className="w-12 h-12 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                    </svg>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-gray-900 text-base leading-tight">{workerProfile.worker_name}</p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {workerProfile.designation ?? 'শ্রমিক'}
                          {workerDetails?.section ? ` · ${workerDetails.section}` : ''}
                        </p>
                      </div>
                      {workerDetails?.joining_date && (
                        <div className="text-right flex-shrink-0">
                          <p className="text-[10px] text-gray-400">যোগদান</p>
                          <p className="text-xs font-semibold text-gray-600">
                            {new Date(workerDetails.joining_date).toLocaleDateString('bn-BD', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Current vs New wage comparison */}
              <div className="grid grid-cols-2 gap-3">
                {/* Current */}
                <div className="bg-gray-50 rounded-2xl p-3 border border-gray-200">
                  <p className="text-[11px] text-gray-500 mb-1">বর্তমান দৈনিক মজুরি</p>
                  <p className="text-xl font-black text-gray-800">
                    {curDaily > 0 ? `৳${curDaily.toLocaleString('bn-BD', { maximumFractionDigits: 0 })}` : '—'}
                  </p>
                  <div className="mt-2 pt-2 border-t border-gray-200">
                    <p className="text-[10px] text-gray-400">বর্তমান সাপ্তাহিক মজুরি</p>
                    <p className="text-sm font-bold text-gray-700">
                      {curWeekly > 0 ? `৳${curWeekly.toLocaleString('bn-BD', { maximumFractionDigits: 0 })}` : '—'}
                    </p>
                  </div>
                </div>
                {/* New */}
                <div className="bg-blue-50 rounded-2xl p-3 border border-blue-200">
                  <p className="text-[11px] text-blue-700 mb-1 font-semibold">নতুন দৈনিক মজুরি *</p>
                  <input
                    type="number"
                    value={incrForm.new_daily_wage}
                    onChange={e => setIncrForm(f => ({ ...f, new_daily_wage: e.target.value }))}
                    className="w-full bg-white border border-blue-300 rounded-xl px-2 py-1.5 text-base font-bold text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
                    placeholder="0"
                    inputMode="numeric"
                  />
                  <div className="mt-2 pt-2 border-t border-blue-200">
                    <p className="text-[10px] text-blue-500">নতুন সাপ্তাহিক মজুরি</p>
                    <p className="text-sm font-bold text-blue-700">
                      {newWeekly > 0 ? `৳${newWeekly.toLocaleString('bn-BD', { maximumFractionDigits: 0 })}` : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Effective date */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">কার্যকর হওয়ার তারিখ *</label>
                <input
                  type="date"
                  value={incrForm.effective_from}
                  onChange={e => setIncrForm(f => ({ ...f, effective_from: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300"
                />
              </div>

              {/* Reason */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-2">বেতন বৃদ্ধির কারণ *</label>
                <textarea
                  value={incrForm.reason}
                  onChange={e => setIncrForm(f => ({ ...f, reason: e.target.value }))}
                  rows={2}
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 resize-none"
                  placeholder="কারণ লিখুন…"
                />
              </div>

              {/* Stats box */}
              {hasStats && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <svg className="w-4 h-4 text-amber-600" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
                    </svg>
                    <span className="text-sm font-bold text-amber-800">বৃদ্ধির পরিসংখ্যান</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-[11px] text-amber-600 mb-1">দৈনিক বৃদ্ধি</p>
                      <p className={`text-base font-black ${dailyDiff >= 0 ? 'text-amber-800' : 'text-red-700'}`}>
                        {dailyDiff >= 0 ? '৳' : '−৳'}{Math.abs(dailyDiff).toLocaleString('bn-BD', { maximumFractionDigits: 0 })}
                      </p>
                    </div>
                    <div className="border-x border-amber-200">
                      <p className="text-[11px] text-amber-600 mb-1">বৃদ্ধির হার</p>
                      <p className={`text-base font-black ${pct >= 0 ? 'text-amber-800' : 'text-red-700'}`}>
                        {pct >= 0 ? '' : '−'}{Math.abs(pct).toFixed(0)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-amber-600 mb-1 leading-tight">সাপ্তাহিক অতিরিক্ত ({workDays} দিন)</p>
                      <p className={`text-base font-black ${weeklyExtra >= 0 ? 'text-amber-800' : 'text-red-700'}`}>
                        {weeklyExtra >= 0 ? '৳' : '−৳'}{Math.abs(weeklyExtra).toLocaleString('bn-BD', { maximumFractionDigits: 0 })}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {incrErr && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
                  {incrErr}
                </div>
              )}

              {/* Confirm button */}
              <button
                onClick={handleSaveIncrement}
                disabled={incrSaving}
                className="w-full bg-teal-600 text-white rounded-2xl py-4 font-bold text-sm flex items-center justify-center gap-2 active:bg-teal-700 disabled:opacity-50"
              >
                {incrSaving ? (
                  <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> সংরক্ষণ হচ্ছে…</>
                ) : (
                  <><svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg> বেতন বৃদ্ধি নিশ্চিত করুন</>
                )}
              </button>

              {/* Super admin note */}
              <div className="flex items-center justify-center gap-2 pb-4">
                <span className="w-5 h-5 bg-blue-600 text-white rounded-full text-[10px] font-black flex items-center justify-center flex-shrink-0">৩</span>
                <span className="text-xs text-gray-400">বেতনবৃদ্ধি (শুধু সুপার এডমিন)</span>
              </div>

            </div>
          </div>
        )
      })()}

    </MobileLayout>
  )
}

// ── Weekly Payroll Tab ────────────────────────────────────────────────────────

const DAY_LABELS = ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক']
const DAY_MINUTE_KEYS: (keyof WeekRow)[] = ['sat_minutes','sun_minutes','mon_minutes','tue_minutes','wed_minutes','thu_minutes','fri_minutes']

function minToHour(m: number) {
  if (!m) return '—'
  const h = Math.floor(m / 60), mn = m % 60
  return mn > 0 ? `${h}h${mn}m` : `${h}h`
}

function WeeklyPayrollTab({ weekRows, balance, workerGets, totalBill, totalPaid }: {
  weekRows: WeekRow[]; balance: number; workerGets: boolean; totalBill: number; totalPaid: number
}) {
  if (weekRows.length === 0) return (
    <div className="text-center py-16 text-gray-400">
      <p className="text-4xl mb-3">📋</p>
      <p className="text-sm">কোনো হাজিরা নেই</p>
    </div>
  )

  return (
    <>
      {weekRows.map((r, idx) => {
        const outstanding = Number(r.outstanding ?? 0)
        const workerOwed  = outstanding > 0
        const prevRow     = idx > 0 ? weekRows[idx - 1] : null
        const showYear    = !prevRow || new Date(prevRow.week_start).getFullYear() !== new Date(r.week_start).getFullYear()

        return (
          <div key={r.week_start}>

            {showYear && (
              <div className="flex items-center gap-2 pt-2 pb-1">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                  {new Date(r.week_start).toLocaleDateString('bn-BD', { year: 'numeric' })}
                </span>
                <div className="flex-1 h-px bg-gray-200" />
              </div>
            )}

            <div className={`rounded-2xl border overflow-hidden shadow-sm bg-white ${workerOwed ? 'border-red-200' : outstanding < 0 ? 'border-green-200' : 'border-gray-200'}`}>

              {/* Header strip */}
              <div className="bg-indigo-50 px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-base">📅</span>
                  <span className="text-xs font-bold text-indigo-700">
                    {fmtDate(r.week_start)} – {fmtDate(r.week_end)}
                  </span>
                </div>
                <span className="flex-shrink-0 bg-indigo-100 text-indigo-700 text-xs font-bold px-3 py-1 rounded-full">
                  {fmtNum(Number(r.total_days))} দিন
                </span>
              </div>

              {/* Day-by-day attendance dots */}
              <div className="px-4 pt-2.5 pb-1 grid grid-cols-7 gap-1">
                {DAY_MINUTE_KEYS.map((k, i) => {
                  const mins = Number(r[k] ?? 0)
                  return (
                    <div key={i} className="flex flex-col items-center gap-0.5">
                      <span className="text-[9px] text-gray-400">{DAY_LABELS[i]}</span>
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[9px] font-bold ${
                        mins > 0 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-300'
                      }`}>
                        {mins > 0 ? '✓' : '✗'}
                      </div>
                      {mins > 0 && <span className="text-[8px] text-gray-400">{minToHour(mins)}</span>}
                    </div>
                  )
                })}
              </div>

              <div className="px-4 py-3 space-y-2.5">
                <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                  <CalcRow
                    label={`নিয়মিত মজুরি`}
                    value={formatBDT(Number(r.regular_wage))}
                    valueClass="text-gray-700"
                  />
                  {Number(r.overtime_wage ?? 0) > 0 && (
                    <CalcRow label="ওভারটাইম" value={`+ ${formatBDT(Number(r.overtime_wage))}`} valueClass="text-orange-600 font-semibold" />
                  )}
                  {Number(r.bonus ?? 0) > 0 && (
                    <CalcRow label="বোনাস" value={`+ ${formatBDT(Number(r.bonus))}`} valueClass="text-green-600 font-semibold" />
                  )}
                  <div className="border-t border-gray-200 pt-1.5 mt-1">
                    <CalcRow label="মোট বিল" value={formatBDT(Number(r.gross_wage))} valueClass="font-black text-sm text-red-700" labelClass="font-semibold text-gray-700" />
                  </div>
                  {Number(r.total_paid ?? 0) > 0 && (
                    <CalcRow label="নগদ পরিশোধ" value={`− ${formatBDT(Number(r.total_paid))}`} valueClass="text-green-700 font-semibold" />
                  )}
                  {Number(r.advance_deduction ?? 0) > 0 && (
                    <CalcRow label="অগ্রিম কর্তন" value={`− ${formatBDT(Number(r.advance_deduction))}`} valueClass="text-blue-700 font-semibold" />
                  )}
                </div>

                <div className={`flex items-center justify-between pt-2 border-t ${workerOwed ? 'border-red-100' : 'border-green-100'}`}>
                  <p className="text-[10px] text-gray-400">এই সপ্তাহের ব্যালেন্স</p>
                  <div className="text-right">
                    <span className={`text-sm font-black ${workerOwed ? 'text-red-700' : outstanding < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                      {outstanding === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(outstanding))}
                    </span>
                    {outstanding !== 0 && (
                      <span className={`ml-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${workerOwed ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                        {workerOwed ? 'শ্রমিক পাবে' : 'অগ্রিম'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      })}

      <ClosingCard balance={balance} workerGets={workerGets} totalBill={totalBill} totalPaid={totalPaid} rowCount={weekRows.length} label="সপ্তাহ" />
    </>
  )
}

// ── Monthly Payroll Tab ────────────────────────────────────────────────────────

function MonthlyPayrollTab({ monthRows, balance, workerGets, totalBill, totalPaid }: {
  monthRows: MonthRow[]; balance: number; workerGets: boolean; totalBill: number; totalPaid: number
}) {
  if (monthRows.length === 0) return (
    <div className="text-center py-16 text-gray-400">
      <p className="text-4xl mb-3">📋</p>
      <p className="text-sm">কোনো হাজিরা নেই</p>
    </div>
  )

  return (
    <>
      {monthRows.map((r, idx) => {
        const bal          = Number(r.balance ?? 0)
        const owedToWorker = bal > 0
        const prevRow      = idx > 0 ? monthRows[idx - 1] : null
        const showYear     = !prevRow || new Date(prevRow.month).getFullYear() !== new Date(r.month).getFullYear()

        return (
          <div key={r.month}>
            {showYear && (
              <div className="flex items-center gap-2 pt-2 pb-1">
                <div className="flex-1 h-px bg-gray-200" />
                <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                  {new Date(r.month).toLocaleDateString('bn-BD', { year: 'numeric' })}
                </span>
                <div className="flex-1 h-px bg-gray-200" />
              </div>
            )}

            <div className={`rounded-2xl border overflow-hidden shadow-sm bg-white ${owedToWorker ? 'border-red-200' : bal < 0 ? 'border-green-200' : 'border-gray-200'}`}>
              <div className="bg-indigo-50 px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-base">🗓️</span>
                  <div>
                    <span className="text-xs font-bold text-indigo-700">{fmtMonth(r.month)}</span>
                    <p className="text-[10px] text-gray-400 mt-0.5">মাসিক বেতন</p>
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 space-y-2.5">
                <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                  <CalcRow label="মূল বেতন" value={formatBDT(Number(r.salary))} valueClass="text-gray-700" />
                  {Number(r.absent_deduct ?? 0) > 0 && (
                    <CalcRow label="অনুপস্থিতি কর্তন" value={`− ${formatBDT(Number(r.absent_deduct))}`} valueClass="text-red-600 font-semibold" />
                  )}
                  {Number(r.bonus ?? 0) > 0 && (
                    <CalcRow label="বোনাস" value={`+ ${formatBDT(Number(r.bonus))}`} valueClass="text-green-600 font-semibold" />
                  )}
                  <div className="border-t border-gray-200 pt-1.5 mt-1">
                    <CalcRow label="মোট বিল" value={formatBDT(Number(r.bill))} valueClass="font-black text-sm text-red-700" labelClass="font-semibold text-gray-700" />
                  </div>
                  {Number(r.cash_paid ?? 0) > 0 && (
                    <CalcRow label="নগদ পরিশোধ" value={`− ${formatBDT(Number(r.cash_paid))}`} valueClass="text-green-700 font-semibold" />
                  )}
                </div>

                <div className={`flex items-center justify-between pt-2 border-t ${owedToWorker ? 'border-red-100' : 'border-green-100'}`}>
                  <p className="text-[10px] text-gray-400">এই মাসের ব্যালেন্স</p>
                  <div className="text-right">
                    <span className={`text-sm font-black ${owedToWorker ? 'text-red-700' : bal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                      {bal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(bal))}
                    </span>
                    {bal !== 0 && (
                      <span className={`ml-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${owedToWorker ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                        {owedToWorker ? 'শ্রমিক পাবে' : 'কোম্পানি পাবে'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )
      })}

      <ClosingCard balance={balance} workerGets={workerGets} totalBill={totalBill} totalPaid={totalPaid} rowCount={monthRows.length} label="মাস" />
    </>
  )
}

// ── Salary History Tab ────────────────────────────────────────────────────────

function SalaryHistoryTab({ rows, isSuperAdmin, onAddIncrement }: {
  rows: SalaryHistoryRow[]; isSuperAdmin: boolean; onAddIncrement: () => void
}) {
  if (rows.length === 0) return (
    <div className="text-center py-16 text-gray-400">
      <p className="text-4xl mb-3">💰</p>
      <p className="text-sm mb-4">কোনো বেতন ইতিহাস নেই</p>
      {isSuperAdmin && (
        <button onClick={onAddIncrement} className="px-4 py-2 bg-indigo-600 text-white text-xs rounded-xl font-semibold">
          প্রথম বেতন যোগ করুন
        </button>
      )}
    </div>
  )

  const revisionLabel: Record<string, string> = {
    initial:    'প্রারম্ভিক',
    increment:  'বৃদ্ধি',
    correction: 'সংশোধন',
    decrement:  'হ্রাস',
  }
  const revisionColor: Record<string, string> = {
    initial:    'bg-blue-100 text-blue-700',
    increment:  'bg-green-100 text-green-700',
    correction: 'bg-amber-100 text-amber-700',
    decrement:  'bg-red-100 text-red-700',
  }

  return (
    <div className="space-y-3">
      {/* Timeline */}
      {rows.map((r, idx) => {
        const isActive = !r.effective_end_date
        const incrAmt  = Number(r.increment_amount ?? 0)
        const incrPct  = Number(r.increment_pct ?? 0)

        return (
          <div key={r.id} className="flex gap-3">
            {/* Timeline line */}
            <div className="flex flex-col items-center w-6 flex-shrink-0">
              <div className={`w-3 h-3 rounded-full border-2 mt-1.5 ${isActive ? 'bg-green-500 border-green-600' : 'bg-gray-300 border-gray-400'}`} />
              {idx < rows.length - 1 && <div className="w-0.5 flex-1 bg-gray-200 mt-1" />}
            </div>

            {/* Card */}
            <div className={`flex-1 rounded-2xl border overflow-hidden shadow-sm bg-white mb-1 ${isActive ? 'border-green-200' : 'border-gray-200'}`}>
              <div className={`px-4 py-2.5 flex items-center justify-between ${isActive ? 'bg-green-50' : 'bg-gray-50'}`}>
                <div>
                  <span className="text-xs font-bold text-gray-700">{fmtDate(r.effective_from)}</span>
                  {r.effective_end_date && (
                    <span className="text-[10px] text-gray-400"> – {fmtDate(r.effective_end_date)}</span>
                  )}
                  {isActive && <span className="ml-2 text-[10px] font-bold text-green-600 bg-green-100 px-2 py-0.5 rounded-full">চলমান</span>}
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${revisionColor[r.revision_type] ?? 'bg-gray-100 text-gray-600'}`}>
                  {revisionLabel[r.revision_type] ?? r.revision_type}
                </span>
              </div>

              <div className="px-4 py-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xl font-black text-gray-900">{formatBDT(r.salary)}</span>
                  {r.prev_salary && incrAmt !== 0 && (
                    <div className="text-right">
                      <span className={`text-sm font-bold ${incrAmt > 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {incrAmt > 0 ? '+' : ''}{formatBDT(incrAmt)}
                      </span>
                      <span className={`ml-1 text-xs ${incrAmt > 0 ? 'text-green-500' : 'text-red-500'}`}>
                        ({incrPct > 0 ? '+' : ''}{incrPct.toFixed(1)}%)
                      </span>
                    </div>
                  )}
                </div>

                {r.prev_salary && (
                  <p className="text-[10px] text-gray-400 mb-1">আগের বেতন: {formatBDT(r.prev_salary)}</p>
                )}

                <div className="text-[10px] text-gray-500 space-y-0.5">
                  <p>সাপ্তাহিক: {r.work_days_per_week} দিন কাজ, {r.paid_days_per_week} দিন বেতন</p>
                  <p>দৈনিক হার: {formatBDT(r.salary / (r.work_days_per_week || 6))}</p>
                  {r.reason && <p className="text-indigo-600 mt-1">কারণ: {r.reason}</p>}
                  {r.approver_name && <p>অনুমোদনকারী: {r.approver_name}</p>}
                </div>
              </div>
            </div>
          </div>
        )
      })}

      {isSuperAdmin && (
        <button
          onClick={onAddIncrement}
          className="w-full border-2 border-dashed border-indigo-200 rounded-2xl py-3.5 text-sm font-semibold text-indigo-500 active:bg-indigo-50"
        >
          + নতুন বেতন বৃদ্ধি যোগ করুন
        </button>
      )}
    </div>
  )
}

// ── Payments Tab ──────────────────────────────────────────────────────────────

function PaymentsTab({ rows }: { rows: PaymentRow[] }) {
  if (rows.length === 0) return (
    <div className="text-center py-16 text-gray-400">
      <p className="text-4xl mb-3">💸</p>
      <p className="text-sm">কোনো পেমেন্ট নেই</p>
    </div>
  )

  const typeLabel: Record<string, string> = {
    wage_payment:              'মজুরি পরিশোধ',
    worker_advance:            'অগ্রিম',
    worker_bonus:              'বোনাস',
    worker_donation:           'অনুদান',
    worker_advance_adjustment: 'অগ্রিম সমন্বয়',
  }
  const typeColor: Record<string, string> = {
    wage_payment:              'bg-green-100 text-green-700',
    worker_advance:            'bg-blue-100 text-blue-700',
    worker_bonus:              'bg-amber-100 text-amber-700',
    worker_donation:           'bg-purple-100 text-purple-700',
    worker_advance_adjustment: 'bg-gray-100 text-gray-700',
  }

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.txn_no} className="bg-white rounded-2xl border border-gray-200 shadow-sm px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${typeColor[r.entry_type] ?? 'bg-gray-100 text-gray-600'}`}>
              {typeLabel[r.entry_type] ?? r.entry_type}
            </span>
            <p className="text-xs text-gray-500 mt-1">{fmtDate(r.entry_date)}</p>
            {r.description && <p className="text-[10px] text-gray-400 mt-0.5">{r.description}</p>}
          </div>
          <div className="text-right">
            <span className="text-sm font-black text-gray-900">{formatBDT(Number(r.amount_input))}</span>
            <p className="text-[10px] text-gray-400 mt-0.5">{r.txn_no}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Shared Sub-components ─────────────────────────────────────────────────────

function ClosingCard({ balance, workerGets, totalBill, totalPaid, rowCount, label }: {
  balance: number; workerGets: boolean; totalBill: number; totalPaid: number; rowCount: number; label: string
}) {
  return (
    <div className={`rounded-2xl p-4 mt-2 border ${workerGets ? 'bg-red-50 border-red-200' : balance < 0 ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
      <p className="text-xs text-gray-500 font-semibold mb-3">সমাপনী হিসাব</p>
      <div className="space-y-1.5 mb-3">
        <CalcRow label="মোট বিল"    value={formatBDT(totalBill)} valueClass="text-red-700 font-bold" />
        <CalcRow label="মোট পরিশোধ" value={`− ${formatBDT(totalPaid)}`} valueClass="text-green-700 font-semibold" />
      </div>
      <div className={`border-t pt-3 flex items-center justify-between ${workerGets ? 'border-red-200' : 'border-green-200'}`}>
        <div>
          <p className={`text-xl font-black ${workerGets ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
            {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
          </p>
          <p className={`text-xs font-semibold ${workerGets ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
            {workerGets ? 'শ্রমিক পাবে' : balance < 0 ? 'কোম্পানি পাবে' : ''}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-bold text-gray-700">{rowCount}টি</p>
          <p className="text-[10px] text-gray-400">মোট {label}</p>
        </div>
      </div>
    </div>
  )
}

function StatTile({ label, value, color = 'text-white' }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-white/15 rounded-xl px-2 py-2.5">
      <p className="text-[9px] text-indigo-200 mb-0.5 leading-tight">{label}</p>
      <p className={`text-xs font-black ${color} leading-tight`}>{value}</p>
    </div>
  )
}

function CalcRow({ label, value, valueClass = 'text-gray-700', labelClass = 'text-gray-500' }: {
  label: string; value: string; valueClass?: string; labelClass?: string
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={`text-xs ${labelClass}`}>{label}</span>
      <span className={`text-xs text-right ${valueClass}`}>{value}</span>
    </div>
  )
}
