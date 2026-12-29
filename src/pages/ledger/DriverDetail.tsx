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

interface TripRow {
  id: string
  entry_date: string
  vehicle: string | null
  from_location: string
  to_location: string
  goods: string | null
  weight_kg: number
  trip_count: number
  fare_per_trip: number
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
  party_phone: string | null
  total_fare: number
  total_paid: number
  balance: number
  trip_count: number
}

type FilterType = 'all' | 'trip' | 'payment'

// ── Constants ─────────────────────────────────────────────────────────────────

const ENTRY_TYPE_BN: Record<string, string> = {
  trip_fare:   'ট্রিপ ভাড়া',
  job_work_payment: 'পরিশোধ',
  other_payment:    'পরিশোধ',
  opening_balance:  'প্রারম্ভিক',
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

export default function DriverDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,  setSummary]  = useState<Summary | null>(null)
  const [trips,    setTrips]    = useState<TripRow[]>([])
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
    const [{ data: sumData, error: sumErr }, { data: tripData }, { data: ledgerData }] = await Promise.all([
      supabase.from('v_driver_ledger')
        .select('party_name, total_fare, total_paid, balance, trip_count')
        .eq('party_id', id).single(),
      supabase.from('trips')
        .select('id, entry_date, vehicle, from_location, to_location, goods, weight_kg, trip_count, fare_per_trip')
        .eq('driver_id', id)
        .order('entry_date', { ascending: true }),
      supabase.from('v_driver_ledger')
        .select('id, txn_no, entry_date, entry_type, description, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true }),
    ])
    if (sumErr) { setError(sumErr.message); setLoading(false); return }
    if (sumData) {
      const s = sumData as Record<string, unknown>
      setSummary({
        party_name:  String(s.party_name ?? ''),
        party_phone: null,
        total_fare:  Number(s.total_fare ?? 0),
        total_paid:  Number(s.total_paid ?? 0),
        balance:     Number(s.balance ?? 0),
        trip_count:  Number(s.trip_count ?? 0),
      })
    }
    setTrips((tripData ?? []) as TripRow[])
    setLedger((ledgerData ?? []) as LedgerRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Derived totals ──────────────────────────────────────────────────────────

  const balance    = Number(summary?.balance ?? 0)
  const owes       = balance > 0
  const totalFare  = Number(summary?.total_fare ?? 0)
  const totalPaid  = Number(summary?.total_paid ?? 0)
  const totalTrips = trips.reduce((s, t) => s + Number(t.trip_count ?? 1), 0)
  const firstDate  = trips[0]?.entry_date ?? null
  const lastDate   = trips[trips.length - 1]?.entry_date ?? null

  // ── Filter ──────────────────────────────────────────────────────────────────

  const filteredTrips = filter === 'all' || filter === 'trip' ? trips : []
  const filteredLedger = filter === 'all' || filter === 'payment'
    ? ledger.filter(r => !['trip_fare'].includes(r.entry_type))
    : []

  // For 'all' view we show trips; payments are shown below
  const showTrips = filter === 'all' || filter === 'trip'

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Sticky header ── */}
      <div className="sticky top-0 z-20">

        <div className="bg-gradient-to-br from-slate-700 via-slate-600 to-slate-500 text-white px-4 pt-5 pb-4">

          {/* Back + name */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/drivers')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-slate-300 uppercase tracking-widest font-semibold mb-0.5">চালক স্টেটমেন্ট</p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{summary?.party_name ?? '…'}</h1>
              <p className="text-xs text-slate-300 mt-0.5">🚛 ট্রাক চালক</p>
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
                <p className="text-xs text-slate-300 mb-1">বর্তমান বকেয়া</p>
                <p className={`text-3xl font-black tracking-tight ${owes ? 'text-red-200' : balance < 0 ? 'text-green-200' : 'text-white'}`}>
                  {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                </p>
                <p className={`text-xs font-semibold mt-0.5 ${owes ? 'text-red-300' : balance < 0 ? 'text-green-300' : 'text-slate-300'}`}>
                  {owes ? 'ড্রাইভার পাবে' : balance < 0 ? 'অগ্রিম আছে' : ''}
                </p>
              </div>

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট ভাড়া"   value={formatBDT(totalFare)}  color="text-red-200" />
                <StatTile label="পরিশোধিত"    value={formatBDT(totalPaid)}  color="text-green-200" />
                <StatTile label="বকেয়া"        value={balance !== 0 ? formatBDT(Math.abs(balance)) : '—'} color={owes ? 'text-red-200' : 'text-green-200'} />
                <StatTile label="মোট ট্রিপ"   value={`${fmtNum(totalTrips)}টি`} color="text-slate-200" />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-slate-400 px-1">
                <span>{trips.length}টি ট্রিপ রেকর্ড</span>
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
            ['trip',    'ট্রিপ'],
            ['payment', 'পরিশোধ'],
          ] as [FilterType, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                filter === k ? 'bg-slate-700 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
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
            className={`flex-1 py-2.5 text-sm font-semibold border-b-2 transition-colors ${activeTab===k ? 'border-slate-600 text-slate-700' : 'border-transparent text-gray-400'}`}>
            {l}
          </button>
        ))}
      </div>

      {activeTab === 'diary' && id && (
        <PartyDiary partyId={id} accentColor="slate" contextLabel="ড্রাইভার"
          partyName={summary?.party_name}
          txnRows={ledger.map(r => ({ id: r.id, txn_no: r.txn_no, entry_date: r.entry_date, entry_type: r.entry_type, debit: Number((r as any).debit??0), credit: Number((r as any).credit??0), description: (r as any).description??null }))}
        />
      )}

      {activeTab === 'ledger' && (
      <div className="px-3 pt-3 pb-8 space-y-2">

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-slate-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-slate-700 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : (filteredTrips.length === 0 && filteredLedger.length === 0) ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🚛</p>
            <p className="text-sm">কোনো ট্রিপ নেই</p>
          </div>

        ) : (
          <>
            {/* Trip cards */}
            {showTrips && filteredTrips.map((r, idx) => {
              const totalTripFare = Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0)
              const prevRow = idx > 0 ? filteredTrips[idx - 1] : null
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

                  {/* ── Trip card ── */}
                  <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-sm bg-white">

                    {/* Header strip */}
                    <div className="bg-slate-50 px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🚛</span>
                        <div>
                          <span className="text-xs font-bold text-slate-700">
                            {r.from_location} → {r.to_location}
                          </span>
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.entry_date)}</p>
                        </div>
                      </div>
                    </div>

                    {/* Body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* Route + vehicle */}
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          {r.vehicle && <p className="text-sm font-bold text-gray-800">🚗 {r.vehicle}</p>}
                          {r.goods && <p className="text-xs text-gray-500 mt-0.5">📦 {r.goods}</p>}
                          {Number(r.weight_kg ?? 0) > 0 && (
                            <p className="text-xs text-gray-500 mt-0.5">{fmtNum(Number(r.weight_kg))} কেজি মাল</p>
                          )}
                        </div>
                        {Number(r.trip_count ?? 1) > 1 && (
                          <span className="flex-shrink-0 bg-slate-50 text-slate-700 text-xs font-bold px-3 py-1 rounded-full border border-slate-200">
                            {r.trip_count}টি ট্রিপ
                          </span>
                        )}
                      </div>

                      {/* Calculation box */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        {Number(r.trip_count ?? 1) > 1 ? (
                          <CalcRow
                            label={`${r.trip_count}টি ট্রিপ × ${formatBDT(Number(r.fare_per_trip))}`}
                            value={formatBDT(totalTripFare)}
                            valueClass="text-gray-700"
                          />
                        ) : (
                          <CalcRow
                            label="প্রতি ট্রিপ ভাড়া"
                            value={formatBDT(Number(r.fare_per_trip))}
                            valueClass="text-gray-700"
                          />
                        )}
                        <div className="border-t border-gray-200 pt-1.5 mt-1">
                          <CalcRow
                            label="মোট ভাড়া"
                            value={formatBDT(totalTripFare)}
                            valueClass="font-black text-sm text-red-700"
                            labelClass="font-semibold text-gray-700"
                          />
                        </div>
                      </div>

                    </div>
                  </div>
                </div>
              )
            })}

            {/* Payment ledger cards */}
            {filteredLedger.map((r, idx) => {
              const isCredit = Number(r.credit) > 0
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
                          <span className="text-xs font-bold text-green-700">
                            {ENTRY_TYPE_BN[r.entry_type] ?? 'পরিশোধ'}
                          </span>
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.entry_date)}</p>
                        </div>
                      </div>
                      <p className="text-[10px] font-mono text-gray-400">{r.txn_no}</p>
                    </div>
                    <div className="px-4 py-3 space-y-2.5">
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5">
                        <CalcRow
                          label={isCredit ? 'পরিশোধ' : 'ডেবিট'}
                          value={formatBDT(isCredit ? r.credit : r.debit)}
                          valueClass="font-black text-sm text-green-700"
                          labelClass="font-semibold text-gray-700"
                        />
                      </div>
                      {r.description && (
                        <div className="flex flex-wrap gap-1.5">
                          <span className="text-[10px] bg-green-50 text-green-700 px-2.5 py-1 rounded-full border border-green-100 max-w-full truncate">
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
                <CalcRow label="মোট ভাড়া"    value={formatBDT(totalFare)}             valueClass="text-red-700 font-bold" />
                <CalcRow label="মোট পরিশোধ"  value={`− ${formatBDT(totalPaid)}`}      valueClass="text-green-700 font-semibold" />
              </div>
              <div className={`border-t pt-3 flex items-center justify-between ${owes ? 'border-red-200' : 'border-green-200'}`}>
                <div>
                  <p className={`text-xl font-black ${owes ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${owes ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {owes ? 'ড্রাইভার পাবে' : balance < 0 ? 'অগ্রিম আছে' : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-gray-700">{fmtNum(totalTrips)}টি ট্রিপ</p>
                  <p className="text-[10px] text-gray-400">মোট</p>
                </div>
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
        accentColor="slate"
        typeOptions={[
          { key: 'trip_fare',      label: 'ট্রিপ ভাড়া' },
          { key: 'driver_payment', label: 'পরিশোধ' },
          { key: 'driver_advance', label: 'ড্রাইভার অগ্রিম' },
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
        const printableTrips = trips.filter(r => (!pFrom || r.entry_date >= pFrom) && (!pTo || r.entry_date <= pTo))

        const printSummary: SummaryItem[] = [
          { label: 'মোট ভাড়া',   value: formatBDT(totalFare) },
          { label: 'পরিশোধিত',   value: formatBDT(totalPaid) },
          { label: 'মোট ট্রিপ',  value: `${fmtNum(totalTrips)}টি` },
          { label: 'প্রথম ট্রিপ', value: firstDate ? fmtDate(firstDate) : '—' },
          { label: 'শেষ ট্রিপ',  value: lastDate  ? fmtDate(lastDate)  : '—' },
          {
            label: 'বর্তমান বকেয়া',
            value: balance === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(balance))} (${owes ? 'ড্রাইভার পাবে' : 'অগ্রিম'})`,
            highlight: true,
          },
        ]

        const tripCols: PrintColumn[] = [
          { label: 'তারিখ',       align: 'left',  width: '9%'  },
          { label: 'রুট',         align: 'left',  width: '15%' },
          { label: 'গাড়ি',       align: 'left',  width: '9%'  },
          { label: 'মালামাল',    align: 'left',  width: '10%' },
          { label: 'ওজন (KG)',   align: 'right', width: '8%'  },
          { label: 'ট্রিপ সংখ্যা', align: 'right', width: '8%'  },
          { label: 'প্রতি ট্রিপ ভাড়া', align: 'right', width: '10%' },
          { label: 'মোট ভাড়া',  align: 'right', width: '10%' },
          { label: 'ধরন',        align: 'center', width: '7%' },
          { label: 'বিবরণ',      align: 'left',  width: '10%' },
        ]

        const printRows: PrintRow[] = []
        let prevMonth = ''

        printableTrips.forEach((r, idx) => {
          const month = fmtMonth(r.entry_date)
          if (month !== prevMonth) {
            printRows.push({ cells: [month], divider: true })
            prevMonth = month
          }
          const fare = Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0)
          printRows.push({
            shade: idx % 2 === 0,
            cells: [
              fmtDate(r.entry_date),
              `${r.from_location} → ${r.to_location}`,
              r.vehicle ?? null,
              r.goods ?? null,
              Number(r.weight_kg ?? 0) > 0 ? fmtNum(Number(r.weight_kg)) : null,
              fmtNum(Number(r.trip_count ?? 1)),
              formatBDT(Number(r.fare_per_trip)),
              formatBDT(fare),
              'ট্রিপ',
              null,
            ],
          })
        })

        printableRows.filter((r:any) => Number(r.credit) > 0).forEach((r:any, idx:number) => {
          printRows.push({
            shade: idx % 2 === 0,
            cells: [
              fmtDate(r.entry_date),
              null, null, null, null, null, null,
              formatBDT(Number(r.credit)),
              ENTRY_TYPE_BN[r.entry_type] ?? 'পরিশোধ',
              r.description ?? null,
            ],
          })
        })

        const printFooter = [
          'সমাপনী', '', '', '', '',
          `${fmtNum(totalTrips)}টি`,
          '',
          formatBDT(totalFare),
          '',
          '',
        ]

        return (
          <PrintStatement
            title="ড্রাইভার স্টেটমেন্ট"
            partyName={summary.party_name}
            summaryItems={printSummary}
            columns={tripCols}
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
      <p className="text-[10px] text-slate-300 mb-0.5">{label}</p>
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
