import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface WorkerSummary {
  worker_name: string
  pay_type: string
  total_bill: number
  total_paid: number
  total_advance: number
  balance: number
}

interface WeekRow {
  week_start: string
  week_end: string
  daily_rate: number
  days_worked: number
  friday_extra_days: number
  bonus: number
  bill: number
  cash_paid: number
  advance: number
  balance: number
}

interface MonthRow {
  month: string
  salary: number
  absent_deduct: number
  bonus: number
  bill: number
  cash_paid: number
  balance: number
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}

export default function WorkerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary, setSummary] = useState<WorkerSummary | null>(null)
  const [weekRows, setWeekRows] = useState<WeekRow[]>([])
  const [monthRows, setMonthRows] = useState<MonthRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: summaryData }, { data: weekData }, { data: monthData }] = await Promise.all([
      supabase
        .from('v_worker_ledger')
        .select('worker_name, pay_type, total_bill, total_paid, total_advance, balance')
        .eq('worker_id', id)
        .single(),
      supabase
        .from('v_weekly_payroll')
        .select('week_start, week_end, daily_rate, days_worked, friday_extra_days, bonus, bill, cash_paid, advance, balance')
        .eq('worker_id', id)
        .order('week_start', { ascending: false }),
      supabase
        .from('v_monthly_payroll')
        .select('month, salary, absent_deduct, bonus, bill, cash_paid, balance')
        .eq('worker_id', id)
        .order('month', { ascending: false }),
    ])

    if (summaryData) setSummary(summaryData as WorkerSummary)
    setWeekRows((weekData ?? []) as WeekRow[])
    setMonthRows((monthData ?? []) as MonthRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const payType = summary?.pay_type ?? 'weekly'
  const balance = Number(summary?.balance ?? 0)
  const workerGets = balance > 0

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-purple-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/workers')} className="text-purple-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{summary?.worker_name ?? '...'}</h1>
            <p className="text-xs text-purple-200">{payType === 'weekly' ? 'সাপ্তাহিক শ্রমিক' : 'মাসিক কর্মী'}</p>
          </div>
        </div>

        {!loading && summary && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-purple-900/40 rounded-xl p-2 text-xs text-center">
            <div>
              <p className="text-purple-300">মোট বিল</p>
              <p className="font-bold">{formatBDT(Number(summary.total_bill ?? 0))}</p>
            </div>
            <div>
              <p className="text-purple-300">মোট পরিশোধ</p>
              <p className="font-bold">{formatBDT(Number(summary.total_paid ?? 0))}</p>
            </div>
            <div>
              <p className="text-purple-300">{workerGets ? 'শ্রমিক পাবে' : balance < 0 ? 'কোম্পানি পাবে' : 'পরিশোধিত'}</p>
              <p className={`font-bold ${workerGets ? 'text-orange-300' : balance < 0 ? 'text-green-300' : ''}`}>
                {formatBDT(Math.abs(balance))}
              </p>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-4 border-purple-700 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : payType === 'weekly' ? (
        <>
          {/* Weekly table header */}
          <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 grid grid-cols-12 gap-1 text-[10px] text-gray-500 font-medium">
            <div className="col-span-4">সপ্তাহ</div>
            <div className="col-span-2 text-right">দিন</div>
            <div className="col-span-3 text-right">বিল</div>
            <div className="col-span-3 text-right">ব্যালেন্স</div>
          </div>
          <div className="divide-y divide-gray-100">
            {weekRows.length === 0 ? (
              <div className="text-center py-16 text-gray-400">
                <p className="text-sm">কোনো হাজিরা নেই</p>
              </div>
            ) : weekRows.map((r, i) => {
              const bal = Number(r.balance ?? 0)
              return (
                <div key={i} className="px-4 py-2.5 bg-white">
                  <div className="grid grid-cols-12 gap-1 items-center text-xs">
                    <div className="col-span-4 leading-tight">
                      <p className="text-gray-700">{formatDate(r.week_start)}</p>
                      <p className="text-[10px] text-gray-400">– {formatDate(r.week_end)}</p>
                    </div>
                    <div className="col-span-2 text-right text-gray-600">
                      <p>{Number(r.days_worked ?? 0).toFixed(1)}</p>
                      {Number(r.friday_extra_days ?? 0) > 0 && (
                        <p className="text-[10px] text-orange-500">+{r.friday_extra_days}শুক্র</p>
                      )}
                    </div>
                    <div className="col-span-3 text-right">
                      <p className="font-medium text-gray-800">{formatBDT(Number(r.bill ?? 0))}</p>
                      {Number(r.bonus ?? 0) > 0 && (
                        <p className="text-[10px] text-green-600">+{formatBDT(Number(r.bonus))}</p>
                      )}
                    </div>
                    <div className="col-span-3 text-right">
                      <p className={`font-bold text-xs ${bal > 0 ? 'text-red-700' : bal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                        {formatBDT(Math.abs(bal))}
                      </p>
                      <p className={`text-[9px] ${bal > 0 ? 'text-red-400' : bal < 0 ? 'text-green-400' : 'text-gray-400'}`}>
                        {bal > 0 ? 'পাবে' : bal < 0 ? 'অগ্রিম' : '—'}
                      </p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <>
          {/* Monthly table header */}
          <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 grid grid-cols-12 gap-1 text-[10px] text-gray-500 font-medium">
            <div className="col-span-3">মাস</div>
            <div className="col-span-3 text-right">বেতন</div>
            <div className="col-span-3 text-right">বিল</div>
            <div className="col-span-3 text-right">ব্যালেন্স</div>
          </div>
          <div className="divide-y divide-gray-100">
            {monthRows.length === 0 ? (
              <div className="text-center py-16 text-gray-400">
                <p className="text-sm">কোনো হাজিরা নেই</p>
              </div>
            ) : monthRows.map((r, i) => {
              const bal = Number(r.balance ?? 0)
              const d = new Date(r.month)
              const monthLabel = d.toLocaleDateString('bn-BD', { month: 'short', year: 'numeric' })
              return (
                <div key={i} className="px-4 py-2.5 bg-white">
                  <div className="grid grid-cols-12 gap-1 items-center text-xs">
                    <div className="col-span-3 text-gray-700">{monthLabel}</div>
                    <div className="col-span-3 text-right">
                      <p className="text-gray-600">{formatBDT(Number(r.salary ?? 0))}</p>
                      {Number(r.absent_deduct ?? 0) > 0 && (
                        <p className="text-[10px] text-red-500">−{formatBDT(Number(r.absent_deduct))}</p>
                      )}
                    </div>
                    <div className="col-span-3 text-right">
                      <p className="font-medium text-gray-800">{formatBDT(Number(r.bill ?? 0))}</p>
                      {Number(r.bonus ?? 0) > 0 && (
                        <p className="text-[10px] text-green-600">+{formatBDT(Number(r.bonus))}</p>
                      )}
                    </div>
                    <div className="col-span-3 text-right">
                      <p className={`font-bold ${bal > 0 ? 'text-red-700' : bal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                        {formatBDT(Math.abs(bal))}
                      </p>
                      <p className={`text-[9px] ${bal > 0 ? 'text-red-400' : bal < 0 ? 'text-green-400' : 'text-gray-400'}`}>
                        {bal > 0 ? 'পাবে' : bal < 0 ? 'অগ্রিম' : '—'}
                      </p>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {/* Footer */}
      {!loading && (
        <div className={`mx-4 my-3 rounded-2xl p-4 ${workerGets ? 'bg-red-50' : balance < 0 ? 'bg-green-50' : 'bg-gray-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">সমাপনী ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${workerGets ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
              <p className={`text-xs ${workerGets ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                {workerGets ? 'শ্রমিক পাবে' : balance < 0 ? 'কোম্পানি পাবে' : 'পরিশোধিত'}
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
