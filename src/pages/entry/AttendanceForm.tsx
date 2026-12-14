import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface SalaryHistory {
  worker_id: string
  effective_from: string
  salary: number
  work_days_per_week: number
  paid_days_per_week: number
}

interface Worker {
  id: string
  party_id: string
  party_name: string
  pay_type: string
  salaryRows: SalaryHistory[]
}

interface PaymentAccount {
  id: string
  name: string
  type: string
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function nearestSaturday(): string {
  const d = new Date(todayDhaka())
  const day = d.getDay()
  const diff = day >= 6 ? 0 : -(day + 1)
  d.setDate(d.getDate() + diff)
  return d.toLocaleDateString('en-CA')
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + days)
  return d.toLocaleDateString('en-CA')
}

function firstOfMonth(dateStr: string): string {
  const d = new Date(dateStr)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

/** Returns the salary row effective as of a given date (most recent with effective_from ≤ asOf). */
function getEffectiveSalary(rows: SalaryHistory[], asOf: string): SalaryHistory | null {
  const eligible = rows.filter(r => r.effective_from <= asOf)
  if (eligible.length === 0) return null
  return eligible.reduce((best, r) => r.effective_from > best.effective_from ? r : best)
}

function formatBDT(n: number): string {
  return '৳' + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function AttendanceForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()

  const [tab, setTab] = useState<'weekly' | 'monthly'>('weekly')

  // ── Worker data ──
  const [weeklyWorkers, setWeeklyWorkers] = useState<Worker[]>([])
  const [monthlyWorkers, setMonthlyWorkers] = useState<Worker[]>([])
  const [paymentAccounts, setPaymentAccounts] = useState<PaymentAccount[]>([])

  // ── Weekly attendance fields ──
  const [wWorkerId, setWWorkerId] = useState('')
  const [weekStart, setWeekStart] = useState(nearestSaturday())
  const [weekEndOverride, setWeekEndOverride] = useState(addDays(nearestSaturday(), 6))
  const [daysWorked, setDaysWorked] = useState('')
  const [fridayExtra, setFridayExtra] = useState('0')
  const [wBonus, setWBonus] = useState('0')

  // ── Monthly attendance fields ──
  const [monthlyWorkers2, setMonthlyWorkers2] = useState<Worker[]>([])
  const [mWorkerId, setMWorkerId] = useState('')
  const [month, setMonth] = useState(firstOfMonth(todayDhaka()))
  const [absentDays, setAbsentDays] = useState('0')
  const [mBonus, setMBonus] = useState('0')

  // ── Save state ──
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [closedUpTo, setClosedUpTo] = useState<string | null>(null)

  // ── Payment phase (after attendance saved) ──
  const [paymentPhase, setPaymentPhase] = useState(false)
  const [savedPartyId, setSavedPartyId] = useState('')
  const [thisWeekBill, setThisWeekBill] = useState(0)
  const [ledgerBalance, setLedgerBalance] = useState<number | null>(null)   // positive = we owe worker; negative = worker owes
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentAccountId, setPaymentAccountId] = useState('')
  const [payingSaving, setPayingSaving] = useState(false)
  const [paymentDone, setPaymentDone] = useState(false)

  useEffect(() => {
    async function load() {
      const [bcRes, wRes, pRes, shRes, acRes] = await Promise.all([
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('workers').select('id, party_id, pay_type').eq('status', 'active'),
        supabase.from('parties').select('id, name').eq('type', 'worker'),
        supabase.from('salary_history').select('worker_id, salary, work_days_per_week, paid_days_per_week, effective_from').order('effective_from', { ascending: false }),
        supabase.from('payment_accounts').select('id, name, type').eq('status', 'active').order('name'),
      ])

      if (bcRes.data) setClosedUpTo((bcRes.data as { closed_up_to: string }).closed_up_to)

      const partyMap: Record<string, string> = {}
      for (const p of (pRes.data ?? [])) partyMap[p.id] = p.name

      const salaryMap: Record<string, SalaryHistory[]> = {}
      for (const s of (shRes.data ?? [])) {
        if (!salaryMap[s.worker_id]) salaryMap[s.worker_id] = []
        salaryMap[s.worker_id].push(s)
      }

      const workers: Worker[] = (wRes.data ?? []).map(w => ({
        id: w.id,
        party_id: w.party_id,
        party_name: partyMap[w.party_id] ?? w.party_id,
        pay_type: w.pay_type,
        salaryRows: salaryMap[w.id] ?? [],
      }))

      setWeeklyWorkers(workers.filter(w => w.pay_type === 'weekly'))
      setMonthlyWorkers(workers.filter(w => w.pay_type === 'monthly'))
      setMonthlyWorkers2(workers.filter(w => w.pay_type === 'monthly'))
      setPaymentAccounts((acRes.data ?? []) as PaymentAccount[])

      // Default payment account to first cash account
      const firstCash = (acRes.data ?? []).find((a: PaymentAccount) => a.type === 'cash')
      if (firstCash) setPaymentAccountId(firstCash.id)
    }
    load()
  }, [])

  const weekEnd = weekEndOverride || addDays(weekStart, 6)

  const selectedWeeklyWorker = weeklyWorkers.find(w => w.id === wWorkerId) ?? null
  const effectiveSal = selectedWeeklyWorker ? getEffectiveSalary(selectedWeeklyWorker.salaryRows, weekEnd) : null
  // Use paid_days_per_week (days company pays for) — matches v_weekly_payroll SQL
  const dailyRate = effectiveSal
    ? effectiveSal.salary / (effectiveSal.paid_days_per_week || effectiveSal.work_days_per_week || 6)
    : 0
  const wDays = parseFloat(daysWorked) || 0
  const wFriday = parseFloat(fridayExtra) || 0
  const wBonusVal = parseFloat(wBonus) || 0
  const weeklyBill = dailyRate * (wDays + wFriday) + wBonusVal

  const selectedMonthlyWorker = (monthlyWorkers2.length ? monthlyWorkers2 : monthlyWorkers).find(w => w.id === mWorkerId) ?? null
  const mEffSal = selectedMonthlyWorker ? getEffectiveSalary(selectedMonthlyWorker.salaryRows, month) : null
  const mAbsent = parseFloat(absentDays) || 0
  const mBonusVal = parseFloat(mBonus) || 0
  const monthlyDailyRate = mEffSal ? mEffSal.salary / ((mEffSal.work_days_per_week || 6) * 4.33) : 0
  const monthlyBill = mEffSal ? mEffSal.salary - mAbsent * monthlyDailyRate + mBonusVal : 0

  async function fetchLedgerBalance(partyId: string) {
    // Try v_worker_ledger view first
    const { data: ledger } = await supabase
      .from('v_worker_ledger')
      .select('balance')
      .eq('party_id', partyId)
      .maybeSingle()

    if (ledger && typeof (ledger as Record<string, unknown>).balance === 'number') {
      setLedgerBalance((ledger as { balance: number }).balance)
      return
    }

    // Fallback: compute from transactions
    const { data: txns } = await supabase
      .from('transactions')
      .select('entry_type, amount_input')
      .eq('party_id', partyId)
      .eq('is_deleted', false)
      .in('entry_type', ['wage_payment', 'worker_advance', 'worker_advance_adjustment'])

    if (!txns) { setLedgerBalance(null); return }

    const paid = txns.filter(t => t.entry_type === 'wage_payment').reduce((s, t) => s + (t.amount_input || 0), 0)
    const advances = txns.filter(t => t.entry_type === 'worker_advance').reduce((s, t) => s + (t.amount_input || 0), 0)
    const adjustments = txns.filter(t => t.entry_type === 'worker_advance_adjustment').reduce((s, t) => s + (t.amount_input || 0), 0)
    // balance = total_bill_from_all_attendance - paid - advances + adjustments
    // Since we can't easily compute total_bill here, show null to indicate we only have partial info
    // But we know this week's bill; previous balance = -(paid + advances - adjustments) relative to previous bills
    // Approximate: show net cash out vs current bill
    setLedgerBalance(weeklyBill - paid - advances + adjustments)
  }

  async function handleSubmitWeekly() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!wWorkerId) { setError('শ্রমিক নির্বাচন করুন।'); return }
    if (!weekStart) { setError('সপ্তাহের শুরু দিন।'); return }
    if (daysWorked === '') { setError('কাজের দিন দিন।'); return }
    if (closedUpTo && weekStart <= closedUpTo) {
      setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই সপ্তাহে এন্ট্রি করা যাবে না`)
      return
    }

    setSaving(true)
    try {
      const { error: err } = await supabase
        .from('attendance_weekly')
        .upsert({
          worker_id: wWorkerId,
          week_start: weekStart,
          week_end: weekEnd,
          days_worked: parseFloat(daysWorked),
          friday_extra_days: parseFloat(fridayExtra) || 0,
          bonus: parseFloat(wBonus) || 0,
          created_by: profile!.id,
        }, { onConflict: 'worker_id,week_start' })
      if (err) throw err

      // Move to payment phase
      const partyId = selectedWeeklyWorker!.party_id
      setSavedPartyId(partyId)
      setThisWeekBill(weeklyBill)
      setPaymentAmount(weeklyBill.toFixed(2))
      await fetchLedgerBalance(partyId)
      setPaymentPhase(true)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setSaving(false)
    }
  }

  async function handlePayment() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    const amount = parseFloat(paymentAmount) || 0
    if (amount <= 0) { setError('পেমেন্ট পরিমাণ দিন।'); return }
    if (!paymentAccountId) { setError('হিসাব নির্বাচন করুন।'); return }

    setPayingSaving(true)
    try {
      const { error: err } = await supabase.from('transactions').insert({
        entry_date: todayDhaka(),
        entry_type: 'wage_payment',
        party_id: savedPartyId,
        amount_input: amount,
        payment_account_id: paymentAccountId,
        description: `সাপ্তাহিক মজুরি ${weekStart} – ${weekEnd}`,
        created_by: profile!.id,
      })
      if (err) throw err
      setPaymentDone(true)
      setTimeout(() => navigate(-1), 1500)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'পেমেন্ট সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setPayingSaving(false)
    }
  }

  async function handleSubmitMonthly() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!mWorkerId) { setError('শ্রমিক নির্বাচন করুন।'); return }
    if (!month) { setError('মাস নির্বাচন করুন।'); return }
    if (closedUpTo && month <= closedUpTo) {
      setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই মাসে এন্ট্রি করা যাবে না`)
      return
    }

    setSaving(true)
    try {
      const { error: err } = await supabase
        .from('attendance_monthly')
        .upsert({
          worker_id: mWorkerId,
          month: firstOfMonth(month),
          absent_days: parseFloat(absentDays) || 0,
          bonus: parseFloat(mBonus) || 0,
          created_by: profile!.id,
        }, { onConflict: 'worker_id,month' })
      if (err) throw err
      navigate(-1)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setSaving(false)
    }
  }

  // ── Net payable calculation for payment panel ──
  // ledgerBalance (from view) = total_bill_all_time - total_paid_all_time
  // After saving this week's attendance, the view already includes this week's bill.
  // So ledgerBalance IS the net owed to worker right now.
  const netPayable = ledgerBalance !== null ? ledgerBalance : thisWeekBill
  const payAmt = parseFloat(paymentAmount) || 0
  const overpayment = payAmt - netPayable  // positive = overpaid

  const inputCls = "w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
  const labelCls = "block text-xs font-semibold text-gray-500 mb-1"

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট নেই</div>
      )}

      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">
          {paymentPhase ? 'মজুরি পরিশোধ' : 'হাজিরা এন্ট্রি'}
        </h1>
      </div>

      {/* Tabs — hidden in payment phase */}
      {!paymentPhase && (
        <div className="flex border-b border-gray-200 bg-white">
          <button
            onClick={() => { setTab('weekly'); setError(null) }}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'weekly' ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-500'}`}
          >
            সাপ্তাহিক
          </button>
          <button
            onClick={() => { setTab('monthly'); setError(null) }}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'monthly' ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-500'}`}
          >
            মাসিক
          </button>
        </div>
      )}

      {/* ═══════════════════════════════════════
          PAYMENT PHASE
      ═══════════════════════════════════════ */}
      {paymentPhase && (
        <div className="px-4 py-4 space-y-4">
          {paymentDone ? (
            <div className="bg-green-100 border border-green-300 rounded-xl px-4 py-4 text-green-800 text-sm font-medium text-center">
              পেমেন্ট সংরক্ষিত হয়েছে ✓
            </div>
          ) : (
            <>
              {/* Bill summary */}
              <div className="bg-white rounded-2xl shadow-sm p-4 space-y-2 text-sm">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">
                  সপ্তাহ: {weekStart} – {weekEnd}
                </p>

                <div className="flex justify-between text-gray-600">
                  <span>এই সপ্তাহের বিল</span>
                  <span className="font-semibold">{formatBDT(thisWeekBill)}</span>
                </div>

                {ledgerBalance !== null && ledgerBalance !== thisWeekBill && (
                  <>
                    <div className="flex justify-between text-gray-500">
                      <span>
                        {ledgerBalance > thisWeekBill
                          ? 'আগের বকেয়া (পূর্ব সপ্তাহ)'
                          : 'আগের অগ্রিম / অতিরিক্ত পেমেন্ট'}
                      </span>
                      <span className={ledgerBalance > thisWeekBill ? 'text-orange-600' : 'text-green-700'}>
                        {ledgerBalance > thisWeekBill
                          ? `+${formatBDT(ledgerBalance - thisWeekBill)}`
                          : `−${formatBDT(thisWeekBill - ledgerBalance)}`}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-blue-800 border-t border-gray-100 pt-2">
                      <span>মোট প্রদেয়</span>
                      <span>{formatBDT(netPayable)}</span>
                    </div>
                  </>
                )}

                {ledgerBalance === null && (
                  <div className="flex justify-between font-bold text-blue-800 border-t border-gray-100 pt-2">
                    <span>মোট প্রদেয়</span>
                    <span>{formatBDT(netPayable)}</span>
                  </div>
                )}
              </div>

              {/* Payment inputs */}
              <div>
                <label className={labelCls}>পেমেন্ট পরিমাণ (৳)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  className={inputCls}
                  value={paymentAmount}
                  onChange={e => setPaymentAmount(e.target.value)}
                  placeholder="০"
                />
              </div>

              {/* Overpayment / underpayment hint */}
              {payAmt > 0 && Math.abs(overpayment) > 0.01 && (
                <div className={`rounded-xl px-4 py-3 text-sm ${overpayment > 0 ? 'bg-amber-50 border border-amber-200 text-amber-800' : 'bg-orange-50 border border-orange-200 text-orange-800'}`}>
                  {overpayment > 0
                    ? `অতিরিক্ত ${formatBDT(overpayment)} — পরবর্তী সপ্তাহে অগ্রিম হিসেবে সমন্বয় হবে।`
                    : `বকেয়া ${formatBDT(-overpayment)} — পরবর্তী সপ্তাহে পরিশোধ করতে হবে।`}
                </div>
              )}

              <div>
                <label className={labelCls}>হিসাব *</label>
                <select value={paymentAccountId} onChange={e => setPaymentAccountId(e.target.value)} className={inputCls}>
                  <option value="">— নির্বাচন করুন —</option>
                  {paymentAccounts.map(a => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  onClick={handlePayment}
                  disabled={payingSaving || !online}
                  className="flex-1 h-12 bg-blue-700 text-white text-sm font-semibold rounded-xl disabled:opacity-60 active:opacity-80"
                >
                  {payingSaving
                    ? <span className="inline-block w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    : 'পেমেন্ট সংরক্ষণ করুন'}
                </button>
                <button
                  onClick={() => navigate(-1)}
                  className="flex-1 h-12 bg-gray-100 text-gray-700 text-sm font-semibold rounded-xl active:opacity-80"
                >
                  পরে করব
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════
          ATTENDANCE PHASE (weekly + monthly)
      ═══════════════════════════════════════ */}
      {!paymentPhase && (
        <div className="px-4 py-4 space-y-4">
          {tab === 'weekly' ? (
            <>
              <div>
                <label className={labelCls}>শ্রমিক (সাপ্তাহিক)</label>
                <select value={wWorkerId} onChange={e => setWWorkerId(e.target.value)} className={inputCls}>
                  <option value="">— শ্রমিক নির্বাচন করুন —</option>
                  {weeklyWorkers.map(w => (
                    <option key={w.id} value={w.id}>{w.party_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>সপ্তাহের শুরু (শনিবার)</label>
                <input type="date" value={weekStart} onChange={e => {
                  setWeekStart(e.target.value)
                  setWeekEndOverride(addDays(e.target.value, 6))
                }} max={todayDhaka()} className={inputCls} />
                {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
              </div>

              <div>
                <label className={labelCls}>সপ্তাহের শেষ (শুক্রবার)</label>
                <input type="date" value={weekEnd} onChange={e => setWeekEndOverride(e.target.value)} className={inputCls} />
              </div>

              {/* Show which salary rate is being applied */}
              {effectiveSal && (
                <div className="bg-gray-100 rounded-xl px-3 py-2 text-xs text-gray-600">
                  প্রযোজ্য বেতন: <strong>৳{effectiveSal.salary.toLocaleString()}/সপ্তাহ</strong> ({effectiveSal.effective_from} থেকে কার্যকর) — দৈনিক হার ৳{dailyRate.toFixed(2)}
                </div>
              )}
              {!effectiveSal && wWorkerId && (
                <div className="bg-orange-50 border border-orange-200 rounded-xl px-3 py-2 text-xs text-orange-700">
                  এই তারিখের জন্য কোনো বেতন রেকর্ড নেই — শ্রমিক মাস্টারে বেতন যোগ করুন।
                </div>
              )}

              <div>
                <label className={labelCls}>কাজের দিন (০–৬, দশমিক ০.৫ সম্ভব)</label>
                <input type="number" inputMode="decimal" step="0.5" min="0" max="6"
                  value={daysWorked} onChange={e => setDaysWorked(e.target.value)}
                  placeholder="০" className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>শুক্রবার অতিরিক্ত দিন</label>
                <input type="number" inputMode="decimal" step="0.5" min="0"
                  value={fridayExtra} onChange={e => setFridayExtra(e.target.value)}
                  placeholder="০" className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>বোনাস (৳)</label>
                <input type="number" inputMode="decimal" min="0"
                  value={wBonus} onChange={e => setWBonus(e.target.value)}
                  placeholder="০" className={inputCls} />
              </div>

              {/* Bill Preview */}
              {effectiveSal && wDays > 0 && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-sm space-y-1">
                  <div className="flex justify-between text-gray-600">
                    <span>দৈনিক হার</span>
                    <span>৳{dailyRate.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>মোট দিন × হার</span>
                    <span>{(wDays + wFriday).toFixed(1)} × ৳{dailyRate.toFixed(2)}</span>
                  </div>
                  {wBonusVal > 0 && (
                    <div className="flex justify-between text-gray-600">
                      <span>বোনাস</span>
                      <span>৳{wBonusVal.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-blue-800 border-t border-blue-200 pt-1">
                    <span>এই সপ্তাহের বিল</span>
                    <span>৳{weeklyBill.toFixed(2)}</span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div>
                <label className={labelCls}>শ্রমিক (মাসিক)</label>
                <select value={mWorkerId} onChange={e => setMWorkerId(e.target.value)} className={inputCls}>
                  <option value="">— শ্রমিক নির্বাচন করুন —</option>
                  {(monthlyWorkers2.length ? monthlyWorkers2 : monthlyWorkers).map(w => (
                    <option key={w.id} value={w.id}>{w.party_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>মাস</label>
                <input type="month" value={month.substring(0, 7)}
                  onChange={e => setMonth(e.target.value + '-01')}
                  className={inputCls} />
              </div>

              {mEffSal && (
                <div className="bg-gray-100 rounded-xl px-3 py-2 text-xs text-gray-600">
                  প্রযোজ্য বেতন: <strong>৳{mEffSal.salary.toLocaleString()}/মাস</strong> ({mEffSal.effective_from} থেকে কার্যকর)
                </div>
              )}

              <div>
                <label className={labelCls}>অনুপস্থিত দিন</label>
                <input type="number" inputMode="decimal" step="0.5" min="0"
                  value={absentDays} onChange={e => setAbsentDays(e.target.value)}
                  placeholder="০" className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>বোনাস (৳)</label>
                <input type="number" inputMode="decimal" min="0"
                  value={mBonus} onChange={e => setMBonus(e.target.value)}
                  placeholder="০" className={inputCls} />
              </div>

              {mEffSal && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-sm space-y-1">
                  <div className="flex justify-between text-gray-600">
                    <span>মূল বেতন</span>
                    <span>৳{mEffSal.salary.toLocaleString()}</span>
                  </div>
                  {mAbsent > 0 && (
                    <div className="flex justify-between text-red-600">
                      <span>অনুপস্থিত কর্তন ({mAbsent} দিন)</span>
                      <span>−৳{(mAbsent * monthlyDailyRate).toFixed(2)}</span>
                    </div>
                  )}
                  {mBonusVal > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>বোনাস</span>
                      <span>+৳{mBonusVal.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-blue-800 border-t border-blue-200 pt-1">
                    <span>মোট বিল</span>
                    <span>৳{monthlyBill.toFixed(2)}</span>
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
          )}
        </div>
      )}

      {/* Fixed save button (attendance phase only) */}
      {!paymentPhase && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
          <button
            onClick={tab === 'weekly' ? handleSubmitWeekly : handleSubmitMonthly}
            disabled={saving || !online}
            className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : tab === 'weekly' ? 'হাজিরা সংরক্ষণ → পেমেন্টে যান' : 'সংরক্ষণ করুন'}
          </button>
        </div>
      )}
    </div>
  )
}
