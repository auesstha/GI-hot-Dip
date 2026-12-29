import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import PrintStatement from '../../components/print/PrintStatement'
import type { PrintColumn, PrintRow, SummaryItem } from '../../components/print/PrintStatement'
import PartyDiary from '../../components/diary/PartyDiary'
import PrintFilterModal from '../../components/print/PrintFilterModal'

// ── Types ─────────────────────────────────────────────────────────────────────

interface BhattiRow {
  id: string
  send_date: string
  product_name: string
  sent_kg: number
  returned_kg: number
  rate_per_kg: number | null
  status: string
}

interface Summary {
  party_name: string
  total_sent_kg: number
  total_at_bhatti_kg: number
  total_returned_kg: number
  total_loss_kg: number
  total_bill: number
  total_paid: number
  balance: number
}

type FilterType = 'all' | 'open' | 'partial' | 'closed'

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = { open: 'খোলা', partial: 'আংশিক', closed: 'বন্ধ' }
const STATUS_ICON:  Record<string, string> = { open: '🔥',   partial: '⚡',     closed: '✅' }
const STATUS_BADGE: Record<string, string> = {
  open:    'bg-orange-100 text-orange-700',
  partial: 'bg-yellow-100 text-yellow-700',
  closed:  'bg-green-100  text-green-700',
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

export default function BhattiOwnerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,      setSummary]      = useState<Summary | null>(null)
  const [rows,         setRows]         = useState<BhattiRow[]>([])
  const [loading,      setLoading]      = useState(true)
  const [error,        setError]        = useState<string | null>(null)
  const [filter,       setFilter]       = useState<FilterType>('all')
  const [activeTab,    setActiveTab]    = useState<'ledger'|'diary'>('ledger')
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [printFromDate,  setPrintFromDate]  = useState<string | null>(null)
  const [printToDate,    setPrintToDate]    = useState<string | null>(null)
  const [printTypes,     setPrintTypes]     = useState<string[] | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    type BhattiRaw = {
      id: string; send_date: string; product_id: string
      sent_kg: number; returned_kg: number; rate_per_kg: number | null; status: string
      products: { name: string }[] | { name: string } | null
    }

    const [{ data: sumData, error: sumErr }, { data: bhattiData }] = await Promise.all([
      supabase.from('v_bhatti_owner_ledger')
        .select('party_name, total_sent_kg, total_at_bhatti_kg, total_returned_kg, total_loss_kg, total_bill, total_paid, balance')
        .eq('party_id', id).single(),
      supabase.from('bhatti_log')
        .select('id, send_date, product_id, sent_kg, returned_kg, rate_per_kg, status, products(name)')
        .eq('bhatti_owner_id', id)
        .order('send_date', { ascending: true }),
    ])

    if (sumErr) { setError(sumErr.message); setLoading(false); return }
    if (sumData) setSummary(sumData as Summary)
    setRows(((bhattiData ?? []) as BhattiRaw[]).map(r => ({
      id:           r.id,
      send_date:    r.send_date,
      product_name: (Array.isArray(r.products) ? r.products[0]?.name : r.products?.name) ?? r.product_id,
      sent_kg:      r.sent_kg,
      returned_kg:  r.returned_kg ?? 0,
      rate_per_kg:  r.rate_per_kg,
      status:       r.status,
    })))
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Derived totals ──────────────────────────────────────────────────────────

  const balance        = Number(summary?.balance ?? 0)
  const owes           = balance > 0
  const totalSent      = Number(summary?.total_sent_kg ?? 0)
  const totalReturned  = Number(summary?.total_returned_kg ?? 0)
  const totalAtBhatti  = Number(summary?.total_at_bhatti_kg ?? 0)
  const totalBill      = Number(summary?.total_bill ?? 0)
  const totalPaid      = Number(summary?.total_paid ?? 0)
  const openCount      = rows.filter(r => r.status === 'open').length
  const firstDate      = rows[0]?.send_date ?? null
  const lastDate       = rows[rows.length - 1]?.send_date ?? null

  const filtered = rows.filter(r => filter === 'all' || r.status === filter)

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>

      {/* ── Sticky header ── */}
      <div className="sticky top-0 z-20">

        <div className="bg-gradient-to-br from-rose-700 via-rose-600 to-rose-500 text-white px-4 pt-5 pb-4">

          {/* Back + name */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={() => navigate('/ledger/bhatti-owners')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] text-rose-200 uppercase tracking-widest font-semibold mb-0.5">ভাট্টি মালিক স্টেটমেন্ট</p>
              <h1 className="text-lg font-extrabold truncate leading-tight">{summary?.party_name ?? '…'}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-rose-200">🔥 ভাট্টি মালিক</span>
                {openCount > 0 && (
                  <span className="text-[10px] bg-orange-500/40 text-orange-200 font-bold px-2 py-0.5 rounded-full">
                    {openCount}টি খোলা
                  </span>
                )}
              </div>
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
                <p className="text-xs text-rose-200 mb-1">বর্তমান বকেয়া</p>
                <p className={`text-3xl font-black tracking-tight ${owes ? 'text-red-200' : balance < 0 ? 'text-green-200' : 'text-white'}`}>
                  {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                </p>
                <p className={`text-xs font-semibold mt-0.5 ${owes ? 'text-red-300' : balance < 0 ? 'text-green-300' : 'text-rose-200'}`}>
                  {owes ? 'মালিক পাবে' : balance < 0 ? 'অগ্রিম আছে' : ''}
                </p>
              </div>

              {/* 2×2 stat grid */}
              <div className="grid grid-cols-2 gap-2 mb-3">
                <StatTile label="মোট পাঠানো (KG)"  value={`${fmtNum(totalSent)} KG`}     color="text-orange-200" />
                <StatTile label="ফেরত (KG)"          value={`${fmtNum(totalReturned)} KG`} color="text-green-200" />
                <StatTile label="ভাটায় আছে (KG)"    value={totalAtBhatti > 0 ? `${fmtNum(totalAtBhatti)} KG` : '—'} color="text-yellow-200" />
                <StatTile label="বকেয়া"              value={balance !== 0 ? formatBDT(Math.abs(balance)) : '—'} color={owes ? 'text-red-200' : 'text-green-200'} />
              </div>

              {/* Meta row */}
              <div className="flex items-center justify-between text-[10px] text-rose-300 px-1">
                <span>{rows.length}টি রেকর্ড</span>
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
            ['open',    '🔥 খোলা'],
            ['partial', '⚡ আংশিক'],
            ['closed',  '✅ বন্ধ'],
          ] as [FilterType, string][]).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                filter === k ? 'bg-rose-600 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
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
            className={`flex-1 py-2.5 text-sm font-semibold border-b-2 transition-colors ${activeTab===k ? 'border-rose-600 text-rose-700' : 'border-transparent text-gray-400'}`}>
            {l}
          </button>
        ))}
      </div>

      {activeTab === 'diary' && id && (
        <PartyDiary partyId={id} accentColor="rose" contextLabel="ভাটি মালিক"
          partyName={summary?.party_name}
          txnRows={[]}
        />
      )}

      {activeTab === 'ledger' && (
      <div className="px-3 pt-3 pb-8 space-y-2">

        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-rose-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>

        ) : error ? (
          <div className="text-center py-16 px-4">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm font-medium text-red-600 mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
            <button onClick={fetchData} className="mt-4 px-4 py-2 bg-rose-600 text-white text-xs rounded-xl">আবার চেষ্টা করুন</button>
          </div>

        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🔥</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>

        ) : (
          <>
            {filtered.map((r, idx) => {
              const atBhatti = Number(r.sent_kg ?? 0) - Number(r.returned_kg ?? 0)
              const bill     = r.rate_per_kg != null ? Number(r.sent_kg) * Number(r.rate_per_kg) : null
              const prevRow  = idx > 0 ? filtered[idx - 1] : null
              const showMonth = !prevRow || fmtMonth(prevRow.send_date) !== fmtMonth(r.send_date)

              return (
                <div key={r.id}>

                  {/* Month divider */}
                  {showMonth && (
                    <div className="flex items-center gap-2 pt-2 pb-1">
                      <div className="flex-1 h-px bg-gray-200" />
                      <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide px-1">
                        {fmtMonth(r.send_date)}
                      </span>
                      <div className="flex-1 h-px bg-gray-200" />
                    </div>
                  )}

                  {/* ── Bhatti card ── */}
                  <div className={`rounded-2xl border overflow-hidden shadow-sm bg-white ${
                    r.status === 'open' ? 'border-orange-200' : r.status === 'partial' ? 'border-yellow-200' : 'border-green-200'
                  }`}>

                    {/* Card header strip */}
                    <div className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                      r.status === 'open' ? 'bg-orange-50' : r.status === 'partial' ? 'bg-yellow-50' : 'bg-green-50'
                    }`}>
                      <div className="flex items-center gap-2">
                        <span className="text-base">{STATUS_ICON[r.status] ?? '🔥'}</span>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-bold ${
                              r.status === 'open' ? 'text-orange-700' : r.status === 'partial' ? 'text-yellow-700' : 'text-green-700'
                            }`}>
                              {r.product_name}
                            </span>
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_BADGE[r.status] ?? 'bg-gray-100 text-gray-600'}`}>
                              {STATUS_LABEL[r.status] ?? r.status}
                            </span>
                          </div>
                          <p className="text-[10px] text-gray-400 mt-0.5">{fmtDate(r.send_date)}</p>
                        </div>
                      </div>
                    </div>

                    {/* Card body */}
                    <div className="px-4 py-3 space-y-2.5">

                      {/* KG summary row */}
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-gray-800">
                            পাঠানো: {fmtNum(Number(r.sent_kg))} KG
                          </p>
                          {Number(r.returned_kg) > 0 && (
                            <p className="text-xs text-green-700 mt-0.5">ফেরত: {fmtNum(Number(r.returned_kg))} KG</p>
                          )}
                        </div>
                        {atBhatti > 0 && (
                          <span className="flex-shrink-0 bg-orange-50 text-orange-700 text-xs font-bold px-3 py-1 rounded-full border border-orange-100">
                            {fmtNum(atBhatti)} KG ভাটায়
                          </span>
                        )}
                      </div>

                      {/* Calculation box */}
                      <div className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1.5">
                        {r.rate_per_kg != null ? (
                          <>
                            <CalcRow
                              label={`${fmtNum(Number(r.sent_kg))} KG × ${formatBDT(r.rate_per_kg)}`}
                              value={formatBDT(Number(r.sent_kg) * r.rate_per_kg)}
                              valueClass="text-gray-700"
                            />
                            <div className="border-t border-gray-200 pt-1.5 mt-1">
                              <CalcRow
                                label="আনুমানিক বিল"
                                value={formatBDT(bill!)}
                                valueClass="font-black text-sm text-red-700"
                                labelClass="font-semibold text-gray-700"
                              />
                            </div>
                          </>
                        ) : (
                          <CalcRow
                            label="রেট"
                            value="নির্ধারিত নয়"
                            valueClass="text-amber-600 font-semibold"
                          />
                        )}
                        {Number(r.returned_kg) > 0 && (
                          <CalcRow
                            label="ফেরত এসেছে"
                            value={`${fmtNum(Number(r.returned_kg))} KG`}
                            valueClass="text-green-700 font-semibold"
                          />
                        )}
                      </div>

                      {/* Warning for open/at-bhatti */}
                      {r.status !== 'closed' && atBhatti > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          <span className="text-[10px] bg-orange-50 text-orange-700 px-2.5 py-1 rounded-full border border-orange-100">
                            ⚠️ এখনো ভাটায়: {fmtNum(atBhatti)} KG
                          </span>
                        </div>
                      )}

                    </div>
                  </div>
                </div>
              )
            })}

            {/* ── Closing balance card ── */}
            <div className={`rounded-2xl p-4 mt-2 border ${owes ? 'bg-red-50 border-red-200' : balance < 0 ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
              <p className="text-xs text-gray-500 font-semibold mb-3">সমাপনী হিসাব</p>
              <div className="space-y-1.5 mb-3">
                <CalcRow label="মোট পাঠানো"   value={`${fmtNum(totalSent)} KG`}     valueClass="text-orange-700 font-bold" />
                <CalcRow label="মোট ফেরত"      value={`${fmtNum(totalReturned)} KG`} valueClass="text-green-700 font-semibold" />
                {totalAtBhatti > 0 && (
                  <CalcRow label="ভাটায় আছে"   value={`${fmtNum(totalAtBhatti)} KG`} valueClass="text-yellow-700 font-semibold" />
                )}
                <CalcRow label="মোট বিল"       value={formatBDT(totalBill)}          valueClass="text-red-700 font-bold" />
                <CalcRow label="মোট পরিশোধ"   value={`− ${formatBDT(totalPaid)}`}   valueClass="text-green-700 font-semibold" />
              </div>
              <div className={`border-t pt-3 flex items-center justify-between ${owes ? 'border-red-200' : 'border-green-200'}`}>
                <div>
                  <p className={`text-xl font-black ${owes ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? 'পরিশোধিত' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${owes ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {owes ? 'মালিক পাবে' : balance < 0 ? 'অগ্রিম আছে' : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-gray-700">{rows.length}টি রেকর্ড</p>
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
        allRows={rows.map(r => ({ ...r, entry_date: r.send_date, entry_type: r.status })) as unknown as import('../../components/print/PrintFilterModal').PrintFilterRow[]}
        firstDate={rows[0]?.send_date ?? null}
        lastDate={rows[rows.length-1]?.send_date ?? null}
        accentColor="rose"
        typeOptions={[
          { key: 'bhatti_send',    label: 'ভাটিতে পাঠানো' },
          { key: 'bhatti_return',  label: 'ফেরত' },
          { key: 'bhatti_payment', label: 'পরিশোধ' },
        ]}
        onPrint={(from, to, types) => {
          setPrintFromDate(from); setPrintToDate(to); setPrintTypes(types)
          setTimeout(() => window.print(), 100)
        }}
      />

      {/* ── Print area (hidden on screen, shown on print) ── */}
      {!loading && summary && (() => {
        const pFrom = printFromDate; const pTo = printToDate; void printTypes
        const printableRows = rows.filter(r => (!pFrom || r.send_date >= pFrom) && (!pTo || r.send_date <= pTo))

        const printSummary: SummaryItem[] = [
          { label: 'মোট পাঠানো (KG)', value: `${fmtNum(totalSent)} KG` },
          { label: 'ফেরত (KG)',         value: `${fmtNum(totalReturned)} KG` },
          { label: 'ভাটায় আছে (KG)',   value: totalAtBhatti > 0 ? `${fmtNum(totalAtBhatti)} KG` : '—' },
          {
            label: 'বকেয়া',
            value: balance === 0 ? 'পরিশোধিত' : `${formatBDT(Math.abs(balance))} (${owes ? 'মালিক পাবে' : 'অগ্রিম'})`,
            highlight: true,
          },
        ]

        const printCols: PrintColumn[] = [
          { label: 'তারিখ',          align: 'left',   width: '9%'  },
          { label: 'ধরন',            align: 'left',   width: '8%'  },
          { label: 'পণ্য',           align: 'left',   width: '12%' },
          { label: 'পাঠানো KG',      align: 'right',  width: '8%'  },
          { label: 'ফেরত KG',        align: 'right',  width: '8%'  },
          { label: 'রেট',            align: 'right',  width: '8%'  },
          { label: 'মোট বিল',       align: 'right',  width: '10%' },
          { label: 'পরিশোধ',        align: 'right',  width: '10%' },
          { label: 'রেফারেন্স',     align: 'left',   width: '8%'  },
          { label: 'বিবরণ',         align: 'left',   width: '10%' },
          { label: 'চলমান ব্যালেন্স', align: 'right', width: '9%' },
          { label: 'অবস্থা',         align: 'center', width: '7%'  },
        ]

        const printRows: PrintRow[] = []
        let prevMonth = ''
        printableRows.forEach((r, idx) => {
          const month = fmtMonth(r.send_date)
          if (month !== prevMonth) {
            printRows.push({ cells: [month], divider: true })
            prevMonth = month
          }
          const bill = r.rate_per_kg != null ? Number(r.sent_kg) * Number(r.rate_per_kg) : null
          printRows.push({
            shade: idx % 2 === 0,
            cells: [
              fmtDate(r.send_date),
              STATUS_LABEL[r.status] ?? r.status,
              r.product_name,
              fmtNum(Number(r.sent_kg)),
              Number(r.returned_kg) > 0 ? fmtNum(Number(r.returned_kg)) : null,
              r.rate_per_kg != null ? formatBDT(r.rate_per_kg) : null,
              bill != null ? formatBDT(bill) : null,
              null,
              null,
              null,
              null,
              STATUS_LABEL[r.status] ?? r.status,
            ],
          })
        })

        const printFooter = [
          'সমাপনী',
          '',
          '',
          fmtNum(totalSent),
          fmtNum(totalReturned),
          '',
          formatBDT(totalBill),
          formatBDT(totalPaid),
          '', '',
          formatBDT(Math.abs(balance)),
          balance > 0 ? 'বকেয়া' : 'অগ্রিম',
        ]

        return (
          <PrintStatement
            title="ভাটা মালিক স্টেটমেন্ট"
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
      <p className="text-[10px] text-rose-200 mb-0.5">{label}</p>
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
