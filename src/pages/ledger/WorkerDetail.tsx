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

function DetailRow({ label, value, bold = false, accent = 'text-gray-800' }: {
  label: string; value: string; bold?: boolean; accent?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-gray-500">{label}</span>
      <span className={`text-xs text-right ${bold ? `font-black ${accent}` : 'text-gray-700'}`}>{value}</span>
    </div>
  )
}

export default function WorkerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,   setSummary]   = useState<WorkerSummary | null>(null)
  const [weekRows,  setWeekRows]  = useState<WeekRow[]>([])
  const [monthRows, setMonthRows] = useState<MonthRow[]>([])
  const [expanded,  setExpanded]  = useState<string | null>(null)
  const [loading,   setLoading]   = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    const [{ data: summaryData }, { data: weekData }, { data: monthData }] = await Promise.all([
      supabase.from('v_worker_ledger')
        .select('worker_name, pay_type, total_bill, total_paid, total_advance, balance')
        .eq('worker_id', id).single(),
      supabase.from('v_weekly_payroll')
        .select('week_start, week_end, daily_rate, days_worked, friday_extra_days, bonus, bill, cash_paid, advance, balance')
        .eq('worker_id', id).order('week_start', { ascending: false }),
      supabase.from('v_monthly_payroll')
        .select('month, salary, absent_deduct, bonus, bill, cash_paid, balance')
        .eq('worker_id', id).order('month', { ascending: false }),
    ])
    if (summaryData) setSummary(summaryData as WorkerSummary)
    setWeekRows((weekData ?? []) as WeekRow[])
    setMonthRows((monthData ?? []) as MonthRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const payType    = summary?.pay_type ?? 'weekly'
  const balance    = Number(summary?.balance ?? 0)
  const workerGets = balance > 0
  const displayRows = payType === 'weekly' ? weekRows : monthRows

  return (
    <MobileLayout>
      <div className="sticky top-0 z-20">
        {/* Header */}
        <div className="bg-gradient-to-br from-purple-800 via-purple-700 to-purple-600 text-white px-4 pt-5 pb-3">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/ledger/workers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-base font-extrabold truncate leading-tight">{summary?.worker_name ?? '…'}</h1>
              <p className="text-xs text-purple-200 mt-0.5">{payType === 'weekly' ? '👷 সাপ্তাহিক শ্রমিক' : '🧑‍💼 মাসিক কর্মী'}</p>
            </div>
            <div className="bg-white/20 rounded-xl px-3 py-1.5 text-center flex-shrink-0">
              <p className="text-[10px] text-purple-200">{payType === 'weekly' ? 'সপ্তাহ' : 'মাস'}</p>
              <p className="text-sm font-bold">{displayRows.length}</p>
            </div>
          </div>

          {!loading && summary && (
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                <p className="text-[10px] text-purple-200 mb-0.5">মোট বিল</p>
                <p className="text-sm font-black">{formatBDT(Number(summary.total_bill ?? 0))}</p>
              </div>
              <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                <p className="text-[10px] text-purple-200 mb-0.5">পরিশোধ</p>
                <p className="text-sm font-black">{formatBDT(Number(summary.total_paid ?? 0))}</p>
              </div>
              <div className={`rounded-2xl px-3 py-2.5 text-center ${workerGets ? 'bg-red-500/40' : balance < 0 ? 'bg-green-500/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-purple-200 mb-0.5">
                  {workerGets ? 'শ্রমিক পাবে' : balance < 0 ? 'কোম্পানি পাবে' : 'পরিশোধিত'}
                </p>
                <p className="text-sm font-black">{balance === 0 ? '—' : formatBDT(Math.abs(balance))}</p>
              </div>
            </div>
          )}
        </div>

        {/* Subheader */}
        <div className="bg-white border-b border-gray-100 px-4 py-2.5 flex items-center justify-between">
          <p className="text-xs text-gray-500 font-medium">{displayRows.length}টি {payType === 'weekly' ? 'সপ্তাহের' : 'মাসের'} রেকর্ড</p>
          <span className="text-[10px] text-gray-400">ট্যাপ করুন বিস্তারিত দেখতে</span>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-2 pb-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-purple-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>
        ) : displayRows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো হাজিরা নেই</p>
          </div>
        ) : (
          <>
            {payType === 'weekly'
              ? (weekRows as WeekRow[]).map((r, idx) => {
                  const key      = r.week_start
                  const isExp    = expanded === key
                  const bal      = Number(r.balance ?? 0)
                  const workerOwed = bal > 0
                  const totalDays = Number(r.days_worked ?? 0) + Number(r.friday_extra_days ?? 0)

                  return (
                    <div key={key}>
                      {/* Year separator */}
                      {(idx === 0 || new Date(weekRows[idx-1].week_start).getFullYear() !== new Date(r.week_start).getFullYear()) && (
                        <div className="flex items-center gap-2 my-3 first:mt-0">
                          <div className="flex-1 h-px bg-gray-100" />
                          <span className="text-[10px] text-gray-400 font-medium px-2">
                            {new Date(r.week_start).toLocaleDateString('bn-BD', { year: 'numeric' })}
                          </span>
                          <div className="flex-1 h-px bg-gray-100" />
                        </div>
                      )}

                      <button onClick={() => setExpanded(isExp ? null : key)}
                        className={`w-full text-left bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${
                          isExp ? 'border-purple-200 shadow-md' : 'border-gray-100 active:bg-gray-50'}`}>
                        <div className="flex items-stretch">
                          <div className={`w-1 flex-shrink-0 ${workerOwed ? 'bg-red-400' : bal < 0 ? 'bg-green-400' : 'bg-gray-200'}`} />
                          <div className="flex-1 px-4 py-3">
                            <div className="flex items-start gap-3">
                              <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center flex-shrink-0 text-base">📅</div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-gray-800">
                                  {formatDate(r.week_start)} – {formatDate(r.week_end)}
                                </p>
                                <div className="flex gap-3 mt-1 text-xs text-gray-500">
                                  <span>দিন: <span className="font-semibold text-gray-700">{Number(r.days_worked).toFixed(1)}</span></span>
                                  {Number(r.friday_extra_days ?? 0) > 0 && (
                                    <span className="text-orange-500">+{r.friday_extra_days} শুক্রবার</span>
                                  )}
                                </div>
                                {Number(r.bonus ?? 0) > 0 && (
                                  <p className="text-xs text-green-600 mt-0.5">বোনাস: {formatBDT(Number(r.bonus))}</p>
                                )}
                              </div>
                              <div className="text-right flex-shrink-0">
                                <p className="text-sm font-black text-gray-800">{formatBDT(Number(r.bill ?? 0))}</p>
                                <p className="text-[9px] text-gray-400">বিল</p>
                                <div className={`mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold inline-block ${
                                  workerOwed ? 'bg-red-50 text-red-600' : bal < 0 ? 'bg-green-50 text-green-600' : 'bg-gray-50 text-gray-500'}`}>
                                  {bal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(bal))}
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center pr-3 pl-1">
                            <svg className={`w-4 h-4 text-gray-300 transition-transform duration-200 ${isExp ? 'rotate-180' : ''}`}
                              fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                          </div>
                        </div>

                        {isExp && (
                          <div className="border-t border-purple-100 bg-purple-50/50 px-4 py-3 space-y-2">
                            <DetailRow label="দৈনিক মজুরি" value={formatBDT(Number(r.daily_rate ?? 0))} />
                            <DetailRow label="কাজের দিন" value={`${Number(r.days_worked).toFixed(1)} দিন`} />
                            {Number(r.friday_extra_days ?? 0) > 0 && (
                              <DetailRow label="শুক্রবার অতিরিক্ত" value={`${r.friday_extra_days} দিন`} />
                            )}
                            <DetailRow label="মোট দিন" value={`${totalDays.toFixed(1)} দিন`} subtle />
                            {Number(r.bonus ?? 0) > 0 && (
                              <DetailRow label="বোনাস" value={formatBDT(Number(r.bonus))} accent="text-green-600" />
                            )}
                            <div className="border-t border-purple-200 pt-2 mt-1">
                              <DetailRow label="মোট বিল" value={formatBDT(Number(r.bill))} bold />
                            </div>
                            {Number(r.cash_paid ?? 0) > 0 && (
                              <DetailRow label="নগদ পরিশোধ" value={formatBDT(Number(r.cash_paid))} accent="text-green-700" />
                            )}
                            {Number(r.advance ?? 0) > 0 && (
                              <DetailRow label="অগ্রিম" value={formatBDT(Number(r.advance))} accent="text-blue-600" />
                            )}
                            <div className={`rounded-xl px-3 py-2 mt-2 flex justify-between items-center ${
                              workerOwed ? 'bg-red-100' : bal < 0 ? 'bg-green-100' : 'bg-gray-100'}`}>
                              <span className="text-xs text-gray-600">সাপ্তাহিক ব্যালেন্স</span>
                              <div className="text-right">
                                <p className={`text-sm font-black ${workerOwed ? 'text-red-700' : bal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                                  {bal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(bal))}
                                </p>
                                {bal !== 0 && (
                                  <p className={`text-[10px] ${workerOwed ? 'text-red-500' : 'text-green-500'}`}>
                                    {workerOwed ? 'শ্রমিক পাবে' : 'অগ্রিম'}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </button>
                    </div>
                  )
                })
              : (monthRows as MonthRow[]).map((r, idx) => {
                  const key    = r.month
                  const isExp  = expanded === key
                  const bal    = Number(r.balance ?? 0)
                  const owedToWorker = bal > 0
                  const monthLabel = new Date(r.month).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })

                  return (
                    <div key={key}>
                      {(idx === 0 || new Date(monthRows[idx-1].month).getFullYear() !== new Date(r.month).getFullYear()) && (
                        <div className="flex items-center gap-2 my-3 first:mt-0">
                          <div className="flex-1 h-px bg-gray-100" />
                          <span className="text-[10px] text-gray-400 font-medium px-2">
                            {new Date(r.month).toLocaleDateString('bn-BD', { year: 'numeric' })}
                          </span>
                          <div className="flex-1 h-px bg-gray-100" />
                        </div>
                      )}

                      <button onClick={() => setExpanded(isExp ? null : key)}
                        className={`w-full text-left bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${
                          isExp ? 'border-purple-200 shadow-md' : 'border-gray-100 active:bg-gray-50'}`}>
                        <div className="flex items-stretch">
                          <div className={`w-1 flex-shrink-0 ${owedToWorker ? 'bg-red-400' : bal < 0 ? 'bg-green-400' : 'bg-gray-200'}`} />
                          <div className="flex-1 px-4 py-3">
                            <div className="flex items-start gap-3">
                              <div className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center flex-shrink-0 text-base">🗓️</div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-gray-800">{monthLabel}</p>
                                <p className="text-xs text-gray-500 mt-0.5">বেতন: {formatBDT(Number(r.salary ?? 0))}</p>
                                {Number(r.absent_deduct ?? 0) > 0 && (
                                  <p className="text-xs text-red-500 mt-0.5">কর্তন: {formatBDT(Number(r.absent_deduct))}</p>
                                )}
                              </div>
                              <div className="text-right flex-shrink-0">
                                <p className="text-sm font-black text-gray-800">{formatBDT(Number(r.bill ?? 0))}</p>
                                <p className="text-[9px] text-gray-400">বিল</p>
                                <div className={`mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold inline-block ${
                                  owedToWorker ? 'bg-red-50 text-red-600' : bal < 0 ? 'bg-green-50 text-green-600' : 'bg-gray-50 text-gray-500'}`}>
                                  {bal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(bal))}
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center pr-3 pl-1">
                            <svg className={`w-4 h-4 text-gray-300 transition-transform duration-200 ${isExp ? 'rotate-180' : ''}`}
                              fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                          </div>
                        </div>

                        {isExp && (
                          <div className="border-t border-purple-100 bg-purple-50/50 px-4 py-3 space-y-2">
                            <DetailRow label="মূল বেতন" value={formatBDT(Number(r.salary))} />
                            {Number(r.absent_deduct ?? 0) > 0 && (
                              <DetailRow label="অনুপস্থিতি কর্তন" value={`− ${formatBDT(Number(r.absent_deduct))}`} accent="text-red-600" />
                            )}
                            {Number(r.bonus ?? 0) > 0 && (
                              <DetailRow label="বোনাস" value={formatBDT(Number(r.bonus))} accent="text-green-600" />
                            )}
                            <div className="border-t border-purple-200 pt-2 mt-1">
                              <DetailRow label="মোট বিল" value={formatBDT(Number(r.bill))} bold />
                            </div>
                            {Number(r.cash_paid ?? 0) > 0 && (
                              <DetailRow label="নগদ পরিশোধ" value={formatBDT(Number(r.cash_paid))} accent="text-green-700" />
                            )}
                            <div className={`rounded-xl px-3 py-2 mt-2 flex justify-between items-center ${
                              owedToWorker ? 'bg-red-100' : bal < 0 ? 'bg-green-100' : 'bg-gray-100'}`}>
                              <span className="text-xs text-gray-600">মাসিক ব্যালেন্স</span>
                              <div className="text-right">
                                <p className={`text-sm font-black ${owedToWorker ? 'text-red-700' : bal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                                  {bal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(bal))}
                                </p>
                                {bal !== 0 && (
                                  <p className={`text-[10px] ${owedToWorker ? 'text-red-500' : 'text-green-500'}`}>
                                    {owedToWorker ? 'শ্রমিক পাবে' : 'কোম্পানি পাবে'}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                      </button>
                    </div>
                  )
                })
            }

            {/* Closing balance */}
            <div className={`rounded-2xl p-4 mt-4 ${workerGets ? 'bg-red-50 border border-red-100' : balance < 0 ? 'bg-green-50 border border-green-100' : 'bg-gray-50 border border-gray-200'}`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 font-medium">সমগ্র ব্যালেন্স</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">{displayRows.length}টি রেকর্ড</p>
                </div>
                <div className="text-right">
                  <p className={`text-xl font-black ${workerGets ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? '—' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${workerGets ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {workerGets ? 'শ্রমিক পাবে' : balance < 0 ? 'কোম্পানি পাবে' : 'পরিশোধিত'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-gray-200">
                <div className="bg-white rounded-xl px-3 py-2">
                  <p className="text-[10px] text-gray-400">মোট বিল</p>
                  <p className="text-sm font-bold text-gray-800">{formatBDT(Number(summary?.total_bill ?? 0))}</p>
                </div>
                <div className="bg-white rounded-xl px-3 py-2">
                  <p className="text-[10px] text-gray-400">পরিশোধ</p>
                  <p className="text-sm font-bold text-green-600">{formatBDT(Number(summary?.total_paid ?? 0))}</p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </MobileLayout>
  )
}

function DetailRow({ label, value, bold = false, subtle = false, accent = 'text-gray-800' }: {
  label: string; value: string; bold?: boolean; subtle?: boolean; accent?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className={`text-xs ${subtle ? 'text-gray-400' : 'text-gray-500'}`}>{label}</span>
      <span className={`text-xs text-right ${bold ? `font-black ${accent}` : subtle ? 'text-gray-500' : accent}`}>{value}</span>
    </div>
  )
}
