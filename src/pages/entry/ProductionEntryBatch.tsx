import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import EvidenceAttachment, { type EvidenceItem } from '../../components/evidence/EvidenceAttachment'
import { saveEvidence } from '../../hooks/useEvidence'

interface Product { id: string; code: string; name: string; type: string; size: string }
interface Material { id: string; name: string; unit: string }
interface StockMap { [id: string]: number }

interface ConsumptionStandard {
  id: string
  wire_size: string
  reference_output_kg: number
  zinc_grams: number | null
  lead_grams: number | null
  lead_mode: string
  scrap_rate_pct: number | null
  sala_yards_per_hontor: number | null  // Sala-Chot: yards per hontor
  version: number
  status: string
}

interface RawInput { _key: string; productId: string; consumedKg: string }

interface ProductionItem {
  _key: string
  productId: string
  // Output
  hontor: string            // hontor count
  hontorWeight: string      // KG per hontor (default 50)
  looseKg: string
  outputKg: string          // final output — auto = hontor×weight+loose, or manual override
  outputMode: 'auto' | 'manual'
  // Zinc
  zincKg: string            // final posted value (blank = use auto)
  zincMode: 'auto' | 'manual'
  zincAutoKg: number        // standard-based calculation
  zincMaterialId: string
  // Lead
  leadKg: string
  leadMode: 'auto' | 'manual'
  leadAutoKg: number
  leadMaterialId: string
  // Sala-Chot (yards)
  salaYards: string         // manual override value
  salaMode: 'auto' | 'manual'
  salaAutoYards: number     // hontor × sala_yards_per_hontor
  salaMaterialId: string
  // Raw material inputs
  inputs: RawInput[]
  // Standard reference
  standardId: string
  standardVersion: number
  standard: ConsumptionStandard | null
  salaStandard: ConsumptionStandard | null  // 'ALL' wildcard standard for sala
  // Other
  bundleCount: string
  scrapKg: string
  note: string
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function uid(): string { return Math.random().toString(36).slice(2) }
function fmt(n: number): string { return n.toLocaleString('en-IN', { maximumFractionDigits: 3 }) }
function batchNo(date: string): string {
  return `PB-${date.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}`
}

function newItem(): ProductionItem {
  return {
    _key: uid(), productId: '',
    hontor: '', hontorWeight: '50', looseKg: '', outputKg: '', outputMode: 'auto',
    zincKg: '', zincMode: 'auto', zincAutoKg: 0, zincMaterialId: '',
    leadKg: '', leadMode: 'auto', leadAutoKg: 0, leadMaterialId: '',
    salaYards: '', salaMode: 'auto', salaAutoYards: 0, salaMaterialId: '',
    inputs: [{ _key: uid(), productId: '', consumedKg: '' }],
    standardId: '', standardVersion: 0, standard: null, salaStandard: null,
    bundleCount: '', scrapKg: '', note: '',
  }
}

// Calculate output KG from hontor fields
function calcOutput(item: ProductionItem): number {
  if (item.outputMode === 'manual') return parseFloat(item.outputKg) || 0
  const h = parseInt(item.hontor) || 0
  const w = parseFloat(item.hontorWeight) || 50
  const l = parseFloat(item.looseKg) || 0
  return h * w + l
}

// Calculate auto zinc from standard
function calcAutoZinc(outputKg: number, std: ConsumptionStandard | null): number {
  if (!std || std.zinc_grams === null) return 0
  return outputKg / std.reference_output_kg * std.zinc_grams / 1000
}

// Calculate auto lead from standard
function calcAutoLead(outputKg: number, std: ConsumptionStandard | null): number {
  if (!std || std.lead_grams === null) return 0
  return outputKg / std.reference_output_kg * std.lead_grams / 1000
}

// Final zinc value (manual or auto)
function finalZinc(item: ProductionItem): number {
  if (item.zincMode === 'manual' && item.zincKg !== '') return parseFloat(item.zincKg) || 0
  return item.zincAutoKg
}

// Final lead value
function finalLead(item: ProductionItem): number {
  if (item.leadMode === 'manual' && item.leadKg !== '') return parseFloat(item.leadKg) || 0
  return item.leadAutoKg
}

// Calculate auto sala yards from standard (sala standard uses 'ALL' wildcard)
function calcAutoSala(hontorCount: number, std: ConsumptionStandard | null): number {
  if (!std || std.sala_yards_per_hontor === null) return 0
  return hontorCount * std.sala_yards_per_hontor
}

// Final sala yards value
function finalSala(item: ProductionItem): number {
  if (item.salaMode === 'manual' && item.salaYards !== '') return parseFloat(item.salaYards) || 0
  return item.salaAutoYards
}

export default function ProductionEntryBatch() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [entryDate, setEntryDate] = useState(todayDhaka())
  const [section,   setSection]   = useState<'gi' | 'bhatti'>('gi')
  const [shift,     setShift]     = useState('')
  const [remarks,   setRemarks]   = useState('')

  const [items, setItems] = useState<ProductionItem[]>([newItem()])

  // Master data
  const [finishedGoods, setFinishedGoods] = useState<Product[]>([])
  const [rawMaterials,  setRawMaterials]  = useState<Product[]>([])
  const [zincMaterials, setZincMaterials] = useState<Material[]>([])
  const [leadMaterials, setLeadMaterials] = useState<Material[]>([])
  const [salaMaterials, setSalaMaterials] = useState<Material[]>([])
  const [allStandards,  setAllStandards]  = useState<ConsumptionStandard[]>([])
  const [stock,         setStock]         = useState<StockMap>({})
  const [matStock,      setMatStock]      = useState<StockMap>({})
  const [closedUpTo,    setClosedUpTo]    = useState<string | null>(null)

  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [batchEvidence, setBatchEvidence] = useState<EvidenceItem[]>([])

  // Load master data
  useEffect(() => {
    async function load() {
      const [{ data: prods }, { data: mats }, { data: bc }, { data: stds }] = await Promise.all([
        supabase.from('products').select('id,code,name,type,size').eq('status','active').order('name'),
        supabase.from('materials').select('id,name,unit').eq('status','active').order('name'),
        supabase.from('books_closed').select('closed_up_to')
          .order('closed_up_to', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('consumption_standards')
          .select('id,wire_size,reference_output_kg,zinc_grams,lead_grams,lead_mode,scrap_rate_pct,sala_yards_per_hontor,version,status')
          .eq('status','approved')
          .order('version', { ascending: false }),
      ])
      const all = (prods ?? []) as Product[]
      setFinishedGoods(all.filter(p => p.type === 'gi_wire' || p.type === 'jhar_wire'))
      setRawMaterials(all.filter(p => p.type === 'black_wire' || p.type === 'black_wire_pora'))
      const allMats = (mats ?? []) as Material[]
      setZincMaterials(allMats.filter(m =>
        m.name.toLowerCase().includes('zinc') || m.name.toLowerCase().includes('জিঙ্ক')))
      setLeadMaterials(allMats.filter(m =>
        m.name.toLowerCase().includes('lead') || m.name.toLowerCase().includes('সীসা') ||
        m.name.toLowerCase().includes('pb')))
      setSalaMaterials(allMats.filter(m =>
        m.name.toLowerCase().includes('sala') || m.name.toLowerCase().includes('সালা') ||
        m.name.toLowerCase().includes('sala-chot') || m.name.toLowerCase().includes('সালা-চট')))
      if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to)
      setAllStandards((stds ?? []) as ConsumptionStandard[])
    }
    load()
  }, [])

  const loadStock = useCallback(async () => {
    const [{ data: ps }, { data: ms }] = await Promise.all([
      supabase.from('v_product_stock').select('product_id,factory_stock'),
      supabase.from('v_material_stock').select('id,stock_qty'),
    ])
    const sm: StockMap = {}
    ;(ps ?? []).forEach((r: { product_id: string; factory_stock: number }) => { sm[r.product_id] = Number(r.factory_stock ?? 0) })
    setStock(sm)
    const mm: StockMap = {}
    ;(ms ?? []).forEach((r: { id: string; stock_qty: number }) => { mm[r.id] = Number(r.stock_qty ?? 0) })
    setMatStock(mm)
  }, [])
  useEffect(() => { loadStock() }, [loadStock])

  // Find applicable standard for a product
  function findStandard(productId: string): ConsumptionStandard | null {
    const prod = finishedGoods.find(p => p.id === productId)
    if (!prod) return null
    const size = prod.size ?? ''
    const byProduct = allStandards.find(s => s.wire_size === size)
    return byProduct ?? null
  }

  // Find sala standard: size-specific first, then 'ALL' wildcard
  function findSalaStandard(productId: string): ConsumptionStandard | null {
    const prod = finishedGoods.find(p => p.id === productId)
    const size = prod?.size ?? ''
    const withSala = allStandards.filter(s => s.sala_yards_per_hontor !== null)
    return withSala.find(s => s.wire_size === size) ?? withSala.find(s => s.wire_size === 'ALL') ?? null
  }

  // ── Item mutators ────────────────────────────────────────────────────────────
  function addItem() {
    const ni = newItem()
    setItems(prev => [...prev, ni])
    setExpandedKey(ni._key)
  }
  function removeItem(key: string) { setItems(prev => prev.filter(i => i._key !== key)) }
  function duplicateItem(item: ProductionItem) {
    const ni: ProductionItem = { ...item, _key: uid(), hontor: '', looseKg: '', outputKg: '',
      zincKg: '', leadKg: '', bundleCount: '', scrapKg: '', note: '',
      inputs: item.inputs.map(inp => ({ ...inp, _key: uid(), consumedKg: '' })) }
    setItems(prev => {
      const idx = prev.findIndex(i => i._key === item._key)
      const next = [...prev]; next.splice(idx + 1, 0, ni); return next
    })
    setExpandedKey(ni._key)
  }

  function updateItem(key: string, patch: Partial<ProductionItem>) {
    setItems(prev => prev.map(i => {
      if (i._key !== key) return i
      const updated = { ...i, ...patch }
      // Recalculate auto values when output or standard changes
      const output  = calcOutput(updated)
      const std     = updated.standard
      const hontorN = parseInt(updated.hontor) || 0
      updated.zincAutoKg    = calcAutoZinc(output, std)
      updated.leadAutoKg    = calcAutoLead(output, std)
      updated.salaAutoYards = calcAutoSala(hontorN, updated.salaStandard)
      return updated
    }))
  }

  function handleProductChange(key: string, productId: string) {
    const std     = productId ? findStandard(productId) : null
    const salaStd = productId ? findSalaStandard(productId) : null
    const patch: Partial<ProductionItem> = {
      productId,
      standard:        std,
      standardId:      std?.id ?? '',
      standardVersion: std?.version ?? 0,
      salaStandard:    salaStd,
    }
    updateItem(key, patch)
  }

  function handleHontorChange(key: string, hontor: string, weight?: string) {
    setItems(prev => prev.map(i => {
      if (i._key !== key) return i
      const updated = { ...i, hontor, hontorWeight: weight ?? i.hontorWeight, outputMode: 'auto' as const }
      const output  = calcOutput(updated)
      const hontorN = parseInt(hontor) || 0
      updated.zincAutoKg    = calcAutoZinc(output, updated.standard)
      updated.leadAutoKg    = calcAutoLead(output, updated.standard)
      updated.salaAutoYards = calcAutoSala(hontorN, updated.salaStandard)
      return updated
    }))
  }

  function handleOutputOverride(key: string, outputKg: string) {
    setItems(prev => prev.map(i => {
      if (i._key !== key) return i
      const updated = { ...i, outputKg, outputMode: 'manual' as const }
      const output = parseFloat(outputKg) || 0
      updated.zincAutoKg = calcAutoZinc(output, updated.standard)
      updated.leadAutoKg = calcAutoLead(output, updated.standard)
      return updated
    }))
  }

  function addInput(itemKey: string) {
    setItems(prev => prev.map(i =>
      i._key === itemKey ? { ...i, inputs: [...i.inputs, { _key: uid(), productId: '', consumedKg: '' }] } : i))
  }
  function removeInput(itemKey: string, inputKey: string) {
    setItems(prev => prev.map(i =>
      i._key === itemKey ? { ...i, inputs: i.inputs.filter(inp => inp._key !== inputKey) } : i))
  }
  function updateInput(itemKey: string, inputKey: string, patch: Partial<RawInput>) {
    setItems(prev => prev.map(i =>
      i._key === itemKey
        ? { ...i, inputs: i.inputs.map(inp => inp._key === inputKey ? { ...inp, ...patch } : inp) }
        : i))
  }

  // ── Totals ────────────────────────────────────────────────────────────────────
  const totalOutput  = items.reduce((s, i) => s + calcOutput(i), 0)
  const totalInput   = items.reduce((s, i) => s + i.inputs.reduce((ss, inp) => ss + (parseFloat(inp.consumedKg) || 0), 0), 0)
  const totalZinc    = items.reduce((s, i) => s + finalZinc(i), 0)
  const totalLead    = items.reduce((s, i) => s + finalLead(i), 0)
  const totalSala    = items.reduce((s, i) => s + finalSala(i), 0)
  const totalHontor  = items.reduce((s, i) => s + (parseInt(i.hontor) || 0), 0)
  const totalBundles = items.reduce((s, i) => s + (parseInt(i.bundleCount) || 0), 0)
  const totalNetGain = totalOutput - totalInput
  const totalGainPct = totalInput > 0 ? (totalNetGain / totalInput) * 100 : 0

  // ── Validate & save ───────────────────────────────────────────────────────────
  async function handleSave() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!entryDate) { setError('তারিখ দিন।'); return }
    if (!isAdmin && entryDate !== todayDhaka()) { setError('শুধু আজকের তারিখ অনুমোদিত।'); return }
    if (closedUpTo && entryDate <= closedUpTo) { setError(`বই বন্ধ আছে ${closedUpTo} পর্যন্ত`); return }
    if (items.length === 0) { setError('অন্তত একটি উৎপাদন আইটেম যোগ করুন।'); return }

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx]; const n = idx + 1
      if (!item.productId) { setError(`আইটেম ${n}: পণ্য বাছাই করুন।`); return }
      const output = calcOutput(item)
      if (output <= 0) { setError(`আইটেম ${n}: হন্টর সংখ্যা বা উৎপাদন KG দিন।`); return }
      if (item.inputs.length === 0 || !item.inputs[0].productId) {
        setError(`আইটেম ${n}: অন্তত একটি কাঁচামাল বাছাই করুন।`); return }
      for (const inp of item.inputs) {
        if (inp.productId && (!inp.consumedKg || parseFloat(inp.consumedKg) <= 0)) {
          setError(`আইটেম ${n}: কাঁচামালের পরিমাণ দিন।`); return }
      }
      // ── Mandatory zinc check: required for all wire EXCEPT Jhar Wire size 10 ──
      const fp = finishedGoods.find(p => p.id === item.productId)
      const isExemptFromZinc = fp?.type === 'jhar_wire' && fp?.size === '10'
      if (!isExemptFromZinc) {
        if (finalZinc(item) <= 0) {
          setError(`আইটেম ${n}: জিংক পরিমাণ দিন। (ঝার ওয়্যার সাইজ ১০ ছাড়া সব পণ্যে জিংক বাধ্যতামূলক।)`); return
        }
        if (!item.zincMaterialId) {
          setError(`আইটেম ${n}: জিংক উপকরণ বাছাই করুন।`); return
        }
      }
    }

    setSaving(true)
    try {
      const { data: batch, error: bErr } = await supabase.from('production_batches').insert({
        batch_no: batchNo(entryDate), entry_date: entryDate, section, shift: shift || null,
        remarks: remarks || null, status: 'posted', created_by: profile!.id,
      }).select('id').single()
      if (bErr) throw bErr
      const batchId = batch.id

      for (let seq = 0; seq < items.length; seq++) {
        const item = items[seq]
        const output   = calcOutput(item)
        const zinc     = finalZinc(item)
        const lead     = finalLead(item)
        const hontorN  = parseInt(item.hontor) || 0
        const hontorW  = parseFloat(item.hontorWeight) || 50

        const sala     = finalSala(item)
        const { data: dbItem, error: iErr } = await supabase.from('production_items').insert({
          batch_id:           batchId,
          seq:                seq + 1,
          product_id:         item.productId,
          output_kg:          output,
          hontor_count:       hontorN,
          hontor_weight_kg:   hontorW,
          loose_kg:           parseFloat(item.looseKg) || 0,
          zinc_kg:            zinc,
          zinc_material_id:   item.zincMaterialId || null,
          zinc_allocated:     item.zincMode === 'auto',
          zinc_mode:          item.zincMode,
          zinc_auto_kg:       item.zincAutoKg,
          lead_kg:            lead,
          lead_material_id:   item.leadMaterialId || null,
          lead_mode:          item.leadMode === 'auto' ? 'auto' : 'manual',
          lead_auto_kg:       item.leadAutoKg,
          sala_yards:         sala > 0 ? sala : null,
          sala_material_id:   item.salaMaterialId || null,
          sala_mode:          item.salaMode,
          sala_auto_yards:    item.salaAutoYards || null,
          bundle_count:       parseInt(item.bundleCount) || 0,
          scrap_kg:           parseFloat(item.scrapKg) || 0,
          note:               item.note || null,
          standard_id:        item.standardId || null,
          standard_version:   item.standardVersion || null,
          bw_mode:            'manual',
        }).select('id').single()
        if (iErr) throw iErr

        const validInputs = item.inputs.filter(inp => inp.productId && parseFloat(inp.consumedKg) > 0)
        if (validInputs.length > 0) {
          const { error: inpErr } = await supabase.from('production_item_inputs').insert(
            validInputs.map(inp => ({ item_id: dbItem.id, product_id: inp.productId, consumed_kg: parseFloat(inp.consumedKg) })))
          if (inpErr) throw inpErr
        }
      }

      // Save batch-level evidence (non-blocking)
      if (batchEvidence.length > 0) {
        saveEvidence('production', batchId, batchEvidence.map(e => ({
          url: e.url, title: e.title, category: e.category,
        })), profile!.id).catch(console.error)
      }

      setSuccess(true)
      setTimeout(() => navigate('/stock/production'), 1500)
    } catch (e: unknown) {
      setError((e as { message?: string })?.message ?? 'Save failed.')
    } finally {
      setSaving(false)
    }
  }

  // ── Render item ───────────────────────────────────────────────────────────────
  const consumed = (() => {
    const totals: Record<string, number> = {}
    items.forEach(item => item.inputs.forEach(inp => {
      if (inp.productId) totals[inp.productId] = (totals[inp.productId] ?? 0) + (parseFloat(inp.consumedKg) || 0)
    }))
    return totals
  })()

  function renderItem(item: ProductionItem, idx: number) {
    const isExpanded = expandedKey === item._key || items.length === 1
    const output     = calcOutput(item)
    const zinc       = finalZinc(item)
    const lead       = finalLead(item)
    const sala       = finalSala(item)
    const inputTotal = item.inputs.reduce((s, inp) => s + (parseFloat(inp.consumedKg) || 0), 0)
    const netChange  = output - inputTotal
    const changePct  = inputTotal > 0 ? (netChange / inputTotal) * 100 : 0
    const isGain     = netChange >= 0
    const finProd    = finishedGoods.find(p => p.id === item.productId)
    // Jhar Wire size 10 is the ONLY product exempt from mandatory zinc
    const isJharWire10 = finProd?.type === 'jhar_wire' && finProd?.size === '10'
    const isJhar       = isJharWire10  // alias: only size-10 jhar hides zinc
    const std        = item.standard
    const hontorN    = parseInt(item.hontor) || 0
    const hontorW    = parseFloat(item.hontorWeight) || 50

    return (
      <div key={item._key} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Item header */}
        <div className="flex items-center gap-2 px-3 py-3 cursor-pointer active:bg-gray-50"
          onClick={() => setExpandedKey(isExpanded ? null : item._key)}>
          <div className="w-7 h-7 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center text-xs font-black flex-shrink-0">
            {idx + 1}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-800 truncate">
              {finProd ? finProd.name : 'পণ্য বাছাই করুন'}
            </p>
            {output > 0 && (
              <p className="text-xs text-gray-400">
                {hontorN > 0 && `${hontorN} হন্টর × ${hontorW}KG `}
                {fmt(output)} KG উৎপাদন
                {inputTotal > 0 && (
                  <span className={netChange >= 0 ? 'text-green-600 ml-1' : 'text-red-600 ml-1'}>
                    ({isGain ? '+' : ''}{fmt(changePct)}%)
                  </span>
                )}
              </p>
            )}
          </div>
          <div className="flex gap-1">
            <button onClick={e => { e.stopPropagation(); duplicateItem(item) }}
              className="w-7 h-7 bg-gray-100 rounded-full flex items-center justify-center text-gray-500 text-xs">⧉</button>
            {items.length > 1 && (
              <button onClick={e => { e.stopPropagation(); removeItem(item._key) }}
                className="w-7 h-7 bg-red-50 rounded-full flex items-center justify-center text-red-500 text-xs">✕</button>
            )}
            <svg className={`w-4 h-4 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
              fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7"/>
            </svg>
          </div>
        </div>

        {isExpanded && (
          <div className="border-t border-gray-100 px-3 pb-4 space-y-3 pt-3">

            {/* Product */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">তৈরি পণ্য *</label>
              <select value={item.productId}
                onChange={e => handleProductChange(item._key, e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500">
                <option value="">— জিআই তার / ঝার তার —</option>
                {finishedGoods.map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
              {/* Standard badge */}
              {item.productId && (
                std ? (
                  <div className="mt-1 flex items-center gap-2 text-[10px]">
                    <span className="bg-green-100 text-green-800 px-2 py-0.5 rounded-full font-semibold">
                      মান v{std.version} — সাইজ {std.wire_size}
                    </span>
                    <span className="text-gray-400">
                      জিংক: {std.zinc_grams !== null
                        ? `${(std.zinc_grams/1000).toFixed(3)} KG/${std.reference_output_kg}KG`
                        : 'নির্ধারিত নয়'}
                    </span>
                  </div>
                ) : (
                  <p className="mt-1 text-[10px] text-orange-600 font-semibold">
                    ⚠ অনুমোদিত মান নেই — জিংক/সীসা ম্যানুয়ালি দিন
                  </p>
                )
              )}
            </div>

            {/* ── Output Section ── */}
            <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 space-y-2">
              <p className="text-[11px] font-bold text-blue-700">উৎপাদন পরিমাণ</p>

              {/* Hontor */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-gray-500 mb-1 block">হন্টর সংখ্যা</label>
                  <input type="number" inputMode="numeric" placeholder="০"
                    value={item.hontor}
                    onChange={e => handleHontorChange(item._key, e.target.value)}
                    className="w-full border border-blue-200 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none"/>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-500 mb-1 block">প্রতি হন্টর KG</label>
                  <input type="number" inputMode="decimal" placeholder="50"
                    value={item.hontorWeight}
                    onChange={e => handleHontorChange(item._key, item.hontor, e.target.value)}
                    className="w-full border border-blue-200 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none"/>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-gray-500 mb-1 block">বাড়তি KG (Loose)</label>
                  <input type="number" inputMode="decimal" placeholder="0"
                    value={item.looseKg}
                    onChange={e => updateItem(item._key, { looseKg: e.target.value })}
                    className="w-full border border-blue-200 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none"/>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-500 mb-1 block flex items-center gap-1">
                    উৎপাদন KG
                    {item.outputMode === 'manual'
                      ? <span className="text-orange-600 text-[9px] font-bold bg-orange-100 px-1 rounded">ম্যানুয়াল</span>
                      : <span className="text-blue-600 text-[9px] font-bold bg-blue-100 px-1 rounded">স্বয়ংক্রিয়</span>}
                  </label>
                  <input type="number" inputMode="decimal"
                    placeholder={item.outputMode === 'auto' ? String(hontorN * hontorW + (parseFloat(item.looseKg)||0)) : '0'}
                    value={item.outputMode === 'manual' ? item.outputKg : (output > 0 ? String(output) : '')}
                    onChange={e => handleOutputOverride(item._key, e.target.value)}
                    className="w-full border border-blue-200 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none"/>
                </div>
              </div>

              {output > 0 && (
                <div className="bg-white rounded-lg px-3 py-2 text-xs font-semibold text-blue-800 flex justify-between">
                  <span>মোট উৎপাদন</span>
                  <span>{fmt(output)} KG {hontorN > 0 && `(${hontorN} × ${hontorW} + ${parseFloat(item.looseKg)||0})`}</span>
                </div>
              )}
              {item.outputMode === 'manual' && (
                <button onClick={() => updateItem(item._key, { outputMode: 'auto', outputKg: '' })}
                  className="text-[10px] text-blue-600 font-semibold">↺ স্বয়ংক্রিয়তে ফিরুন</button>
              )}
            </div>

            {/* ── Raw material inputs ── */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">কাঁচামাল ইনপুট (BW) *</label>
              <div className="space-y-2">
                {item.inputs.map((inp) => {
                  const avail       = inp.productId ? (stock[inp.productId] ?? 0) : null
                  const totalForThis = inp.productId ? (consumed[inp.productId] ?? 0) : 0
                  const remaining   = avail !== null ? avail - totalForThis : null
                  const insufficient = remaining !== null && remaining < 0
                  return (
                    <div key={inp._key} className="bg-gray-50 rounded-xl p-2 space-y-2">
                      <div className="flex gap-2">
                        <select value={inp.productId}
                          onChange={e => updateInput(item._key, inp._key, { productId: e.target.value })}
                          className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none">
                          <option value="">— BW / পোড়া তার —</option>
                          {rawMaterials.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        {item.inputs.length > 1 && (
                          <button onClick={() => removeInput(item._key, inp._key)}
                            className="w-7 h-7 flex-shrink-0 bg-red-50 rounded-lg flex items-center justify-center text-red-500 text-xs">✕</button>
                        )}
                      </div>
                      {inp.productId && avail !== null && (
                        <p className={`text-[10px] ${insufficient ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>
                          স্টক: {fmt(avail)} KG
                          {totalForThis > 0 && ` → পরে: ${fmt(remaining!)} KG`}
                          {insufficient && ' ⚠ ঋণাত্মক স্টক (অনুমোদিত)'}
                        </p>
                      )}
                      <div className="relative">
                        <input type="number" inputMode="decimal" placeholder="ব্যবহৃত KG"
                          value={inp.consumedKg}
                          onChange={e => updateInput(item._key, inp._key, { consumedKg: e.target.value })}
                          className={`w-full border rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none ${
                            insufficient ? 'border-red-300' : 'border-gray-200 focus:border-blue-500'}`}/>
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">KG</span>
                      </div>
                      {inp._key === item.inputs[item.inputs.length - 1]._key && (
                        <button onClick={() => addInput(item._key)} className="text-xs text-blue-600 font-semibold">
                          + আরও কাঁচামাল যোগ করুন
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* ── Zinc — hidden ONLY for Jhar Wire size 10 (spec §12) ── */}
            {!isJhar && (() => {
              const hasStd = std !== null && std.zinc_grams !== null
              const isAutoMode = item.zincMode === 'auto'
              const manualVal  = parseFloat(item.zincKg) || 0
              const diff       = hasStd ? manualVal - item.zincAutoKg : 0
              const zincStock  = item.zincMaterialId ? (matStock[item.zincMaterialId] ?? null) : null
              const afterStock = zincStock !== null ? zincStock - zinc : null
              return (
                <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3 space-y-2">
                  {/* Header row */}
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold text-indigo-700">জিংক <span className="text-red-500">*</span></p>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      hasStd && isAutoMode
                        ? 'bg-green-100 text-green-700'
                        : 'bg-orange-100 text-orange-700'
                    }`}>
                      {hasStd && isAutoMode ? 'স্বয়ংক্রিয়' : 'ম্যানুয়াল'}
                    </span>
                  </div>

                  {/* AUTO mode: show calculation breakdown */}
                  {hasStd && isAutoMode && output > 0 && (
                    <div className="bg-white rounded-lg px-3 py-2 space-y-1 text-[10px]">
                      <div className="flex justify-between text-gray-500">
                        <span>উৎপাদন (Production)</span>
                        <span>{hontorN} হন্টর × {hontorW} KG{parseFloat(item.looseKg) > 0 ? ` + ${item.looseKg} KG` : ''} = {fmt(output)} KG</span>
                      </div>
                      <div className="flex justify-between text-gray-500">
                        <span>মান (সাইজ {std!.wire_size})</span>
                        <span>{(std!.zinc_grams!/1000).toFixed(3)} KG / {std!.reference_output_kg} KG</span>
                      </div>
                      <div className="flex justify-between font-semibold text-indigo-700 border-t border-indigo-100 pt-1">
                        <span>হিসাব করা জিংক</span>
                        <span>{fmt(item.zincAutoKg)} KG</span>
                      </div>
                    </div>
                  )}

                  {/* AUTO mode, standard found but output is 0 */}
                  {hasStd && isAutoMode && output === 0 && (
                    <p className="text-[10px] text-gray-400">জিংক হিসাবের জন্য উৎপাদন পরিমাণ দিন</p>
                  )}

                  {/* No standard warning */}
                  {!hasStd && (
                    <p className="text-[10px] text-orange-600 font-semibold">
                      ⚠ {!std ? 'অনুমোদিত মান নেই — ম্যানুয়ালি দিন' : 'এই সাইজের জিংক মান নির্ধারিত নয় — ম্যানুয়ালি দিন'}
                    </p>
                  )}

                  {/* Override checkbox — only shown when standard exists */}
                  {hasStd && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.zincMode === 'manual'}
                        onChange={e => updateItem(item._key, {
                          zincMode: e.target.checked ? 'manual' : 'auto',
                          zincKg: '',
                        })}
                        className="rounded accent-orange-600 w-3.5 h-3.5"/>
                      <span className="text-[10px] text-gray-600 font-medium">ম্যানুয়ালি জিংক পরিবর্তন করুন</span>
                    </label>
                  )}

                  {/* Manual input — shown when override is checked OR no standard */}
                  {(!hasStd || item.zincMode === 'manual') && (
                    <div className="space-y-1">
                      <div className="relative">
                        <input type="number" inputMode="decimal"
                          placeholder={item.zincAutoKg > 0 ? `স্বয়ংক্রিয়: ${fmt(item.zincAutoKg)}` : 'KG লিখুন'}
                          value={item.zincKg}
                          onChange={e => updateItem(item._key, { zincKg: e.target.value, zincMode: 'manual' })}
                          className="w-full border border-orange-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none"/>
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">KG</span>
                      </div>
                      {hasStd && item.zincAutoKg > 0 && (
                        <div className="flex justify-between text-[10px]">
                          <span className="text-gray-400">স্বয়ংক্রিয় হিসাব: {fmt(item.zincAutoKg)} KG</span>
                          {item.zincKg !== '' && (
                            <span className={diff > 0 ? 'text-orange-600 font-semibold' : diff < 0 ? 'text-blue-600 font-semibold' : 'text-green-600'}>
                              {diff > 0 ? '+' : ''}{fmt(diff)} KG
                            </span>
                          )}
                        </div>
                      )}
                      {hasStd && (
                        <button onClick={() => updateItem(item._key, { zincMode: 'auto', zincKg: '' })}
                          className="text-[10px] text-indigo-600 font-semibold">↺ স্বয়ংক্রিয়তে ফিরুন</button>
                      )}
                    </div>
                  )}

                  {/* Final zinc line */}
                  <p className="text-[10px] text-gray-500">
                    চূড়ান্ত: <span className={`font-bold ${zinc > 0 ? 'text-indigo-700' : 'text-gray-400'}`}>
                      {zinc > 0 ? fmt(zinc) : (hasStd && isAutoMode && output > 0 ? '…' : '0')} KG
                    </span>
                  </p>

                  {/* Material selector */}
                  <select value={item.zincMaterialId}
                    onChange={e => updateItem(item._key, { zincMaterialId: e.target.value })}
                    className={`w-full border rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none ${
                      !item.zincMaterialId ? 'border-red-300' : 'border-indigo-200'}`}>
                    <option value="">— জিংক উপকরণ বাছাই করুন * —</option>
                    {zincMaterials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>

                  {/* Stock deduction preview */}
                  {item.zincMaterialId && zincStock !== null && zinc > 0 && (
                    <div className="bg-white rounded-lg px-3 py-2 text-[10px] space-y-1">
                      <div className="flex justify-between text-gray-500">
                        <span>বর্তমান স্টক</span>
                        <span>{fmt(zincStock)} KG</span>
                      </div>
                      <div className="flex justify-between text-indigo-600">
                        <span>কাটা যাবে</span>
                        <span>− {fmt(zinc)} KG</span>
                      </div>
                      <div className={`flex justify-between font-semibold border-t border-indigo-100 pt-1 ${
                        (afterStock ?? 0) < 0 ? 'text-red-600' : 'text-green-700'
                      }`}>
                        <span>অবশিষ্ট</span>
                        <span>{fmt(afterStock ?? 0)} KG{(afterStock ?? 0) < 0 ? ' ⚠' : ''}</span>
                      </div>
                    </div>
                  )}
                  {item.zincMaterialId && zincStock !== null && zinc === 0 && (
                    <p className="text-[10px] text-gray-400">জিংক স্টক: {fmt(zincStock)} KG</p>
                  )}
                </div>
              )
            })()}

            {/* ── Lead ── */}
            <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold text-amber-700">সীসা / Sisa</p>
                <div className="flex gap-2">
                  {item.leadMode === 'manual' && item.leadAutoKg > 0 && (
                    <button onClick={() => updateItem(item._key, { leadMode: 'auto', leadKg: '' })}
                      className="text-[10px] text-amber-600 font-semibold">↺ স্বয়ংক্রিয়</button>
                  )}
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                    item.leadMode === 'auto' ? 'bg-amber-100 text-amber-700' : 'bg-orange-100 text-orange-700'}`}>
                    {item.leadMode === 'auto' ? 'স্বয়ংক্রিয়' : 'ম্যানুয়াল'}
                  </span>
                </div>
              </div>

              {std && std.lead_grams !== null && output > 0 && (
                <p className="text-[10px] text-amber-600">
                  মান: {fmt(item.leadAutoKg)} KG · পদ্ধতি: {std.lead_mode === 'cost_only' ? 'শুধু খরচ' : 'ওজন + খরচ'}
                </p>
              )}

              <div className="relative">
                <input type="number" inputMode="decimal"
                  placeholder={item.leadAutoKg > 0 ? `স্বয়ংক্রিয়: ${fmt(item.leadAutoKg)}` : 'KG লিখুন (না থাকলে ০)'}
                  value={item.leadKg}
                  onChange={e => updateItem(item._key, { leadKg: e.target.value, leadMode: 'manual' })}
                  className="w-full border border-amber-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none"/>
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">KG</span>
              </div>
              {lead > 0 && <p className="text-[10px] text-gray-500">চূড়ান্ত: <span className="font-bold text-amber-700">{fmt(lead)} KG</span></p>}

              <select value={item.leadMaterialId}
                onChange={e => updateItem(item._key, { leadMaterialId: e.target.value })}
                className="w-full border border-amber-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none">
                <option value="">— সীসা উপকরণ (ঐচ্ছিক) —</option>
                {leadMaterials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>

            {/* ── Sala-Chot ── */}
            {(() => {
              const hasSalaStd  = item.salaStandard !== null && item.salaStandard.sala_yards_per_hontor !== null
              const isAutoMode  = item.salaMode === 'auto'
              const salaStock   = item.salaMaterialId ? (matStock[item.salaMaterialId] ?? null) : null
              const afterSalaStock = salaStock !== null ? salaStock - sala : null
              const hontorN     = parseInt(item.hontor) || 0
              return (
                <div className="bg-green-50 border border-green-100 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold text-green-700">সালা-চট (Sala-Chot)</p>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      hasSalaStd && isAutoMode
                        ? 'bg-green-100 text-green-700'
                        : 'bg-orange-100 text-orange-700'
                    }`}>
                      {hasSalaStd && isAutoMode ? 'স্বয়ংক্রিয়' : 'ম্যানুয়াল'}
                    </span>
                  </div>

                  {/* Auto breakdown */}
                  {hasSalaStd && isAutoMode && hontorN > 0 && (
                    <div className="bg-white rounded-lg px-3 py-2 space-y-1 text-[10px]">
                      <div className="flex justify-between text-gray-500">
                        <span>হন্টর × মান</span>
                        <span>{hontorN} × {item.salaStandard!.sala_yards_per_hontor} = {fmt(item.salaAutoYards)} গজ</span>
                      </div>
                      {item.salaStandard!.wire_size === 'ALL' && (
                        <p className="text-gray-400">সব সাইজের জন্য মান প্রযোজ্য</p>
                      )}
                    </div>
                  )}

                  {hasSalaStd && isAutoMode && hontorN === 0 && (
                    <p className="text-[10px] text-gray-400">সালা হিসাবের জন্য হন্টর সংখ্যা দিন</p>
                  )}

                  {!hasSalaStd && (
                    <p className="text-[10px] text-orange-600 font-semibold">
                      ⚠ সালা মান নির্ধারিত নয় — ম্যানুয়ালি দিন
                    </p>
                  )}

                  {hasSalaStd && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.salaMode === 'manual'}
                        onChange={e => updateItem(item._key, {
                          salaMode: e.target.checked ? 'manual' : 'auto',
                          salaYards: '',
                        })}
                        className="rounded accent-orange-600 w-3.5 h-3.5"/>
                      <span className="text-[10px] text-gray-600 font-medium">ম্যানুয়ালি সালা পরিবর্তন করুন</span>
                    </label>
                  )}

                  {(!hasSalaStd || item.salaMode === 'manual') && (
                    <div className="space-y-1">
                      <div className="relative">
                        <input type="number" inputMode="decimal"
                          placeholder={item.salaAutoYards > 0 ? `স্বয়ংক্রিয়: ${fmt(item.salaAutoYards)}` : 'গজ লিখুন'}
                          value={item.salaYards}
                          onChange={e => updateItem(item._key, { salaYards: e.target.value, salaMode: 'manual' })}
                          className="w-full border border-orange-200 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none"/>
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">গজ</span>
                      </div>
                      {hasSalaStd && (
                        <button onClick={() => updateItem(item._key, { salaMode: 'auto', salaYards: '' })}
                          className="text-[10px] text-green-600 font-semibold">↺ স্বয়ংক্রিয়তে ফিরুন</button>
                      )}
                    </div>
                  )}

                  {sala > 0 && (
                    <p className="text-[10px] text-gray-500">
                      চূড়ান্ত: <span className="font-bold text-green-700">{fmt(sala)} গজ</span>
                    </p>
                  )}

                  <select value={item.salaMaterialId}
                    onChange={e => updateItem(item._key, { salaMaterialId: e.target.value })}
                    className="w-full border border-green-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none">
                    <option value="">— সালা-চট উপকরণ (ঐচ্ছিক) —</option>
                    {salaMaterials.map(m => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}
                  </select>

                  {item.salaMaterialId && salaStock !== null && sala > 0 && (
                    <div className="bg-white rounded-lg px-3 py-2 text-[10px] space-y-1">
                      <div className="flex justify-between text-gray-500">
                        <span>বর্তমান স্টক</span>
                        <span>{fmt(salaStock)} গজ</span>
                      </div>
                      <div className="flex justify-between text-green-600">
                        <span>কাটা যাবে</span>
                        <span>− {fmt(sala)} গজ</span>
                      </div>
                      <div className={`flex justify-between font-semibold border-t border-green-100 pt-1 ${
                        (afterSalaStock ?? 0) < 0 ? 'text-red-600' : 'text-green-700'
                      }`}>
                        <span>অবশিষ্ট</span>
                        <span>{fmt(afterSalaStock ?? 0)} গজ{(afterSalaStock ?? 0) < 0 ? ' ⚠' : ''}</span>
                      </div>
                    </div>
                  )}
                </div>
              )
            })()}

            {/* ── Weight change ── */}
            {output > 0 && inputTotal > 0 && (
              <div className={`rounded-xl px-3 py-2 text-xs space-y-1 ${
                isGain ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                <div className="flex justify-between"><span className="text-gray-600">মোট ইনপুট (BW)</span><span className="font-semibold">{fmt(inputTotal)} KG</span></div>
                <div className="flex justify-between"><span className="text-gray-600">উৎপাদন</span><span className="font-semibold">{fmt(output)} KG</span></div>
                {zinc > 0 && <div className="flex justify-between"><span className="text-gray-600">জিংক</span><span className="font-semibold text-indigo-700">+{fmt(zinc)} KG</span></div>}
                <div className={`flex justify-between font-bold border-t pt-1 ${isGain ? 'border-green-200 text-green-700' : 'border-red-200 text-red-700'}`}>
                  <span>নিট পরিবর্তন</span>
                  <span>{isGain ? '+' : ''}{fmt(netChange)} KG ({isGain ? '+' : ''}{fmt(changePct)}%)</span>
                </div>
              </div>
            )}

            {/* ── Bundle / scrap ── */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">বান্ডেল</label>
                <input type="number" inputMode="numeric" placeholder="0"
                  value={item.bundleCount}
                  onChange={e => updateItem(item._key, { bundleCount: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white focus:outline-none"/>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">
                  স্ক্র্যাপ KG
                  {std?.scrap_rate_pct === null && <span className="text-orange-500 ml-1">(মান নেই)</span>}
                </label>
                <input type="number" inputMode="decimal" placeholder="0"
                  value={item.scrapKg}
                  onChange={e => updateItem(item._key, { scrapKg: e.target.value })}
                  className="w-full border border-gray-200 rounded-xl px-2 py-2 text-sm bg-white focus:outline-none"/>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-gray-500 mb-1 block">বাড়তি KG</label>
                <p className="text-sm font-semibold text-gray-700 px-2 py-2">{fmt(parseFloat(item.looseKg)||0)}</p>
              </div>
            </div>
            {output > 0 && (
              <p className="text-[10px] text-gray-400">
                হিসাব: {Math.floor(output / (parseFloat(item.hontorWeight)||50))} বান্ডেল + {fmt(output % (parseFloat(item.hontorWeight)||50))} KG বাড়তি
              </p>
            )}

            {/* Note */}
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">মন্তব্য</label>
              <textarea rows={2} placeholder="ঐচ্ছিক মন্তব্য..." value={item.note}
                onChange={e => updateItem(item._key, { note: e.target.value })}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none resize-none"/>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-40">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট সংযোগ নেই</div>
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
          <p className="text-xs text-blue-200">{items.length}টি আইটেম · {totalHontor > 0 ? `${totalHontor} হন্টর · ` : ''}{fmt(totalOutput)} KG</p>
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
                onChange={e => setEntryDate(e.target.value)} readOnly={!isAdmin}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"/>
              {closedUpTo && <p className="text-[10px] text-orange-600 mt-1">বন্ধ: {closedUpTo}</p>}
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">বিভাগ *</label>
              <select value={section} onChange={e => setSection(e.target.value as 'gi'|'bhatti')}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500">
                <option value="gi">জিআই বিভাগ</option>
                <option value="bhatti">ভাট্টি বিভাগ</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">শিফট</label>
              <select value={shift} onChange={e => setShift(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none">
                <option value="">— ঐচ্ছিক —</option>
                <option value="morning">সকাল</option>
                <option value="afternoon">দুপুর</option>
                <option value="night">রাত</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-500 mb-1 block">মন্তব্য</label>
              <input type="text" placeholder="ঐচ্ছিক..." value={remarks}
                onChange={e => setRemarks(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none"/>
            </div>
          </div>
        </div>

        {/* Items */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-gray-700">উৎপাদন আইটেম</p>
            <button onClick={addItem}
              className="bg-blue-700 text-white text-xs font-bold px-3 py-1.5 rounded-full active:bg-blue-800">
              + আইটেম যোগ করুন
            </button>
          </div>
          {items.map((item, idx) => renderItem(item, idx))}
        </div>

        {/* Summary */}
        {(items.length > 1 || totalOutput > 0) && (
          <div className="bg-blue-900 text-white rounded-2xl px-4 py-4 space-y-2">
            <p className="text-xs font-bold text-blue-200 uppercase tracking-wide">সারসংক্ষেপ</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-blue-200">মোট হন্টর</span><span className="font-bold">{totalHontor}</span></div>
              <div className="flex justify-between"><span className="text-blue-200">মোট উৎপাদন</span><span className="font-bold">{fmt(totalOutput)} KG</span></div>
              <div className="flex justify-between"><span className="text-blue-200">BW ইনপুট</span><span className="font-bold">{fmt(totalInput)} KG</span></div>
              <div className="flex justify-between"><span className="text-blue-200">জিংক</span><span className="font-bold">{fmt(totalZinc)} KG</span></div>
              {totalLead > 0 && <div className="flex justify-between"><span className="text-blue-200">সীসা</span><span className="font-bold">{fmt(totalLead)} KG</span></div>}
              {totalSala > 0 && <div className="flex justify-between"><span className="text-blue-200">সালা-চট</span><span className="font-bold">{fmt(totalSala)} গজ</span></div>}
              <div className={`flex justify-between font-bold ${totalNetGain >= 0 ? 'text-green-300' : 'text-red-300'}`}>
                <span>নিট পরিবর্তন</span>
                <span>{totalNetGain >= 0 ? '+' : ''}{fmt(totalNetGain)} KG ({totalNetGain >= 0 ? '+' : ''}{fmt(totalGainPct)}%)</span>
              </div>
              <div className="flex justify-between col-span-2 border-t border-blue-700 pt-1.5">
                <span className="text-blue-200">বান্ডেল (হিসাব)</span>
                <span className="font-bold">{Math.floor(totalOutput/50)} বান্ডেল + {fmt(totalOutput%50)} KG</span>
              </div>
              {totalBundles > 0 && (
                <div className="flex justify-between col-span-2">
                  <span className="text-blue-200">বান্ডেল (প্রকৃত)</span>
                  <span className="font-bold">{totalBundles}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Evidence links */}
        <EvidenceAttachment items={batchEvidence} onChange={setBatchEvidence} />

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      {/* Footer */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 space-y-2">
        <div className="flex gap-2 text-xs text-gray-400 justify-center">
          <span>{items.length}টি আইটেম</span><span>·</span>
          <span>{fmt(totalOutput)} KG উৎপাদন</span><span>·</span>
          <span>{fmt(totalInput)} KG ইনপুট</span>
        </div>
        <button onClick={handleSave} disabled={saving || !online || success}
          className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 active:bg-blue-800">
          {saving ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"/>
            : success ? '✓ সংরক্ষিত' : `সব সংরক্ষণ করুন (${items.length}টি)`}
        </button>
      </div>
    </div>
  )
}
