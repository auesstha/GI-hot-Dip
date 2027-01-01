import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { fmtBDT, fmtKg, fmtRate } from '../../utils/costingUtils'
import { useAuth } from '../../contexts/AuthContext'

interface Material {
  id: string
  name: string
  unit: string
  category: string
}

interface Cycle {
  id: string
  material_id: string
  cycle_no: number
  cycle_start: string
  cycle_end?: string
  total_purchase_kg: number
  total_purchase_value: number
  bag_count?: number
  bag_weight_kg?: number
  opening_stock_kg: number
  opening_stock_value: number
  closing_remaining_kg: number
  actual_consumed_kg?: number
  eligible_production_kg?: number
  cost_per_production_kg?: number
  consumption_per_ton?: number
  status: string
  notes?: string
  created_at: string
}

interface Purchase {
  id: string
  entry_date: string
  qty_in_kg: number
  rate: number
  amount: number
  parties: { name: string }
}

interface HistoricalIntensity {
  cycle_count: number
  avg_per_ton: number
  avg_rate_per_kg: number
  reliability: string
}


export default function MaterialCycles() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [materials, setMaterials] = useState<Material[]>([])
  const [selectedMat, setSelectedMat] = useState<string>('')
  const [cycles, setCycles] = useState<Cycle[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [intensity, setIntensity] = useState<HistoricalIntensity | null>(null)
  const [loading, setLoading] = useState(false)
  const [expandedCycle, setExpandedCycle] = useState<string | null>(null)
  const [showCloseCycleModal, setShowCloseCycleModal] = useState(false)
  const [showNewCycleModal, setShowNewCycleModal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [activeTab, setActiveTab] = useState<'cycles' | 'history'>('cycles')

  // Close cycle form
  const [closeForm, setCloseForm] = useState({
    nextPurchaseId: '',
    closingRemainingKg: '0',
    note: '',
  })

  // New first-cycle form
  const [firstCycleForm, setFirstCycleForm] = useState({
    purchaseId: '',
    openingStockKg: '0',
    openingStockValue: '0',
    bagCount: '',
    bagWeightKg: '',
    note: '',
  })

  // Load materials with allocation factors
  useEffect(() => {
    supabase.from('material_allocation_factors')
      .select('material_id, materials!inner(id, name, unit, category)')
      .eq('status', 'approved')
      .then(({ data }) => {
        // Deduplicate by material_id
        const seen = new Set<string>()
        const mats: Material[] = []
        ;(data ?? []).forEach((r: any) => {
          if (!seen.has(r.material_id)) {
            seen.add(r.material_id)
            mats.push(r.materials as Material)
          }
        })
        // Sort: aluminium first, then NH4Cl, then others
        mats.sort((a, b) => {
          const aIsAlum = a.name.toLowerCase().includes('alum') || a.name.includes('এলুমিনি')
          const bIsAlum = b.name.toLowerCase().includes('alum') || b.name.includes('এলুমিনি')
          if (aIsAlum && !bIsAlum) return -1
          if (!aIsAlum && bIsAlum) return 1
          return a.name.localeCompare(b.name)
        })
        setMaterials(mats)
        if (mats.length > 0) setSelectedMat(mats[0].id)
      })
  }, [])

  const loadData = useCallback(async () => {
    if (!selectedMat) return
    setLoading(true)
    try {
      const [cycleRes, purchaseRes, intensityRes] = await Promise.all([
        supabase.from('costing_material_cycles')
          .select('*')
          .eq('material_id', selectedMat)
          .order('cycle_start', { ascending: false }),
        supabase.from('transactions')
          .select('id, entry_date, qty_in_kg, rate, amount_input, parties(name)')
          .in('entry_type', ['purchase', 'material_purchase'])
          .eq('material_id', selectedMat)
          .eq('is_deleted', false)
          .gt('qty_in_kg', 0)
          .order('entry_date', { ascending: false })
          .limit(50),
        supabase.rpc('fn_material_historical_intensity', { p_material_id: selectedMat }),
      ])

      setCycles(cycleRes.data ?? [])
      setPurchases((purchaseRes.data ?? []).map((p: any) => ({
        id: p.id,
        entry_date: p.entry_date,
        qty_in_kg: Number(p.qty_in_kg ?? 0),
        rate: Number(p.rate ?? 0),
        amount: Number(p.amount_input ?? (p.qty_in_kg * p.rate) ?? 0),
        parties: p.parties ?? { name: '—' },
      })))

      const intensityData = intensityRes.data ?? []
      if (intensityData.length > 0) {
        setIntensity({
          cycle_count: Number(intensityData[0].cycle_count ?? 0),
          avg_per_ton: Number(intensityData[0].avg_per_ton ?? 0),
          avg_rate_per_kg: Number(intensityData[0].avg_rate_per_kg ?? 0),
          reliability: intensityData[0].reliability ?? 'তথ্য নেই',
        })
      }
    } finally {
      setLoading(false)
    }
  }, [selectedMat])

  useEffect(() => { loadData() }, [loadData])

  const selectedMatName = materials.find(m => m.id === selectedMat)?.name ?? ''
  const activeCycle = cycles.find(c => c.status === 'active')
  const isNH4Cl = selectedMatName.toLowerCase().includes('ammonium') ||
    selectedMatName.includes('লবণ') || selectedMatName.includes('লবন')

  // Get production during a cycle
  const getProductionInCycle = async (start: string, end: string): Promise<number> => {
    const { data } = await supabase
      .from('v_production_daily')
      .select('output_kg')
      .gte('entry_date', start)
      .lte('entry_date', end)
      .in('products.type', ['gi_wire', 'jhar_wire'])
    return (data ?? []).reduce((s: number, r: any) => s + Number(r.output_kg ?? 0), 0)
  }

  const handleCloseCycle = async () => {
    if (!isSuperAdmin || !activeCycle || !closeForm.nextPurchaseId) return
    setSaving(true)
    try {
      const nextPurchase = purchases.find(p => p.id === closeForm.nextPurchaseId)
      if (!nextPurchase) return

      const cycleEnd = nextPurchase.entry_date
      const prodKg = await getProductionInCycle(activeCycle.cycle_start, cycleEnd)
      const remainingKg = Number(closeForm.closingRemainingKg) || 0
      const totalAvailable = activeCycle.total_purchase_kg + activeCycle.opening_stock_kg
      const consumedKg = Math.max(0, totalAvailable - remainingKg)
      const totalValue = activeCycle.total_purchase_value + activeCycle.opening_stock_value
      const remainingValue = totalAvailable > 0 ? totalValue * (remainingKg / totalAvailable) : 0
      const consumedValue = totalValue - remainingValue
      const costPerKg = prodKg > 0 ? consumedValue / prodKg : 0
      const consumptionPerTon = prodKg > 0 ? consumedKg / prodKg * 1000 : 0

      await supabase.from('costing_material_cycles')
        .update({
          cycle_end: cycleEnd,
          end_txn_id: closeForm.nextPurchaseId,
          closing_remaining_kg: remainingKg,
          closing_remaining_value: remainingValue,
          actual_consumed_kg: consumedKg,
          eligible_production_kg: prodKg,
          cost_per_production_kg: costPerKg,
          consumption_per_ton: consumptionPerTon,
          status: 'closed',
          notes: closeForm.note || activeCycle.notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeCycle.id)

      // Open new cycle
      const nextCycleNo = Math.max(...cycles.map(c => c.cycle_no), 0) + 1
      await supabase.from('costing_material_cycles').insert({
        material_id: selectedMat,
        cycle_no: nextCycleNo,
        start_txn_id: closeForm.nextPurchaseId,
        cycle_start: cycleEnd,
        total_purchase_kg: nextPurchase.qty_in_kg,
        total_purchase_value: nextPurchase.qty_in_kg * nextPurchase.rate,
        opening_stock_kg: remainingKg,
        opening_stock_value: remainingValue,
        status: 'active',
        created_by: profile?.id,
      })

      await loadData()
      setShowCloseCycleModal(false)
      setCloseForm({ nextPurchaseId: '', closingRemainingKg: '0', note: '' })
    } finally {
      setSaving(false)
    }
  }

  const handleCreateFirstCycle = async () => {
    if (!isSuperAdmin || !firstCycleForm.purchaseId) return
    setSaving(true)
    try {
      const purchase = purchases.find(p => p.id === firstCycleForm.purchaseId)
      if (!purchase) return

      await supabase.from('costing_material_cycles').insert({
        material_id: selectedMat,
        cycle_no: 1,
        start_txn_id: firstCycleForm.purchaseId,
        cycle_start: purchase.entry_date,
        total_purchase_kg: purchase.qty_in_kg,
        total_purchase_value: purchase.qty_in_kg * purchase.rate,
        bag_count: firstCycleForm.bagCount ? Number(firstCycleForm.bagCount) : null,
        bag_weight_kg: firstCycleForm.bagWeightKg ? Number(firstCycleForm.bagWeightKg) : null,
        opening_stock_kg: Number(firstCycleForm.openingStockKg) || 0,
        opening_stock_value: Number(firstCycleForm.openingStockValue) || 0,
        status: 'active',
        notes: firstCycleForm.note || null,
        created_by: profile?.id,
      })

      await loadData()
      setShowNewCycleModal(false)
      setFirstCycleForm({ purchaseId: '', openingStockKg: '0', openingStockValue: '0', bagCount: '', bagWeightKg: '', note: '' })
    } finally {
      setSaving(false)
    }
  }

  // Provisional cost estimate for active cycle
  const activeRate = activeCycle && activeCycle.total_purchase_kg > 0
    ? activeCycle.total_purchase_value / activeCycle.total_purchase_kg : 0
  const provisionalPerTon = intensity?.avg_per_ton ?? 0
  const provisionalPerKg = provisionalPerTon > 0 && activeRate > 0
    ? provisionalPerTon * activeRate / 1000 : 0

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-purple-900 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-purple-200 p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">উপকরণ ব্যবহার চক্র</h1>
            <p className="text-purple-300 text-xs">Material Consumption Cycle Center</p>
          </div>
        </div>

        <select
          className="w-full bg-purple-800 text-white text-sm rounded-lg px-3 py-2 border border-purple-600 focus:outline-none"
          value={selectedMat}
          onChange={e => setSelectedMat(e.target.value)}
        >
          <option value="">— উপকরণ নির্বাচন করুন —</option>
          {materials.map(m => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>

        {/* Tabs */}
        <div className="flex gap-2 mt-3">
          {(['cycles', 'history'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`text-xs px-3 py-1 rounded-full font-medium transition-colors ${
                activeTab === tab
                  ? 'bg-white text-purple-900'
                  : 'bg-purple-800 text-purple-200'
              }`}
            >
              {tab === 'cycles' ? '🔄 চক্র' : '📊 ইতিহাস'}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {loading && (
          <div className="flex justify-center py-8">
            <div className="w-8 h-8 border-4 border-purple-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {activeTab === 'cycles' && !loading && (
          <>
            {/* Active Cycle */}
            {activeCycle ? (
              <div className="bg-green-50 border border-green-300 rounded-2xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-bold text-green-900">🟢 সক্রিয় চক্র #{activeCycle.cycle_no}</h2>
                  <span className="text-xs bg-green-200 text-green-800 px-2 py-0.5 rounded-full">চলমান</span>
                </div>
                <table className="w-full text-sm text-gray-700">
                  <tbody>
                    <tr><td className="text-gray-500 py-0.5">শুরু তারিখ</td>
                      <td className="text-right font-medium">{activeCycle.cycle_start}</td></tr>
                    <tr><td className="text-gray-500 py-0.5">ক্রয় পরিমাণ</td>
                      <td className="text-right font-medium">{fmtKg(activeCycle.total_purchase_kg)}</td></tr>
                    {activeCycle.bag_count && (
                      <tr><td className="text-gray-500 py-0.5">ব্যাগ</td>
                        <td className="text-right font-medium">
                          {activeCycle.bag_count}টি × {activeCycle.bag_weight_kg ?? '?'} KG
                        </td></tr>
                    )}
                    {activeCycle.opening_stock_kg > 0 && (
                      <tr><td className="text-gray-500 py-0.5">আগের অবশিষ্ট</td>
                        <td className="text-right font-medium">{fmtKg(activeCycle.opening_stock_kg)}</td></tr>
                    )}
                    <tr><td className="text-gray-500 py-0.5">ক্রয়মূল্য</td>
                      <td className="text-right font-medium">{fmtBDT(activeCycle.total_purchase_value)}</td></tr>
                    <tr><td className="text-gray-500 py-0.5">ক্রয়দর / KG</td>
                      <td className="text-right font-medium">{fmtRate(activeRate)}</td></tr>
                    {provisionalPerKg > 0 && (
                      <tr className="border-t border-green-200">
                        <td className="text-gray-500 py-0.5 pt-2">
                          আনুমানিক খরচ / উৎপাদন KG
                          <p className="text-xs text-gray-400">(ঐতিহাসিক ভিত্তিক)</p>
                        </td>
                        <td className="text-right font-bold text-purple-700 pt-2">{fmtRate(provisionalPerKg)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {activeCycle.notes && (
                  <p className="text-xs text-gray-500 mt-2 italic">{activeCycle.notes}</p>
                )}
                {isSuperAdmin && (
                  <button
                    onClick={() => setShowCloseCycleModal(true)}
                    className="mt-3 w-full bg-purple-700 text-white text-sm py-2 rounded-xl font-medium"
                  >
                    নতুন ক্রয় দিয়ে চক্র বন্ধ করুন
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-gray-50 rounded-2xl p-6 text-center">
                <p className="text-3xl mb-2">🔄</p>
                <p className="font-medium text-gray-700 mb-1">কোনো সক্রিয় চক্র নেই</p>
                <p className="text-xs text-gray-500 mb-4">
                  {cycles.length === 0 ? 'প্রথম ক্রয় নির্বাচন করে চক্র শুরু করুন' : 'নতুন চক্র শুরু করুন'}
                </p>
                {isSuperAdmin && (
                  <button
                    onClick={() => setShowNewCycleModal(true)}
                    className="bg-purple-700 text-white text-sm px-6 py-2 rounded-xl"
                  >
                    চক্র শুরু করুন
                  </button>
                )}
              </div>
            )}

            {/* Closed cycles */}
            {cycles.filter(c => c.status === 'closed').length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-gray-700 mb-2">সম্পন্ন চক্রসমূহ</h2>
                <div className="space-y-3">
                  {cycles.filter(c => c.status === 'closed').map(cycle => {
                    const isOpen = expandedCycle === cycle.id
                    return (
                      <div key={cycle.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <button
                          className="w-full text-left p-4"
                          onClick={() => setExpandedCycle(isOpen ? null : cycle.id)}
                        >
                          <div className="flex justify-between items-center">
                            <div>
                              <p className="font-semibold text-gray-800">চক্র #{cycle.cycle_no}</p>
                              <p className="text-xs text-gray-500">{cycle.cycle_start} → {cycle.cycle_end ?? '—'}</p>
                            </div>
                            <div className="text-right">
                              {cycle.cost_per_production_kg ? (
                                <>
                                  <p className="font-bold text-purple-700">{fmtRate(cycle.cost_per_production_kg)}/KG</p>
                                  <p className="text-xs text-gray-400">খরচ/উৎপাদন KG</p>
                                </>
                              ) : <span className="text-xs text-gray-400">হিসাব নেই</span>}
                            </div>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="border-t border-gray-100 bg-gray-50 p-4">
                            <table className="w-full text-xs text-gray-700">
                              <tbody>
                                <tr><td className="text-gray-500 py-1">মোট ক্রয়</td>
                                  <td className="text-right">{fmtKg(cycle.total_purchase_kg)} = {fmtBDT(cycle.total_purchase_value)}</td></tr>
                                {cycle.opening_stock_kg > 0 && (
                                  <tr><td className="text-gray-500 py-1">আগের অবশিষ্ট</td>
                                    <td className="text-right">{fmtKg(cycle.opening_stock_kg)}</td></tr>
                                )}
                                {cycle.closing_remaining_kg > 0 && (
                                  <tr><td className="text-gray-500 py-1">চক্র শেষে অবশিষ্ট</td>
                                    <td className="text-right">{fmtKg(cycle.closing_remaining_kg)}</td></tr>
                                )}
                                {cycle.actual_consumed_kg != null && (
                                  <tr><td className="text-gray-500 py-1">প্রকৃত ব্যবহার</td>
                                    <td className="text-right font-medium">{fmtKg(cycle.actual_consumed_kg)}</td></tr>
                                )}
                                <tr><td className="text-gray-500 py-1">চক্রে উৎপাদন</td>
                                  <td className="text-right">{cycle.eligible_production_kg ? fmtKg(cycle.eligible_production_kg) : '—'}</td></tr>
                                {cycle.consumption_per_ton != null && (
                                  <tr><td className="text-gray-500 py-1">ব্যবহার/টন</td>
                                    <td className="text-right font-medium">{cycle.consumption_per_ton.toFixed(3)} KG/টন</td></tr>
                                )}
                                <tr className="font-bold border-t border-gray-100">
                                  <td className="pt-2">খরচ / উৎপাদন KG</td>
                                  <td className="text-right pt-2 text-purple-700">
                                    {cycle.cost_per_production_kg ? fmtRate(cycle.cost_per_production_kg) : '—'}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* History tab */}
        {activeTab === 'history' && !loading && (
          <>
            {/* Historical intensity stats */}
            {intensity && intensity.cycle_count > 0 ? (
              <div className="bg-purple-50 rounded-2xl p-4 border border-purple-200">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-bold text-purple-900">📊 ঐতিহাসিক বিশ্লেষণ</h2>
                  <span className="text-xs bg-purple-200 text-purple-800 px-2 py-0.5 rounded-full">
                    {intensity.reliability}
                  </span>
                </div>
                <table className="w-full text-sm text-gray-700">
                  <tbody>
                    <tr><td className="text-gray-500 py-1">সম্পন্ন চক্র</td>
                      <td className="text-right font-medium">{intensity.cycle_count}টি</td></tr>
                    <tr><td className="text-gray-500 py-1">গড় ব্যবহার/টন</td>
                      <td className="text-right font-bold text-purple-700">{intensity.avg_per_ton.toFixed(3)} KG</td></tr>
                    <tr><td className="text-gray-500 py-1">গড় ক্রয়দর</td>
                      <td className="text-right font-medium">{fmtRate(intensity.avg_rate_per_kg)}/KG</td></tr>
                    {provisionalPerKg > 0 && (
                      <tr className="border-t border-purple-200">
                        <td className="text-gray-500 py-1 pt-2">আনুমানিক সাপ্তাহিক খরচ/KG</td>
                        <td className="text-right font-bold text-green-700 pt-2">{fmtRate(provisionalPerKg)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <p className="text-xs text-gray-400 mt-3">
                  ⚙ এই তথ্য সক্রিয় চক্রের আনুমানিক খরচ গণনায় ব্যবহার হয়
                </p>
              </div>
            ) : (
              <div className="bg-gray-50 rounded-2xl p-6 text-center">
                <p className="text-2xl mb-2">📊</p>
                <p className="text-sm text-gray-600">এখনো কোনো সম্পন্ন চক্র নেই</p>
                <p className="text-xs text-gray-400 mt-1">চক্র সম্পন্ন হলে ঐতিহাসিক বিশ্লেষণ এখানে দেখাবে</p>
              </div>
            )}

            {/* Recent purchases */}
            {purchases.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-gray-700 mb-2">সাম্প্রতিক ক্রয় ({selectedMatName})</h2>
                <div className="space-y-2">
                  {purchases.slice(0, 15).map(p => (
                    <div key={p.id} className="bg-white rounded-xl border border-gray-100 p-3 flex justify-between text-sm">
                      <div>
                        <p className="font-medium text-gray-800">{p.entry_date}</p>
                        <p className="text-xs text-gray-500">{p.parties.name}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium">{fmtKg(p.qty_in_kg)}</p>
                        <p className="text-xs text-purple-700">{fmtRate(p.rate)}/KG</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Close cycle modal */}
      {showCloseCycleModal && activeCycle && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-2xl p-5 max-h-[85vh] overflow-y-auto">
            <h2 className="font-bold text-gray-900 mb-1">চক্র #{activeCycle.cycle_no} বন্ধ করুন</h2>
            <p className="text-xs text-gray-500 mb-4">নতুন ক্রয়ের মাধ্যমে এই চক্র বন্ধ হবে এবং নতুন চক্র শুরু হবে।</p>

            <label className="text-xs font-medium text-gray-700 mb-1 block">নতুন ক্রয় নির্বাচন করুন *</label>
            <div className="space-y-2 mb-4 max-h-40 overflow-y-auto">
              {purchases.filter(p => p.entry_date >= activeCycle.cycle_start).map(p => (
                <button
                  key={p.id}
                  onClick={() => setCloseForm(f => ({ ...f, nextPurchaseId: p.id }))}
                  className={`w-full text-left rounded-xl p-3 text-sm border transition-colors ${
                    closeForm.nextPurchaseId === p.id
                      ? 'bg-purple-100 border-purple-400'
                      : 'bg-gray-50 border-gray-200'
                  }`}
                >
                  <span className="font-medium">{p.entry_date}</span> — {fmtKg(p.qty_in_kg)} @ {fmtRate(p.rate)}
                  <span className="text-xs text-gray-500 ml-1">({p.parties.name})</span>
                </button>
              ))}
            </div>

            <label className="text-xs font-medium text-gray-700 mb-1 block">
              চক্র শেষে অবশিষ্ট পরিমাণ (KG) — না থাকলে ০
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={closeForm.closingRemainingKg}
              onChange={e => setCloseForm(f => ({ ...f, closingRemainingKg: e.target.value }))}
              className="w-full border border-gray-200 rounded-xl p-3 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
              placeholder="0"
            />

            <textarea
              className="w-full border border-gray-200 rounded-xl p-3 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-purple-400"
              placeholder="নোট (ঐচ্ছিক)"
              value={closeForm.note}
              onChange={e => setCloseForm(f => ({ ...f, note: e.target.value }))}
              rows={2}
            />

            <div className="flex gap-3">
              <button
                onClick={() => { setShowCloseCycleModal(false); setCloseForm({ nextPurchaseId: '', closingRemainingKg: '0', note: '' }) }}
                className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl text-sm font-medium"
              >
                বাতিল
              </button>
              <button
                onClick={handleCloseCycle}
                disabled={saving || !closeForm.nextPurchaseId}
                className="flex-1 bg-purple-700 text-white py-3 rounded-xl text-sm font-medium disabled:opacity-40"
              >
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'চক্র বন্ধ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New first cycle modal */}
      {showNewCycleModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-2xl p-5 max-h-[85vh] overflow-y-auto">
            <h2 className="font-bold text-gray-900 mb-1">নতুন চক্র শুরু করুন</h2>
            <p className="text-xs text-gray-500 mb-4">কোন ক্রয় থেকে এই চক্র শুরু হবে?</p>

            <label className="text-xs font-medium text-gray-700 mb-1 block">ক্রয় নির্বাচন করুন *</label>
            <div className="space-y-2 mb-4 max-h-40 overflow-y-auto">
              {purchases.slice(0, 20).map(p => (
                <button
                  key={p.id}
                  onClick={() => setFirstCycleForm(f => ({ ...f, purchaseId: p.id }))}
                  className={`w-full text-left rounded-xl p-3 text-sm border transition-colors ${
                    firstCycleForm.purchaseId === p.id
                      ? 'bg-purple-100 border-purple-400'
                      : 'bg-gray-50 border-gray-200'
                  }`}
                >
                  <span className="font-medium">{p.entry_date}</span> — {fmtKg(p.qty_in_kg)} @ {fmtRate(p.rate)}
                  <span className="text-xs text-gray-500 ml-1">({p.parties.name})</span>
                </button>
              ))}
            </div>

            {isNH4Cl && (
              <>
                <label className="text-xs font-medium text-gray-700 mb-1 block">ব্যাগ সংখ্যা (ঐচ্ছিক)</label>
                <div className="flex gap-2 mb-3">
                  <input
                    type="number"
                    min="0"
                    value={firstCycleForm.bagCount}
                    onChange={e => setFirstCycleForm(f => ({ ...f, bagCount: e.target.value }))}
                    className="flex-1 border border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                    placeholder="ব্যাগ সংখ্যা"
                  />
                  <select
                    value={firstCycleForm.bagWeightKg}
                    onChange={e => setFirstCycleForm(f => ({ ...f, bagWeightKg: e.target.value }))}
                    className="flex-1 border border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                  >
                    <option value="">ব্যাগ ওজন</option>
                    <option value="25">২৫ KG</option>
                    <option value="50">৫০ KG</option>
                  </select>
                </div>
              </>
            )}

            <label className="text-xs font-medium text-gray-700 mb-1 block">
              চক্র শুরুতে আগের অবশিষ্ট (KG) — না থাকলে ০
            </label>
            <div className="flex gap-2 mb-3">
              <input
                type="number" min="0" step="0.01"
                value={firstCycleForm.openingStockKg}
                onChange={e => setFirstCycleForm(f => ({ ...f, openingStockKg: e.target.value }))}
                className="flex-1 border border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                placeholder="অবশিষ্ট KG"
              />
              <input
                type="number" min="0" step="0.01"
                value={firstCycleForm.openingStockValue}
                onChange={e => setFirstCycleForm(f => ({ ...f, openingStockValue: e.target.value }))}
                className="flex-1 border border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
                placeholder="অবশিষ্টের মূল্য ৳"
              />
            </div>

            <textarea
              className="w-full border border-gray-200 rounded-xl p-3 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-purple-400"
              placeholder="নোট (ঐচ্ছিক)"
              value={firstCycleForm.note}
              onChange={e => setFirstCycleForm(f => ({ ...f, note: e.target.value }))}
              rows={2}
            />

            <div className="flex gap-3">
              <button
                onClick={() => setShowNewCycleModal(false)}
                className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-xl text-sm font-medium"
              >
                বাতিল
              </button>
              <button
                onClick={handleCreateFirstCycle}
                disabled={saving || !firstCycleForm.purchaseId}
                className="flex-1 bg-purple-700 text-white py-3 rounded-xl text-sm font-medium disabled:opacity-40"
              >
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'চক্র শুরু করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
