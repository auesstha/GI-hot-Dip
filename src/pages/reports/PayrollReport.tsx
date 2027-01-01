import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface WeeklyRow {
  week_start: string
  week_end: string
  worker_id: string
  worker_name: string
  daily_rate: number
  days_worked: number
  friday_extra_days: number
  bonus: number
  bill: number
  cash_paid: number
  advance: number
  balance: number
}

interface MonthlyRow {
  month: string
  worker_id: string
  worker_name: string
  salary: number
  absent_deduct: number
  bonus: number
  bill: number
  cash_paid: number
  balance: number
}

function currentWeekStart() {
  const d = new Date()
  const day = d.getDay() // 0=Sun..6=Sat
  const diff = (day >= 6) ? (day - 6) : (day + 1)
  d.setDate(d.getDate() - diff)
  return d.toISOString().slice(0, 10)
}

// Return all Saturday dates whose week (Sat–Fri) overlaps the given month (YYYY-MM)
function weeksInMonth(ym: string): { sat: string; fri: string }[] {
  const [y, m] = ym.split('-').map(Number)
  const firstDay = new Date(y, m - 1, 1)
  const lastDay  = new Date(y, m, 0) // last day of month

  // Find first Saturday on or before the first day of the month
  const dow = firstDay.getDay() // 0=Sun..6=Sat
  const daysBack = (dow + 1) % 7  // days back to reach Saturday
  const firstSat = new Date(firstDay)
  firstSat.setDate(firstDay.getDate() - daysBack)

  const weeks: { sat: string; fri: string }[] = []
  const cur = new Date(firstSat)
  while (cur <= lastDay) {
    const fri = new Date(cur)
    fri.setDate(cur.getDate() + 6)
    weeks.push({
      sat: cur.toLocaleDateString('en-CA'),
      fri: fri.toLocaleDateString('en-CA'),
    })
    cur.setDate(cur.getDate() + 7)
  }
  return weeks
}

function fmtShort(d: string) {
  // Parse as local date (no timezone shift) by using UTC noon
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'short',
  })
}


function fmt(n: number, dec = 1) {
  return n.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

type Tab = 'weekly' | 'monthly'

export default function PayrollReport() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [tab, setTab] = useState<Tab>('weekly')
  const [weekStart, setWeekStart] = useState(currentWeekStart())
  const [pickerMonth, setPickerMonth] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
  const [weekRows, setWeekRows] = useState<WeeklyRow[]>([])
  const [monthRows, setMonthRows] = useState<MonthlyRow[]>([])
  const [loading, setLoading] = useState(false)

  const fetchWeekly = useCallback(async (ws: string) => {
    setLoading(true)
    const { data } = await supabase
      .from('v_weekly_payroll')
      .select('*')
      .eq('week_start', ws)
      .order('worker_name', { ascending: true })
    setWeekRows((data ?? []).map((r: any) => ({
      week_start: r.week_start,
      week_end: r.week_end,
      worker_id: r.worker_id,
      worker_name: r.worker_name ?? '',
      daily_rate: Number(r.daily_rate ?? 0),
      days_worked: Number(r.days_worked ?? 0),
      friday_extra_days: Number(r.friday_extra_days ?? 0),
      bonus: Number(r.bonus ?? 0),
      bill: Number(r.bill ?? 0),
      cash_paid: Number(r.cash_paid ?? 0),
      advance: Number(r.advance ?? 0),
      balance: Number(r.balance ?? 0),
    })))
    setLoading(false)
  }, [])

  const fetchMonthly = useCallback(async (m: string) => {
    setLoading(true)
    const monthStart = `${m}-01`
    const [y, mo] = m.split('-').map(Number)
    const nextMonth = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`
    const { data } = await supabase
      .from('v_monthly_payroll')
      .select('*')
      .gte('month', monthStart)
      .lt('month', nextMonth)
      .order('worker_name', { ascending: true })
    setMonthRows((data ?? []).map((r: any) => ({
      month: r.month,
      worker_id: r.worker_id,
      worker_name: r.worker_name ?? '',
      salary: Number(r.salary ?? 0),
      absent_deduct: Number(r.absent_deduct ?? 0),
      bonus: Number(r.bonus ?? 0),
      bill: Number(r.bill ?? 0),
      cash_paid: Number(r.cash_paid ?? 0),
      balance: Number(r.balance ?? 0),
    })))
    setLoading(false)
  }, [])

  useEffect(() => {
    if (tab === 'weekly') fetchWeekly(weekStart)
    else fetchMonthly(month)
  }, [tab, weekStart, month, fetchWeekly, fetchMonthly])

  const weekTotals = weekRows.reduce(
    (a, r) => ({ bill: a.bill + r.bill, paid: a.paid + r.cash_paid, advance: a.advance + r.advance, balance: a.balance + r.balance }),
    { bill: 0, paid: 0, advance: 0, balance: 0 }
  )

  const monthTotals = monthRows.reduce(
    (a, r) => ({ bill: a.bill + r.bill, paid: a.paid + r.cash_paid, balance: a.balance + r.balance }),
    { bill: 0, paid: 0, balance: 0 }
  )

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-purple-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-purple-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">পেরোল রিপোর্ট</h1>
        <button
          onClick={() => navigate('/payroll/wage-bill')}
          className="bg-white text-purple-800 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80"
        >
          মজুরি বিল
        </button>
      </div>

      {/* Tabs */}
      <div className="bg-white border-b border-gray-200 flex">
        <button
          onClick={() => setTab('weekly')}
          className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'weekly' ? 'text-purple-700 border-b-2 border-purple-700' : 'text-gray-500'}`}
        >
          সাপ্তাহিক
        </button>
        <button
          onClick={() => setTab('monthly')}
          className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === 'monthly' ? 'text-purple-700 border-b-2 border-purple-700' : 'text-gray-500'}`}
        >
          মাসিক
        </button>
      </div>

      {/* Picker */}
      <div className="bg-white border-b border-gray-200 px-4 py-3">
        {tab === 'weekly' ? (
          isAdmin ? (
            /* Admin: month → week chip selector */
            <div>
              <div className="flex items-center gap-2 mb-2">
                <label className="text-xs text-gray-500 flex-shrink-0">মাস</label>
                <input
                  type="month"
                  value={pickerMonth}
                  onChange={e => setPickerMonth(e.target.value)}
                  className="flex-1 border border-gray-200 rounded-xl px-3 py-1.5 text-sm focus:outline-none focus:border-purple-400"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {weeksInMonth(pickerMonth).map(w => (
                  <button
                    key={w.sat}
                    onClick={() => setWeekStart(w.sat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      weekStart === w.sat
                        ? 'bg-purple-700 text-white'
                        : 'bg-gray-100 text-gray-600 active:bg-gray-200'
                    }`}
                  >
                    {fmtShort(w.sat)} – {fmtShort(w.fri)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Non-admin: simple date picker */
            <div>
              <label className="text-xs text-gray-500 block mb-1">সপ্তাহ শুরু (শনিবার)</label>
              <input
                type="date"
                value={weekStart}
                onChange={e => setWeekStart(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-purple-400"
              />
            </div>
          )
        ) : (
          <div>
            <label className="text-xs text-gray-500 block mb-1">মাস বেছে নিন</label>
            <input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-purple-400"
            />
          </div>
        )}
      </div>

      {loading ? (
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
      ) : tab === 'weekly' ? (
        weekRows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">👷</p>
            <p className="text-sm">এই সপ্তাহে কোনো ডেটা নেই</p>
          </div>
        ) : (
          <div className="px-4 py-3 space-y-2">
            {/* Summary */}
            <div className="grid grid-cols-2 gap-2 mb-1">
              <div className="bg-purple-50 rounded-2xl p-3">
                <p className="text-xs text-purple-500">মোট বিল</p>
                <p className="text-base font-bold text-purple-800">{formatBDT(weekTotals.bill)}</p>
              </div>
              <div className="bg-green-50 rounded-2xl p-3">
                <p className="text-xs text-green-600">পরিশোধিত</p>
                <p className="text-base font-bold text-green-800">{formatBDT(weekTotals.paid)}</p>
              </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden overflow-x-auto">
              <table className="w-full min-w-[400px] text-xs">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">শ্রমিক</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">দিন</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">বোনাস</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">বিল</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">বাকি</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {weekRows.map(r => (
                    <tr key={r.worker_id} className="hover:bg-gray-50">
                      <td className="px-3 py-2">
                        <button
                          onClick={() => navigate(`/ledger/worker/${r.worker_id}`)}
                          className="font-semibold text-purple-700 hover:underline text-left"
                        >
                          {r.worker_name}
                        </button>
                        <p className="text-gray-400 text-[10px]">{formatBDT(r.daily_rate)}/দিন</p>
                      </td>
                      <td className="text-right px-3 py-2 text-gray-700">
                        {fmt(r.days_worked)}
                        {r.friday_extra_days > 0 && <span className="text-purple-500">+{fmt(r.friday_extra_days)}</span>}
                      </td>
                      <td className="text-right px-3 py-2 text-gray-700">{r.bonus > 0 ? formatBDT(r.bonus) : '—'}</td>
                      <td className="text-right px-3 py-2 font-semibold text-gray-800">{formatBDT(r.bill)}</td>
                      <td className={`text-right px-3 py-2 font-semibold ${r.balance > 0 ? 'text-red-600' : r.balance < 0 ? 'text-green-700' : 'text-gray-400'}`}>
                        {r.balance !== 0 ? formatBDT(Math.abs(r.balance)) : '০'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-purple-50 font-bold">
                    <td className="px-3 py-2 text-gray-800">মোট</td>
                    <td className="px-3 py-2" />
                    <td className="px-3 py-2" />
                    <td className="text-right px-3 py-2 text-purple-800">{formatBDT(weekTotals.bill)}</td>
                    <td className={`text-right px-3 py-2 ${weekTotals.balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {formatBDT(Math.abs(weekTotals.balance))}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="h-4" />
          </div>
        )
      ) : (
        monthRows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">👷</p>
            <p className="text-sm">এই মাসে কোনো ডেটা নেই</p>
          </div>
        ) : (
          <div className="px-4 py-3 space-y-2">
            {/* Summary */}
            <div className="grid grid-cols-2 gap-2 mb-1">
              <div className="bg-purple-50 rounded-2xl p-3">
                <p className="text-xs text-purple-500">মোট বিল</p>
                <p className="text-base font-bold text-purple-800">{formatBDT(monthTotals.bill)}</p>
              </div>
              <div className="bg-green-50 rounded-2xl p-3">
                <p className="text-xs text-green-600">পরিশোধিত</p>
                <p className="text-base font-bold text-green-800">{formatBDT(monthTotals.paid)}</p>
              </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden overflow-x-auto">
              <table className="w-full min-w-[400px] text-xs">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600">কর্মী</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">বেতন</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">বিল</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">পরিশোধ</th>
                    <th className="text-right px-3 py-2 font-semibold text-gray-600">বাকি</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {monthRows.map(r => (
                    <tr key={r.worker_id} className="hover:bg-gray-50">
                      <td className="px-3 py-2">
                        <button
                          onClick={() => navigate(`/ledger/worker/${r.worker_id}`)}
                          className="font-semibold text-purple-700 hover:underline text-left"
                        >
                          {r.worker_name}
                        </button>
                      </td>
                      <td className="text-right px-3 py-2 text-gray-700">{formatBDT(r.salary)}</td>
                      <td className="text-right px-3 py-2 font-semibold text-gray-800">{formatBDT(r.bill)}</td>
                      <td className="text-right px-3 py-2 text-green-700">{formatBDT(r.cash_paid)}</td>
                      <td className={`text-right px-3 py-2 font-semibold ${r.balance > 0 ? 'text-red-600' : r.balance < 0 ? 'text-green-700' : 'text-gray-400'}`}>
                        {r.balance !== 0 ? formatBDT(Math.abs(r.balance)) : '০'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-purple-50 font-bold">
                    <td className="px-3 py-2 text-gray-800">মোট</td>
                    <td className="px-3 py-2" />
                    <td className="text-right px-3 py-2 text-purple-800">{formatBDT(monthTotals.bill)}</td>
                    <td className="text-right px-3 py-2 text-green-800">{formatBDT(monthTotals.paid)}</td>
                    <td className={`text-right px-3 py-2 ${monthTotals.balance > 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {formatBDT(Math.abs(monthTotals.balance))}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="h-4" />
          </div>
        )
      )}
    </MobileLayout>
  )
}
