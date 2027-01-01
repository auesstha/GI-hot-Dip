import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel,
  fmtBDT, fmtKg, fmtRate, fmtPct,
  rateSourceLabel, fetchSizeWiseCost, fetchLabourCost, fetchWeeklyExpenses,
  fetchAcidCostBySize, fetchMaterialCycleCostBySize, fetchWeeklyTripCost,
  fetchMonthlyProductionKg, allocateByProductionKg, allocateByMachineTime,
  type SizeWiseCostRow,
} from '../../utils/costingUtils'

export default function SizeWiseCost() {
  const navigate = useNavigate()
  const { state } = useLocation() as any

  const availableWeeks = getWeeksBack(13)
  const initWeek = state?.weekStart
    ? availableWeeks.find(w => w.weekStart === state.weekStart) ?? getWeekBounds()
    : getWeekBounds()
  const [selectedWeek, setSelectedWeek] = useState(initWeek)

  const [rows, setRows] = useState<SizeWiseCostRow[]>([])
  const [loading, setLoading] = useState(false)
  const [expandedSize, setExpandedSize] = useState<string | null>(null)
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
    try {
      // Fetch base size-wise data
      let baseRows = await fetchSizeWiseCost(selectedWeek.weekStart, selectedWeek.weekEnd)

      // Fetch overhead costs in parallel
      // Note: electricity is now computed per-size in rpc_size_wise_production_cost
      // using machine-hour weighting; no separate fetch needed.
      const [labour, expenses, acidCosts, matCycleCosts, tripCost, monthlyProdKg] = await Promise.all([
        fetchLabourCost(selectedWeek.weekStart, selectedWeek.weekEnd),
        fetchWeeklyExpenses(selectedWeek.weekStart, selectedWeek.weekEnd),
        fetchAcidCostBySize(selectedWeek.weekStart, selectedWeek.weekEnd),
        fetchMaterialCycleCostBySize(selectedWeek.weekStart, selectedWeek.weekEnd),
        fetchWeeklyTripCost(selectedWeek.weekStart, selectedWeek.weekEnd),
        fetchMonthlyProductionKg(selectedWeek.weekStart),
      ])

      const totalLabour = labour.totalEarned > 0 ? labour.totalEarned : labour.totalPaid

      // Expense totals by pl_group
      const expByGroup: Record<string, number> = {}
      expenses.forEach(e => { expByGroup[e.plGroup] = e.totalAmount })

      // Rent: distribute monthly rent by production volume.
      // rentPerKg = monthlyRent / monthlyProductionKg, then week cost = rentPerKg × weekKg.
      // Fallback to ÷4.33 if monthly production data is missing.
      const weekTotalKg = baseRows.reduce((s, r) => s + (r.outputKg ?? 0), 0)
      const rentCost = monthlyProdKg > 0
        ? (monthlyRent / monthlyProdKg) * weekTotalKg
        : monthlyRent / 4.33
      const transportCost = (expByGroup['truck'] ?? 0) + (expByGroup['local_transport'] ?? 0) + tripCost
      const adminCost = (expByGroup['office_other'] ?? 0) + (expByGroup['food'] ?? 0)
      const maintenanceCost = expByGroup['repairs_spares'] ?? 0

      // Build acid cost lookup by wire size
      const acidBySize: Record<string, { cost: number; provisional: boolean }> = {}
      acidCosts.forEach(a => {
        acidBySize[a.wireSize] = { cost: a.acidCost, provisional: a.isProvisional }
      })

      // Build material cycle cost lookup: productId → { materialName → { cost, provisional } }
      const matCycleByProduct: Record<string, Record<string, { cost: number; provisional: boolean }>> = {}
      matCycleCosts.forEach(m => {
        if (!matCycleByProduct[m.productId]) matCycleByProduct[m.productId] = {}
        const existing = matCycleByProduct[m.productId][m.materialName]
        matCycleByProduct[m.productId][m.materialName] = {
          cost: (existing?.cost ?? 0) + m.allocatedCost,
          provisional: m.isProvisional,
        }
      })

      // Merge acid + material cycle costs
      baseRows = baseRows.map(r => {
        const matCosts: Record<string, number> = {}
        const matProv: Record<string, boolean> = {}
        const matEntry = matCycleByProduct[r.productId] ?? {}
        Object.entries(matEntry).forEach(([name, v]) => {
          matCosts[name] = v.cost
          matProv[name] = v.provisional
        })
        return {
          ...r,
          acidCost: acidBySize[r.wireSize]?.cost ?? 0,
          acidIsProvisional: acidBySize[r.wireSize]?.provisional ?? false,
          materialCycleCosts: matCosts,
          materialCycleProvisional: matProv,
        }
      })

      // Allocate shared overhead by production KG (electricity excluded — in RPC)
      baseRows = allocateByProductionKg(baseRows, totalLabour, 'labourCost')
      baseRows = allocateByMachineTime(baseRows, rentCost)
      baseRows = allocateByProductionKg(baseRows, transportCost, 'transportCost')
      baseRows = allocateByProductionKg(baseRows, adminCost, 'adminCost')
      baseRows = allocateByProductionKg(baseRows, maintenanceCost, 'otherCost')

      // Compute totals
      baseRows = baseRows.map(r => {
        const matCycleTotal = Object.values(r.materialCycleCosts).reduce((s, v) => s + v, 0)
        const mfg = r.bwCost + r.zincCost + r.leadCost + r.salaCost + r.juteCost
          + r.acidCost + matCycleTotal + r.labourCost + r.electricityCost + r.rentCost + r.otherCost
        const full = mfg + r.transportCost + r.adminCost
        // Cost completeness: how many components are non-zero
        const nonZeroComponents = [
          r.bwCost, r.zincCost, r.labourCost, r.electricityCost, r.rentCost
        ].filter(v => v > 0).length
        const costStatus: SizeWiseCostRow['costStatus'] =
          nonZeroComponents >= 5 ? 'complete' : nonZeroComponents >= 3 ? 'partial' : 'minimal'
        return {
          ...r,
          manufacturingCost: mfg,
          fullyLoadedCost: full,
          costPerKg: r.outputKg > 0 ? mfg / r.outputKg : 0,
          fullyLoadedPerKg: r.outputKg > 0 ? full / r.outputKg : 0,
          costStatus,
        }
      })

      setRows(baseRows)
    } finally {
      setLoading(false)
    }
  }, [selectedWeek, monthlyRent])

  useEffect(() => { loadData() }, [loadData])

  const totalKg = rows.reduce((s, r) => s + r.outputKg, 0)
  const totalMfg = rows.reduce((s, r) => s + r.manufacturingCost, 0)
  const totalFull = rows.reduce((s, r) => s + r.fullyLoadedCost, 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-indigo-900 text-white px-4 lg:px-8 pt-4 pb-6 sticky top-0 z-10">
        <div className="lg:max-w-5xl">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate(-1)} className="text-indigo-200 active:text-white p-1">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1">
              <h1 className="text-lg font-bold">সাইজ-ভিত্তিক উৎপাদন খরচ</h1>
              <p className="text-indigo-300 text-xs">প্রতিটি তারের সাইজে আলাদা হিসাব</p>
            </div>
          </div>
          <select
            className="w-full bg-indigo-800 text-white text-sm rounded-lg px-3 py-2 border border-indigo-600 focus:outline-none"
            value={selectedWeek.weekStart}
            onChange={e => {
              const w = availableWeeks.find(wk => wk.weekStart === e.target.value)
              if (w) setSelectedWeek(w)
            }}
          >
            {availableWeeks.map(w => (
              <option key={w.weekStart} value={w.weekStart}>
                {w.label} ({formatWeekLabel(w.weekStart, w.weekEnd)})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="px-4 lg:px-8 py-4 space-y-4">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* Factory-wide totals */}
        {!loading && rows.length > 0 && (
          <div className="bg-indigo-900 text-white rounded-2xl p-4">
            <h2 className="text-xs text-indigo-300 font-medium uppercase mb-2">কারখানা সামগ্রিক</h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-xs text-indigo-300">মোট উৎপাদন</p>
                <p className="font-bold">{(totalKg / 1000).toFixed(1)} টন</p>
              </div>
              <div>
                <p className="text-xs text-indigo-300">উৎপাদন খরচ / KG</p>
                <p className="font-bold">{fmtRate(totalKg > 0 ? totalMfg / totalKg : 0)}</p>
              </div>
              <div>
                <p className="text-xs text-indigo-300">সম্পূর্ণ খরচ / KG</p>
                <p className="font-bold">{fmtRate(totalKg > 0 ? totalFull / totalKg : 0)}</p>
              </div>
            </div>
            <p className="text-indigo-400 text-xs mt-2 text-center">
              ⚠ কারখানা-ভিত্তিক গড় শুধু সামগ্রিক তথ্যের জন্য — প্রতিটি সাইজের আলাদা হিসাব নিচে দেখুন
            </p>
          </div>
        )}

        {!loading && rows.length === 0 && (
          <div className="bg-gray-50 rounded-xl p-6 text-center text-gray-500">
            <p className="text-2xl mb-2">🏭</p>
            <p className="text-sm">এই সপ্তাহে কোনো উৎপাদন তথ্য নেই</p>
          </div>
        )}

        {/* Per-size cards */}
        {!loading && rows.map(row => {
          const isOpen = expandedSize === row.wireSize
          const bwBadge = rateSourceLabel(row.bwRateSource)
          const zincBadge = rateSourceLabel(row.zincRateSource)

          // Zinc variance
          const zincVariancePct = row.zincStandardCost > 0
            ? ((row.zincCost - row.zincStandardCost) / row.zincStandardCost) * 100
            : 0

          // Hontar display: use actual hontor_count, fallback to calculated (output÷50) for sizes 8-16
          const sizeNum = parseInt(row.wireSize) || 0
          const isStd50KgSize = sizeNum >= 8 && sizeNum <= 16
          const calcHontar = isStd50KgSize && row.outputKg > 0
            ? row.outputKg / 50
            : null
          const displayHontar = row.hontorCount > 0 ? row.hontorCount : calcHontar
          const hontarIsCalculated = row.hontorCount === 0 && calcHontar !== null

          // Bundle display line
          const bundleLine = displayHontar !== null
            ? `হন্টর: ${Number.isInteger(displayHontar) ? displayHontar : displayHontar.toFixed(1)}টি × ৫০ KG${hontarIsCalculated ? ' (হিসাবকৃত)' : ''}`
            : row.bundleCount > 0
              ? `${row.bundleCount}টি বান্ডেল`
              : ''

          return (
            <div key={row.wireSize + row.productId} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              {/* Summary header */}
              <button
                className="w-full text-left p-4 active:bg-gray-50"
                onClick={() => setExpandedSize(isOpen ? null : row.wireSize)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-2xl font-black text-indigo-900">{row.wireSize}নং</span>
                      <span className="text-xs text-gray-500 font-normal">{row.productName}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
                        row.costStatus === 'complete' ? 'bg-green-100 text-green-700' :
                        row.costStatus === 'partial'  ? 'bg-amber-100 text-amber-700' :
                                                        'bg-red-100 text-red-700'
                      }`}>
                        {row.costStatus === 'complete' ? '✓ সম্পূর্ণ' :
                         row.costStatus === 'partial'  ? '~ আংশিক' : '! অসম্পূর্ণ'}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500">
                      উৎপাদন: {fmtKg(row.outputKg)}{bundleLine ? ` · ${bundleLine}` : ''}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      BW ব্যবহার: {fmtKg(row.bwConsumedKg)} · জিংক: {fmtKg(row.zincKg)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-semibold text-indigo-400 uppercase tracking-wide">উৎপাদন খরচ</p>
                    <p className="text-xl font-bold text-indigo-900">{fmtRate(row.costPerKg)}<span className="text-xs font-normal text-gray-400"> /KG</span></p>
                    {row.fullyLoadedPerKg !== row.costPerKg && (
                      <>
                        <p className="text-[10px] font-semibold text-purple-400 uppercase tracking-wide mt-1">পরিবহন সহ</p>
                        <p className="text-sm font-semibold text-purple-700">{fmtRate(row.fullyLoadedPerKg)}<span className="text-xs font-normal text-gray-400"> /KG</span></p>
                      </>
                    )}
                    <p className="text-xs text-blue-600 mt-1">{isOpen ? '▲ বন্ধ করুন' : '▼ বিস্তারিত'}</p>
                  </div>
                </div>

                {/* Quick cost bar */}
                <div className="mt-3 h-2 bg-gray-100 rounded-full overflow-hidden flex gap-0.5">
                  {row.manufacturingCost > 0 && ([
                    { w: row.bwCost, c: 'bg-blue-500' },
                    { w: row.zincCost, c: 'bg-purple-500' },
                    { w: row.leadCost, c: 'bg-pink-500' },
                    { w: row.labourCost, c: 'bg-orange-500' },
                    { w: row.electricityCost + row.rentCost + row.otherCost, c: 'bg-gray-400' },
                  ].map((seg, i) => (
                    <div
                      key={i}
                      className={`${seg.c} h-full`}
                      style={{ width: `${(seg.w / row.fullyLoadedCost * 100).toFixed(1)}%` }}
                    />
                  )))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-400">
                  <span>🔵 BW</span><span>🟣 জিংক</span><span>🟠 শ্রম</span><span>⚫ ওভারহেড</span>
                </div>
              </button>

              {/* Expanded detail */}
              {isOpen && (
                <div className="border-t border-gray-100 bg-gray-50 p-4 space-y-3">
                  {/* BW cost */}
                  <div className="bg-white rounded-xl p-3 border border-gray-100">
                    <div className="flex justify-between items-center mb-2">
                      <h3 className="text-xs font-bold text-gray-700">🧵 ব্ল্যাক ওয়্যার খরচ</h3>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${bwBadge.color}`}>{bwBadge.label}</span>
                    </div>
                    <table className="w-full text-xs text-gray-700">
                      <tbody>
                        <tr><td className="text-gray-500 py-0.5">ব্যবহৃত পরিমাণ</td><td className="text-right font-medium">{fmtKg(row.bwConsumedKg)}</td></tr>
                        <tr><td className="text-gray-500 py-0.5">ক্রয়দর (ভারিত গড়)</td><td className="text-right font-medium">{fmtRate(row.bwPurchaseRate)}</td></tr>
                        <tr className="font-bold border-t border-gray-100">
                          <td className="pt-1">BW খরচ</td>
                          <td className="text-right pt-1 text-blue-700">{fmtBDT(row.bwCost)}</td>
                        </tr>
                        <tr><td className="text-gray-500 py-0.5">খরচের অংশ</td>
                          <td className="text-right">{row.manufacturingCost > 0 ? (row.bwCost / row.manufacturingCost * 100).toFixed(1) : 0}%</td></tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Zinc */}
                  <div className="bg-white rounded-xl p-3 border border-gray-100">
                    <div className="flex justify-between items-center mb-2">
                      <h3 className="text-xs font-bold text-gray-700">⚗️ জিংক খরচ</h3>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${zincBadge.color}`}>{zincBadge.label}</span>
                    </div>
                    <table className="w-full text-xs text-gray-700">
                      <tbody>
                        <tr><td className="text-gray-500 py-0.5">প্রকৃত জিংক</td><td className="text-right font-medium">{fmtKg(row.zincKg)}</td></tr>
                        <tr><td className="text-gray-500 py-0.5">জিংক দর</td><td className="text-right font-medium">{fmtRate(row.zincPurchaseRate)}</td></tr>
                        <tr><td className="text-gray-500 py-0.5">প্রকৃত জিংক খরচ</td><td className="text-right font-medium text-purple-700">{fmtBDT(row.zincCost)}</td></tr>
                        {row.zincStandardGrams > 0 && (
                          <>
                            <tr className="border-t border-gray-100">
                              <td className="text-gray-400 py-0.5 pt-1">মানক জিংক ({(row.zincStandardGrams / row.zincStandardRefKg).toFixed(1)} KG/টন)</td>
                              <td className="text-right text-gray-500">{fmtBDT(row.zincStandardCost)}</td>
                            </tr>
                            <tr>
                              <td className="text-gray-400 py-0.5">ভ্যারিয়েন্স</td>
                              <td className={`text-right font-medium ${Math.abs(zincVariancePct) > 10 ? 'text-red-600' : 'text-green-600'}`}>
                                {fmtPct(zincVariancePct)}
                              </td>
                            </tr>
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Other materials */}
                  {(row.leadKg > 0 || row.salaYards > 0 || row.juteKg > 0) && (
                    <div className="bg-white rounded-xl p-3 border border-gray-100">
                      <h3 className="text-xs font-bold text-gray-700 mb-2">🔩 অন্যান্য উপকরণ</h3>
                      <table className="w-full text-xs text-gray-700">
                        <tbody>
                          {row.leadKg > 0 && (
                            <tr><td className="text-gray-500 py-0.5">শিশা ({fmtKg(row.leadKg)})</td><td className="text-right font-medium">{fmtBDT(row.leadCost)}</td></tr>
                          )}
                          {row.salaYards > 0 && (
                            <tr><td className="text-gray-500 py-0.5">সালা ({row.salaYards.toFixed(1)} yards)</td><td className="text-right font-medium">{fmtBDT(row.salaCost)}</td></tr>
                          )}
                          {row.juteKg > 0 && (
                            <tr><td className="text-gray-500 py-0.5">পাটের থলি ({fmtKg(row.juteKg)})</td><td className="text-right font-medium">{fmtBDT(row.juteCost)}</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Acid cost (size-specific from cycle) */}
                  {(row.acidCost > 0 || true) && (
                    <div className="bg-white rounded-xl p-3 border border-gray-100">
                      <div className="flex items-center justify-between mb-2">
                        <h3 className="text-xs font-bold text-gray-700">🧪 এসিড খরচ</h3>
                        {row.acidCost === 0 && (
                          <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">তথ্য নেই</span>
                        )}
                        {row.acidCost > 0 && row.acidIsProvisional && (
                          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">আনুমানিক</span>
                        )}
                      </div>
                      <table className="w-full text-xs text-gray-700">
                        <tbody>
                          <tr>
                            <td className="text-gray-500 py-0.5">এসিড বরাদ্দ (সাইজ-ভিত্তিক)</td>
                            <td className="text-right font-medium text-teal-700">{row.acidCost > 0 ? fmtBDT(row.acidCost) : '—'}</td>
                          </tr>
                          {row.acidCost === 0 && (
                            <tr><td colSpan={2} className="text-gray-400 text-xs pt-1">এসিড চক্র চালু নেই → <a href="/costing/acid-cycles" className="text-teal-600 underline">এসিড চক্র</a> দেখুন</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Universal material cycle costs (Aluminium, NH4Cl, etc.) */}
                  {Object.keys(row.materialCycleCosts).length > 0 && (
                    <div className="bg-white rounded-xl p-3 border border-gray-100">
                      <h3 className="text-xs font-bold text-gray-700 mb-2">🧪 রাসায়নিক উপকরণ (চক্র ভিত্তিক)</h3>
                      <table className="w-full text-xs text-gray-700">
                        <tbody>
                          {Object.entries(row.materialCycleCosts).map(([name, cost]) => (
                            <tr key={name}>
                              <td className="text-gray-500 py-0.5">
                                {name}
                                {row.materialCycleProvisional[name] && (
                                  <span className="ml-1 text-amber-600">(আনুমানিক)</span>
                                )}
                              </td>
                              <td className="text-right font-medium text-teal-700">{fmtBDT(cost)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {Object.keys(row.materialCycleCosts).length === 0 && (
                    <div className="bg-amber-50 rounded-xl p-3 border border-amber-100">
                      <p className="text-xs text-amber-700">
                        ⚠ এলুমিনিয়াম / NH4Cl চক্র নেই —{' '}
                        <button
                          onClick={() => navigate('/costing/material-cycles')}
                          className="underline font-medium"
                        >উপকরণ চক্র চালু করুন</button>
                      </p>
                    </div>
                  )}

                  {/* Electricity — machine-hour weighted allocation */}
                  <div className="bg-white rounded-xl p-3 border border-gray-100">
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-xs font-bold text-gray-700">⚡ বিদ্যুৎ খরচ (মেশিন-সময় ভিত্তিক)</h3>
                      {!row.hasCapacityStd && (
                        <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">সক্ষমতা মান নেই</span>
                      )}
                      {row.electricitySource === 'missing' && (
                        <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">রিডিং নেই</span>
                      )}
                    </div>
                    <table className="w-full text-xs text-gray-700">
                      <tbody>
                        {row.estimatedMachineHours > 0 && (
                          <tr>
                            <td className="text-gray-500 py-0.5">আনুমানিক মেশিন সময়</td>
                            <td className="text-right font-medium">{row.estimatedMachineHours.toFixed(2)} ঘণ্টা</td>
                          </tr>
                        )}
                        {row.electricityKwh > 0 && (
                          <tr>
                            <td className="text-gray-500 py-0.5">বরাদ্দ বিদ্যুৎ</td>
                            <td className="text-right font-medium">{row.electricityKwh.toFixed(1)} kWh</td>
                          </tr>
                        )}
                        <tr>
                          <td className="text-gray-500 py-0.5">
                            বিদ্যুৎ খরচ
                            {row.electricitySource === 'electricity_module' && <span className="ml-1 text-green-600">(মডিউল)</span>}
                            {row.electricitySource === 'monthly_bill_rate' && <span className="ml-1 text-green-700 font-medium">(মাসিক বিল ÷ উৎপাদন)</span>}
                            {row.electricitySource === 'auto_readings' && <span className="ml-1 text-blue-600">(রিডিং)</span>}
                            {row.electricitySource === 'auto_interpolated' && <span className="ml-1 text-blue-500">(আনুমানিক~)</span>}
                            {row.electricitySource === 'partial_data' && <span className="ml-1 text-orange-500">(আংশিক)</span>}
                            {row.electricitySource === 'provisional_production' && <span className="ml-1 text-purple-500">(অনুমান)</span>}
                            {row.electricitySource === 'cashbook_utilities' && <span className="ml-1 text-amber-600">(ক্যাশবুক)</span>}
                          </td>
                          <td className="text-right font-medium">{row.electricityCost > 0 ? fmtBDT(row.electricityCost) : <span className="text-red-500">—</span>}</td>
                        </tr>
                        {row.outputKg > 0 && row.electricityCost > 0 && (
                          <tr>
                            <td className="text-gray-400 py-0.5">বিদ্যুৎ / KG</td>
                            <td className="text-right text-gray-500">{fmtRate(row.electricityCost / row.outputKg)}</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Shared overhead */}
                  <div className="bg-white rounded-xl p-3 border border-gray-100">
                    <h3 className="text-xs font-bold text-gray-700 mb-2">📊 শেয়ারড ওভারহেড</h3>
                    <table className="w-full text-xs text-gray-700">
                      <tbody>
                        {/* Labour — allocated by production KG share */}
                        <tr>
                          <td className="py-0.5" colSpan={2}>
                            <div className="flex items-center justify-between">
                              <span className="text-gray-500">👷 শ্রমিক মজুরি</span>
                              <span className="font-medium">{row.labourCost > 0 ? fmtBDT(row.labourCost) : <span className="text-red-500">—</span>}</span>
                            </div>
                            {row.labourCost > 0 && totalKg > 0 && (
                              <div className="text-[10px] text-gray-400 mt-0.5 space-y-0.5">
                                <div className="flex justify-between">
                                  <span>বণ্টন পদ্ধতি</span>
                                  <span className="text-gray-500">উৎপাদন KG অনুপাতে</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>এই সাইজের অংশ</span>
                                  <span className="font-medium text-gray-600">{(row.outputKg / totalKg * 100).toFixed(1)}%</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>মজুরি / KG</span>
                                  <span className="font-medium text-gray-600">{row.outputKg > 0 ? fmtRate(row.labourCost / row.outputKg) : '—'}</span>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>

                        {/* Rent — allocated by machine hours */}
                        <tr>
                          <td className="py-0.5" colSpan={2}>
                            <div className="flex items-center justify-between mt-1">
                              <span className="text-gray-500">🏭 কারখানা ভাড়া</span>
                              <span className="font-medium">{fmtBDT(row.rentCost)}</span>
                            </div>
                            {row.rentIsKgFallback ? (
                              <p className="text-[10px] text-amber-500 mt-0.5">⚠ ক্ষমতা মানদণ্ড নেই — KG অনুপাতে বণ্টিত</p>
                            ) : (
                              <div className="text-[10px] text-gray-400 mt-0.5 space-y-0.5">
                                <div className="flex justify-between">
                                  <span>বণ্টন পদ্ধতি</span>
                                  <span className="text-gray-500">মেশিন সময় অনুপাতে</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>আনু. মেশিন সময়</span>
                                  <span className="font-medium text-gray-600">{row.rentMachineHours.toFixed(2)} ঘণ্টা</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>মোট সময়ের অংশ</span>
                                  <span className="font-medium text-gray-600">{row.rentMachineHourPct.toFixed(1)}%</span>
                                </div>
                                <div className="flex justify-between">
                                  <span>ভাড়া / KG</span>
                                  <span className="font-medium text-gray-600">
                                    {row.outputKg > 0
                                      ? '৳' + (row.rentCost / row.outputKg).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                      : '—'}
                                  </span>
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>

                        {/* Maintenance */}
                        <tr>
                          <td className="text-gray-500 py-0.5 pt-1">🔧 মেরামত ও রক্ষণাবেক্ষণ</td>
                          <td className="text-right font-medium pt-1">{row.otherCost > 0 ? fmtBDT(row.otherCost) : <span className="text-red-500">—</span>}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Summary */}
                  <div className="bg-indigo-50 rounded-xl p-3 border border-indigo-200 space-y-2">
                    <h3 className="text-xs font-bold text-indigo-800">💰 সারসংক্ষেপ</h3>

                    {/* Cost build-up */}
                    <table className="w-full text-xs">
                      <tbody>
                        <tr className="font-semibold">
                          <td className="text-gray-700 py-0.5">উৎপাদন খরচ (মোট)</td>
                          <td className="text-right text-indigo-900">{fmtBDT(row.manufacturingCost)}</td>
                        </tr>
                        {row.transportCost > 0 && (
                          <tr><td className="text-gray-500 py-0.5 pl-3">+ পরিবহন</td><td className="text-right">{fmtBDT(row.transportCost)}</td></tr>
                        )}
                        {row.adminCost > 0 && (
                          <tr><td className="text-gray-500 py-0.5 pl-3">+ এডমিন</td><td className="text-right">{fmtBDT(row.adminCost)}</td></tr>
                        )}
                        <tr className="font-bold border-t border-indigo-200">
                          <td className="text-indigo-900 pt-1">সম্পূর্ণ ব্যবসায়িক খরচ</td>
                          <td className="text-right text-purple-700 pt-1">{fmtBDT(row.fullyLoadedCost)}</td>
                        </tr>
                      </tbody>
                    </table>

                    {/* Per-unit rates — two columns */}
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-indigo-200">
                      <div className="bg-white rounded-lg p-2 text-center">
                        <p className="text-[10px] text-indigo-400 font-semibold uppercase tracking-wide">উৎপাদন খরচ</p>
                        <p className="text-sm font-bold text-indigo-800">{fmtRate(row.costPerKg)}</p>
                        <p className="text-[10px] text-gray-400">প্রতি KG</p>
                      </div>
                      <div className="bg-white rounded-lg p-2 text-center">
                        <p className="text-[10px] text-purple-400 font-semibold uppercase tracking-wide">সম্পূর্ণ খরচ</p>
                        <p className="text-sm font-bold text-purple-800">{fmtRate(row.fullyLoadedPerKg)}</p>
                        <p className="text-[10px] text-gray-400">প্রতি KG</p>
                      </div>
                    </div>

                    {/* Hantar boxes */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-indigo-100 rounded-lg p-2 text-center">
                        <p className="text-[10px] text-indigo-500 font-semibold">উৎপাদন / হন্তর</p>
                        <p className="text-sm font-bold text-indigo-900">{fmtBDT(row.costPerKg * 50)}</p>
                        <p className="text-[10px] text-gray-400">50 KG</p>
                      </div>
                      <div className="bg-purple-100 rounded-lg p-2 text-center">
                        <p className="text-[10px] text-purple-500 font-semibold">সম্পূর্ণ / হন্তর</p>
                        <p className="text-sm font-bold text-purple-900">{fmtBDT(row.fullyLoadedPerKg * 50)}</p>
                        <p className="text-[10px] text-gray-400">50 KG (পরিবহন সহ)</p>
                      </div>
                    </div>

                    {/* Production volume */}
                    <div className="text-[10px] text-gray-400 text-center pt-1 border-t border-indigo-100">
                      উৎপাদন: {fmtKg(row.outputKg)} · {row.hontorCount > 0 ? row.hontorCount : row.outputKg > 0 ? (row.outputKg / 50).toFixed(1) : 0}টি হন্তর
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </MobileLayout>
  )
}
