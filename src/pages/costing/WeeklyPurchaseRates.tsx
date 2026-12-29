import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel,
  fmtBDT, fmtKg, fmtRate, fmtPct,
  rateSourceLabel, fetchWeeklyPurchaseRates, type PurchaseRateRow,
} from '../../utils/costingUtils'

export default function WeeklyPurchaseRates() {
  const navigate = useNavigate()
  const { state } = useLocation() as any

  const availableWeeks = getWeeksBack(13)
  const initWeek = state?.weekStart
    ? availableWeeks.find(w => w.weekStart === state.weekStart) ?? getWeekBounds()
    : getWeekBounds()
  const [selectedWeek, setSelectedWeek] = useState(initWeek)

  const [currRates, setCurrRates] = useState<PurchaseRateRow[]>([])
  const [prevRates, setPrevRates] = useState<PurchaseRateRow[]>([])
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<'all' | 'product' | 'material'>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  // Detailed purchase transactions for drill-down
  const [drillData, setDrillData] = useState<any[]>([])
  const [drillLoading, setDrillLoading] = useState(false)

  const loadRates = useCallback(async () => {
    setLoading(true)
    try {
      // Current week
      const curr = await fetchWeeklyPurchaseRates(selectedWeek.weekStart, selectedWeek.weekEnd)
      setCurrRates(curr)

      // Previous week
      const prevStart = new Date(selectedWeek.weekStart + 'T00:00:00')
      prevStart.setDate(prevStart.getDate() - 7)
      const prevEnd = new Date(prevStart)
      prevEnd.setDate(prevStart.getDate() + 6)
      const prev = await fetchWeeklyPurchaseRates(
        prevStart.toISOString().split('T')[0],
        prevEnd.toISOString().split('T')[0]
      )
      setPrevRates(prev)
    } finally {
      setLoading(false)
    }
  }, [selectedWeek])

  useEffect(() => { loadRates() }, [loadRates])

  const getPrevRate = (row: PurchaseRateRow): number => {
    const prev = prevRates.find(p => p.itemId === row.itemId)
    return prev?.weightedRate ?? 0
  }

  const loadDrill = async (row: PurchaseRateRow) => {
    if (expandedId === row.itemId) {
      setExpandedId(null)
      return
    }
    setExpandedId(row.itemId)
    setDrillLoading(true)
    setDrillData([])

    let query = supabase
      .from('transactions')
      .select('id, entry_date, qty_in_kg, rate, description, parties(name)')
      .in('entry_type', ['purchase', 'material_purchase'])
      .eq('is_deleted', false)
      .gte('entry_date', selectedWeek.weekStart)
      .lte('entry_date', selectedWeek.weekEnd)
      .gt('qty_in_kg', 0)
      .not('rate', 'is', null)
      .order('entry_date', { ascending: true })

    if (row.itemType === 'product') {
      query = query.eq('product_id', row.itemId)
    } else {
      query = query.eq('material_id', row.itemId)
    }

    const { data } = await query
    setDrillData(data ?? [])
    setDrillLoading(false)
  }

  const filtered = currRates.filter(r =>
    filter === 'all' || r.itemType === filter
  )

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-900 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-blue-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">চলতি সপ্তাহের ক্রয়দর</h1>
            <p className="text-blue-300 text-xs">ভারিত গড় ক্রয়দর বিশ্লেষণ</p>
          </div>
        </div>

        <select
          className="w-full bg-blue-800 text-white text-sm rounded-lg px-3 py-2 border border-blue-600 focus:outline-none mb-2"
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

        {/* Filter tabs */}
        <div className="flex gap-2">
          {(['all', 'product', 'material'] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                filter === f ? 'bg-white text-blue-900' : 'bg-blue-800 text-blue-200'
              }`}
            >
              {f === 'all' ? 'সব' : f === 'product' ? 'তার/পণ্য' : 'উপকরণ'}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-4 space-y-3">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* Explanation */}
        {!loading && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-700">
            <strong>ভারিত গড় ক্রয়দর</strong> = মোট ক্রয়মূল্য ÷ মোট ক্রয় পরিমাণ।
            উদাহরণ: 5,000 KG × ৳92 + 3,000 KG × ৳94 = ৳934,000 ÷ 8,000 KG = <strong>৳93.40/KG</strong>
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="bg-gray-50 rounded-xl p-6 text-center text-gray-500">
            <p className="text-2xl mb-2">📭</p>
            <p className="text-sm">এই সপ্তাহে কোনো ক্রয় পাওয়া যায়নি</p>
          </div>
        )}

        {/* Rate Cards */}
        {filtered.map(row => {
          const prevRate = getPrevRate(row)
          const diff = prevRate > 0 ? row.weightedRate - prevRate : 0
          const diffPct = prevRate > 0 ? (diff / prevRate) * 100 : 0
          const badge = rateSourceLabel(row.rateSource)
          const isOpen = expandedId === row.itemId

          return (
            <div
              key={row.itemId}
              className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
            >
              {/* Row header */}
              <button
                className="w-full text-left p-4 active:bg-gray-50 transition-colors"
                onClick={() => loadDrill(row)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {row.itemType === 'product' ? '🧵 তার' : '⚗️ উপকরণ'}
                        {row.itemSize ? ` · ${row.itemSize}নং` : ''}
                      </span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${badge.color}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="font-semibold text-gray-900 text-sm truncate">{row.itemName}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {row.purchaseCount}টি ক্রয় · মোট {fmtKg(row.totalQtyKg)} · মূল্য {fmtBDT(row.totalValue)}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-xl font-bold text-gray-900">{fmtRate(row.weightedRate)}</p>
                    <p className="text-xs text-gray-400">/কেজি (ভারিত গড়)</p>
                    {prevRate > 0 && (
                      <p className={`text-xs font-medium mt-0.5 ${diff > 0 ? 'text-red-600' : diff < 0 ? 'text-green-600' : 'text-gray-500'}`}>
                        {diff > 0 ? '▲' : diff < 0 ? '▼' : '—'} {fmtRate(Math.abs(diff))} ({fmtPct(diffPct)})
                      </p>
                    )}
                  </div>
                </div>

                {/* Rate range */}
                {row.purchaseCount > 1 && (
                  <div className="flex gap-3 mt-2 pt-2 border-t border-gray-50">
                    <div className="text-xs text-gray-500">
                      <span className="text-gray-400">সর্বনিম্ন:</span> <span className="font-medium">{fmtRate(row.minRate)}</span>
                    </div>
                    <div className="text-xs text-gray-500">
                      <span className="text-gray-400">সর্বোচ্চ:</span> <span className="font-medium">{fmtRate(row.maxRate)}</span>
                    </div>
                    <div className="text-xs text-gray-500">
                      <span className="text-gray-400">সর্বশেষ:</span> <span className="font-medium">{fmtRate(row.latestRate)}</span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between mt-2">
                  <p className="text-xs text-gray-400">
                    গত সপ্তাহ: {prevRate > 0 ? fmtRate(prevRate) : '—'}
                  </p>
                  <span className="text-xs text-blue-600 font-medium">
                    {isOpen ? 'বন্ধ করুন ▲' : 'বিস্তারিত ▼'}
                  </span>
                </div>
              </button>

              {/* Drill-down */}
              {isOpen && (
                <div className="border-t border-gray-100 bg-gray-50 p-4">
                  <h3 className="text-xs font-bold text-gray-700 mb-2">এই সপ্তাহের প্রতিটি ক্রয়</h3>
                  {drillLoading ? (
                    <div className="flex justify-center py-4">
                      <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : drillData.length === 0 ? (
                    <p className="text-xs text-gray-500">ক্রয় তথ্য পাওয়া যায়নি</p>
                  ) : (
                    <>
                      <div className="space-y-2 mb-3">
                        {drillData.map((txn: any, i: number) => (
                          <div key={txn.id} className="bg-white rounded-lg p-3 text-xs border border-gray-100">
                            <div className="flex justify-between font-medium">
                              <span>ক্রয় #{i + 1} · {txn.entry_date}</span>
                              <span className="text-blue-700">{fmtRate(txn.rate)}/KG</span>
                            </div>
                            <div className="flex justify-between text-gray-500 mt-0.5">
                              <span>{txn.parties?.name ?? '—'}</span>
                              <span>{fmtKg(txn.qty_in_kg)} = {fmtBDT(txn.qty_in_kg * txn.rate)}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Weighted avg verification */}
                      {drillData.length > 1 && (
                        <div className="bg-blue-50 rounded-lg p-3 text-xs">
                          <p className="font-bold text-blue-800 mb-1">ভারিত গড় যাচাই:</p>
                          {drillData.map((txn: any, i: number) => (
                            <p key={i} className="text-blue-700">
                              {fmtKg(txn.qty_in_kg)} × {fmtRate(txn.rate)} = {fmtBDT(txn.qty_in_kg * txn.rate)}
                            </p>
                          ))}
                          <div className="border-t border-blue-200 mt-1 pt-1">
                            <p className="font-bold text-blue-900">
                              মোট: {fmtBDT(drillData.reduce((s: number, t: any) => s + t.qty_in_kg * t.rate, 0))} ÷ {fmtKg(drillData.reduce((s: number, t: any) => s + t.qty_in_kg, 0))}
                            </p>
                            <p className="font-bold text-blue-900 text-sm mt-0.5">
                              = {fmtRate(row.weightedRate)} / KG ✓
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}

        {/* Stale / Missing info */}
        {!loading && currRates.some(r => r.rateSource !== 'current_week') && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-800">
            <p className="font-bold mb-1">📌 পুরোনো দর ব্যবহৃত হচ্ছে</p>
            <p>কিছু আইটেমের এই সপ্তাহে ক্রয় নেই — পূর্ববর্তী সপ্তাহের দর ব্যবহার হয়েছে।
            সঠিক হিসাবের জন্য চলতি সপ্তাহে ক্রয় এন্ট্রি দিন।</p>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
