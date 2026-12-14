import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'

interface DaySummary {
  urgent: number
  high: number
  normal: number
  low: number
  total: number
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

const WEEKDAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র', 'শনি']

export default function TaskCalendar() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const today = todayDhaka()
  const [year,  setYear]  = useState(() => parseInt(today.split('-')[0]))
  const [month, setMonth] = useState(() => parseInt(today.split('-')[1]))
  const [data,  setData]  = useState<Record<string, DaySummary>>({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetch() {
      setLoading(true)
      const start = `${year}-${String(month).padStart(2,'0')}-01`
      const lastDay = new Date(year, month, 0).getDate()
      const end   = `${year}-${String(month).padStart(2,'0')}-${lastDay}`

      let q = supabase
        .from('tasks')
        .select('due_date, priority')
        .gte('due_date', start)
        .lte('due_date', end)
        .neq('status', 'cancelled')

      if (!isAdmin) q = q.eq('assigned_to', profile?.id)

      const { data: rows } = await q
      const map: Record<string, DaySummary> = {}
      for (const r of rows ?? []) {
        const d = r.due_date as string
        if (!map[d]) map[d] = { urgent: 0, high: 0, normal: 0, low: 0, total: 0 }
        map[d][r.priority as keyof DaySummary]++
        map[d].total++
      }
      setData(map)
      setLoading(false)
    }
    fetch()
  }, [year, month, isAdmin, profile?.id])

  function prevMonth() {
    if (month === 1) { setYear(y => y - 1); setMonth(12) }
    else setMonth(m => m - 1)
  }
  function nextMonth() {
    if (month === 12) { setYear(y => y + 1); setMonth(1) }
    else setMonth(m => m + 1)
  }

  // Build calendar grid
  const firstDay = new Date(year, month - 1, 1).getDay() // 0=Sun
  const daysInMonth = new Date(year, month, 0).getDate()
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  // Pad to complete last row
  while (cells.length % 7 !== 0) cells.push(null)

  const monthNames = ['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন',
                      'জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর']

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-green-800 to-green-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate('/tasks')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">ক্যালেন্ডার</h1>
          <button onClick={() => navigate('/tasks/new')}
            className="bg-white text-green-800 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">
            + নতুন
          </button>
        </div>

        {/* Month navigator */}
        <div className="flex items-center justify-between">
          <button onClick={prevMonth} className="p-2 active:opacity-60">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <p className="font-bold">{monthNames[month - 1]} {year}</p>
          <button onClick={nextMonth} className="p-2 active:opacity-60">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
            </svg>
          </button>
        </div>
      </div>

      {/* Calendar */}
      <div className="px-3 py-3">
        {/* Weekday headers */}
        <div className="grid grid-cols-7 mb-1">
          {WEEKDAYS.map(d => (
            <div key={d} className="text-center text-[11px] font-semibold text-gray-400 py-1">{d}</div>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="grid grid-cols-7 gap-1">
            {cells.map((day, i) => {
              if (!day) return <div key={i} />
              const iso = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
              const isToday = iso === today
              const summary = data[iso]

              return (
                <button key={iso}
                  onClick={() => navigate(`/tasks?date=${iso}`)}
                  className={`aspect-square rounded-xl flex flex-col items-center justify-center gap-0.5 active:opacity-70 transition-colors ${
                    isToday ? 'bg-green-700 text-white' : 'bg-white text-gray-700 border border-gray-100'
                  }`}>
                  <span className={`text-sm font-bold ${isToday ? 'text-white' : 'text-gray-800'}`}>{day}</span>

                  {/* Priority dots */}
                  {summary && (
                    <div className="flex gap-0.5 flex-wrap justify-center">
                      {summary.urgent > 0 && <span className="w-1.5 h-1.5 rounded-full bg-red-500" />}
                      {summary.high   > 0 && <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />}
                      {summary.normal > 0 && <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />}
                      {summary.low    > 0 && <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {/* Legend */}
        <div className="flex gap-3 mt-4 justify-center flex-wrap text-xs text-gray-500">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500 inline-block"/>জরুরি</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-400 inline-block"/>উচ্চ</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-400 inline-block"/>সাধারণ</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-400 inline-block"/>কম</span>
        </div>
      </div>
    </MobileLayout>
  )
}
