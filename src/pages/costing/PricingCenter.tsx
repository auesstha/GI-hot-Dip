// স্মার্ট তারের দর নির্ধারণ — Wire Pricing Intelligence Center
import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel,
  fmtBDT, fmtKg, fmtRate,
  fetchSizeWiseCost, fetchLabourCost, fetchWeeklyExpenses,
} from '../../utils/costingUtils'
import { supabase } from '../../supabase'

// ── Types ────────────────────────────────────────────────────────────────────

interface PricingRow {
  wireSize: string
  outputKg: number
  // Cost components per KG
  bwCostPerKg: number
  zincCostPerKg: number
  leadCostPerKg: number
  salaCostPerKg: number
  labourCostPerKg: number
  electricityCostPerKg: number
  overheadCostPerKg: number  // rent + admin prorated
  // Totals
  manufacturingCostPerKg: number
  fullyLoadedCostPerKg: number
  // Electricity meta
  electricitySource: string
  hasCapacityStd: boolean
  // Pricing
  markupPct: number
  suggestedPrice: number
  marginPct: number
}

// ── Helper ────────────────────────────────────────────────────────────────────

function pct(n: number, total: number) {
  if (total === 0) return 0
  return (n / total) * 100
}

function sourceColor(src: string) {
  switch (src) {
    case 'electricity_module': return 'text-green-600'
    case 'auto_readings': return 'text-blue-600'
    case 'auto_interpolated': return 'text-blue-500'
    case 'partial_data': return 'text-orange-500'
    case 'provisional_production': return 'text-purple-500'
    case 'cashbook_utilities': return 'text-amber-600'
    default: return 'text-red-500'
  }
}

function sourceBadge(src: string) {
  switch (src) {
    case 'electricity_module': return '(মডিউল)'
    case 'auto_readings': return '(রিডিং)'
    case 'auto_interpolated': return '(আনুমানিক~)'
    case 'partial_data': return '(আংশিক)'
    case 'provisional_production': return '(অনুমান)'
    case 'cashbook_utilities': return '(ক্যাশবুক)'
    default: return '(নেই)'
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function PricingCenter() {
  const navigate = useNavigate()
  const { state } = useLocation() as any

  const availableWeeks = getWeeksBack(13)
  const initWeek = state?.weekStart
    ? availableWeeks.find(w => w.weekStart === state.weekStart) ?? getWeekBounds()
    : getWeekBounds()
  const [selectedWeek, setSelectedWeek] = useState(initWeek)

  const [rows, setRows] = useState<PricingRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expandedSize, setExpandedSize] = useState<string | null>(null)

  // Markup % per size (editable, default 12%)
  const [markups, setMarkups] = useState<Record<string, number>>({})
  const [monthlyRent, setMonthlyRent] = useState(30000)

  useEffect(() => {
    supabase.from('costing_overhead_config')
      .select('config_value')
      .eq('config_key', 'monthly_rent')
      .single()
      .then(({ data }) => { if (data?.config_value) setMonthlyRent(Number(data.config_value)) })
  }, [])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { weekStart, weekEnd } = selectedWeek

      const [sizeRows, labour, expenses] = await Promise.all([
        fetchSizeWiseCost(weekStart, weekEnd),
        fetchLabourCost(weekStart, weekEnd),
        fetchWeeklyExpenses(weekStart, weekEnd),
      ])

      const totalKg = sizeRows.reduce((s, r) => s + r.outputKg, 0)
      const labourCostTotal = labour.totalEarned > 0 ? labour.totalEarned : labour.totalPaid

      const expByGroup: Record<string, number> = {}
      expenses.forEach(e => { expByGroup[e.plGroup] = e.totalAmount })

      // Overhead to allocate by kg
      const rentCost = monthlyRent / 4.33
      const adminCost = (expByGroup['office_other'] ?? 0) + (expByGroup['food'] ?? 0)
      const overheadTotal = rentCost + adminCost

      const pricingRows: PricingRow[] = sizeRows
        .filter(r => r.outputKg > 0)
        .map(r => {
          const kg = r.outputKg
          const share = totalKg > 0 ? kg / totalKg : 0
          const labourPerKg = kg > 0 ? (labourCostTotal * share) / kg : 0
          const overheadPerKg = kg > 0 ? (overheadTotal * share) / kg : 0

          const bwPerKg = kg > 0 ? r.bwCost / kg : 0
          const zincPerKg = kg > 0 ? r.zincCost / kg : 0
          const leadPerKg = kg > 0 ? r.leadCost / kg : 0
          const salaPerKg = kg > 0 ? r.salaCost / kg : 0
          const elecPerKg = kg > 0 ? r.electricityCost / kg : 0

          const mfgPerKg = bwPerKg + zincPerKg + leadPerKg + salaPerKg
            + labourPerKg + elecPerKg + overheadPerKg
          const fullyLoadedPerKg = mfgPerKg
            + (kg > 0 ? ((expByGroup['truck'] ?? 0) + (expByGroup['local_transport'] ?? 0)) * share / kg : 0)

          const markup = markups[r.wireSize] ?? 12
          const suggestedPrice = fullyLoadedPerKg * (1 + markup / 100)

          return {
            wireSize: r.wireSize,
            outputKg: kg,
            bwCostPerKg: bwPerKg,
            zincCostPerKg: zincPerKg,
            leadCostPerKg: leadPerKg,
            salaCostPerKg: salaPerKg,
            labourCostPerKg: labourPerKg,
            electricityCostPerKg: elecPerKg,
            overheadCostPerKg: overheadPerKg,
            manufacturingCostPerKg: mfgPerKg,
            fullyLoadedCostPerKg: fullyLoadedPerKg,
            electricitySource: r.electricitySource,
            hasCapacityStd: r.hasCapacityStd,
            markupPct: markup,
            suggestedPrice,
            marginPct: suggestedPrice > 0 ? ((suggestedPrice - fullyLoadedPerKg) / suggestedPrice) * 100 : 0,
          }
        })

      setRows(pricingRows)
    } catch (e: any) {
      setError(e.message ?? 'ডেটা লোড করা যায়নি')
    } finally {
      setLoading(false)
    }
  }, [selectedWeek, markups, monthlyRent])

  useEffect(() => { loadData() }, [loadData])

  function setMarkup(wireSize: string, value: number) {
    setMarkups(prev => ({ ...prev, [wireSize]: value }))
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-rose-900 to-rose-700 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-rose-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold leading-tight">তারের দর নির্ধারণ</h1>
            <p className="text-rose-300 text-xs">স্মার্ট বিক্রয়মূল্য নির্ধারণ কেন্দ্র</p>
          </div>
          <button
            onClick={loadData}
            className="p-2 rounded-full bg-rose-800 text-rose-200 active:bg-rose-700"
            title="রিফ্রেশ"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
        <select
          className="w-full bg-rose-800 text-white text-sm rounded-lg px-3 py-2 border border-rose-600 focus:outline-none"
          value={selectedWeek.weekStart}
          onChange={e => {
            const w = availableWeeks.find(wk => wk.weekStart === e.target.value)
            if (w) setSelectedWeek({ weekStart: w.weekStart, weekEnd: w.weekEnd })
          }}
        >
          {availableWeeks.map(w => (
            <option key={w.weekStart} value={w.weekStart}>
              {w.label} ({formatWeekLabel(w.weekStart, w.weekEnd)})
            </option>
          ))}
        </select>
      </div>

      <div className="px-4 py-4 space-y-3">
        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 border-4 border-rose-600 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-gray-600">হিসাব করা হচ্ছে…</span>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">⚠ {error}</div>
        )}

        {!loading && rows.length === 0 && !error && (
          <div className="bg-gray-50 rounded-xl p-8 text-center text-gray-500 text-sm">
            এই সপ্তাহে কোনো উৎপাদন নেই
          </div>
        )}

        {/* Info note */}
        {!loading && rows.length > 0 && (
          <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-rose-800 text-xs">
            💡 নিচের মার্কআপ % পরিবর্তন করলে সাথে সাথে প্রস্তাবিত দর আপডেট হবে
          </div>
        )}

        {/* Per-size pricing cards */}
        {!loading && rows.map(row => {
          const isExpanded = expandedSize === row.wireSize
          return (
            <div key={row.wireSize} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              {/* Summary row */}
              <button
                className="w-full px-4 py-3 flex items-center gap-3 active:bg-gray-50"
                onClick={() => setExpandedSize(isExpanded ? null : row.wireSize)}
              >
                <div className="w-10 h-10 bg-rose-100 text-rose-800 rounded-full flex items-center justify-center font-bold text-sm shrink-0">
                  {row.wireSize}
                </div>
                <div className="flex-1 text-left">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-800 text-sm">নং {row.wireSize} তার</span>
                    <span className="text-xs text-gray-500">{fmtKg(row.outputKg)}</span>
                  </div>
                  <div className="flex items-center justify-between mt-0.5">
                    <span className="text-xs text-gray-500">সম্পূর্ণ খরচ: <span className="font-medium text-gray-700">{fmtRate(row.fullyLoadedCostPerKg)}/কেজি</span></span>
                    <span className="text-xs font-bold text-rose-700">{fmtRate(row.suggestedPrice)}/কেজি ↗</span>
                  </div>
                </div>
                <svg
                  className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${isExpanded ? 'rotate-180' : ''}`}
                  fill="none" viewBox="0 0 24 24" stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {/* Expanded detail */}
              {isExpanded && (
                <div className="border-t border-gray-100 px-4 py-3 space-y-3 bg-gray-50">

                  {/* Cost breakdown table */}
                  <div>
                    <h3 className="text-xs font-bold text-gray-600 mb-2 uppercase tracking-wide">প্রতি কেজি খরচ বিভাজন</h3>
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-gray-100">
                        {[
                          { label: '🧵 কাঁচামাল (BW)', value: row.bwCostPerKg, pct: pct(row.bwCostPerKg, row.fullyLoadedCostPerKg) },
                          { label: '⚗️ জিংক', value: row.zincCostPerKg, pct: pct(row.zincCostPerKg, row.fullyLoadedCostPerKg) },
                          { label: '🔩 শিশা', value: row.leadCostPerKg, pct: pct(row.leadCostPerKg, row.fullyLoadedCostPerKg) },
                          { label: '🧂 সালা', value: row.salaCostPerKg, pct: pct(row.salaCostPerKg, row.fullyLoadedCostPerKg) },
                          { label: '👷 শ্রমিক', value: row.labourCostPerKg, pct: pct(row.labourCostPerKg, row.fullyLoadedCostPerKg) },
                          { label: `⚡ বিদ্যুৎ`, value: row.electricityCostPerKg, pct: pct(row.electricityCostPerKg, row.fullyLoadedCostPerKg), extra: (
                            <span className={`ml-1 ${sourceColor(row.electricitySource)}`}>{sourceBadge(row.electricitySource)}</span>
                          )},
                          { label: '🏭 ওভারহেড', value: row.overheadCostPerKg, pct: pct(row.overheadCostPerKg, row.fullyLoadedCostPerKg) },
                        ].filter(item => item.value > 0).map((item, i) => (
                          <tr key={i} className="py-1">
                            <td className="py-1.5 text-gray-600 flex items-center">
                              {item.label}
                              {(item as any).extra}
                            </td>
                            <td className="text-right font-medium text-gray-800 pl-2">{fmtRate(item.value)}</td>
                            <td className="text-right text-gray-400 pl-2 w-14">{item.pct.toFixed(1)}%</td>
                          </tr>
                        ))}
                        <tr className="border-t-2 border-gray-300">
                          <td className="py-1.5 font-bold text-gray-800">মোট (সম্পূর্ণ)</td>
                          <td className="text-right font-bold text-gray-900">{fmtRate(row.fullyLoadedCostPerKg)}</td>
                          <td className="text-right text-gray-500">100%</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Markup slider */}
                  <div className="bg-white rounded-xl p-3 border border-gray-100">
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-xs font-bold text-gray-700">💰 মার্কআপ ও প্রস্তাবিত দর</h3>
                      {!row.hasCapacityStd && (
                        <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
                          ক্যাপাসিটি মান নেই
                        </span>
                      )}
                    </div>

                    {/* Markup % input */}
                    <div className="flex items-center gap-3 mb-3">
                      <label className="text-xs text-gray-600 shrink-0">মার্কআপ %</label>
                      <input
                        type="range"
                        min={0}
                        max={30}
                        step={0.5}
                        value={row.markupPct}
                        onChange={e => setMarkup(row.wireSize, Number(e.target.value))}
                        className="flex-1 accent-rose-600"
                      />
                      <span className="text-sm font-bold text-rose-700 w-12 text-right">
                        {row.markupPct.toFixed(1)}%
                      </span>
                    </div>

                    {/* Price summary grid */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-gray-50 rounded-lg p-2">
                        <p className="text-xs text-gray-500">ব্রেক-ইভেন</p>
                        <p className="font-bold text-gray-800 text-sm">{fmtRate(row.fullyLoadedCostPerKg)}</p>
                        <p className="text-xs text-gray-400">প্রতি কেজি</p>
                      </div>
                      <div className="bg-rose-50 rounded-lg p-2 border border-rose-200">
                        <p className="text-xs text-rose-700 font-medium">প্রস্তাবিত দর</p>
                        <p className="font-bold text-rose-800 text-sm">{fmtRate(row.suggestedPrice)}</p>
                        <p className="text-xs text-rose-600">প্রতি কেজি</p>
                      </div>
                      <div className="bg-green-50 rounded-lg p-2">
                        <p className="text-xs text-green-700">মার্জিন</p>
                        <p className="font-bold text-green-800 text-sm">{row.marginPct.toFixed(1)}%</p>
                        <p className="text-xs text-green-600">বিক্রয়মূল্যের উপর</p>
                      </div>
                    </div>

                    {/* Bundle prices */}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {[25, 50].map(kg => (
                        <div key={kg} className="bg-gray-50 rounded-lg px-3 py-2 flex justify-between items-center">
                          <span className="text-xs text-gray-600">{kg} কেজি বান্ডেল</span>
                          <span className="font-bold text-gray-800 text-sm">{fmtBDT(row.suggestedPrice * kg)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}

        {/* Summary comparison table */}
        {!loading && rows.length > 1 && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <h2 className="text-sm font-bold text-gray-800 mb-3">📊 সাইজ-ভিত্তিক তুলনা</h2>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-gray-500 border-b border-gray-100">
                  <th className="text-left pb-2">নং</th>
                  <th className="text-right pb-2">খরচ/কেজি</th>
                  <th className="text-right pb-2">দর/কেজি</th>
                  <th className="text-right pb-2">মার্জিন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map(row => (
                  <tr key={row.wireSize}>
                    <td className="py-2 font-medium text-gray-800">{row.wireSize}নং</td>
                    <td className="text-right text-gray-600">{fmtRate(row.fullyLoadedCostPerKg)}</td>
                    <td className="text-right font-semibold text-rose-700">{fmtRate(row.suggestedPrice)}</td>
                    <td className="text-right text-green-600">{row.marginPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
