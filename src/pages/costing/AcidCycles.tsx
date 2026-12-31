import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

interface AcidCycle {
  id: string
  material_id: string
  cycle_no: number
  cycle_start: string
  cycle_end: string | null
  total_purchase_kg: number
  total_purchase_value: number
  eligible_production_kg: number | null
  total_weighted_prod_kg: number | null
  cost_per_kg: number | null
  remaining_kg: number
  remaining_value: number
  status: string
  notes: string | null
  override_reason: string | null
  created_at: string
  material_name?: string
}

interface AcidRatio {
  id: string
  wire_size: string
  ratio_factor: number
  acid_applicable: boolean
  status: string
  effective_from: string
  change_reason: string | null
}

interface Material { id: string; name: string; unit: string }

function fmt(n: number | null | undefined): string {
  if (n == null) return '—'
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
}
function fmtDate(d: string | null): string {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

const STATUS_COLORS: Record<string, string> = {
  open:      'bg-blue-100 text-blue-800',
  closed:    'bg-green-100 text-green-800',
  estimated: 'bg-yellow-100 text-yellow-800',
  revised:   'bg-purple-100 text-purple-800',
}
const RATIO_STATUS_COLORS: Record<string, string> = {
  draft:            'bg-gray-100 text-gray-700',
  pending_approval: 'bg-yellow-100 text-yellow-800',
  approved:         'bg-green-100 text-green-800',
  superseded:       'bg-orange-100 text-orange-700',
}

export default function AcidCycles() {
  const navigate  = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin      = isSuperAdmin || profile?.role === 'admin'

  const [cycles,       setCycles]       = useState<AcidCycle[]>([])
  const [ratios,       setRatios]       = useState<AcidRatio[]>([])
  const [materials,    setMaterials]    = useState<Material[]>([])
  const [loading,      setLoading]      = useState(true)
  const [activeTab,    setActiveTab]    = useState<'cycles' | 'ratios'>('cycles')
  const [expandedId,   setExpandedId]   = useState<string | null>(null)
  const [showCycleForm, setShowCycleForm] = useState(false)
  const [cycleForm, setCycleForm] = useState({
    material_id: '', cycle_start: '', total_purchase_kg: '', total_purchase_value: '', notes: '',
  })
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data: c }, { data: r }, { data: m }] = await Promise.all([
      supabase.from('costing_acid_cycles')
        .select('*')
        .order('cycle_start', { ascending: false }),
      supabase.from('acid_size_ratios')
        .select('*')
        .order('wire_size').order('effective_from', { ascending: false }),
      supabase.from('materials')
        .select('id,name,unit')
        .eq('status', 'active')
        .ilike('name', '%acid%')
        .order('name'),
    ])
    // Also fetch materials with common bangla acid names
    const { data: m2 } = await supabase.from('materials')
      .select('id,name,unit').eq('status', 'active').ilike('name', '%এসিড%')
    const allMats = [...(m ?? []), ...(m2 ?? [])] as Material[]
    const unique = Array.from(new Map(allMats.map(x => [x.id, x])).values())
    setMaterials(unique)

    // Enrich cycles with material name
    const matMap = Object.fromEntries(unique.map(x => [x.id, x.name]))
    const enriched = ((c ?? []) as AcidCycle[]).map(x => ({
      ...x,
      material_name: matMap[x.material_id] ?? 'Unknown',
    }))
    setCycles(enriched)
    setRatios((r ?? []) as AcidRatio[])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSaveCycle() {
    if (!cycleForm.material_id) { setError('এসিড মালামাল বাছাই করুন।'); return }
    if (!cycleForm.cycle_start) { setError('চক্র শুরুর তারিখ দিন।'); return }
    if (!cycleForm.total_purchase_kg || parseFloat(cycleForm.total_purchase_kg) <= 0) {
      setError('ক্রয় পরিমাণ (KG) দিন।'); return
    }
    if (!cycleForm.total_purchase_value || parseFloat(cycleForm.total_purchase_value) <= 0) {
      setError('ক্রয় মূল্য (BDT) দিন।'); return
    }
    setSaving(true); setError(null)
    const maxCycleNo = cycles
      .filter(c => c.material_id === cycleForm.material_id)
      .reduce((max, c) => Math.max(max, c.cycle_no), 0)

    // Close any open cycle for the same material
    const openCycle = cycles.find(c => c.material_id === cycleForm.material_id && c.status === 'open')
    if (openCycle) {
      await supabase.from('costing_acid_cycles').update({
        status:   'closed',
        cycle_end: cycleForm.cycle_start,
      }).eq('id', openCycle.id)
    }

    const { error: e } = await supabase.from('costing_acid_cycles').insert({
      material_id:          cycleForm.material_id,
      cycle_no:             maxCycleNo + 1,
      cycle_start:          cycleForm.cycle_start,
      total_purchase_kg:    parseFloat(cycleForm.total_purchase_kg),
      total_purchase_value: parseFloat(cycleForm.total_purchase_value),
      notes:                cycleForm.notes || null,
      status:               'open',
      created_by:           profile!.id,
    })
    setSaving(false)
    if (e) { setError(e.message); return }
    setShowCycleForm(false)
    setCycleForm({ material_id: '', cycle_start: '', total_purchase_kg: '', total_purchase_value: '', notes: '' })
    load()
  }

  async function handleCloseCycle(cycle: AcidCycle) {
    if (!isSuperAdmin) return
    const dateStr = prompt('চক্র শেষের তারিখ দিন (YYYY-MM-DD):', new Date().toLocaleDateString('en-CA'))
    if (!dateStr) return
    await supabase.from('costing_acid_cycles').update({
      status: 'closed', cycle_end: dateStr,
    }).eq('id', cycle.id)
    load()
  }

  async function handleApproveRatio(id: string) {
    if (!isSuperAdmin) return
    await supabase.from('acid_size_ratios').update({
      status: 'approved', approved_by: profile!.id, approved_at: new Date().toISOString(),
    }).eq('id', id)
    load()
  }

  const openCycles   = cycles.filter(c => c.status === 'open')
  const closedCycles = cycles.filter(c => c.status !== 'open')

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-teal-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10 shadow-sm">
        <button onClick={() => navigate(-1)} className="text-teal-200 active:text-white">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-base font-bold">Acid Cycles</h1>
          <p className="text-xs text-teal-200">এসিড ক্রয় চক্র ও খরচ বরাদ্দ</p>
        </div>
        {isAdmin && (
          <button onClick={() => setShowCycleForm(true)}
            className="bg-white/20 text-white text-xs font-bold px-3 py-1.5 rounded-full active:bg-white/30">
            + নতুন চক্র
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 bg-white sticky top-14 z-10">
        {(['cycles', 'ratios'] as const).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`flex-1 py-3 text-sm font-semibold transition-colors ${
              activeTab === tab ? 'border-b-2 border-teal-700 text-teal-700' : 'text-gray-500'}`}>
            {tab === 'cycles' ? 'ক্রয় চক্র' : 'সাইজ অনুপাত'}
          </button>
        ))}
      </div>

      <div className="px-4 py-4 space-y-4">

        {activeTab === 'cycles' && (
          <>
            {/* How it works */}
            <div className="bg-teal-50 border border-teal-200 rounded-2xl px-4 py-3 text-xs text-teal-800 space-y-1">
              <p className="font-bold">এসিড চক্র কীভাবে কাজ করে?</p>
              <p>প্রতিটি নতুন এসিড ক্রয় একটি নতুন চক্র শুরু করে এবং আগের চক্র বন্ধ করে দেয়।</p>
              <p>বন্ধ চক্রের মোট এসিড খরচ সাইজভিত্তিক অনুপাত অনুযায়ী উৎপাদনে বরাদ্দ হয়।</p>
              <p className="text-gray-500">উদাহরণ: ৫০০ KG এসিড ক্রয় BDT ২৫,০০০ → ৫ দিনে ১০,০০০ KG তার উৎপাদন → প্রতি KG ≈ BDT ২.৫০</p>
            </div>

            {/* Open cycles */}
            {openCycles.length > 0 && (
              <section>
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">চলমান চক্র</p>
                {openCycles.map(c => (
                  <div key={c.id} className="bg-white rounded-2xl border border-blue-200 shadow-sm p-4 space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-bold text-gray-800">{c.material_name}</p>
                        <p className="text-xs text-gray-500">চক্র #{c.cycle_no} · শুরু: {fmtDate(c.cycle_start)}</p>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[c.status]}`}>
                        চলমান
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-blue-50 rounded-xl p-3 text-center">
                        <p className="text-xs text-gray-500 mb-1">ক্রয় পরিমাণ</p>
                        <p className="text-lg font-black text-blue-800">{fmt(c.total_purchase_kg)}</p>
                        <p className="text-xs text-gray-400">KG</p>
                      </div>
                      <div className="bg-teal-50 rounded-xl p-3 text-center">
                        <p className="text-xs text-gray-500 mb-1">ক্রয় মূল্য</p>
                        <p className="text-lg font-black text-teal-800">৳{fmt(c.total_purchase_value)}</p>
                        <p className="text-xs text-gray-400">
                          গড়: ৳{c.total_purchase_kg > 0 ? fmt(c.total_purchase_value / c.total_purchase_kg) : '—'}/KG
                        </p>
                      </div>
                    </div>
                    <div className="text-xs text-gray-500 bg-yellow-50 rounded-xl px-3 py-2">
                      চক্র এখনো খোলা। পরবর্তী এসিড ক্রয় থেকে নতুন চক্র শুরু করুন অথবা ম্যানুয়ালি বন্ধ করুন।
                    </div>
                    {isSuperAdmin && (
                      <button onClick={() => handleCloseCycle(c)}
                        className="text-xs text-teal-700 font-bold">
                        ম্যানুয়ালি চক্র বন্ধ করুন
                      </button>
                    )}
                  </div>
                ))}
              </section>
            )}

            {openCycles.length === 0 && (
              <div className="bg-yellow-50 border border-yellow-200 rounded-2xl px-4 py-3 text-xs text-yellow-800">
                কোনো চলমান এসিড চক্র নেই। নতুন এসিড ক্রয় থেকে চক্র শুরু করতে "+ নতুন চক্র" বোতাম ব্যবহার করুন।
              </div>
            )}

            {/* Closed cycles */}
            {closedCycles.length > 0 && (
              <section>
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">শেষ হওয়া চক্র</p>
                <div className="space-y-2">
                  {closedCycles.map(c => (
                    <div key={c.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                      <div className="px-4 py-3 flex items-center justify-between cursor-pointer"
                        onClick={() => setExpandedId(expandedId === c.id ? null : c.id)}>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-gray-800 text-sm">{c.material_name} #{c.cycle_no}</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[c.status]}`}>
                              {c.status === 'closed' ? 'বন্ধ' : c.status}
                            </span>
                          </div>
                          <p className="text-xs text-gray-400 mt-0.5">
                            {fmtDate(c.cycle_start)} → {fmtDate(c.cycle_end)}
                            {c.cost_per_kg && ` · ৳${fmt(c.cost_per_kg)}/KG`}
                          </p>
                        </div>
                        <div className="text-right ml-3">
                          <p className="text-sm font-bold text-gray-700">৳{fmt(c.total_purchase_value)}</p>
                          <p className="text-xs text-gray-400">{fmt(c.total_purchase_kg)} KG</p>
                        </div>
                      </div>
                      {expandedId === c.id && (
                        <div className="border-t border-gray-100 px-4 py-3 space-y-2 text-xs">
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <p className="text-gray-400">উৎপাদন (চক্রে)</p>
                              <p className="font-semibold">{fmt(c.eligible_production_kg)} KG</p>
                            </div>
                            <div>
                              <p className="text-gray-400">ভারিত উৎপাদন</p>
                              <p className="font-semibold">{fmt(c.total_weighted_prod_kg)} KG</p>
                            </div>
                            <div>
                              <p className="text-gray-400">প্রতি KG খরচ</p>
                              <p className="font-semibold text-teal-700">৳{fmt(c.cost_per_kg)}</p>
                            </div>
                            <div>
                              <p className="text-gray-400">অবশিষ্ট KG</p>
                              <p className="font-semibold">{fmt(c.remaining_kg)}</p>
                            </div>
                          </div>
                          {c.notes && <p className="text-gray-500 italic">{c.notes}</p>}
                          {c.override_reason && (
                            <p className="text-orange-600">সংশোধন: {c.override_reason}</p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {loading && <div className="text-center py-8 text-gray-400 text-sm">Loading...</div>}
          </>
        )}

        {activeTab === 'ratios' && (
          <>
            <div className="bg-teal-50 border border-teal-200 rounded-2xl px-4 py-3 text-xs text-teal-800 space-y-1">
              <p className="font-bold">সাইজভিত্তিক এসিড বরাদ্দ অনুপাত</p>
              <p>বড় সাইজের তারে বেশি এসিড লাগে। এই অনুপাত দিয়ে এসিড খরচ সাইজ অনুযায়ী ভাগ করা হয়।</p>
              <p>প্রস্তাবিত: সাইজ ১০ → ১.০০, সাইজ ১২ → ১.২০, সাইজ ১৪ → ১.৪০, সাইজ ১৬ → ১.৬০</p>
              <p className="text-orange-700 font-semibold">এই অনুপাতগুলো প্রস্তাবিত — সুপার অ্যাডমিনের অনুমোদন প্রয়োজন।</p>
            </div>

            <div className="space-y-2">
              {ratios.map(r => (
                <div key={r.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm px-4 py-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl font-black text-teal-800">×{r.ratio_factor}</span>
                      <div>
                        <p className="font-bold text-gray-800">সাইজ {r.wire_size}</p>
                        <p className="text-xs text-gray-400">
                          {r.acid_applicable ? 'এসিড প্রযোজ্য' : 'এসিড প্রযোজ্য নয়'}
                          {' · '}{fmtDate(r.effective_from)} থেকে
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${RATIO_STATUS_COLORS[r.status] ?? 'bg-gray-100 text-gray-700'}`}>
                        {r.status === 'approved' ? 'অনুমোদিত' :
                         r.status === 'draft' ? 'প্রস্তাবিত' :
                         r.status === 'pending_approval' ? 'অনুমোদনের অপেক্ষায়' : r.status}
                      </span>
                      {isSuperAdmin && r.status === 'draft' && (
                        <button onClick={() => handleApproveRatio(r.id)}
                          className="text-[10px] text-green-700 font-bold">
                          ✓ অনুমোদন
                        </button>
                      )}
                    </div>
                  </div>
                  {r.change_reason && (
                    <p className="text-xs text-gray-400 mt-1 italic">{r.change_reason}</p>
                  )}
                </div>
              ))}

              {ratios.length === 0 && !loading && (
                <div className="text-center py-6 text-gray-400 text-sm">কোনো অনুপাত নির্ধারিত নেই</div>
              )}
            </div>

            {/* Example calculation */}
            <div className="bg-gray-50 rounded-2xl border border-gray-200 px-4 py-4 space-y-3">
              <p className="text-xs font-bold text-gray-700">উদাহরণ বরাদ্দ হিসাব (অনুমোদিত অনুপাত দিয়ে)</p>
              <div className="text-xs text-gray-600 space-y-1">
                <p>এসিড খরচ: BDT ২৫,০০০</p>
                <div className="bg-white rounded-xl p-3 space-y-1">
                  {[
                    { size: '১০', kg: 2000, ratio: 1.00, weighted: 2000 },
                    { size: '১২', kg: 3000, ratio: 1.20, weighted: 3600 },
                    { size: '১৪', kg: 2500, ratio: 1.40, weighted: 3500 },
                    { size: '১৬', kg: 2500, ratio: 1.60, weighted: 4000 },
                  ].map(row => {
                    const totalW = 13100
                    const cost = (25000 * row.weighted / totalW)
                    const perKg = cost / row.kg
                    return (
                      <div key={row.size} className="flex justify-between">
                        <span>সাইজ {row.size}: {row.kg} KG × {row.ratio}</span>
                        <span className="font-semibold">৳{cost.toFixed(0)} (৳{perKg.toFixed(2)}/KG)</span>
                      </div>
                    )
                  })}
                </div>
                <p className="text-gray-400">বড় সাইজে বেশি খরচ — সাইজ ১৬-এ সাইজ ১০-এর চেয়ে ৬০% বেশি এসিড বরাদ্দ</p>
              </div>
            </div>
          </>
        )}
      </div>

      {/* New Cycle Form Modal */}
      {showCycleForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end justify-center">
          <div className="bg-white w-full max-w-lg rounded-t-3xl max-h-[85vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-100 px-4 py-4 flex items-center justify-between">
              <h2 className="font-bold text-gray-800">নতুন এসিড চক্র</h2>
              <button onClick={() => { setShowCycleForm(false); setError(null) }} className="text-gray-400 text-xl">×</button>
            </div>
            <div className="px-4 py-4 space-y-3">

              <div className="bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2 text-xs text-yellow-800">
                নতুন চক্র শুরু করলে একই এসিড মালামালের আগের চলমান চক্র স্বয়ংক্রিয়ভাবে বন্ধ হয়ে যাবে।
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">এসিড মালামাল *</label>
                <select value={cycleForm.material_id}
                  onChange={e => setCycleForm(f => ({ ...f, material_id: e.target.value }))}
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-teal-500">
                  <option value="">— এসিড বাছাই করুন —</option>
                  {materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                {materials.length === 0 && (
                  <p className="text-xs text-orange-600 mt-1">
                    এসিড মালামাল পাওয়া যায়নি। প্রথমে মালামাল মাস্টারে এসিড যোগ করুন।
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">চক্র শুরুর তারিখ (ক্রয় তারিখ) *</label>
                <input type="date" value={cycleForm.cycle_start}
                  onChange={e => setCycleForm(f => ({ ...f, cycle_start: e.target.value }))}
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-teal-500"/>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">ক্রয় পরিমাণ (KG) *</label>
                  <input type="number" step="0.01" value={cycleForm.total_purchase_kg}
                    onChange={e => setCycleForm(f => ({ ...f, total_purchase_kg: e.target.value }))}
                    placeholder="KG"
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-teal-500"/>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">ক্রয় মূল্য (BDT) *</label>
                  <input type="number" step="1" value={cycleForm.total_purchase_value}
                    onChange={e => setCycleForm(f => ({ ...f, total_purchase_value: e.target.value }))}
                    placeholder="৳"
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-teal-500"/>
                </div>
              </div>

              {cycleForm.total_purchase_kg && cycleForm.total_purchase_value && (
                <div className="bg-teal-50 rounded-xl px-3 py-2 text-xs text-teal-700">
                  গড় দর: ৳{(parseFloat(cycleForm.total_purchase_value) / parseFloat(cycleForm.total_purchase_kg)).toFixed(2)} / KG
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">নোট</label>
                <textarea rows={2} value={cycleForm.notes}
                  onChange={e => setCycleForm(f => ({ ...f, notes: e.target.value }))}
                  placeholder="ইনভয়েস নম্বর, সরবরাহকারী ইত্যাদি"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none resize-none"/>
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-red-700 text-sm">{error}</div>
              )}

              <button onClick={handleSaveCycle} disabled={saving}
                className="w-full h-12 bg-teal-700 text-white font-bold rounded-xl flex items-center justify-center disabled:opacity-60">
                {saving
                  ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"/>
                  : 'চক্র সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
