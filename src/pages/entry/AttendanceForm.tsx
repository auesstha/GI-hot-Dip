import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface Worker {
  id: string
  party_id: string
  party_name: string
  pay_type: string
  salary: number
  work_days_per_week: number
  paid_days_per_week: number
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function nearestSaturday(): string {
  const d = new Date(todayDhaka())
  const day = d.getDay() // 0=Sun,6=Sat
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

export default function AttendanceForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()

  const [tab, setTab] = useState<'weekly' | 'monthly'>('weekly')

  // Weekly state
  const [weeklyWorkers, setWeeklyWorkers] = useState<Worker[]>([])
  const [wWorkerId, setWWorkerId] = useState('')
  const [weekStart, setWeekStart] = useState(nearestSaturday())
  const [daysWorked, setDaysWorked] = useState('')
  const [fridayExtra, setFridayExtra] = useState('0')
  const [wBonus, setWBonus] = useState('0')

  // Monthly state
  const [monthlyWorkers, setMonthlyWorkers] = useState<Worker[]>([])
  const [mWorkerId, setMWorkerId] = useState('')
  const [month, setMonth] = useState(firstOfMonth(todayDhaka()))
  const [absentDays, setAbsentDays] = useState('0')
  const [mBonus, setMBonus] = useState('0')

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [closedUpTo, setClosedUpTo] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      // Load books_closed in parallel
      supabase.from('books_closed').select('closed_up_to').order('closed_up_to', { ascending: false }).limit(1).maybeSingle()
        .then(({ data: bc }) => { if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to) })

      // Get workers with latest salary_history
      const { data: wData } = await supabase
        .from('workers')
        .select('id, party_id, pay_type, designation')
        .eq('status', 'active')

      if (!wData) return

      const { data: parties } = await supabase
        .from('parties')
        .select('id, name')
        .eq('type', 'worker')

      const partyMap: Record<string, string> = {}
      for (const p of (parties ?? [])) partyMap[p.id] = p.name

      const workerIds = wData.map(w => w.id)
      const { data: salaries } = await supabase
        .from('salary_history')
        .select('worker_id, salary, work_days_per_week, paid_days_per_week, effective_from')
        .in('worker_id', workerIds)
        .order('effective_from', { ascending: false })

      // Latest salary per worker
      const salaryMap: Record<string, { salary: number; work_days_per_week: number; paid_days_per_week: number }> = {}
      for (const s of (salaries ?? [])) {
        if (!salaryMap[s.worker_id]) {
          salaryMap[s.worker_id] = {
            salary: s.salary,
            work_days_per_week: s.work_days_per_week ?? 6,
            paid_days_per_week: s.paid_days_per_week ?? 6,
          }
        }
      }

      const workers: Worker[] = wData.map(w => ({
        id: w.id,
        party_id: w.party_id,
        party_name: partyMap[w.party_id] ?? w.party_id,
        pay_type: w.pay_type,
        salary: salaryMap[w.id]?.salary ?? 0,
        work_days_per_week: salaryMap[w.id]?.work_days_per_week ?? 6,
        paid_days_per_week: salaryMap[w.id]?.paid_days_per_week ?? 6,
      }))

      setWeeklyWorkers(workers.filter(w => w.pay_type === 'weekly'))
      setMonthlyWorkers(workers.filter(w => w.pay_type === 'monthly'))
    }
    load()
  }, [])

  const weekEnd = addDays(weekStart, 6)

  const selectedWeeklyWorker = weeklyWorkers.find(w => w.id === wWorkerId) ?? null
  const dailyRate = selectedWeeklyWorker
    ? selectedWeeklyWorker.salary / (selectedWeeklyWorker.work_days_per_week || 6)
    : 0
  const wDays = parseFloat(daysWorked) || 0
  const wFriday = parseFloat(fridayExtra) || 0
  const wBonusVal = parseFloat(wBonus) || 0
  const weeklyBill = dailyRate * (wDays + wFriday) + wBonusVal

  const selectedMonthlyWorker = monthlyWorkers.find(w => w.id === mWorkerId) ?? null
  const mAbsent = parseFloat(absentDays) || 0
  const mBonusVal = parseFloat(mBonus) || 0
  // Monthly daily rate = salary ÷ (work_days_per_week × 4.33 weeks/month ≈ 26 days)
  const monthlyDailyRate = selectedMonthlyWorker
    ? selectedMonthlyWorker.salary / ((selectedMonthlyWorker.work_days_per_week || 6) * 4.33)
    : 0
  const monthlyBill = selectedMonthlyWorker
    ? selectedMonthlyWorker.salary - mAbsent * monthlyDailyRate + mBonusVal
    : 0

  async function handleSubmitWeekly() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!wWorkerId) { setError('শ্রমিক নির্বাচন করুন।'); return }
    if (!weekStart) { setError('সপ্তাহের শুরু দিন।'); return }
    if (daysWorked === '') { setError('কাজের দিন দিন।'); return }
    if (closedUpTo && weekStart <= closedUpTo) { setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই সপ্তাহে এন্ট্রি করা যাবে না`); return }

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
      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setSaving(false)
    }
  }

  async function handleSubmitMonthly() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!mWorkerId) { setError('শ্রমিক নির্বাচন করুন।'); return }
    if (!month) { setError('মাস নির্বাচন করুন।'); return }
    if (closedUpTo && month <= closedUpTo) { setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই মাসে এন্ট্রি করা যাবে না`); return }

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
      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
  const labelCls = "block text-xs font-semibold text-gray-500 mb-1"

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট নেই</div>
      )}

      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">হাজিরা এন্ট্রি</h1>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 bg-white">
        <button
          onClick={() => { setTab('weekly'); setError(null); setSuccess(false) }}
          className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'weekly' ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-500'}`}
        >
          সাপ্তাহিক
        </button>
        <button
          onClick={() => { setTab('monthly'); setError(null); setSuccess(false) }}
          className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'monthly' ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-500'}`}
        >
          মাসিক
        </button>
      </div>

      {success && (
        <div className="mx-4 mt-4 bg-green-100 border border-green-300 rounded-xl px-4 py-3 text-green-800 text-sm font-medium text-center">
          হাজিরা সংরক্ষিত হয়েছে ✓
        </div>
      )}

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
              <input type="date" value={weekStart} onChange={e => setWeekStart(e.target.value)} max={todayDhaka()} className={inputCls} />
              {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
              <p className="text-xs text-gray-400 mt-1">সপ্তাহ শেষ: {weekEnd}</p>
            </div>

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
            {selectedWeeklyWorker && wDays > 0 && (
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
                  <span>মোট বিল</span>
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
                {monthlyWorkers.map(w => (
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

            {/* Monthly Bill Preview */}
            {selectedMonthlyWorker && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-sm space-y-1">
                <div className="flex justify-between text-gray-600">
                  <span>মূল বেতন</span>
                  <span>৳{selectedMonthlyWorker.salary.toLocaleString()}</span>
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

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button
          onClick={tab === 'weekly' ? handleSubmitWeekly : handleSubmitMonthly}
          disabled={saving || !online || success}
          className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {saving
            ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? 'সংরক্ষিত ✓' : 'সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
