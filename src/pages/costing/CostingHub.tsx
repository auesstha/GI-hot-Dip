import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel, isCurrentWeek,
  fmtKg, fmtRate, fmtPct, fmtBDT,
  fetchCostDoctorAlerts, fetchSizeWiseCost, fetchLabourCost, fetchWeeklyExpenses,
  type CostAlert,
} from '../../utils/costingUtils'

// ── Types ────────────────────────────────────────────────────────────────────
interface WeekSummary {
  totalProductionKg: number
  totalPurchaseValue: number
  primaryMaterialCost: number
  zincCost: number
  leadCost: number
  labourCost: number
  electricityCost: number
  rentCost: number
  transportCost: number
  adminCost: number
  otherCost: number
  manufacturingCost: number
  fullyLoadedCost: number
  costPerKg: number
  fullyLoadedPerKg: number
  missingComponents: string[]
  estimatedComponents: string[]
}

// ── Component ────────────────────────────────────────────────────────────────
export default function CostingHub() {
  const navigate = useNavigate()

  // Week selection
  const availableWeeks = getWeeksBack(13) // 13 weeks
  const [selectedWeek, setSelectedWeek] = useState(() => getWeekBounds())

  const [summary, setSummary] = useState<WeekSummary | null>(null)
  const [prevSummary, setPrevSummary] = useState<WeekSummary | null>(null)
  const [alerts, setAlerts] = useState<CostAlert[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Monthly rent from config
  const [monthlyRent, setMonthlyRent] = useState(30000)

  useEffect(() => {
    supabase.from('costing_overhead_config')
      .select('config_value')
      .eq('config_key', 'monthly_rent')
      .single()
      .then(({ data }) => {
        if (data?.config_value) setMonthlyRent(Number(data.config_value))
      })
  }, [])

  const computeSummary = useCallback(async (
    weekStart: string,
    weekEnd: string
  ): Promise<WeekSummary> => {
    const missing: string[] = []
    const estimated: string[] = []

    // Production & size-wise costs
    const sizeRows = await fetchSizeWiseCost(weekStart, weekEnd)

    const totalKg = sizeRows.reduce((s, r) => s + r.outputKg, 0)
    const primaryMat = sizeRows.reduce((s, r) => s + r.bwCost, 0)
    const zincCost = sizeRows.reduce((s, r) => s + r.zincCost, 0)
    const leadCost = sizeRows.reduce((s, r) => s + r.leadCost, 0)
    const salaCost = sizeRows.reduce((s, r) => s + r.salaCost, 0)

    // Check missing rates
    sizeRows.forEach(r => {
      if (r.bwRateSource === 'missing') missing.push(`${r.wireSize}নং BW দর`)
      if (r.zincRateSource === 'missing' && r.zincKg > 0) missing.push('জিংক দর')
    })

    // Labour
    const labour = await fetchLabourCost(weekStart, weekEnd)
    const labourCost = labour.totalEarned > 0 ? labour.totalEarned : labour.totalPaid
    if (labourCost === 0 && totalKg > 0) missing.push('শ্রমিক মজুরি')

    // Expenses by category
    const expenses = await fetchWeeklyExpenses(weekStart, weekEnd)
    const expByGroup: Record<string, number> = {}
    expenses.forEach(e => { expByGroup[e.plGroup] = e.totalAmount })

    const transportCost = (expByGroup['truck'] ?? 0) + (expByGroup['local_transport'] ?? 0)
    const adminCost = (expByGroup['office_other'] ?? 0) + (expByGroup['food'] ?? 0)
    const otherCost = expByGroup['repairs_spares'] ?? 0

    // Electricity: sum from size-wise rows (machine-hour weighted, from RPC)
    let electricityCost = sizeRows.reduce((s, r) => s + r.electricityCost, 0)
    if (electricityCost === 0) {
      estimated.push('বিদ্যুৎ খরচ')
    }

    // Rent allocation: monthly_rent × (week_kg / month_kg)
    // Use simple proportional estimate: rent per week ≈ monthly_rent / 4.33
    const rentCost = monthlyRent / 4.33
    estimated.push('কারখানা ভাড়া (আনুমানিক)')

    // Purchases total
    const { data: purchaseData } = await supabase
      .from('transactions')
      .select('qty_in_kg, rate')
      .in('entry_type', ['purchase', 'material_purchase'])
      .eq('is_deleted', false)
      .gte('entry_date', weekStart)
      .lte('entry_date', weekEnd)

    const totalPurchaseValue = (purchaseData ?? []).reduce(
      (s: number, r: any) => s + Number(r.qty_in_kg ?? 0) * Number(r.rate ?? 0), 0
    )

    const manufacturingCost = primaryMat + zincCost + leadCost + salaCost
      + labourCost + electricityCost + rentCost + otherCost
    const fullyLoadedCost = manufacturingCost + transportCost + adminCost

    return {
      totalProductionKg: totalKg,
      totalPurchaseValue,
      primaryMaterialCost: primaryMat,
      zincCost,
      leadCost,
      labourCost,
      electricityCost,
      rentCost,
      transportCost,
      adminCost,
      otherCost,
      manufacturingCost,
      fullyLoadedCost,
      costPerKg: totalKg > 0 ? manufacturingCost / totalKg : 0,
      fullyLoadedPerKg: totalKg > 0 ? fullyLoadedCost / totalKg : 0,
      missingComponents: [...new Set(missing)],
      estimatedComponents: [...new Set(estimated)],
    }
  }, [monthlyRent])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [s, alertData] = await Promise.all([
        computeSummary(selectedWeek.weekStart, selectedWeek.weekEnd),
        fetchCostDoctorAlerts(selectedWeek.weekStart, selectedWeek.weekEnd),
      ])
      setSummary(s)
      setAlerts(alertData)

      // Previous week comparison
      const prevStart = new Date(selectedWeek.weekStart + 'T00:00:00')
      prevStart.setDate(prevStart.getDate() - 7)
      const prevEnd = new Date(prevStart)
      prevEnd.setDate(prevStart.getDate() + 6)
      const ps = await computeSummary(
        prevStart.toISOString().split('T')[0],
        prevEnd.toISOString().split('T')[0]
      )
      setPrevSummary(ps)
    } catch (e: any) {
      setError(e.message ?? 'ডেটা লোড করা যায়নি')
    } finally {
      setLoading(false)
    }
  }, [selectedWeek, computeSummary])

  useEffect(() => { loadData() }, [loadData])

  const criticalAlerts = alerts.filter(a => a.severity === 'critical')
  const warningAlerts = alerts.filter(a => a.severity === 'warning')

  function costDiff(curr: number, prev: number): string {
    if (prev === 0) return '—'
    const pct = ((curr - prev) / prev) * 100
    return fmtPct(pct)
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-900 to-indigo-700 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-indigo-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold leading-tight">সাপ্তাহিক উৎপাদন খরচ</h1>
            <p className="text-indigo-300 text-xs">AI Production Cost & Factory Intelligence</p>
          </div>
          <button
            onClick={() => navigate('/costing/settings')}
            className="p-2 rounded-full bg-indigo-800 text-indigo-200 active:bg-indigo-700"
            title="সেটিংস"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        </div>

        {/* Week selector */}
        <select
          className="w-full bg-indigo-800 text-white text-sm rounded-lg px-3 py-2 border border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-400"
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

      <div className="px-4 py-4 space-y-4">
        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
            <span className="ml-3 text-gray-600">হিসাব করা হচ্ছে…</span>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">
            ⚠ {error}
          </div>
        )}

        {/* Critical Alerts */}
        {!loading && criticalAlerts.length > 0 && (
          <div className="bg-red-50 border border-red-300 rounded-xl p-4 space-y-2">
            <p className="font-bold text-red-800 text-sm flex items-center gap-2">
              🚨 {criticalAlerts.length}টি জরুরি সমস্যা
            </p>
            {criticalAlerts.map((a, i) => (
              <div key={i} className="text-sm text-red-700">
                <span className="font-medium">{a.titleBn}:</span> {a.detailBn}
              </div>
            ))}
            <button
              onClick={() => navigate('/costing/doctor')}
              className="text-xs text-red-600 underline font-medium mt-1"
            >
              সব সমস্যা দেখুন →
            </button>
          </div>
        )}

        {/* Warning Alerts */}
        {!loading && warningAlerts.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
            <p className="text-amber-800 text-sm font-medium flex items-center gap-2">
              ⚠️ {warningAlerts.length}টি সতর্কতা আছে
              <button onClick={() => navigate('/costing/doctor')} className="text-xs underline ml-2">
                দেখুন →
              </button>
            </p>
          </div>
        )}

        {/* Provisional badge */}
        {!loading && isCurrentWeek(selectedWeek.weekStart) && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-blue-700 text-xs">
            📋 চলতি সপ্তাহ — আনুমানিক হিসাব, নতুন ক্রয় যোগ হলে স্বয়ংক্রিয়ভাবে আপডেট হবে
          </div>
        )}

        {/* Main Summary Cards */}
        {!loading && summary && (
          <>
            {/* Production */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">মোট উৎপাদন</h2>
              <div className="text-3xl font-bold text-gray-900">{fmtKg(summary.totalProductionKg)}</div>
              {prevSummary && prevSummary.totalProductionKg > 0 && (
                <p className="text-xs text-gray-500 mt-1">
                  গত সপ্তাহ: {fmtKg(prevSummary.totalProductionKg)}
                  <span className={`ml-2 font-medium ${
                    summary.totalProductionKg >= prevSummary.totalProductionKg
                      ? 'text-green-600' : 'text-red-600'
                  }`}>
                    {costDiff(summary.totalProductionKg, prevSummary.totalProductionKg)}
                  </span>
                </p>
              )}
            </div>

            {/* Cost per KG — the key metric */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-indigo-900 text-white rounded-2xl p-4">
                <p className="text-indigo-300 text-xs font-medium mb-1">উৎপাদন খরচ / কেজি</p>
                <p className="text-2xl font-bold">{fmtRate(summary.costPerKg)}</p>
                {prevSummary && prevSummary.costPerKg > 0 && (
                  <p className="text-indigo-300 text-xs mt-1">
                    গত: {fmtRate(prevSummary.costPerKg)}
                    <span className={`ml-1 ${
                      summary.costPerKg <= prevSummary.costPerKg ? 'text-green-300' : 'text-red-300'
                    }`}>
                      ({costDiff(summary.costPerKg, prevSummary.costPerKg)})
                    </span>
                  </p>
                )}
                <p className="text-indigo-400 text-xs mt-2">উৎপাদন খরচভিত্তিক</p>
              </div>

              <div className="bg-purple-900 text-white rounded-2xl p-4">
                <p className="text-purple-300 text-xs font-medium mb-1">সম্পূর্ণ খরচ / কেজি</p>
                <p className="text-2xl font-bold">{fmtRate(summary.fullyLoadedPerKg)}</p>
                {prevSummary && prevSummary.fullyLoadedPerKg > 0 && (
                  <p className="text-purple-300 text-xs mt-1">
                    গত: {fmtRate(prevSummary.fullyLoadedPerKg)}
                  </p>
                )}
                <p className="text-purple-400 text-xs mt-2">সম্পূর্ণ ব্যবসায়িক খরচ</p>
              </div>
            </div>

            {/* Cost Breakdown */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <h2 className="text-sm font-bold text-gray-800 mb-3 flex items-center justify-between">
                খরচের বিস্তারিত
                <span className="text-xs font-normal text-gray-500">
                  মোট: {fmtBDT(summary.manufacturingCost)}
                </span>
              </h2>
              <div className="space-y-2">
                {[
                  { label: 'কাঁচামাল (BW)', value: summary.primaryMaterialCost, icon: '🧵', pct: summary.manufacturingCost > 0 ? summary.primaryMaterialCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'জিংক খরচ', value: summary.zincCost, icon: '⚗️', pct: summary.manufacturingCost > 0 ? summary.zincCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'শিশা খরচ', value: summary.leadCost, icon: '🔩', pct: summary.manufacturingCost > 0 ? summary.leadCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'শ্রমিক মজুরি', value: summary.labourCost, icon: '👷', pct: summary.manufacturingCost > 0 ? summary.labourCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'বিদ্যুৎ খরচ', value: summary.electricityCost, icon: '⚡', pct: summary.manufacturingCost > 0 ? summary.electricityCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'কারখানা ভাড়া', value: summary.rentCost, icon: '🏭', pct: summary.manufacturingCost > 0 ? summary.rentCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'মেরামত ও রক্ষণাবেক্ষণ', value: summary.otherCost, icon: '🔧', pct: summary.manufacturingCost > 0 ? summary.otherCost / summary.manufacturingCost * 100 : 0 },
                  { label: 'পরিবহন খরচ', value: summary.transportCost, icon: '🚚', pct: summary.fullyLoadedCost > 0 ? summary.transportCost / summary.fullyLoadedCost * 100 : 0 },
                  { label: 'এডমিন খরচ', value: summary.adminCost, icon: '🏢', pct: summary.fullyLoadedCost > 0 ? summary.adminCost / summary.fullyLoadedCost * 100 : 0 },
                ].filter(i => i.value > 0).map((item, idx) => (
                  <div key={idx} className="flex items-center gap-3">
                    <span className="text-lg w-6 text-center">{item.icon}</span>
                    <div className="flex-1">
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-700">{item.label}</span>
                        <span className="font-semibold text-gray-900">{fmtBDT(item.value)}</span>
                      </div>
                      <div className="mt-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full transition-all"
                          style={{ width: `${Math.min(item.pct, 100)}%` }}
                        />
                      </div>
                    </div>
                    <span className="text-xs text-gray-400 w-10 text-right">{item.pct.toFixed(0)}%</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Raw Material Purchases */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <h2 className="text-sm font-bold text-gray-800 mb-1">মোট কাঁচামাল ক্রয়</h2>
              <p className="text-2xl font-bold text-gray-900">{fmtBDT(summary.totalPurchaseValue)}</p>
              <p className="text-xs text-gray-500 mt-1">
                ক্রয়মূল্য ≠ উৎপাদন খরচ — শুধুমাত্র ব্যবহৃত পরিমাণই খরচে গণনা হয়
              </p>
            </div>

            {/* Missing / Estimated components */}
            {(summary.missingComponents.length > 0 || summary.estimatedComponents.length > 0) && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
                {summary.missingComponents.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-red-700 mb-1">❌ তথ্য পাওয়া যায়নি:</p>
                    <div className="flex flex-wrap gap-1">
                      {summary.missingComponents.map((c, i) => (
                        <span key={i} className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">{c}</span>
                      ))}
                    </div>
                  </div>
                )}
                {summary.estimatedComponents.length > 0 && (
                  <div>
                    <p className="text-xs font-bold text-amber-700 mb-1">📊 আনুমানিক হিসাব:</p>
                    <div className="flex flex-wrap gap-1">
                      {summary.estimatedComponents.map((c, i) => (
                        <span key={i} className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">{c}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Quick Navigation */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-3">বিস্তারিত বিশ্লেষণ</h2>
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'ক্রয়দর বিশ্লেষণ', path: '/costing/purchase-rates', icon: '📈', color: 'bg-blue-50 text-blue-800' },
              { label: 'সাইজ-ভিত্তিক খরচ', path: '/costing/size-wise', icon: '🔢', color: 'bg-indigo-50 text-indigo-800' },
              { label: 'এলুমিনিয়াম চক্র', path: '/costing/material-cycles', icon: '🔄', color: 'bg-purple-50 text-purple-800' },
              { label: 'এসিড চক্র', path: '/costing/acid-cycles', icon: '🧪', color: 'bg-teal-50 text-teal-800' },
              { label: 'বিদ্যুৎ হিসাব', path: '/electricity', icon: '⚡', color: 'bg-yellow-50 text-yellow-800' },
              { label: 'খরচ সিমুলেটর', path: '/costing/simulator', icon: '🧮', color: 'bg-cyan-50 text-cyan-800' },
              { label: 'AI খরচ ডাক্তার', path: '/costing/doctor', icon: '🩺', color: 'bg-red-50 text-red-800' },
              { label: 'AI পরামর্শ', path: '/costing/ask-ai', icon: '🤖', color: 'bg-green-50 text-green-800' },
              { label: 'খরচ যাচাই কেন্দ্র', path: '/costing/completeness', icon: '✅', color: 'bg-emerald-50 text-emerald-800' },
              { label: 'যুক্ত হয়নি', path: '/costing/unmapped', icon: '⚠️', color: 'bg-orange-50 text-orange-800' },
              { label: 'তারের দর নির্ধারণ', path: '/costing/pricing', icon: '💰', color: 'bg-rose-50 text-rose-800' },
            ].map(item => (
              <button
                key={item.path}
                onClick={() => navigate(item.path, { state: { weekStart: selectedWeek.weekStart, weekEnd: selectedWeek.weekEnd } })}
                className={`${item.color} rounded-xl p-3 text-left active:opacity-80 transition-opacity`}
              >
                <div className="text-2xl mb-1">{item.icon}</div>
                <div className="text-xs font-semibold">{item.label}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Cost 25/50 KG */}
        {!loading && summary && summary.costPerKg > 0 && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <h2 className="text-sm font-bold text-gray-800 mb-3">প্যাকেজিং হিসাব</h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { label: 'প্রতি কেজি', kg: 1 },
                { label: 'প্রতি বান্ডেল (25 KG)', kg: 25 },
                { label: 'প্রতি বস্তা (50 KG)', kg: 50 },
              ].map(item => (
                <div key={item.kg} className="bg-gray-50 rounded-xl p-3">
                  <p className="text-xs text-gray-500 mb-1">{item.label}</p>
                  <p className="font-bold text-gray-900 text-sm">{fmtBDT(summary.costPerKg * item.kg)}</p>
                  <p className="text-xs text-gray-400">উৎপাদন</p>
                  <p className="font-bold text-purple-700 text-sm mt-1">{fmtBDT(summary.fullyLoadedPerKg * item.kg)}</p>
                  <p className="text-xs text-gray-400">সম্পূর্ণ</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
