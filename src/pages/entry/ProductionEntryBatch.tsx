import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface Product {
  id: string; code: string; name: string; type: string
}
interface Material {
  id: string; name: string; unit: string
}
interface StockMap {
  [productId: string]: number
}

interface RawInput {
  _key: string
  productId: string
  consumedKg: string
}
interface ProductionItem {
  _key: string
  productId: string
  outputKg: string
  zincKg: string
  zincMaterialId: string
  bundleCount: string
  looseKg: string
  scrapKg: string
  note: string
  inputs: RawInput[]
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function uid(): string {
  return Math.random().toString(36).slice(2)
}
function fmt(n: number): string {
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
}
function batchNo(date: string): string {
  return `PB-${date.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}`
}

function newItem(): ProductionItem {
  return { _key: uid(), productId: '', outputKg: '', zincKg: '', zincMaterialId: '',
    bundleCount: '', looseKg: '', scrapKg: '', note: '',
    inputs: [{ _key: uid(), productId: '', consumedKg: '' }] }
}

export default function ProductionEntryBatch() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  // Header
  const [entryDate, setEntryDate] = useState(todayDhaka())
  const [section,   setSection]   = useState<'gi' | 'bhatti'>('gi')
  const [shift,     setShift]     = useState('')
  const [remarks,   setRemarks]   = useState('')

  // Items
  const [items, setItems] = useState<ProductionItem[]>([newItem()])

  // Master data
  const [finishedGoods, setFinishedGoods] = useState<Product[]>([])
  const [rawMaterials,  setRawMaterials]  = useState<Product[]>([])
  const [zincMaterials, setZincMaterials] = useState<Material[]>([])
  const [stock,         setStock]         = useState<StockMap>({})
  const [matStock,      setMatStock]      = useState<StockMap>({})
  const [closedUpTo,    setClosedUpTo]    = useState<string | null>(null)

  // UI
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  // Load master data
  useEffect(() => {
    async function load() {
      const [{ data: prods }, { data: mats }, { data: bc }] = await Promise.all([
        supabase.from('products').select('id,code,name,type').eq('status','active').order('name'),
        supabase.from('materials').select('id,name,unit').eq('status','active').order('name'),
        supabase.from('books_closed').select('closed_up_to')
          .order('closed_up_to', { ascending: false }).limit(1).maybeSingle(),
      ])
      const all = (prods ?? []) as Product[]
      setFinishedGoods(all.filter(p => p.type === 'gi_wire' || p.type === 'jhar_wire'))
      setRawMaterials(all.filter(p => p.type === 'black_wire' || p.type === 'black_wire_pora'))
      const allMats = (mats ?? []) as Material[]
      setZincMaterials(allMats.filter(m =>
        m.name.toLowerCase().includes('zinc') ||
        m.name.toLowerCase().includes('জিঙ্ক') ||
        m.name.toLowerCase().includes('lead') ||
        m.name.toLowerCase().includes('সীসা')))
      if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to)
    }
    load()
  }, [])

  // Reload product stock whenever entry date changes
  const loadStock = useCallback(async () => {
    const [{ data: ps }, { data: ms }] = await Promise.all([
      supabase.from('v_product_stock').select('product_id,factory_stock'),
      supabase.from('v_material_stock').select('id,stock_qty'),
    ])
    const sm: StockMap = {}
    ;(ps ?? []).forEach((r: { product_id: string; factory_stock: number }) => {
      sm[r.product_id] = Number(r.factory_stock ?? 0)
    })
    setStock(sm)
    const mm: StockMap = {}
    ;(ms ?? []).forEach((r: { id: string; stock_qty: number }) => {
      mm[r.id] = Number(r.stock_qty ?? 0)
    })
    setMatStock(mm)
  }, [])

  useEffect(() => { loadStock() }, [loadStock])

  // ── Item mutators ────────────────────────────────────────────────────────────
  function addItem() {
    const ni = newItem()
    setItems(prev => [...prev, ni])
    setExpandedKey(ni._key)
  }
  function removeItem(key: string) {
    setItems(prev => prev.filter(i => i._key !== key))
  }
  function duplicateItem(item: ProductionItem) {
    const ni: ProductionItem = {
      ...item, _key: uid(), outputKg: '', zincKg: '',
      bundleCount: '', looseKg: '', scrapKg: '', note: '',
      inputs: item.inputs.map(inp => ({ ...inp, _key: uid(), consumedKg: '' })),
    }
    setItems(prev => {
      const idx = prev.findIndex(i => i._key === item._key)
      const next = [...prev]
      next.splice(idx + 1, 0, ni)
      return next
    })
    setExpandedKey(ni._key)
  }
  function updateItem(key: string, patch: Partial<ProductionItem>) {
    setItems(prev => prev.map(i => i._key === key ? { ...i, ...patch } : i))
  }
  function addInput(itemKey: string) {
    setItems(prev => prev.map(i =>
      i._key === itemKey
        ? { ...i, inputs: [...i.inputs, { _key: uid(), productId: '', consumedKg: '' }] }
        : i))
  }
  function removeInput(itemKey: string, inputKey: string) {
    setItems(prev => prev.map(i =>
      i._key === itemKey
        ? { ...i, inputs: i.inputs.filter(inp => inp._key !== inputKey) }
        : i))
  }
  function updateInput(itemKey: string, inputKey: string, patch: Partial<RawInput>) {
    setItems(prev => prev.map(i =>
      i._key === itemKey
        ? { ...i, inputs: i.inputs.map(inp => inp._key === inputKey ? { ...inp, ...patch } : inp) }
        : i))
  }

  // ── Stock validation helpers ─────────────────────────────────────────────────
  // Total consumed per product across ALL items (for cross-item validation)
  function totalConsumedByProduct(): Record<string, number> {
    const totals: Record<string, number> = {}
    items.forEach(item => {
      item.inputs.forEach(inp => {
        if (inp.productId) {
          totals[inp.productId] = (totals[inp.productId] ?? 0) + (parseFloat(inp.consumedKg) || 0)
        }
      })
    })
    return totals
  }
  function totalZincByMaterial(): Record<string, number> {
    const totals: Record<string, number> = {}
    items.forEach(item => {
      if (item.zincMaterialId && parseFloat(item.zincKg) > 0) {
        totals[item.zincMaterialId] = (totals[item.zincMaterialId] ?? 0) + (parseFloat(item.zincKg) || 0)
      }
    })
    return totals
  }

  // ── Totals ───────────────────────────────────────────────────────────────────
  const totalOutput   = items.reduce((s, i) => s + (parseFloat(i.outputKg) || 0), 0)
  const totalInput    = items.reduce((s, i) =>
    s + i.inputs.reduce((ss, inp) => ss + (parseFloat(inp.consumedKg) || 0), 0), 0)
  const totalZinc     = items.reduce((s, i) => s + (parseFloat(i.zincKg) || 0), 0)
  const totalNetGain  = totalOutput - totalInput
  const totalGainPct  = totalInput > 0 ? (totalNetGain / totalInput) * 100 : 0
  const totalBundles  = items.reduce((s, i) => s + (parseInt(i.bundleCount) || 0), 0)
  const calcBundles   = Math.floor(totalOutput / 50)

  // ── Validate & save ──────────────────────────────────────────────────────────
  async function handleSave() {
    if (!online)   { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)

    // Basic checks
    if (!entryDate) { setError('তারিখ দিন।'); return }
    if (!isAdmin && entryDate !== todayDhaka()) {
      setError('আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না।'); return
    }
    if (closedUpTo && entryDate <= closedUpTo) {
      setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত)`); return
    }
    if (items.length === 0) { setError('কমপক্ষে একটি উৎপাদন আইটেম যোগ করুন।'); return }

    // Per-item checks
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx]
      const n = idx + 1
      if (!item.productId) { setError(`আইটেম ${n}: উৎপাদিত পণ্য নির্বাচন করুন।`); return }
      if (!item.outputKg || parseFloat(item.outputKg) <= 0) {
        setError(`আইটেম ${n}: উৎপাদন (KG) দিন।`); return
      }
      if (item.inputs.length === 0 || !item.inputs[0].productId) {
        setError(`আইটেম ${n}: কমপক্ষে একটি কাঁচামাল নির্বাচন করুন।`); return
      }
      for (const inp of item.inputs) {
        if (inp.productId && (!inp.consumedKg || parseFloat(inp.consumedKg) <= 0)) {
          setError(`আইটেম ${n}: কাঁচামালের পরিমাণ (KG) দিন।`); return
        }
      }
    }

    // Stock check
    const consumed = totalConsumedByProduct()
    const zincConsumed = totalZincByMaterial()
    for (const [pid, need] of Object.entries(consumed)) {
      const avail = stock[pid] ?? 0
      if (need > avail) {
        const pName = rawMaterials.find(p => p.id === pid)?.name ?? pid
        setError(`অপর্যাপ্ত স্টক: ${pName} — প্রয়োজন ${fmt(need)} KG, আছে ${fmt(avail)} KG`)
        return
      }
    }
    for (const [mid, need] of Object.entries(zincConsumed)) {
      const avail = matStock[mid] ?? 0
      if (need > avail) {
        const mName = zincMaterials.find(m => m.id === mid)?.name ?? mid
        setError(`অপর্যাপ্ত স্টক: ${mName} — প্রয়োজন ${fmt(need)} KG, আছে ${fmt(avail)} KG`)
        return
      }
    }

    setSaving(true)
    try {
      // 1. Insert production batch
      const { data: batch, error: bErr } = await supabase
        .from('production_batches')
        .insert({
          batch_no:   batchNo(entryDate),
          entry_date: entryDate,
          section,
          shift:      shift || null,
          remarks:    remarks || null,
          status:     'posted',
          created_by: profile!.id,
        })
        .select('id')
        .single()
      if (bErr) throw bErr

      const batchId = batch.id

      // 2. Insert items + inputs sequentially
      for (let seq = 0; seq < items.length; seq++) {
        const item = items[seq]
        const { data: dbItem, error: iErr } = await supabase
          .from('production_items')
          .insert({
            batch_id:         batchId,
            seq:              seq + 1,
            product_id:       item.productId,
            output_kg:        parseFloat(item.outputKg),
            zinc_kg:          parseFloat(item.zincKg) || 0,
            zinc_material_id: item.zincMaterialId || null,
            zinc_allocated:   false,
            bundle_count:     parseInt(item.bundleCount) || 0,
            loose_kg:         parseFloat(item.looseKg) || 0,
            scrap_kg:         parseFloat(item.scrapKg) || 0,
            note:             item.note || null,
          })
          .select('id')
          .single()
        if (iErr) throw iErr

        const itemId = dbItem.id

        // 3. Insert raw material inputs for this item
        const validInputs = item.inputs.filter(inp => inp.productId && parseFloat(inp.consumedKg) > 0)
        if (validInputs.length > 0) {
          const { error: inpErr } = await supabase
            .from('production_item_inputs')
            .insert(validInputs.map(inp => ({
              item_id:     itemId,
              product_id:  inp.productId,
              consumed_kg: parseFloat(inp.consumedKg),
            })))
          if (inpErr) throw inpErr
        }
      }

      setSuccess(true)
      setTimeout(() => navigate('/stock/production'), 1500)
    } catch (e: unknown) {
      const msg = (e as { message?: string })?.message ?? 'সংরক্ষণ ব্যর্থ হয়েছে।'
      setError(msg)
    } finally {
      setSaving(false)
    }
  }

  // ── Render helpers ───────────────────────────────────────────────────────────
  const consumed = totalConsumedByProduct()

  function renderItem(item: ProductionItem, idx: number) {
    const isExpanded = expandedKey === item._key || items.length === 1
    const output = parseFloat(item.outputKg) || 0
    const inputTotal = item.inputs.reduce((s, inp) => s + (parseFloat(inp.consumedKg) || 0), 0)
    const netChange  = output - inputTotal
    const changePct  = inputTotal > 0 ? (netChange / inputTotal) * 100 : 0
    const isGain     = netChange >= 0
    const finProd    = finishedGoods.find(p => p.id === item.productId)

    return (
      <div key={item._key} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Item header */}
        <div
          className="flex items-center gap-2 px-3 py-3 cursor-pointer active:bg-gray-50"
          onClick={() => setExpandedKey(isExpanded ? null : item._key)}
        >
          <div className="w-7 h-7 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center text-xs font-black flex-shrink-0">
            {idx + 1}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-800 truncate">
              {finProd ? finProd.name : 'পণ্য নির্বাচন করুন'}
            </p>
            {output > 0 && (
              <p className="text-xs text-gray-400">
                {fmt(output)} KG
                {inputTotal > 0 && (
                  <span className={netChange >= 0 ? 'text-green-600 ml-1' : 'text-red-600 ml-1'}>
                    ({isGain ? '+' : ''}{fmt(changePct)}%)
                  </span>
                )}
              </p>
            )}
          </div>
          <div className="flex gap-1">
            <button
              onClick={e => { e.stopPropagation(); duplicateItem(item) }}
              className="w-7 h-7 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 active:bg-gray-200 text-xs"
              title="Duplicate">⧉</button>
            {items.length > 1 && (
              <button
                onClick={e => { e.stopPropagation(); removeItem(item._key) }}
                className="w-7 h-7 bg-red-50 rounded-full flex items-center justify-center text-red-500 active:bg-red-100 text-xs">✕</button>
            )}
            <svg className={`w-4 h-4 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
              fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7"/>
            </svg>
          </div>
        </div>

        {isExpanded && (
          <div className="border-t border-gray-100 px-3 pb-4 space-y-3 pt-3">
            {/* Finished product */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">উৎপাদিত পণ্য *</label>
              <select
                value={item.productId}
                onChange={e => updateItem(item._key, { productId: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500">
                <option value="">— GI Wire / Jhar Wire —</option>
                {finishedGoods.map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
            </div>

            {/* Raw material inputs */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">কাঁচামাল ইনপুট *</label>
              <div className="space-y-2">
                {item.inputs.map((inp, iIdx) => {
                  const avail = inp.productId ? (stock[inp.productId] ?? 0) : null
                  const totalForThis = inp.productId ? (consumed[inp.productId] ?? 0) : 0
                  const remaining = avail !== null ? avail - totalForThis : null
                  const insufficient = remaining !== null && remaining < 0

                  return (
                    <div key={inp._key} className="bg-gray-50 rounded-xl p-2 space-y-2">
                      <div className="flex gap-2">
                        <select
                          value={inp.productId}
                          onChange={e => updateInput(item._key, inp._key, { productId: e.target.value })}
                          className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none">
                          <option value="">— BW / Burnt Wire —</option>
                          {rawMaterials.map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        {item.inputs.length > 1 && (
                          <button
                            onClick={() => removeInput(item._key, inp._key)}
                            className="w-7 h-7 flex-shrink-0 bg-red-50 rounded-lg flex items-center justify-center text-red-500 text-xs">✕</button>
                        )}
                      </div>
                      {inp.productId && avail !== null && (
                        <p className={`text-[10px] ${insufficient ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>
                          আছে: {fmt(avail)} KG
                          {totalForThis > 0 && ` → বাকি থাকবে: ${fmt(remaining!)} KG`}
                          {insufficient && ' ⚠ অপর্যাপ্ত!'}
                        </p>
                      )}
                      <div className="relative">
                        <input
                          type="number" inputMode="decimal" placeholder="ব্যবহৃত KG"
                          value={inp.consumedKg}
                          onChange={e => updateInput(item._key, inp._key, { consumedKg: e.target.value })}
                          className={`w-full border rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none ${
                            insufficient ? 'border-red-400' : 'border-gray-200 focus:border-blue-500'
                          }`} />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">KG</span>
                      </div>
                      {iIdx === item.inputs.length - 1 && (
                        <button
                          onClick={() => addInput(item._key)}
                          className="text-xs text-blue-600 font-semibold">
                          + আরও কাঁচামাল যোগ করুন
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Output KG */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">উৎপাদন (KG) *</label>
              <div className="relative">
                <input
                  type="number" inputMode="decimal" placeholder="০"
                  value={item.outputKg}
                  onChange={e => updateItem(item._key, { outputKg: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">KG</span>
              </div>
            </div>

            {/* Weight change display */}
            {output > 0 && inputTotal > 0 && (
              <div className={`rounded-xl px-3 py-2 text-xs space-y-1 ${
                isGain ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'
              }`}>
                <div className="flex justify-between">
                  <span className="text-gray-600">মোট ইনপুট</span>
                  <span className="font-semibold">{fmt(inputTotal)} KG</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">উৎপাদন</span>
                  <span className="font-semibold">{fmt(output)} KG</span>
                </div>
                <div className={`flex justify-between font-bold border-t pt-1 ${
                  isGain ? 'border-green-200 text-green-700' : 'border-red-200 text-red-700'
                }`}>
                  <span>নেট পরিবর্তন</span>
                  <span>{isGain ? '+' : ''}{fmt(netChange)} KG ({isGain ? '+' : ''}{fmt(changePct)}%)</span>
                </div>
              </div>
            )}

            {/* Zinc */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">জিঙ্ক/সীসা (KG)</label>
                <input
                  type="number" inputMode="decimal" placeholder="০"
                  value={item.zincKg}
                  onChange={e => updateItem(item._key, { zincKg: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">জিঙ্ক উপাদান</label>
                <select
                  value={item.zincMaterialId}
                  onChange={e => updateItem(item._key, { zincMaterialId: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500">
                  <option value="">— নির্বাচন —</option>
                  {zincMaterials.map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
            </div>
            {item.zincMaterialId && item.zincKg && parseFloat(item.zincKg) > 0 && (() => {
              const avail = matStock[item.zincMaterialId] ?? 0
              const totalZ = totalZincByMaterial()[item.zincMaterialId] ?? 0
              const remaining = avail - totalZ
              return (
                <p className={`text-[10px] mt-1 ${remaining < 0 ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>
                  আছে: {fmt(avail)} KG → বাকি থাকবে: {fmt(remaining)} KG
                  {remaining < 0 && ' ⚠ অপর্যাপ্ত!'}
                </p>
              )
            })()}

            {/* Bundle / loose / scrap */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">বান্ডেল</label>
                <input
                  type="number" inputMode="numeric" placeholder="০"
                  value={item.bundleCount}
                  onChange={e => updateItem(item._key, { bundleCount: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white focus:outline-none" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">লুজ (KG)</label>
                <input
                  type="number" inputMode="decimal" placeholder="০"
                  value={item.looseKg}
                  onChange={e => updateItem(item._key, { looseKg: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white focus:outline-none" />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">স্ক্র্যাপ (KG)</label>
                <input
                  type="number" inputMode="decimal" placeholder="০"
                  value={item.scrapKg}
                  onChange={e => updateItem(item._key, { scrapKg: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white focus:outline-none" />
              </div>
            </div>
            {output > 0 && (
              <p className="text-[10px] text-gray-400">
                হিসাব অনুযায়ী বান্ডেল: {Math.floor(output / 50)} বান্ডেল + {fmt(output % 50)} KG লুজ (1 বান্ডেল = 50 KG)
              </p>
            )}

            {/* Note */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">নোট</label>
              <textarea rows={2} placeholder="ঐচ্ছিক মন্তব্য..."
                value={item.note}
                onChange={e => updateItem(item._key, { note: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none resize-none" />
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-40">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট নেই</div>
      )}

      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10 shadow-sm">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-base font-bold">উৎপাদন এন্ট্রি</h1>
          <p className="text-xs text-blue-200">{items.length}টি আইটেম</p>
        </div>
      </div>

      {success && (
        <div className="mx-4 mt-4 bg-green-100 border border-green-300 rounded-xl px-4 py-3 text-green-800 text-sm font-semibold text-center">
          উৎপাদন সংরক্ষিত হয়েছে ✓
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        {/* Batch header */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm px-4 py-4 space-y-3">
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">ব্যাচ তথ্য</p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">তারিখ *</label>
              <input type="date" value={entryDate} max={todayDhaka()}
                onChange={e => setEntryDate(e.target.value)}
                readOnly={!isAdmin}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500" />
              {closedUpTo && <p className="text-[10px] text-orange-600 mt-1">বন্ধ: {closedUpTo}</p>}
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">সেকশন *</label>
              <select value={section} onChange={e => setSection(e.target.value as 'gi' | 'bhatti')}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500">
                <option value="gi">GI সেকশন</option>
                <option value="bhatti">ভাট্টি সেকশন</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">শিফট (ঐচ্ছিক)</label>
              <select value={shift} onChange={e => setShift(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none">
                <option value="">— নির্বাচন করুন —</option>
                <option value="morning">সকাল</option>
                <option value="afternoon">বিকাল</option>
                <option value="night">রাত</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">মন্তব্য (ঐচ্ছিক)</label>
              <input type="text" placeholder="ব্যাচ মন্তব্য..."
                value={remarks} onChange={e => setRemarks(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none" />
            </div>
          </div>
        </div>

        {/* Production items */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-gray-700">উৎপাদন আইটেম</p>
            <button onClick={addItem}
              className="bg-blue-700 text-white text-xs font-bold px-3 py-1.5 rounded-full active:bg-blue-800">
              + আইটেম যোগ
            </button>
          </div>
          {items.map((item, idx) => renderItem(item, idx))}
        </div>

        {/* Summary */}
        {items.length > 1 || totalOutput > 0 ? (
          <div className="bg-blue-900 text-white rounded-2xl px-4 py-4 space-y-2">
            <p className="text-xs font-bold text-blue-200 uppercase tracking-wide">সারসংক্ষেপ</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-blue-200">মোট ইনপুট</span>
                <span className="font-bold">{fmt(totalInput)} KG</span>
              </div>
              <div className="flex justify-between">
                <span className="text-blue-200">মোট উৎপাদন</span>
                <span className="font-bold">{fmt(totalOutput)} KG</span>
              </div>
              <div className="flex justify-between">
                <span className="text-blue-200">জিঙ্ক ব্যবহার</span>
                <span className="font-bold">{fmt(totalZinc)} KG</span>
              </div>
              <div className={`flex justify-between font-bold ${totalNetGain >= 0 ? 'text-green-300' : 'text-red-300'}`}>
                <span>নেট পরিবর্তন</span>
                <span>{totalNetGain >= 0 ? '+' : ''}{fmt(totalNetGain)} KG ({totalNetGain >= 0 ? '+' : ''}{fmt(totalGainPct)}%)</span>
              </div>
              <div className="flex justify-between col-span-2 border-t border-blue-700 pt-1.5 mt-0.5">
                <span className="text-blue-200">বান্ডেল (হিসাব)</span>
                <span className="font-bold">{calcBundles} বান্ডেল + {fmt(totalOutput % 50)} KG</span>
              </div>
              {totalBundles > 0 && (
                <div className="flex justify-between col-span-2">
                  <span className="text-blue-200">বান্ডেল (প্রকৃত)</span>
                  <span className="font-bold">{totalBundles} বান্ডেল</span>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      {/* Fixed save button */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 space-y-2">
        <div className="flex gap-2 text-xs text-gray-400 justify-center">
          <span>{items.length} আইটেম</span>
          <span>·</span>
          <span>{fmt(totalOutput)} KG উৎপাদন</span>
          <span>·</span>
          <span>{fmt(totalInput)} KG ইনপুট</span>
        </div>
        <button
          onClick={handleSave}
          disabled={saving || !online || success}
          className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 active:bg-blue-800">
          {saving
            ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? '✓ সংরক্ষিত' : `সব সংরক্ষণ করুন (${items.length}টি আইটেম)`}
        </button>
      </div>
    </div>
  )
}
