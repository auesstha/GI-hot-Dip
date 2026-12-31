import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'


// ── Types ─────────────────────────────────────────────────────────────────────

interface DailyRow {
  entry_date: string
  product_id: string
  product_name: string
  product_type: string
  output_kg: number
  bw_used_kg: number
  zinc_kg: number       // lead/zinc for jhar wire (renamed in migration 009)
  coating_used_kg: number
  bundle_count: number
  scrap_kg: number
  source: string        // 'legacy' | 'batch'
  log_id?: string
  note?: string | null
}

interface AttendanceWorker {
  name: string
  is_present: boolean
}

interface AttendanceDay {
  attendance_date: string
  present: number
  total: number
  workers: AttendanceWorker[]
}

type ViewMode = 'summary' | 'daily' | 'product'

// ── Helpers ───────────────────────────────────────────────────────────────────

function dhakaToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }
function dhakaDaysAgo(n: number) {
  const d = new Date(); d.setDate(d.getDate() - n)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function dhakaWeekStart() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  const dow = d.getDay(); const offset = dow === 6 ? 0 : -(dow + 1)
  d.setDate(d.getDate() + offset); return d.toLocaleDateString('en-CA')
}
function dhakaMonthStart(offset = 0) {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).toLocaleDateString('en-CA')
}
function dhakaMonthEnd(offset = 0) {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), d.getMonth() + offset + 1, 0).toLocaleDateString('en-CA')
}

function fmt(n: number, dec = 1) {
  return n.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}
function fmtDate(iso: string) {
  return new Date(iso + 'T00:00:00').toLocaleDateString('bn-BD', { weekday: 'short', day: 'numeric', month: 'short' })
}

const PRESETS = [
  { key: 'today',     label: 'আজ',        from: dhakaToday,         to: dhakaToday },
  { key: 'yesterday', label: 'গতকাল',     from: () => dhakaDaysAgo(1), to: () => dhakaDaysAgo(1) },
  { key: 'week',      label: 'এই সপ্তাহ', from: dhakaWeekStart,     to: dhakaToday },
  { key: 'month',     label: 'এই মাস',    from: () => dhakaMonthStart(0), to: () => dhakaMonthEnd(0) },
  { key: 'prevmonth', label: 'গত মাস',    from: () => dhakaMonthStart(-1), to: () => dhakaMonthEnd(-1) },
]

// ── Component ─────────────────────────────────────────────────────────────────

export default function ProductionReport() {
  const navigate = useNavigate()

  // Date state — default to this month
  const [dateFrom, setDateFrom] = useState(() => dhakaMonthStart(0))
  const [dateTo,   setDateTo]   = useState(() => dhakaMonthEnd(0))
  const [activePreset, setActivePreset] = useState('month')


  const [viewMode, setViewMode] = useState<ViewMode>('summary')
  const [rows, setRows]         = useState<DailyRow[]>([])
  const [attendance, setAttendance] = useState<AttendanceDay[]>([])
  const [loading, setLoading]   = useState(false)
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set())
  const [expandedProducts, setExpandedProducts] = useState<Set<string>>(new Set())
  // Which date's worker popup is open
  const [workerPopupDate, setWorkerPopupDate] = useState<string | null>(null)

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchData = useCallback(async (from: string, to: string) => {
    setLoading(true)
    setExpandedDates(new Set())
    setExpandedProducts(new Set())

    // Fetch from v_production_daily (migration 009 columns)
    const { data: prodData, error: prodErr } = await supabase
      .from('v_production_daily')
      .select('entry_date, log_id, product_id, product_name, product_type, output_kg, bw_used_kg, zinc_kg, coating_used_kg, bundle_count, scrap_kg, note, source')
      .gte('entry_date', from)
      .lte('entry_date', to)
      .order('entry_date', { ascending: false })

    if (prodErr) console.error('v_production_daily error:', prodErr)

    setRows((prodData ?? []).map((r: any) => ({
      entry_date:    r.entry_date,
      log_id:        r.log_id,
      product_id:    r.product_id,
      product_name:  r.product_name ?? '',
      product_type:  r.product_type ?? '',
      output_kg:     Number(r.output_kg ?? 0),
      bw_used_kg:    Number(r.bw_used_kg ?? 0),
      zinc_kg:       Number(r.zinc_kg ?? 0),
      coating_used_kg: Number(r.coating_used_kg ?? 0),
      bundle_count:  Number(r.bundle_count ?? 0),
      scrap_kg:      Number(r.scrap_kg ?? 0),
      source:        r.source ?? 'legacy',
      note:          r.note ?? null,
    })))

    // Fetch GI section attendance with worker names
    const { data: attData } = await supabase
      .from('daily_attendance')
      .select('attendance_date, is_present, workers!inner(section, parties!inner(name))')
      .gte('attendance_date', from)
      .lte('attendance_date', to)

    if (attData) {
      const byDate = new Map<string, { present: number; total: number; workers: AttendanceWorker[] }>()
      for (const rec of attData as any[]) {
        const sec: string = rec.workers?.section ?? ''
        const isGI = sec.toLowerCase().includes('gi') || sec.toLowerCase().includes('জিআই') || sec === ''
        if (!isGI) continue
        const d = rec.attendance_date as string
        const existing = byDate.get(d) ?? { present: 0, total: 0, workers: [] }
        const workerName: string = rec.workers?.parties?.name ?? 'অজানা'
        existing.workers.push({ name: workerName, is_present: rec.is_present })
        byDate.set(d, {
          present: existing.present + (rec.is_present ? 1 : 0),
          total:   existing.total + 1,
          workers: existing.workers,
        })
      }
      setAttendance(Array.from(byDate.entries()).map(([attendance_date, v]) => ({
        attendance_date, ...v,
        // Sort: present first, then alphabetical
        workers: v.workers.sort((a, b) =>
          Number(b.is_present) - Number(a.is_present) || a.name.localeCompare(b.name)
        ),
      })))
    }

    setLoading(false)
  }, [])

  useEffect(() => { fetchData(dateFrom, dateTo) }, [fetchData, dateFrom, dateTo])

  // ── Derived data ───────────────────────────────────────────────────────────

  const totals = rows.reduce(
    (acc, r) => ({
      output: acc.output + r.output_kg,
      bw:     acc.bw     + r.bw_used_kg,
      zinc:   acc.zinc   + r.zinc_kg,
      coat:   acc.coat   + r.coating_used_kg,
      scrap:  acc.scrap  + r.scrap_kg,
      bundles: acc.bundles + r.bundle_count,
    }),
    { output: 0, bw: 0, zinc: 0, coat: 0, scrap: 0, bundles: 0 }
  )

  // Group by date
  const byDate = new Map<string, DailyRow[]>()
  rows.forEach(r => {
    const list = byDate.get(r.entry_date) ?? []
    list.push(r); byDate.set(r.entry_date, list)
  })
  const sortedDates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a))

  // Group by product
  const byProduct = new Map<string, { name: string; type: string; rows: DailyRow[] }>()
  rows.forEach(r => {
    const existing = byProduct.get(r.product_id) ?? { name: r.product_name, type: r.product_type, rows: [] }
    existing.rows.push(r)
    byProduct.set(r.product_id, existing)
  })
  const sortedProducts = Array.from(byProduct.entries()).sort(([,a],[,b]) => a.name.localeCompare(b.name))

  // Attendance lookup
  const attByDate = new Map(attendance.map(a => [a.attendance_date, a]))

  const productionDays = sortedDates.length
  const totalWorkerDays = attendance.reduce((s, a) => s + a.present, 0)

  // ── Date preset handler ────────────────────────────────────────────────────
  function applyPreset(key: string, from: string, to: string) {
    setDateFrom(from); setDateTo(to); setActivePreset(key)
  }

  // ── Render helpers ─────────────────────────────────────────────────────────

  function toggleDate(d: string) {
    setExpandedDates(prev => {
      const next = new Set(prev)
      next.has(d) ? next.delete(d) : next.add(d)
      return next
    })
  }
  function toggleProduct(id: string) {
    setExpandedProducts(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-indigo-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-indigo-200 active:text-white">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">উৎপাদন রিপোর্ট</h1>
        </div>

        {/* Date presets */}
        <div className="flex gap-1.5 overflow-x-auto scrollbar-none mb-2">
          {PRESETS.map(p => (
            <button key={p.key}
              onClick={() => applyPreset(p.key, p.from(), p.to())}
              className={`flex-shrink-0 text-[11px] px-3 py-1 rounded-full font-semibold ${
                activePreset === p.key ? 'bg-white text-indigo-800' : 'bg-indigo-700/60 text-white'
              }`}>{p.label}</button>
          ))}
          <button
            onClick={() => setActivePreset('custom')}
            className={`flex-shrink-0 text-[11px] px-3 py-1 rounded-full font-semibold ${
              activePreset === 'custom' ? 'bg-white text-indigo-800' : 'bg-indigo-700/60 text-white'
            }`}>কাস্টম</button>
        </div>

        {/* Date inputs */}
        <div className="flex gap-2">
          <input type="date" value={dateFrom}
            onChange={e => { setDateFrom(e.target.value); setActivePreset('custom') }}
            className="flex-1 h-8 bg-indigo-700/50 border border-indigo-500 rounded-xl px-2 text-xs text-white focus:outline-none" />
          <span className="text-indigo-300 self-center">—</span>
          <input type="date" value={dateTo}
            onChange={e => { setDateTo(e.target.value); setActivePreset('custom') }}
            className="flex-1 h-8 bg-indigo-700/50 border border-indigo-500 rounded-xl px-2 text-xs text-white focus:outline-none" />
        </div>

        {/* View mode tabs */}
        <div className="flex gap-1 mt-2 overflow-x-auto scrollbar-none">
          {([
            { key: 'summary', label: 'সারসংক্ষেপ' },
            { key: 'daily',   label: 'দিনভিত্তিক' },
            { key: 'product', label: 'পণ্যভিত্তিক' },
          ] as const).map(tab => (
            <button key={tab.key}
              onClick={() => setViewMode(tab.key)}
              className={`flex-shrink-0 text-[11px] px-3 py-1 rounded-full font-semibold ${
                viewMode === tab.key ? 'bg-white text-indigo-800' : 'bg-white/15 text-white'
              }`}>{tab.label}</button>
          ))}
        </div>
      </div>

      {/* Body */}
      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-4 border-indigo-700 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <p className="text-4xl mb-3">🏭</p>
          <p className="text-sm">এই সময়ে কোনো উৎপাদন নেই</p>
        </div>
      ) : (
        <div className="px-4 py-3 space-y-3">

          {/* ── Summary View ───────────────────────────────────────────────── */}
          {viewMode === 'summary' && (
            <>
              {/* Top KPI cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div className="bg-indigo-50 rounded-2xl p-3">
                  <p className="text-xs text-indigo-500">মোট উৎপাদন</p>
                  <p className="text-base font-bold text-indigo-800">{fmt(totals.output)} KG</p>
                  <p className="text-[10px] text-indigo-400">{productionDays} দিন</p>
                </div>
                <div className="bg-blue-50 rounded-2xl p-3">
                  <p className="text-xs text-blue-500">BW ব্যবহার</p>
                  <p className="text-base font-bold text-blue-800">{fmt(totals.bw)} KG</p>
                  <p className="text-[10px] text-blue-400">
                    অনুপাত {totals.bw > 0 ? fmt(totals.output / totals.bw * 100) : '—'}%
                  </p>
                </div>
                <div className="bg-yellow-50 rounded-2xl p-3">
                  <p className="text-xs text-yellow-600">সীসা / জিঙ্ক</p>
                  <p className="text-base font-bold text-yellow-800">{fmt(totals.zinc)} KG</p>
                  <p className="text-[10px] text-yellow-500">আবরণ {fmt(totals.coat)} KG</p>
                </div>
                <div className="bg-green-50 rounded-2xl p-3">
                  <p className="text-xs text-green-600">বান্ডেল / স্ক্র্যাপ</p>
                  <p className="text-base font-bold text-green-800">{totals.bundles} বান্ডেল</p>
                  <p className="text-[10px] text-green-500">স্ক্র্যাপ {fmt(totals.scrap)} KG</p>
                </div>
              </div>

              {/* Attendance overview */}
              {attendance.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-purple-50 rounded-2xl p-3">
                    <p className="text-xs text-purple-500">GI শ্রমিক কর্মদিবস</p>
                    <p className="text-base font-bold text-purple-800">{totalWorkerDays}</p>
                    <p className="text-[10px] text-purple-400">{productionDays} দিনে</p>
                  </div>
                  <div className="bg-rose-50 rounded-2xl p-3">
                    <p className="text-xs text-rose-500">প্রতি কর্মদিবস উৎপাদন</p>
                    <p className="text-base font-bold text-rose-800">
                      {totalWorkerDays > 0 ? fmt(totals.output / totalWorkerDays) : '—'} KG
                    </p>
                    <p className="text-[10px] text-rose-400">শ্রমিক গড়</p>
                  </div>
                </div>
              )}

              {/* Product summary table */}
              <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
                <div className="px-4 py-2.5 border-b border-gray-100">
                  <p className="text-sm font-bold text-gray-800">পণ্যভিত্তিক সারসংক্ষেপ</p>
                </div>
                <table className="w-full text-xs min-w-[420px]">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">পণ্য</th>
                      <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">উৎপাদন (KG)</th>
                      <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">BW (KG)</th>
                      <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">দক্ষতা</th>
                      <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">বান্ডেল</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {sortedProducts.map(([pid, pg]) => {
                      const pOut     = pg.rows.reduce((s, r) => s + r.output_kg, 0)
                      const pBW      = pg.rows.reduce((s, r) => s + r.bw_used_kg, 0)
                      const pBundles = pg.rows.reduce((s, r) => s + r.bundle_count, 0)
                      const eff      = pBW > 0 ? pOut / pBW * 100 : 0
                      return (
                        <tr key={pid} className="hover:bg-gray-50 cursor-pointer"
                          onClick={() => { setViewMode('product'); toggleProduct(pid) }}>
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-gray-800 whitespace-nowrap">{pg.name}</p>
                            <p className="text-gray-400 text-[10px]">{pg.rows.length}টি এন্ট্রি</p>
                          </td>
                          <td className="text-right px-4 py-2.5 text-gray-700 whitespace-nowrap">{fmt(pOut)}</td>
                          <td className="text-right px-4 py-2.5 text-gray-700 whitespace-nowrap">{fmt(pBW)}</td>
                          <td className={`text-right px-4 py-2.5 font-semibold whitespace-nowrap ${eff >= 95 ? 'text-green-700' : eff >= 90 ? 'text-yellow-700' : 'text-red-600'}`}>
                            {fmt(eff)}%
                          </td>
                          <td className="text-right px-4 py-2.5 text-gray-700 whitespace-nowrap">{pBundles}</td>
                        </tr>
                      )
                    })}
                    <tr className="bg-indigo-50 font-bold">
                      <td className="px-4 py-2.5 text-gray-800">মোট</td>
                      <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">{fmt(totals.output)}</td>
                      <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">{fmt(totals.bw)}</td>
                      <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">
                        {totals.bw > 0 ? fmt(totals.output / totals.bw * 100) : '—'}%
                      </td>
                      <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">{totals.bundles}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

            </>
          )}

          {/* ── Daily View ─────────────────────────────────────────────────── */}
          {viewMode === 'daily' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">{sortedDates.length}টি উৎপাদন তারিখ</p>
                <div className="flex gap-2">
                  <button onClick={() => setExpandedDates(new Set(sortedDates))}
                    className="text-xs text-indigo-600 font-semibold">সব খুলুন</button>
                  <button onClick={() => setExpandedDates(new Set())}
                    className="text-xs text-gray-500 font-semibold">সব বন্ধ</button>
                </div>
              </div>

              {sortedDates.map(date => {
                const dateRows = byDate.get(date) ?? []
                const dateOut  = dateRows.reduce((s, r) => s + r.output_kg, 0)
                const dateBW   = dateRows.reduce((s, r) => s + r.bw_used_kg, 0)
                const dateZinc = dateRows.reduce((s, r) => s + r.zinc_kg + r.coating_used_kg, 0)
                const att      = attByDate.get(date)
                const isOpen   = expandedDates.has(date)

                return (
                  <div key={date} className="bg-white rounded-2xl shadow-sm overflow-hidden">
                    {/* Date header */}
                    <div className="p-3 cursor-pointer active:bg-gray-50"
                      onClick={() => toggleDate(date)}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-gray-800">{fmtDate(date)}</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 items-center">
                            <span className="text-xs text-indigo-700 font-semibold">↑ {fmt(dateOut)} KG</span>
                            <span className="text-xs text-blue-600">BW {fmt(dateBW)} KG</span>
                            {dateZinc > 0 && <span className="text-xs text-yellow-700 font-semibold">জিঙ্ক {fmt(dateZinc)} KG</span>}
                            {att && (
                              <button
                                onClick={e => { e.stopPropagation(); setWorkerPopupDate(date) }}
                                className="flex items-center gap-1 text-xs font-semibold text-purple-700 bg-purple-100 border border-purple-200 rounded-full px-2 py-0.5 active:bg-purple-200"
                              >
                                👷 {att.present} জন
                                {att.total > att.present && (
                                  <span className="text-red-500 ml-0.5">({att.total - att.present} অনুপস্থিত)</span>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-[10px] text-gray-400">{dateRows.length}টি পণ্য</p>
                          <span className="text-gray-400 text-sm">{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Expanded: products on this date */}
                    {isOpen && (
                      <div className="border-t border-gray-100">
                        {/* Attendance row — click to see names */}
                        {att && (
                          <button
                            onClick={() => setWorkerPopupDate(date)}
                            className="w-full px-3 py-2 bg-purple-50 flex items-center gap-2 border-b border-purple-100 active:bg-purple-100 text-left"
                          >
                            <span className="text-sm">👷</span>
                            <span className="text-xs text-purple-700 font-semibold">GI হাজিরা:</span>
                            <span className="text-xs text-purple-800 font-bold">{att.present} উপস্থিত</span>
                            {att.total > att.present && (
                              <span className="text-xs text-red-500">{att.total - att.present} অনুপস্থিত</span>
                            )}
                            <span className="ml-auto text-xs text-purple-500 font-semibold">বিস্তারিত →</span>
                          </button>
                        )}
                        {!att && (
                          <div className="px-3 py-2 bg-orange-50 border-b border-orange-100">
                            <p className="text-xs text-orange-600">⚠️ এই তারিখে হাজিরা তথ্য পাওয়া যায়নি</p>
                          </div>
                        )}

                        {/* Product rows */}
                        {dateRows.map((r, i) => {
                          const eff = r.bw_used_kg > 0 ? r.output_kg / r.bw_used_kg * 100 : 0
                          return (
                            <div key={i} className={`px-3 py-2.5 ${i < dateRows.length - 1 ? 'border-b border-gray-100' : ''}`}>
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-semibold text-gray-800 truncate">{r.product_name}</p>
                                  <div className="flex gap-3 mt-0.5 flex-wrap">
                                    <span className="text-xs text-gray-500">BW {fmt(r.bw_used_kg)} KG</span>
                                    {r.coating_used_kg > 0 && (
                                      <span className="text-xs text-yellow-600">জিঙ্ক {fmt(r.coating_used_kg)} KG</span>
                                    )}
                                    {r.zinc_kg > 0 && r.coating_used_kg === 0 && (
                                      <span className="text-xs text-yellow-600">
                                        {r.product_type === 'jhar_wire' ? 'সীসা' : 'জিঙ্ক'} {fmt(r.zinc_kg)} KG
                                      </span>
                                    )}
                                    {r.bundle_count > 0 && (
                                      <span className="text-xs text-green-600">{r.bundle_count} বান্ডেল</span>
                                    )}
                                    <span className={`text-xs font-semibold ${eff >= 100 ? 'text-green-600' : 'text-yellow-600'}`}>
                                      {fmt(eff)}%
                                    </span>
                                  </div>
                                </div>
                                <div className="text-right flex-shrink-0">
                                  <p className="text-sm font-bold text-indigo-800">{fmt(r.output_kg)} KG</p>
                                  {r.scrap_kg > 0 && (
                                    <p className="text-[10px] text-red-500">স্ক্র্যাপ {fmt(r.scrap_kg)} KG</p>
                                  )}
                                </div>
                              </div>
                            </div>
                          )
                        })}

                        {/* Date totals footer */}
                        <div className="bg-indigo-50 px-3 py-2 flex justify-between">
                          <span className="text-xs font-bold text-indigo-700">
                            মোট: {fmt(dateOut)} KG ({dateRows.length}টি পণ্য)
                          </span>
                          <span className="text-xs text-gray-500">BW {fmt(dateBW)} KG</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* ── Product View ───────────────────────────────────────────────── */}
          {viewMode === 'product' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">{sortedProducts.length}টি পণ্য</p>
                <div className="flex gap-2">
                  <button onClick={() => setExpandedProducts(new Set(sortedProducts.map(([id]) => id)))}
                    className="text-xs text-indigo-600 font-semibold">সব খুলুন</button>
                  <button onClick={() => setExpandedProducts(new Set())}
                    className="text-xs text-gray-500 font-semibold">সব বন্ধ</button>
                </div>
              </div>

              {sortedProducts.map(([pid, pg]) => {
                const pOut     = pg.rows.reduce((s, r) => s + r.output_kg, 0)
                const pBW      = pg.rows.reduce((s, r) => s + r.bw_used_kg, 0)
                const pBundles = pg.rows.reduce((s, r) => s + r.bundle_count, 0)
                const pDays    = new Set(pg.rows.map(r => r.entry_date)).size
                const eff      = pBW > 0 ? pOut / pBW * 100 : 0
                const isOpen   = expandedProducts.has(pid)

                // Group this product's rows by date
                const prodByDate = new Map<string, DailyRow[]>()
                pg.rows.forEach(r => {
                  const list = prodByDate.get(r.entry_date) ?? []
                  list.push(r); prodByDate.set(r.entry_date, list)
                })
                const prodDates = Array.from(prodByDate.keys()).sort((a,b) => b.localeCompare(a))

                return (
                  <div key={pid} className="bg-white rounded-2xl shadow-sm overflow-hidden">
                    {/* Product header */}
                    <div className="p-3 cursor-pointer active:bg-gray-50"
                      onClick={() => toggleProduct(pid)}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-gray-800">{pg.name}</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                            <span className="text-xs text-indigo-700 font-semibold">{fmt(pOut)} KG</span>
                            <span className="text-xs text-blue-600">BW {fmt(pBW)} KG</span>
                            <span className={`text-xs font-semibold ${eff >= 100 ? 'text-green-600' : 'text-yellow-600'}`}>{fmt(eff)}%</span>
                            <span className="text-xs text-gray-400">{pDays} দিন</span>
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs font-bold text-indigo-700">{pBundles > 0 ? `${pBundles} বান্ডেল` : ''}</p>
                          <p className="text-[10px] text-gray-400">{pg.rows.length}টি এন্ট্রি</p>
                          <span className="text-gray-400 text-sm">{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Expanded: dates for this product */}
                    {isOpen && (
                      <div className="border-t border-gray-100 divide-y divide-gray-100">
                        {prodDates.map(date => {
                          const dRows  = prodByDate.get(date) ?? []
                          const dOut   = dRows.reduce((s, r) => s + r.output_kg, 0)
                          const dBW    = dRows.reduce((s, r) => s + r.bw_used_kg, 0)
                          const att    = attByDate.get(date)
                          return (
                            <div key={date} className="px-3 py-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <p className="text-xs font-semibold text-gray-700">{fmtDate(date)}</p>
                                  <div className="flex gap-3 mt-0.5">
                                    <span className="text-xs text-gray-500">BW {fmt(dBW)} KG</span>
                                    {att && <span className="text-xs text-purple-600">👷 {att.present} জন</span>}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <p className="text-sm font-bold text-indigo-800">{fmt(dOut)} KG</p>
                                </div>
                              </div>
                            </div>
                          )
                        })}
                        <div className="bg-indigo-50 px-3 py-2 flex justify-between">
                          <span className="text-xs font-bold text-indigo-700">মোট: {fmt(pOut)} KG</span>
                          <span className="text-xs text-gray-500">BW {fmt(pBW)} KG</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <div className="h-4" />
        </div>
      )}

      {/* ── Worker Attendance Popup ───────────────────────────────────────── */}
      {workerPopupDate && (() => {
        const popupAtt = attByDate.get(workerPopupDate)
        if (!popupAtt) return null
        const presentWorkers = popupAtt.workers.filter(w => w.is_present)
        const absentWorkers  = popupAtt.workers.filter(w => !w.is_present)
        return (
          <>
            {/* Backdrop */}
            <div
              className="fixed inset-0 bg-black/50 z-50"
              onClick={() => setWorkerPopupDate(null)}
            />
            {/* Sheet */}
            <div className="fixed inset-x-0 bottom-0 z-[60] bg-white rounded-t-3xl shadow-2xl max-h-[80vh] flex flex-col">
              {/* Handle */}
              <div className="flex justify-center pt-3 pb-1">
                <div className="w-10 h-1 bg-gray-300 rounded-full" />
              </div>

              {/* Header */}
              <div className="px-5 pb-3 border-b border-gray-100">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-base font-bold text-gray-900">
                      {new Date(workerPopupDate + 'T00:00:00').toLocaleDateString('bn-BD', {
                        weekday: 'long', day: 'numeric', month: 'long'
                      })}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">GI সেকশন হাজিরা</p>
                  </div>
                  <button
                    onClick={() => setWorkerPopupDate(null)}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-gray-100 text-gray-500"
                  >✕</button>
                </div>

                {/* Summary chips */}
                <div className="flex gap-2 mt-3">
                  <span className="flex items-center gap-1.5 bg-green-50 border border-green-200 text-green-700 text-xs font-semibold px-3 py-1.5 rounded-full">
                    <span className="w-2 h-2 bg-green-500 rounded-full" />
                    উপস্থিত: {presentWorkers.length} জন
                  </span>
                  {absentWorkers.length > 0 && (
                    <span className="flex items-center gap-1.5 bg-red-50 border border-red-200 text-red-600 text-xs font-semibold px-3 py-1.5 rounded-full">
                      <span className="w-2 h-2 bg-red-400 rounded-full" />
                      অনুপস্থিত: {absentWorkers.length} জন
                    </span>
                  )}
                </div>
              </div>

              {/* Worker list */}
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-5">

                {/* Present workers */}
                {presentWorkers.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold text-green-700 uppercase tracking-widest mb-2.5">
                      ✅ উপস্থিত ({presentWorkers.length} জন)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {presentWorkers.map((w, i) => (
                        <div key={i} className="flex items-center gap-2.5 bg-green-50 border border-green-100 rounded-xl px-3 py-2.5">
                          <div className="w-8 h-8 bg-green-500 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                            {w.name.charAt(0)}
                          </div>
                          <p className="text-sm font-semibold text-gray-800 leading-tight truncate">{w.name}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Absent workers */}
                {absentWorkers.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold text-red-500 uppercase tracking-widest mb-2.5">
                      ❌ অনুপস্থিত ({absentWorkers.length} জন)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {absentWorkers.map((w, i) => (
                        <div key={i} className="flex items-center gap-2.5 bg-red-50 border border-red-100 rounded-xl px-3 py-2.5 opacity-70">
                          <div className="w-8 h-8 bg-red-300 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                            {w.name.charAt(0)}
                          </div>
                          <p className="text-sm font-semibold text-gray-600 leading-tight truncate">{w.name}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="h-2" />
              </div>
            </div>
          </>
        )
      })()}
    </MobileLayout>
  )
}
