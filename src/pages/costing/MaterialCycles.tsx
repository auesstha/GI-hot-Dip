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
  eligible_production_kg?: number
  cost_per_kg?: number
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

export default function MaterialCycles() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [materials, setMaterials] = useState<Material[]>([])
  const [selectedMat, setSelectedMat] = useState<string>('')
  const [cycles, setCycles] = useState<Cycle[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(false)
  const [expandedCycle, setExpandedCycle] = useState<string | null>(null)
  const [showNewCycleModal, setShowNewCycleModal] = useState(false)
  const [savingCycle, setSavingCycle] = useState(false)
  const [newCycleNote, setNewCycleNote] = useState('')
  const [editingStartDate, setEditingStartDate] = useState(false)
  const [newStartDate, setNewStartDate] = useState('')

  // Load aluminium / relevant materials
  useEffect(() => {
    supabase.from('materials')
      .select('id, name, unit, category')
      .eq('status', 'active')
      .order('name')
      .then(({ data }) => {
        setMaterials(data ?? [])
        // Auto-select aluminium if present
        const alu = (data ?? []).find((m: Material) =>
          m.name.toLowerCase().includes('alumin') ||
          m.name.toLowerCase().includes('এলুমিনিয়াম') ||
          m.name.toLowerCase().includes('alum')
        )
        if (alu) setSelectedMat(alu.id)
      })
  }, [])

  const loadCycles = useCallback(async () => {
    if (!selectedMat) return
    setLoading(true)
    try {
      const [cycleRes, purchaseRes] = await Promise.all([
        supabase.from('costing_aluminium_cycles')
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
    } finally {
      setLoading(false)
    }
  }, [selectedMat])

  useEffect(() => { loadCycles() }, [loadCycles])

  const selectedMatName = materials.find(m => m.id === selectedMat)?.name ?? ''

  // Compute production during a cycle
  const getProductionInCycle = async (cycle: Cycle): Promise<number> => {
    const { data } = await supabase
      .from('v_production_daily')
      .select('output_kg')
      .gte('entry_date', cycle.cycle_start)
      .lte('entry_date', cycle.cycle_end ?? new Date().toISOString().split('T')[0])
    return (data ?? []).reduce((s: number, r: any) => s + Number(r.output_kg ?? 0), 0)
  }

  const handleCloseCycle = async (cycle: Cycle, nextPurchaseId: string) => {
    if (!isSuperAdmin) return
    setSavingCycle(true)
    try {
      // Get production during cycle
      const prodKg = await getProductionInCycle(cycle)

      // Get next purchase details
      const nextPurchase = purchases.find(p => p.id === nextPurchaseId)
      if (!nextPurchase) return

      const costPerKg = prodKg > 0 ? cycle.total_purchase_value / prodKg : 0

      await supabase.from('costing_aluminium_cycles')
        .update({
          cycle_end: nextPurchase.entry_date,
          end_txn_id: nextPurchaseId,
          eligible_production_kg: prodKg,
          cost_per_kg: costPerKg,
          status: 'closed',
          updated_at: new Date().toISOString(),
        })
        .eq('id', cycle.id)

      // Create new cycle
      const activeCycleNo = Math.max(...cycles.map(c => c.cycle_no), 0) + 1
      await supabase.from('costing_aluminium_cycles').insert({
        material_id: selectedMat,
        cycle_no: activeCycleNo,
        start_txn_id: nextPurchaseId,
        cycle_start: nextPurchase.entry_date,
        total_purchase_kg: nextPurchase.qty_in_kg,
        total_purchase_value: nextPurchase.qty_in_kg * nextPurchase.rate,
        status: 'active',
        notes: newCycleNote || null,
        created_by: profile?.id,
      })

      await loadCycles()
      setShowNewCycleModal(false)
    } finally {
      setSavingCycle(false)
    }
  }

  const handleCreateFirstCycle = async (purchaseId: string) => {
    if (!isSuperAdmin) return
    setSavingCycle(true)
    try {
      const purchase = purchases.find(p => p.id === purchaseId)
      if (!purchase) return

      await supabase.from('costing_aluminium_cycles').insert({
        material_id: selectedMat,
        cycle_no: 1,
        start_txn_id: purchaseId,
        cycle_start: purchase.entry_date,
        total_purchase_kg: purchase.qty_in_kg,
        total_purchase_value: purchase.qty_in_kg * purchase.rate,
        status: 'active',
        notes: newCycleNote || null,
        created_by: profile?.id,
      })

      await loadCycles()
    } finally {
      setSavingCycle(false)
    }
  }

  const handleUpdateStartDate = async (cycle: Cycle) => {
    if (!isSuperAdmin || !newStartDate) return
    setSavingCycle(true)
    try {
      await supabase.from('costing_aluminium_cycles')
        .update({ cycle_start: newStartDate, updated_at: new Date().toISOString() })
        .eq('id', cycle.id)
      await loadCycles()
      setEditingStartDate(false)
      setNewStartDate('')
    } finally {
      setSavingCycle(false)
    }
  }

  const activeCycle = cycles.find(c => c.status === 'active')

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-purple-900 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-purple-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">এলুমিনিয়াম ব্যবহার চক্র</h1>
            <p className="text-purple-300 text-xs">ক্রয়-থেকে-ক্রয় চক্র ব্যবস্থাপনা</p>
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
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* Explanation */}
        <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 text-xs text-purple-800">
          <p className="font-bold mb-1">📌 ক্রয়-থেকে-ক্রয় চক্র নিয়ম:</p>
          <p>নতুন এলুমিনিয়াম ক্রয় নিশ্চিত হলে আগের চক্র শেষ হয় এবং নতুন চক্র শুরু হয়।
          আগের চক্রের খরচ সেই চক্রের মোট উৎপাদনে ভাগ করা হয়।</p>
          <p className="mt-1 font-medium">চক্র খরচ / KG = মোট ক্রয়মূল্য ÷ চক্রে মোট উৎপাদন (KG)</p>
        </div>

        {loading && (
          <div className="flex justify-center py-8">
            <div className="w-8 h-8 border-4 border-purple-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {/* Active Cycle */}
        {!loading && activeCycle && (
          <div className="bg-green-50 border border-green-300 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-green-900 flex items-center gap-2">
                🟢 সক্রিয় চক্র #{activeCycle.cycle_no}
              </h2>
              <span className="text-xs bg-green-200 text-green-800 px-2 py-0.5 rounded-full">চলমান</span>
            </div>
            <table className="w-full text-sm text-gray-700">
              <tbody>
                <tr>
                  <td className="text-gray-500 py-0.5">শুরু তারিখ</td>
                  <td className="text-right">
                    {editingStartDate ? (
                      <div className="flex items-center justify-end gap-2">
                        <input
                          type="date"
                          value={newStartDate}
                          onChange={e => setNewStartDate(e.target.value)}
                          className="border border-purple-300 rounded-lg px-2 py-1 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400"
                        />
                        <button
                          onClick={() => handleUpdateStartDate(activeCycle)}
                          disabled={savingCycle || !newStartDate}
                          className="text-xs bg-purple-700 text-white px-3 py-1 rounded-lg disabled:opacity-40"
                        >
                          সেভ
                        </button>
                        <button
                          onClick={() => { setEditingStartDate(false); setNewStartDate('') }}
                          className="text-xs text-gray-500 px-2 py-1 rounded-lg"
                        >
                          বাতিল
                        </button>
                      </div>
                    ) : (
                      <span className="font-medium flex items-center justify-end gap-2">
                        {activeCycle.cycle_start}
                        {isSuperAdmin && (
                          <button
                            onClick={() => { setEditingStartDate(true); setNewStartDate(activeCycle.cycle_start) }}
                            className="text-purple-500 text-xs underline"
                          >
                            সম্পাদনা
                          </button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
                <tr><td className="text-gray-500 py-0.5">ক্রয় পরিমাণ</td><td className="text-right font-medium">{fmtKg(activeCycle.total_purchase_kg)}</td></tr>
                <tr><td className="text-gray-500 py-0.5">ক্রয়মূল্য</td><td className="text-right font-medium">{fmtBDT(activeCycle.total_purchase_value)}</td></tr>
                <tr><td className="text-gray-500 py-0.5">খরচ / KG (অস্থায়ী)</td>
                  <td className="text-right font-medium text-purple-700">আনুমানিক</td></tr>
              </tbody>
            </table>
            {activeCycle.notes && (
              <p className="text-xs text-gray-500 mt-2 italic">{activeCycle.notes}</p>
            )}
            {isSuperAdmin && (
              <button
                onClick={() => setShowNewCycleModal(true)}
                className="mt-3 w-full bg-purple-700 text-white text-sm py-2 rounded-xl font-medium active:bg-purple-800"
              >
                নতুন ক্রয় দিয়ে চক্র বন্ধ করুন
              </button>
            )}
          </div>
        )}

        {/* No cycles yet */}
        {!loading && cycles.length === 0 && selectedMat && (
          <div className="bg-gray-50 rounded-2xl p-6 text-center">
            <p className="text-3xl mb-2">🔄</p>
            <p className="font-medium text-gray-700 mb-1">এখনো কোনো চক্র তৈরি হয়নি</p>
            <p className="text-xs text-gray-500 mb-4">প্রথম ক্রয় নির্বাচন করে চক্র শুরু করুন</p>
            {isSuperAdmin && purchases.length > 0 && (
              <div className="space-y-2">
                {purchases.slice(0, 5).map(p => (
                  <button
                    key={p.id}
                    onClick={() => handleCreateFirstCycle(p.id)}
                    disabled={savingCycle}
                    className="w-full bg-purple-700 text-white text-sm py-2 px-4 rounded-xl"
                  >
                    {p.entry_date} — {fmtKg(p.qty_in_kg)} @ {fmtRate(p.rate)} থেকে শুরু করুন
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Historical cycles */}
        {!loading && cycles.filter(c => c.status === 'closed').length > 0 && (
          <div>
            <h2 className="text-sm font-bold text-gray-700 mb-2">সম্পন্ন চক্রসমূহ</h2>
            <div className="space-y-3">
              {cycles.filter(c => c.status === 'closed').map(cycle => {
                const isOpen = expandedCycle === cycle.id
                return (
                  <div key={cycle.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <button
                      className="w-full text-left p-4 active:bg-gray-50"
                      onClick={() => setExpandedCycle(isOpen ? null : cycle.id)}
                    >
                      <div className="flex justify-between items-center">
                        <div>
                          <p className="font-semibold text-gray-800">চক্র #{cycle.cycle_no}</p>
                          <p className="text-xs text-gray-500">{cycle.cycle_start} → {cycle.cycle_end ?? '—'}</p>
                        </div>
                        <div className="text-right">
                          {cycle.cost_per_kg ? (
                            <>
                              <p className="font-bold text-purple-700">{fmtRate(cycle.cost_per_kg)}/KG</p>
                              <p className="text-xs text-gray-400">চক্র খরচ</p>
                            </>
                          ) : (
                            <span className="text-xs text-gray-400">হিসাব নেই</span>
                          )}
                        </div>
                      </div>
                    </button>
                    {isOpen && (
                      <div className="border-t border-gray-100 bg-gray-50 p-4">
                        <table className="w-full text-xs text-gray-700">
                          <tbody>
                            <tr><td className="text-gray-500 py-1">মোট ক্রয়</td><td className="text-right">{fmtKg(cycle.total_purchase_kg)} = {fmtBDT(cycle.total_purchase_value)}</td></tr>
                            <tr><td className="text-gray-500 py-1">চক্রে উৎপাদন</td>
                              <td className="text-right">{cycle.eligible_production_kg ? fmtKg(cycle.eligible_production_kg) : '—'}</td></tr>
                            <tr className="font-bold">
                              <td className="pt-2">চক্র খরচ / KG</td>
                              <td className="text-right pt-2 text-purple-700">{cycle.cost_per_kg ? fmtRate(cycle.cost_per_kg) : '—'}</td>
                            </tr>
                          </tbody>
                        </table>
                        {cycle.notes && <p className="text-xs text-gray-500 mt-2 italic">{cycle.notes}</p>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Recent purchases */}
        {!loading && purchases.length > 0 && (
          <div>
            <h2 className="text-sm font-bold text-gray-700 mb-2">সাম্প্রতিক ক্রয় ({selectedMatName})</h2>
            <div className="space-y-2">
              {purchases.slice(0, 10).map(p => (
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
      </div>

      {/* Close cycle modal */}
      {showNewCycleModal && activeCycle && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-2xl p-6 max-h-[80vh] overflow-y-auto">
            <h2 className="font-bold text-gray-900 mb-4">চক্র বন্ধ করুন ও নতুন শুরু করুন</h2>
            <p className="text-sm text-gray-600 mb-4">
              কোন ক্রয়ের মাধ্যমে চক্র #{activeCycle.cycle_no} শেষ করবেন?
            </p>
            <div className="space-y-2 mb-4 max-h-48 overflow-y-auto">
              {purchases.filter(p => p.entry_date >= activeCycle.cycle_start).map(p => (
                <button
                  key={p.id}
                  onClick={() => handleCloseCycle(activeCycle, p.id)}
                  disabled={savingCycle}
                  className="w-full text-left bg-purple-50 border border-purple-200 rounded-xl p-3 text-sm active:bg-purple-100"
                >
                  <span className="font-medium">{p.entry_date}</span> — {fmtKg(p.qty_in_kg)} @ {fmtRate(p.rate)}
                  <span className="text-xs text-gray-500 ml-2">({p.parties.name})</span>
                </button>
              ))}
            </div>
            <textarea
              className="w-full border border-gray-200 rounded-xl p-3 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-purple-400"
              placeholder="নোট (ঐচ্ছিক)"
              value={newCycleNote}
              onChange={e => setNewCycleNote(e.target.value)}
              rows={2}
            />
            <button
              onClick={() => setShowNewCycleModal(false)}
              className="w-full bg-gray-100 text-gray-700 py-3 rounded-xl text-sm font-medium"
            >
              বাতিল করুন
            </button>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
