import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import PrintStatement from '../../components/print/PrintStatement'
import EvidenceViewer from '../../components/evidence/EvidenceViewer'
import type { PrintColumn, PrintRow, SummaryItem } from '../../components/print/PrintStatement'
import PartyDiary from '../../components/diary/PartyDiary'
import PrintFilterModal from '../../components/print/PrintFilterModal'

// ── Types ─────────────────────────────────────────────────────────────────────

interface BillRow {
  id: string
  entry_date: string
  work_description: string | null
  days: number
  rate: number
  lump_sum: number
}

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  debit: number
  credit: number
}

interface Summary {
  party_name: string
  total_bill: number
  total_paid: number
  balance: number
  total_days: number
}

type FilterType = 'all' | 'bill' | 'payment'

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

export default function OutsideLabourDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,  setSummary]  = useState<Summary | null>(null)
  const [bills,    setBills]    = useState<BillRow[]>([])
  const [ledger,   setLedger]   = useState<LedgerRow[]>([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const [filter,   setFilter]   = useState<FilterType>('all')
  const [activeTab, setActiveTab] = useState<'ledger'|'diary'>('ledger')
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [printFromDate,  setPrintFromDate]  = useState<string | null>(null)
  const [printToDate,    setPrintToDate]    = useState<string | null>(null)
  const [printTypes,     setPrintTypes]     = useState<string[] | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)
    const [{ data: sumData, error: sumErr }, { data: billData }, { data: ledgerData }] = await Promise.all([
      supabase.from('v_outside_labour_ledger')
        .select('party_name, total_bill, total_paid, balance')
        .eq('party_id', id).single(),
      supabase.from('outside_labour_bills')
        .select('id, entry_date, work_description, days, rate, lump_sum')
        .eq('party_id', id)
        .order('entry_date', { ascending: true }),
      supabase.from('v_outside_labour_ledger')
        .select('id, txn_no, entry_date, entry_type, description, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true }),
    ])
    if (sumErr) { setError(sumErr.message); setLoading(false); return }
    if (sumData) {
      const s = sumData as Record<string, unknown>
      setSummary({
        party_name: String(s.party_name ?? ''),
        total_bill: Number(s.total_bill ?? 0),
        total_paid: Number(s.total_paid ?? 0),
        balance:    Number(s.balance ?? 0),
        total_days: 0,
      })
    }
    const fetchedBills = (billData ?? []) as BillRow[]
    setBills(fetchedBills)
    setLedger((ledgerData ?? []) as LedgerRow[])

    // recalc total_days
    const totalDays = fetchedBills.reduce((s, b) => s + (Number(b.lump_sum ?? 0) > 0 ? 0 : Number(b.days ?? 0)), 0)
    setSummary(prev => prev ? { ...prev, total_days: totalDays } : prev)

    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Derived totals ──────────────────────────────────────────────────────────

  const balance    = Number(summary?.balance ?? 0)
  const owes       = balance > 0
  const totalBill  = Number(summary?.total_bill ?? 0)
  const totalPaid  = Number(summary?.total_paid ?? 0)
  const totalDays  = Number(summary?.total_days ?? 0)
  const firstDate  = bills[0]?.entry_date ?? null
  const lastDate   = bills[bills.length - 1]?.entry_date ?? null

  const filteredBills  = filter === 'all' || filter === 'bill'    ? bills  : []
  const filteredLedger = filter === 'all' || filter === 'payment'
    ? ledger.filter(r => Number(r.credit) > 0)
    : []

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Sticky header ── */}
      <div className="sticky top-0 z-20">

        <div className="bg-gradient-to-br from-amber-700 via-amber-600 to-amber-500 text-white px-4 pt-5 pb-4">

          {/* Back + name */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/outside-labour')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-amber-200 uppercase tracking-widest font-semibold mb-0.5">বাইরের শ্রমিক স্টেটমেন্ট</p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{summary?.party_name ?? '…'}</h1>
              <p className="text-xs text-amber-200 mt-0.5">🧱 বাইরের শ্রমিক</p>
            </div>
            {!loading && (
              <button
                onClick={() => setPrintModalOpen(true)}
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
              <div className={`rounded-2xl p-4 mb-3 ${owes ? 'bg-red-500/30 border border-red-400/30' : balance < 0 ? 'bg-green-500/30 border border-green-400/30' : 'bg-white/10'}`}>
                <p className="text-xs text-amber-200 mb-1">বর্তমান বকেয়া</p>
                <p className={`text-3xl font-black tracking-tight ${owes ? 'text-red-200' : balance < 0 ? 'text-green-200' : 'text-white'}`}>
                  {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                </p>
                <p className={`text-xs font-semibold mt-0.5 ${owes ? 'text-red-300' : balance < 0 ? 'text-green-300' : 'text-amber-200'}`}>
                  {owes ? 'শ্রমিক পাবে' : balance < 0 ? 'অগ্রিম আছে' : ''}
                </p>
              </div>

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট বিল"    value={formatBDT(totalBill)} color="text-red-200" />
                <StatTile label="পরিশোধিত"   value={formatBDT(totalPaid)} color="text-green-200" />
                <StatTile label="বকেয়া"       value={balance !== 0 ? formatBDT(Math.abs(balance)) : '—'} color={owes ? 'text-red-200' : 'text-green-200'} />
                <StatTile label="মোট দিন"    value={totalDays > 0 ? `${fmtNum(totalDays)} দিন` : '—'} color="text-amber-200" />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-amber-300 px-1">
                <span>{bills.length}টি বিল</span>
                {firstDate && lastDate && (
                  <span>{fmtDate(firstDate)} – {fmtDate(lastDate)}</span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Filter tabs */}
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ['all',     'সব'],
            ['bill',    'বিল'],
            ['payment', 'পরিশোধ'],
          ] as [FilterType, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                filter === k ? 'bg-amber-600 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Tab switcher */}
      <div className="bg-white border-b border-gray-200 px-4 flex">
        {[['ledger','📋 লেজার'],['diary','📒 ডায়েরি']].map(([k,l]) => (
          <button key={k} onClick={() => setActiveTab(k as 'ledger'|'diary')}
            className={`flex-1 py-2.5 text-sm font-semibold border-b-2 transition-colors ${activeTab===k ? 'border-amber-600 text-amber-700' : 'border-transparent text-gray-400'}`}>
            {l}
          </button>
        ))}
      </div>

      {activeTab === 'diary' && id && (
        <PartyDiary partyId={id} accentColor="amber" contextLabel="বাইরের শ্রমিক"
          partyName={summary?.party_name}
          txnRows={ledger.map(r => ({ id: r.id, txn_no: r.txn_no, entry_date: r.entry_date, entry_type: r.entry_type, debit: Number((r as any).debit??0), credit: Number((r as any).credit??0), description: (r as any).description??null }))}
        />
      )}

      {activeTab === 'ledger' && (
      <div className="px-3 pt-3 pb-8 space-y-2">

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-amber-600 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : (filteredBills.length === 0 && filteredLedger.length === 0) ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🧱</p>
            <p className="text-sm">কোনো বিল নেই</p>
          </div>

        ) : (
          <>
            {/* Bill cards */}
            {filteredBills.map((r, idx) => {
              const isLump = Number(r.lump_sum ?? 0) > 0
              const amount = isLump ? Number(r.lump_sum) : Number(r.days ?? 0) * Number(r.rate ?? 0)
              const prevRow = idx > 0 ? filteredBills[idx - 1] : null
              const showMonth = !prevRow || fmtMonth(prevRow.entry_date) !== fmtMonth(r.entry_date)

              return (
                <div key={r.id}>

                  {showMonth && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {fmtMonth(r.entry_date)}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  {/* ── Bill card ── */}
                  <div className="rounded-2xl border border-amber-200 overflow-hidden shadow-sm bg-white">

                    {/* Header strip */}
                    <div className="bg-amber-50 px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🧱</span>
                        <div>
                          <span className="text-xs font-bold text-amber-700">বিল</span>
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.entry_date)}</p>
                        </div>
                      </div>
                    </div>

                    {/* Body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Work description */}
                      {r.work_description && (
                        <div>
                          <p className="text-sm font-bold text-gray-800 truncate">{r.work_description}</p>
                        </div>
                      )}

                      {/* Calculation box */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        {!isLump ? (
                          <>
                            <CalcRow
                              label={`${fmtNum(Number(r.days))} দিন × ${formatBDT(Number(r.rate))}`}
                              value={formatBDT(amount)}
                              valueClass="text-gray-700"
                            />
                            <div className="border-t border-gray-200 pt-1.5 mt-1">
                              <CalcRow
                                label="মোট বিল"
                                value={formatBDT(amount)}
                                valueClass="font-black text-sm text-red-700"
                                labelClass="font-semibold text-gray-700"
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <CalcRow label="ধরন" value="একমুঠো বিল" valueClass="text-amber-700" />
                            <div className="border-t border-gray-200 pt-1.5 mt-1">
                              <CalcRow
                                label="মোট বিল"
                                value={formatBDT(amount)}
                                valueClass="font-black text-sm text-red-700"
                                labelClass="font-semibold text-gray-700"
                              />
                            </div>
                          </>
                        )}
                      </div>

                    </div>
                  </div>
                </div>
              )
            })}

            {/* Payment ledger cards */}
            {filteredLedger.map((r, idx) => {
              const prevRow  = idx > 0 ? filteredLedger[idx - 1] : null
              const showMonth = !prevRow || fmtMonth(prevRow.entry_date) !== fmtMonth(r.entry_date)

              return (
                <div key={r.id}>
                  {showMonth && filter === 'payment' && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {fmtMonth(r.entry_date)}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  <div className="rounded-2xl border border-green-200 overflow-hidden shadow-sm bg-white">
                    <div className="bg-green-50 px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-base">💳</span>
                        <div>
                          <span className="text-xs font-bold text-green-700">পরিশোধ</span>
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.entry_date)}</p>
                        </div>
                      </div>
                      <p className="text-[10px] font-mono text-gray-400">{r.txn_no}</p>
                    </div>
                    <div className="px-4 py-3 space-y-2.5">
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5">
                        <CalcRow
                          label="পরিশোধ"
                          value={formatBDT(Number(r.credit))}
                          valueClass="font-black text-sm text-green-700"
                          labelClass="font-semibold text-gray-700"
                        />
                      </div>
                      {r.description && (
                        <div className="flex flex-wrap gap-1.5">
                          <span className="text-[10px] bg-amber-50 text-amber-700 px-2.5 py-1 rounded-full border border-amber-100 max-w-full truncate">
                            {r.description}
                          </span>
                        </div>
                      )}
                      <EvidenceViewer module="cashbook" recordId={r.id} className="mt-1" />
                    </div>
                  </div>
                </div>
              )
            })}

            {/* ── Closing balance card ── */}
            <div className={`rounded-2xl p-4 mt-2 border ${owes ? 'bg-red-50 border-red-200' : balance < 0 ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
              <p className="text-xs text-gray-500 font-semibold mb-3">সমাপনী হিসাব</p>
              <div className="space-y-1.5 mb-3">
                <CalcRow label="মোট বিল"    value={formatBDT(totalBill)}             valueClass="text-red-700 font-bold" />
                <CalcRow label="মোট পরিশোধ" value={`− ${formatBDT(totalPaid)}`}      valueClass="text-green-700 font-semibold" />
              </div>
              <div className={`border-t pt-3 flex items-center justify-between ${owes ? 'border-red-200' : 'border-green-200'}`}>
                <div>
                  <p className={`text-xl font-black ${owes ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${owes ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {owes ? 'শ্রমিক পাবে' : balance < 0 ? 'অগ্রিম আছে' : ''}
                  </p>
                </div>
                {totalDays > 0 && (
                  <div className="text-right">
                    <p className="text-sm font-bold text-gray-700">{fmtNum(totalDays)} দিন</p>
                    <p className="text-[10px] text-gray-400">মোট কাজ</p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      )}

      <PrintFilterModal
        open={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        allRows={ledger as unknown as import('../../components/print/PrintFilterModal').PrintFilterRow[]}
        firstDate={ledger[0]?.entry_date ?? null}
        lastDate={ledger[ledger.length-1]?.entry_date ?? null}
        accentColor="amber"
        typeOptions={[
          { key: 'outside_labour_bill',     label: 'বিল' },
          { key: 'outside_labour_payment',  label: 'পরিশোধ' },
          { key: 'outside_labour_advance',  label: 'অগ্রিম' },
        ]}
        onPrint={(from, to, types) => {
          setPrintFromDate(from); setPrintToDate(to); setPrintTypes(types)
          setTimeout(() => window.print(), 100)
        }}
      />

      {/* ── Print area (hidden on screen, shown on print) ── */}
      {!loading && summary && (() => {
        const pFrom = printFromDate; const pTo = printToDate; const pTypes = printTypes ? new Set(printTypes) : null
        const printableRows = (ledger as any[]).filter((r:any) => (!pFrom || r.entry_date >= pFrom) && (!pTo || r.entry_date <= pTo) && (!pTypes || pTypes.has(r.entry_type)))

        const printSummary: SummaryItem[] = [
          { label: 'মোট বিল',    value: formatBDT(totalBill) },
          { label: 'পরিশোধিত',  value: formatBDT(totalPaid) },
          { label: 'মোট দিন',   value: totalDays > 0 ? `${fmtNum(totalDays)} দিন` : '—' },
          {
            label: 'বকেয়া',
            value: balance === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(balance))} (${owes ? 'শ্রমিক পাবে' : 'অগ্রিম'})`,
            highlight: true,
          },
        ]

        const printCols: PrintColumn[] = [
          { label: 'তারিখ',          align: 'left',   width: '9%'  },
          { label: 'TXN/Bill নং',    align: 'left',   width: '9%'  },
          { label: 'ধরন',            align: 'left',   width: '8%'  },
          { label: 'কাজের বিবরণ',   align: 'left',   width: '14%' },
          { label: 'দিন',            align: 'right',  width: '6%'  },
          { label: 'রেট',            align: 'right',  width: '8%'  },
          { label: 'মোট বিল',       align: 'right',  width: '10%' },
          { label: 'নগদ/ব্যাংক',    align: 'right',  width: '10%' },
          { label: 'রেফারেন্স',     align: 'left',   width: '8%'  },
          { label: 'চলমান ব্যালেন্স', align: 'right', width: '10%' },
          { label: 'অবস্থা',         align: 'center', width: '7%'  },
        ]

        const printRows: PrintRow[] = []
        let prevMonth = ''
        let running = 0

        const filteredBillsForPrint = bills.filter(b => (!pFrom || b.entry_date >= pFrom) && (!pTo || b.entry_date <= pTo))
        const allItems: { date: string; type: 'bill' | 'payment'; bill?: BillRow; ledger?: LedgerRow }[] = [
          ...filteredBillsForPrint.map(b => ({ date: b.entry_date, type: 'bill' as const, bill: b })),
          ...printableRows.filter((r:any) => Number(r.credit) > 0).map((r:any) => ({ date: r.entry_date, type: 'payment' as const, ledger: r as LedgerRow })),
        ].sort((a, b) => a.date.localeCompare(b.date))

        allItems.forEach((item, idx) => {
          const month = fmtMonth(item.date)
          if (month !== prevMonth) {
            printRows.push({ cells: [month], divider: true })
            prevMonth = month
          }
          if (item.type === 'bill' && item.bill) {
            const b = item.bill
            const isLump = Number(b.lump_sum ?? 0) > 0
            const amount = isLump ? Number(b.lump_sum) : Number(b.days ?? 0) * Number(b.rate ?? 0)
            running += amount
            printRows.push({
              shade: idx % 2 === 0,
              cells: [
                fmtDate(b.entry_date),
                b.id.substring(0, 8),
                'বিল',
                b.work_description ?? null,
                isLump ? null : fmtNum(Number(b.days)),
                isLump ? null : formatBDT(Number(b.rate)),
                formatBDT(amount),
                null,
                null,
                formatBDT(running),
                owes ? 'বকেয়া' : 'অগ্রিম',
              ],
            })
          } else if (item.type === 'payment' && item.ledger) {
            const r = item.ledger
            running -= Number(r.credit)
            printRows.push({
              shade: idx % 2 === 0,
              cells: [
                fmtDate(r.entry_date),
                r.txn_no,
                'পরিশোধ',
                r.description ?? null,
                null,
                null,
                null,
                formatBDT(Number(r.credit)),
                null,
                formatBDT(Math.abs(running)),
                running > 0 ? 'বকেয়া' : 'অগ্রিম',
              ],
            })
          }
        })

        const printFooter = [
          'সমাপনী', '', '',
          totalDays > 0 ? `${fmtNum(totalDays)} দিন` : '',
          '', '',
          formatBDT(totalBill),
          formatBDT(totalPaid),
          '',
          formatBDT(Math.abs(balance)),
          balance > 0 ? 'বকেয়া' : 'অগ্রিম',
        ]

        return (
          <PrintStatement
            title="বাইরের শ্রমিক স্টেটমেন্ট"
            partyName={summary.party_name}
            summaryItems={printSummary}
            columns={printCols}
            rows={printRows}
            footerCells={printFooter}
          />
        )
      })()}
    </MobileLayout>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatTile({ label, value, color = 'text-white' }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-white/15 rounded-xl px-3 py-2.5">
      <p className="text-[10px] text-amber-200 mb-0.5">{label}</p>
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
