import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import PrintStatement from '../../components/print/PrintStatement'
import type { PrintColumn, PrintRow, SummaryItem } from '../../components/print/PrintStatement'

// ── Types ─────────────────────────────────────────────────────────────────────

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

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function WorkerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,   setSummary]   = useState<WorkerSummary | null>(null)
  const [weekRows,  setWeekRows]  = useState<WeekRow[]>([])
  const [monthRows, setMonthRows] = useState<MonthRow[]>([])
  const [loading,   setLoading]   = useState(true)
  const [error,     setError]     = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)
    const [{ data: summaryData, error: sumErr }, { data: weekData }, { data: monthData }] = await Promise.all([
      supabase.from('v_worker_ledger')
        .select('worker_name, pay_type, total_bill, total_paid, total_advance, balance')
        .eq('worker_id', id).single(),
      supabase.from('v_weekly_payroll')
        .select('week_start, week_end, daily_rate, days_worked, friday_extra_days, bonus, bill, cash_paid, advance, balance')
        .eq('worker_id', id).order('week_start', { ascending: true }),
      supabase.from('v_monthly_payroll')
        .select('month, salary, absent_deduct, bonus, bill, cash_paid, balance')
        .eq('worker_id', id).order('month', { ascending: true }),
    ])
    if (sumErr) { setError(sumErr.message); setLoading(false); return }
    if (summaryData) setSummary(summaryData as WorkerSummary)
    setWeekRows((weekData ?? []) as WeekRow[])
    setMonthRows((monthData ?? []) as MonthRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Derived ──────────────────────────────────────────────────────────────────

  const payType     = summary?.pay_type ?? 'weekly'
  const balance     = Number(summary?.balance ?? 0)
  const workerGets  = balance > 0
  const totalBill   = Number(summary?.total_bill ?? 0)
  const totalPaid   = Number(summary?.total_paid ?? 0)
  const totalAdv    = Number(summary?.total_advance ?? 0)
  const displayRows = payType === 'weekly' ? weekRows : monthRows

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Sticky header ── */}
      <div className="sticky top-0 z-20">

        <div className="bg-gradient-to-br from-indigo-800 via-indigo-700 to-indigo-600 text-white px-4 pt-5 pb-4">

          {/* Back + name */}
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
              <h1 className="text-lg font-extrabold truncate leading-tight">{summary?.worker_name ?? '…'}</h1>
              <p className="text-xs text-indigo-200 mt-0.5">
                {payType === 'weekly' ? '👷 সাপ্তাহিক শ্রমিক' : '🧑‍💼 মাসিক কর্মী'}
              </p>
            </div>
            {!loading && (
              <button
                onClick={() => window.print()}
                className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
                title="প্রিন্ট করুন"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
                </svg>
              </button>
            )}
          </div>

          {/* Balance hero */}
          {!loading && (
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

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট বিল"    value={formatBDT(totalBill)} color="text-red-200" />
                <StatTile label="পরিশোধিত"   value={formatBDT(totalPaid)} color="text-green-200" />
                <StatTile label="অগ্রিম"      value={totalAdv > 0 ? formatBDT(totalAdv) : '—'} color="text-blue-200" />
                <StatTile label="বকেয়া"       value={balance !== 0 ? formatBDT(Math.abs(balance)) : '—'} color={workerGets ? 'text-red-200' : 'text-green-200'} />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-indigo-300 px-1">
                <span>{displayRows.length}টি {payType === 'weekly' ? 'সপ্তাহের' : 'মাসের'} রেকর্ড</span>
              </div>
            </>
          )}
        </div>

        {/* Filter tabs — week/month toggle */}
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          <span className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold bg-indigo-600 text-white shadow-sm`}>
            {payType === 'weekly' ? 'সাপ্তাহিক' : 'মাসিক'}
          </span>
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

        ) : displayRows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো হাজিরা নেই</p>
          </div>

        ) : payType === 'weekly' ? (
          <>
            {weekRows.map((r, idx) => {
              const bal         = Number(r.balance ?? 0)
              const workerOwed  = bal > 0
              const totalDays   = Number(r.days_worked ?? 0) + Number(r.friday_extra_days ?? 0)
              const prevRow     = idx > 0 ? weekRows[idx - 1] : null
              const showYear    = !prevRow || new Date(prevRow.week_start).getFullYear() !== new Date(r.week_start).getFullYear()

              return (
                <div key={r.week_start}>

                  {/* Year divider */}
                  {showYear && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {new Date(r.week_start).toLocaleDateString('bn-BD', { year: 'numeric' })}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  {/* ── Week card ── */}
                  <div className={`rounded-2xl border overflow-hidden shadow-sm bg-white ${workerOwed ? 'border-red-200' : bal < 0 ? 'border-green-200' : 'border-gray-200'}`}>

                    {/* Header strip */}
                    <div className="bg-indigo-50 px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-base">📅</span>
                        <div>
                          <span className="text-xs font-bold text-indigo-700">
                            {fmtDate(r.week_start)} – {fmtDate(r.week_end)}
                          </span>
                          <p className="text-[10px] text-gray-400 mt-0.5">সাপ্তাহিক হাজিরা</p>
                        </div>
                      </div>
                    </div>

                    {/* Body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Days info */}
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-gray-800">
                            {fmtNum(Number(r.days_worked))} দিন কাজ
                          </p>
                          {Number(r.friday_extra_days ?? 0) > 0 && (
                            <p className="text-xs text-orange-600 mt-0.5">+ {r.friday_extra_days} শুক্রবার অতিরিক্ত</p>
                          )}
                        </div>
                        <span className="flex-shrink-0 bg-indigo-50 text-indigo-700 text-xs font-bold px-3 py-1 rounded-full border border-indigo-100">
                          {fmtNum(totalDays)} দিন মোট
                        </span>
                      </div>

                      {/* Calculation box */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        <CalcRow
                          label={`${fmtNum(totalDays)} দিন × ${formatBDT(Number(r.daily_rate))}`}
                          value={formatBDT(Number(r.bill) - Number(r.bonus ?? 0))}
                          valueClass="text-gray-700"
                        />
                        {Number(r.bonus ?? 0) > 0 && (
                          <CalcRow label="বোনাস" value={`+ ${formatBDT(Number(r.bonus))}`} valueClass="text-green-600 font-semibold" />
                        )}
                        <div className="border-t border-gray-200 pt-1.5 mt-1">
                          <CalcRow
                            label="মোট বিল"
                            value={formatBDT(Number(r.bill))}
                            valueClass="font-black text-sm text-red-700"
                            labelClass="font-semibold text-gray-700"
                          />
                        </div>
                        {Number(r.cash_paid ?? 0) > 0 && (
                          <CalcRow label="নগদ পরিশোধ" value={`− ${formatBDT(Number(r.cash_paid))}`} valueClass="text-green-700 font-semibold" />
                        )}
                        {Number(r.advance ?? 0) > 0 && (
                          <CalcRow label="অগ্রিম" value={`− ${formatBDT(Number(r.advance))}`} valueClass="text-blue-700 font-semibold" />
                        )}
                      </div>

                      {/* Running balance footer */}
                      <div className={`flex items-center justify-between pt-2 border-t ${workerOwed ? 'border-red-100' : 'border-green-100'}`}>
                        <p className="text-[10px] text-gray-400">এই সপ্তাহের ব্যালেন্স</p>
                        <div className="text-right">
                          <span className={`text-sm font-black ${workerOwed ? 'text-red-700' : bal < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                            {bal === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(bal))}
                          </span>
                          {bal !== 0 && (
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

            {/* Closing balance */}
            <ClosingCard balance={balance} workerGets={workerGets} totalBill={totalBill} totalPaid={totalPaid} rowCount={weekRows.length} label="সপ্তাহ" />
          </>

        ) : (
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

                  {/* ── Month card ── */}
                  <div className={`rounded-2xl border overflow-hidden shadow-sm bg-white ${owedToWorker ? 'border-red-200' : bal < 0 ? 'border-green-200' : 'border-gray-200'}`}>

                    {/* Header strip */}
                    <div className="bg-indigo-50 px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🗓️</span>
                        <div>
                          <span className="text-xs font-bold text-indigo-700">
                            {fmtMonth(r.month)}
                          </span>
                          <p className="text-[10px] text-gray-400 mt-0.5">মাসিক বেতন</p>
                        </div>
                      </div>
                    </div>

                    {/* Body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Calculation box */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        <CalcRow label="মূল বেতন" value={formatBDT(Number(r.salary))} valueClass="text-gray-700" />
                        {Number(r.absent_deduct ?? 0) > 0 && (
                          <CalcRow label="অনুপস্থিতি কর্তন" value={`− ${formatBDT(Number(r.absent_deduct))}`} valueClass="text-red-600 font-semibold" />
                        )}
                        {Number(r.bonus ?? 0) > 0 && (
                          <CalcRow label="বোনাস" value={`+ ${formatBDT(Number(r.bonus))}`} valueClass="text-green-600 font-semibold" />
                        )}
                        <div className="border-t border-gray-200 pt-1.5 mt-1">
                          <CalcRow
                            label="মোট বিল"
                            value={formatBDT(Number(r.bill))}
                            valueClass="font-black text-sm text-red-700"
                            labelClass="font-semibold text-gray-700"
                          />
                        </div>
                        {Number(r.cash_paid ?? 0) > 0 && (
                          <CalcRow label="নগদ পরিশোধ" value={`− ${formatBDT(Number(r.cash_paid))}`} valueClass="text-green-700 font-semibold" />
                        )}
                      </div>

                      {/* Running balance footer */}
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

            {/* Closing balance */}
            <ClosingCard balance={balance} workerGets={workerGets} totalBill={totalBill} totalPaid={totalPaid} rowCount={monthRows.length} label="মাস" />
          </>
        )}
      </div>

      {/* ── Print area (hidden on screen, shown on print) ── */}
      {!loading && summary && (() => {
        const printSummary: SummaryItem[] = [
          { label: 'মোট বিল',    value: formatBDT(totalBill) },
          { label: 'পরিশোধিত',  value: formatBDT(totalPaid) },
          { label: 'অগ্রিম',     value: totalAdv > 0 ? formatBDT(totalAdv) : '—' },
          {
            label: 'বকেয়া',
            value: balance === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(balance))} (${workerGets ? 'শ্রমিক পাবে' : 'কোম্পানি পাবে'})`,
            highlight: true,
          },
        ]

        const weekCols: PrintColumn[] = [
          { label: 'সপ্তাহ শুরু',       align: 'left',  width: '10%' },
          { label: 'সপ্তাহ শেষ',        align: 'left',  width: '10%' },
          { label: 'দৈনিক রেট',         align: 'right', width: '9%'  },
          { label: 'কাজের দিন',         align: 'right', width: '9%'  },
          { label: 'শুক্র অতিরিক্ত',   align: 'right', width: '10%' },
          { label: 'বোনাস',             align: 'right', width: '9%'  },
          { label: 'মোট বিল',           align: 'right', width: '10%' },
          { label: 'নগদ পরিশোধ',       align: 'right', width: '10%' },
          { label: 'অগ্রিম',            align: 'right', width: '9%'  },
          { label: 'ব্যালেন্স',          align: 'right', width: '9%'  },
        ]

        const monthCols: PrintColumn[] = [
          { label: 'মাস',               align: 'left',  width: '14%' },
          { label: 'বেতন',              align: 'right', width: '12%' },
          { label: 'অনুপস্থিত কর্তন',  align: 'right', width: '14%' },
          { label: 'বোনাস',             align: 'right', width: '12%' },
          { label: 'মোট বিল',           align: 'right', width: '12%' },
          { label: 'নগদ পরিশোধ',       align: 'right', width: '12%' },
          { label: 'ব্যালেন্স',          align: 'right', width: '12%' },
        ]

        const printCols = payType === 'weekly' ? weekCols : monthCols

        const printRows: PrintRow[] = payType === 'weekly'
          ? weekRows.map((r, idx) => ({
              shade: idx % 2 === 0,
              cells: [
                fmtDate(r.week_start),
                fmtDate(r.week_end),
                formatBDT(Number(r.daily_rate)),
                fmtNum(Number(r.days_worked)),
                fmtNum(Number(r.friday_extra_days)),
                formatBDT(Number(r.bonus)),
                formatBDT(Number(r.bill)),
                formatBDT(Number(r.cash_paid)),
                formatBDT(Number(r.advance)),
                formatBDT(Number(r.balance)),
              ],
            }))
          : monthRows.map((r, idx) => ({
              shade: idx % 2 === 0,
              cells: [
                fmtMonth(r.month),
                formatBDT(Number(r.salary)),
                formatBDT(Number(r.absent_deduct)),
                formatBDT(Number(r.bonus)),
                formatBDT(Number(r.bill)),
                formatBDT(Number(r.cash_paid)),
                formatBDT(Number(r.balance)),
              ],
            }))

        return (
          <PrintStatement
            title="শ্রমিক স্টেটমেন্ট"
            partyName={summary.worker_name}
            summaryItems={printSummary}
            columns={printCols}
            rows={printRows}
          />
        )
      })()}
    </MobileLayout>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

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
    <div className="bg-white/15 rounded-xl px-3 py-2.5">
      <p className="text-[10px] text-indigo-200 mb-0.5">{label}</p>
      <p className={`text-sm font-black ${color}`}>{value}</p>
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
