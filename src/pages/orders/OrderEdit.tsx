import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────

interface Customer { id: string; name: string; phone: string | null }

interface GIProduct { id: string; code: string; name: string; size: string; type: string }

interface StockInfo {
  product_id: string
  factory_stock: number
  packed_bundles: number
  loose_kg: number
  reserved_kg: number    // includes THIS order's own reservation
  available_kg: number   // available_kg as reported by view (excludes this order already)
  available_pieces: number
}

interface EditItem {
  key: number
  // if db_id is set → existing DB row; null → newly added
  db_id: string | null
  product_id: string
  product_name: string
  product_size: string
  kg_per_piece: number
  qty_pieces: string
  qty_kg: string
  mode: 'pieces' | 'kg'
  // how much has already been delivered against this item (can't go below this)
  delivered_kg: number
  stock: StockInfo | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function fmt1(n: number) { return n.toLocaleString('en-BD', { maximumFractionDigits: 1 }) }

function resolvedKg(item: EditItem): number {
  if (item.mode === 'pieces') return (parseFloat(item.qty_pieces) || 0) * item.kg_per_piece
  return parseFloat(item.qty_kg) || 0
}

function resolvedPieces(item: EditItem): number {
  if (item.mode === 'kg') return (parseFloat(item.qty_kg) || 0) / item.kg_per_piece
  return parseFloat(item.qty_pieces) || 0
}

let _key = 100
function nextKey() { return ++_key }

// ─── Stock Panel ──────────────────────────────────────────────────────────────

function StockPanel({ item, originalKg }: { item: EditItem; originalKg: number }) {
  const stock = item.stock
  if (!stock) return null

  const newKg = resolvedKg(item)
  // The view's available_kg already excluded the original reservation for this order,
  // so we just compare newKg vs available_kg
  const delta = newKg - originalKg          // how much MORE we're asking for vs before
  const availableForIncrease = stock.available_kg  // what's free for new reservations
  const shortage = delta > 0 && delta > availableForIncrease
  const shortageKg = shortage ? delta - availableForIncrease : 0

  return (
    <div className={`mt-2 rounded-xl border-2 p-3 text-xs ${shortage ? 'border-red-400 bg-red-50' : 'border-emerald-300 bg-emerald-50'}`}>
      <div className="font-semibold text-gray-700 mb-2 uppercase tracking-wide">স্টক — {item.product_name}</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
        <div className="text-gray-500">ফিজিক্যাল স্টক</div>
        <div className="font-semibold text-right">{fmt1(stock.factory_stock)} KG</div>

        <div className="text-gray-500">অন্য অর্ডারে রিজার্ভড</div>
        <div className="font-semibold text-right text-orange-600">{fmt1(Math.max(0, stock.reserved_kg - originalKg))} KG</div>

        <div className="text-gray-600 font-medium">এই পরিবর্তনের জন্য ফ্রি</div>
        <div className={`font-bold text-right ${availableForIncrease < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
          {fmt1(Math.max(0, availableForIncrease))} KG
        </div>

        {newKg > 0 && <>
          <div className="text-blue-700 font-medium border-t border-blue-200 pt-1">নতুন পরিমাণ</div>
          <div className="font-semibold text-right border-t border-blue-200 pt-1 text-blue-700">
            {fmt1(newKg)} KG ({fmt1(resolvedPieces(item))} পিস)
          </div>
          {item.delivered_kg > 0 && (
            <>
              <div className="text-gray-500">ইতিমধ্যে ডেলিভারি</div>
              <div className="font-semibold text-right text-emerald-600">{fmt1(item.delivered_kg)} KG (কমানো যাবে না)</div>
            </>
          )}
        </>}
      </div>

      {shortage && (
        <div className="mt-2 bg-red-100 border border-red-300 rounded-lg px-3 py-1.5 font-semibold text-center text-red-700">
          ⚠️ {fmt1(shortageKg)} KG বেশি — STOCK SHORTAGE হবে
        </div>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrderEdit() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()

  // Header fields
  const [orderDate,    setOrderDate]    = useState('')
  const [deliveryDate, setDeliveryDate] = useState('')
  const [partyId,      setPartyId]      = useState('')
  const [notes,        setNotes]        = useState('')
  const [orderNo,      setOrderNo]      = useState('')
  const [currentStatus, setCurrentStatus] = useState('')

  // Items
  const [items, setItems] = useState<EditItem[]>([])
  // snapshot of original qty_kg per db_id (to compute stock delta correctly)
  const [originalKgMap, setOriginalKgMap] = useState<Record<string, number>>({})

  // Lookups
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products,  setProducts]  = useState<GIProduct[]>([])

  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')

  // ── Load order + lookups ────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return

    async function load() {
      setLoading(true)

      const [
        { data: ord },
        { data: its },
        { data: delivSums },
        { data: custs },
        { data: prods },
      ] = await Promise.all([
        supabase.from('market_orders').select('*').eq('id', id).single(),
        supabase.from('market_order_items').select('id,product_id,qty_pieces,qty_kg,kg_per_piece,sort_order').eq('order_id', id).order('sort_order'),
        // sum delivered per item
        supabase.from('market_delivery_items')
          .select('order_item_id, delivered_kg')
          .in('order_item_id', []),   // placeholder; we fill below
        supabase.from('parties').select('id,name,phone').eq('type','customer').eq('status','active').order('name'),
        supabase.from('products').select('id,code,name,size,type').in('type',['gi_wire','jhar_wire','black_wire']).eq('status','active').order('type').order('name'),
      ])

      if (!ord) { navigate('/orders'); return }

      setOrderNo((ord as { order_no: string }).order_no)
      setCurrentStatus((ord as { status: string }).status)
      setOrderDate((ord as { order_date: string }).order_date)
      setDeliveryDate((ord as { delivery_date: string | null }).delivery_date ?? '')
      setPartyId((ord as { party_id: string | null }).party_id ?? '')
      setNotes((ord as { notes: string | null }).notes ?? '')

      setCustomers((custs ?? []) as Customer[])
      setProducts((prods ?? []) as GIProduct[])

      const itemRows = (its ?? []) as Array<{
        id: string; product_id: string; qty_pieces: number;
        qty_kg: number; kg_per_piece: number; sort_order: number
      }>

      // Fetch delivery sums for these items
      const itemIds = itemRows.map(i => i.id)
      let delivMap: Record<string, number> = {}
      if (itemIds.length > 0) {
        const { data: dItems } = await supabase
          .from('market_delivery_items')
          .select('order_item_id, delivered_kg')
          .in('order_item_id', itemIds)
        for (const d of (dItems ?? []) as Array<{ order_item_id: string; delivered_kg: number }>) {
          delivMap[d.order_item_id] = (delivMap[d.order_item_id] ?? 0) + d.delivered_kg
        }
      }

      // Fetch stock for all products at once
      const productIds = [...new Set(itemRows.map(i => i.product_id))]
      let stockMap: Record<string, StockInfo> = {}
      if (productIds.length > 0) {
        const { data: stocks } = await supabase
          .from('v_market_stock_live')
          .select('product_id,factory_stock,packed_bundles,loose_kg,reserved_kg,available_kg,available_pieces')
          .in('product_id', productIds)
        for (const s of (stocks ?? []) as StockInfo[]) {
          stockMap[s.product_id] = s
        }
      }

      const origMap: Record<string, number> = {}
      const editItems: EditItem[] = itemRows.map(row => {
        origMap[row.id] = row.qty_kg
        const prod = (prods ?? []).find((p: { id: string }) => p.id === row.product_id) as GIProduct | undefined
        return {
          key: nextKey(),
          db_id: row.id,
          product_id: row.product_id,
          product_name: prod?.name ?? '',
          product_size: prod?.size ?? '',
          kg_per_piece: row.kg_per_piece,
          qty_pieces: String(row.qty_pieces),
          qty_kg: String(row.qty_kg),
          mode: 'pieces' as const,
          delivered_kg: delivMap[row.id] ?? 0,
          stock: stockMap[row.product_id] ?? null,
        }
      })

      setOriginalKgMap(origMap)
      setItems(editItems)
      setLoading(false)
    }

    load()
  }, [id, navigate])

  // ── Stock fetch helper ──────────────────────────────────────────────────────
  const fetchStock = useCallback(async (productId: string): Promise<StockInfo | null> => {
    const { data } = await supabase
      .from('v_market_stock_live')
      .select('product_id,factory_stock,packed_bundles,loose_kg,reserved_kg,available_kg,available_pieces')
      .eq('product_id', productId)
      .single()
    return (data as StockInfo | null) ?? null
  }, [])

  // ── Item handlers ───────────────────────────────────────────────────────────

  function addItem() {
    setItems(prev => [...prev, {
      key: nextKey(),
      db_id: null,
      product_id: '',
      product_name: '',
      product_size: '',
      kg_per_piece: 50,
      qty_pieces: '',
      qty_kg: '',
      mode: 'pieces',
      delivered_kg: 0,
      stock: null,
    }])
  }

  function removeItem(key: number) {
    const item = items.find(i => i.key === key)
    if (!item) return
    if (item.delivered_kg > 0) {
      setError('এই পণ্যে ডেলিভারি হয়েছে — মুছে ফেলা যাবে না')
      return
    }
    setItems(prev => prev.filter(i => i.key !== key))
    setError('')
  }

  async function handleProductChange(key: number, productId: string) {
    const prod = products.find(p => p.id === productId)
    const stock = productId ? await fetchStock(productId) : null
    setItems(prev => prev.map(i => i.key === key
      ? { ...i, product_id: productId, product_name: prod?.name ?? '', product_size: prod?.size ?? '', stock }
      : i
    ))
  }

  function handleQtyChange(key: number, field: 'qty_pieces' | 'qty_kg', value: string) {
    setItems(prev => prev.map(i => {
      if (i.key !== key) return i
      const mode: 'pieces' | 'kg' = field === 'qty_pieces' ? 'pieces' : 'kg'
      return { ...i, [field]: value, mode }
    }))
  }

  function handleKgPerPiece(key: number, value: string) {
    setItems(prev => prev.map(i => i.key === key ? { ...i, kg_per_piece: parseFloat(value) || 50 } : i))
  }

  function switchMode(key: number, mode: 'pieces' | 'kg') {
    setItems(prev => prev.map(i => {
      if (i.key !== key) return i
      if (mode === 'kg') {
        const kg = resolvedKg(i)
        return { ...i, mode: 'kg', qty_kg: kg > 0 ? String(kg) : '' }
      } else {
        const pieces = resolvedPieces(i)
        return { ...i, mode: 'pieces', qty_pieces: pieces > 0 ? String(pieces) : '' }
      }
    }))
  }

  // ── Save ────────────────────────────────────────────────────────────────────

  async function handleSave() {
    if (!online) { setError('অফলাইন — ইন্টারনেট সংযোগ করুন'); return }
    if (!orderDate) { setError('তারিখ দিন'); return }

    const validItems = items.filter(i => i.product_id && resolvedKg(i) > 0)
    if (validItems.length === 0) { setError('অন্তত একটি পণ্য থাকতে হবে'); return }

    // Validate: qty can't be less than delivered
    for (const item of validItems) {
      if (resolvedKg(item) < item.delivered_kg) {
        setError(`${item.product_name}: পরিমাণ ${fmt1(item.delivered_kg)} KG-এর কম করা যাবে না (ইতিমধ্যে ডেলিভারি হয়েছে)`)
        return
      }
    }

    setSaving(true)
    setError('')

    try {
      // 1. Update order header
      const hasShortage = validItems.some(i => {
        if (!i.stock) return false
        const delta = resolvedKg(i) - (originalKgMap[i.db_id ?? ''] ?? 0)
        return delta > 0 && delta > i.stock.available_kg
      })

      // Determine new status
      let newStatus = currentStatus
      if (currentStatus === 'cancelled') {
        newStatus = 'cancelled'
      } else if (hasShortage) {
        newStatus = 'stock_shortage'
      } else if (currentStatus === 'stock_shortage') {
        // Was shortage, now fixed
        newStatus = 'confirmed'
      }

      const { error: ordErr } = await supabase
        .from('market_orders')
        .update({
          order_date:    orderDate,
          delivery_date: deliveryDate || null,
          party_id:      partyId || null,
          notes:         notes || null,
          status:        newStatus,
          updated_by:    profile!.id,
          updated_at:    new Date().toISOString(),
        })
        .eq('id', id)
      if (ordErr) throw ordErr

      // 2. Figure out which existing items to delete, update, or keep
      const existingIds = new Set(items.filter(i => i.db_id).map(i => i.db_id as string))
      // Items we know exist in DB (from original load)
      const originalDbIds = new Set(Object.keys(originalKgMap))
      // Items removed from the edit form
      const toDelete = [...originalDbIds].filter(dbId => !existingIds.has(dbId))

      if (toDelete.length > 0) {
        const { error: delErr } = await supabase
          .from('market_order_items')
          .delete()
          .in('id', toDelete)
        if (delErr) throw delErr
      }

      // 3. Upsert each item
      for (let idx = 0; idx < validItems.length; idx++) {
        const item = validItems[idx]
        const payload = {
          order_id:    id,
          product_id:  item.product_id,
          qty_pieces:  resolvedPieces(item),
          kg_per_piece: item.kg_per_piece,
          qty_kg:      resolvedKg(item),
          sort_order:  idx,
        }

        if (item.db_id) {
          const { error: upErr } = await supabase
            .from('market_order_items')
            .update(payload)
            .eq('id', item.db_id)
          if (upErr) throw upErr
        } else {
          const { error: insErr } = await supabase
            .from('market_order_items')
            .insert(payload)
          if (insErr) throw insErr
        }
      }

      navigate(`/orders/${id}`, { replace: true })
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সেভ করা যায়নি')
      setSaving(false)
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <MobileLayout>
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      </MobileLayout>
    )
  }

  const usedProductIds = new Set(items.map(i => i.product_id).filter(Boolean))
  const hasShortage = items.some(i => {
    if (!i.stock || !i.product_id) return false
    const delta = resolvedKg(i) - (originalKgMap[i.db_id ?? ''] ?? 0)
    return delta > 0 && delta > i.stock.available_kg
  })

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-700 to-indigo-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(`/orders/${id}`)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-lg font-bold">অর্ডার সম্পাদনা</h1>
            <p className="text-xs text-indigo-200">{orderNo}</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-4 space-y-5 pb-32">

        {!online && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium text-center">
            ⚠️ অফলাইন — সেভ করা যাবে না
          </div>
        )}

        {/* Header fields */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
          <h2 className="font-bold text-gray-800 text-sm">অর্ডার তথ্য</h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">অর্ডার তারিখ *</label>
              <input type="date" value={orderDate} onChange={e => setOrderDate(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">ডেলিভারি তারিখ</label>
              <input type="date" value={deliveryDate} onChange={e => setDeliveryDate(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">শপ / কাস্টমার</label>
            <select value={partyId} onChange={e => setPartyId(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white">
              <option value="">— কাস্টমার বেছে নিন —</option>
              {customers.map(c => (
                <option key={c.id} value={c.id}>{c.name}{c.phone ? ` (${c.phone})` : ''}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">নোট</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              placeholder="অর্ডার নোট..."
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white resize-none" />
          </div>
        </div>

        {/* Items */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-gray-800 text-sm">পণ্যের তালিকা</h2>
            <button onClick={addItem}
              className="flex items-center gap-1.5 bg-indigo-600 text-white text-xs font-semibold px-3 py-1.5 rounded-full active:bg-indigo-700">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              পণ্য যোগ
            </button>
          </div>

          {items.map((item, idx) => {
            const hasDelivery = item.delivered_kg > 0
            const origKg = originalKgMap[item.db_id ?? ''] ?? 0
            const orderedKg = resolvedKg(item)
            const orderedPieces = resolvedPieces(item)
            const belowDelivered = orderedKg < item.delivered_kg && orderedKg > 0

            return (
              <div key={item.key}
                className={`bg-white rounded-2xl border-2 shadow-sm p-4 space-y-3 ${belowDelivered ? 'border-red-300' : 'border-gray-100'}`}>

                {/* Item header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-500">পণ্য #{idx + 1}</span>
                    {hasDelivery && (
                      <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                        {fmt1(item.delivered_kg)} KG ডেলিভারি হয়েছে
                      </span>
                    )}
                  </div>
                  <button onClick={() => removeItem(item.key)}
                    disabled={hasDelivery}
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-lg leading-none transition-colors ${
                      hasDelivery
                        ? 'bg-gray-100 text-gray-300 cursor-not-allowed'
                        : 'bg-red-50 text-red-500 active:bg-red-100'
                    }`}
                    title={hasDelivery ? 'ডেলিভারি হয়েছে — মুছে ফেলা যাবে না' : 'সরিয়ে দিন'}>
                    ×
                  </button>
                </div>

                {/* Product select — locked if has delivery */}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">পণ্য (SWG) *</label>
                  {hasDelivery ? (
                    <div className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-100 text-gray-600 font-semibold">
                      {item.product_name}
                      <span className="ml-2 text-[10px] text-gray-400">(ডেলিভারির পর পরিবর্তন করা যায় না)</span>
                    </div>
                  ) : (
                    <select value={item.product_id} onChange={e => handleProductChange(item.key, e.target.value)}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white">
                      <option value="">— পণ্য বেছে নিন —</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}
                          disabled={usedProductIds.has(p.id) && p.id !== item.product_id}>
                          {p.name} {p.size ? `(${p.size} SWG)` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* KG per piece */}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">প্রতি পিস KG</label>
                  <input type="number" value={item.kg_per_piece} min={1}
                    onChange={e => handleKgPerPiece(item.key, e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white" />
                </div>

                {/* Mode toggle + qty */}
                <div>
                  <div className="flex gap-2 mb-2">
                    <button onClick={() => switchMode(item.key, 'pieces')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${item.mode === 'pieces' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      পিসে দিন
                    </button>
                    <button onClick={() => switchMode(item.key, 'kg')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${item.mode === 'kg' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      KG তে দিন
                    </button>
                  </div>

                  {item.mode === 'pieces' ? (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">
                        পরিমাণ (পিস) *
                        {hasDelivery && <span className="text-orange-500 ml-1">সর্বনিম্ন {fmt1(item.delivered_kg / item.kg_per_piece)} পিস</span>}
                      </label>
                      <input type="number" value={item.qty_pieces} min={item.delivered_kg / item.kg_per_piece} step={1}
                        onChange={e => handleQtyChange(item.key, 'qty_pieces', e.target.value)}
                        className={`w-full border rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:bg-white ${belowDelivered ? 'border-red-300 focus:border-red-400' : 'border-gray-200 focus:border-indigo-400'}`} />
                      {orderedKg > 0 && (
                        <p className="text-xs text-indigo-600 mt-1 font-semibold">= {fmt1(orderedKg)} KG</p>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">
                        পরিমাণ (KG) *
                        {hasDelivery && <span className="text-orange-500 ml-1">সর্বনিম্ন {fmt1(item.delivered_kg)} KG</span>}
                      </label>
                      <input type="number" value={item.qty_kg} min={item.delivered_kg} step={0.5}
                        onChange={e => handleQtyChange(item.key, 'qty_kg', e.target.value)}
                        className={`w-full border rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:bg-white ${belowDelivered ? 'border-red-300 focus:border-red-400' : 'border-gray-200 focus:border-indigo-400'}`} />
                      {orderedKg > 0 && (
                        <p className="text-xs text-indigo-600 mt-1 font-semibold">= {fmt1(orderedPieces)} পিস</p>
                      )}
                    </div>
                  )}

                  {belowDelivered && (
                    <p className="text-xs text-red-600 font-semibold mt-1">
                      ⚠️ {fmt1(item.delivered_kg)} KG ইতিমধ্যে ডেলিভারি হয়েছে — এর কম করা যাবে না
                    </p>
                  )}

                  {/* Show if qty changed */}
                  {item.db_id && origKg > 0 && orderedKg !== origKg && (
                    <p className="text-xs text-blue-600 mt-1">
                      আগে ছিল: {fmt1(origKg)} KG → এখন: {fmt1(orderedKg)} KG
                      {orderedKg > origKg
                        ? ` (+${fmt1(orderedKg - origKg)} KG)`
                        : ` (−${fmt1(origKg - orderedKg)} KG)`}
                    </p>
                  )}
                </div>

                {/* Live stock panel */}
                <StockPanel item={item} originalKg={origKg} />
              </div>
            )
          })}
        </div>

        {/* Summary */}
        {items.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-4">
            <h3 className="text-xs font-bold text-indigo-700 mb-2 uppercase tracking-wide">সারসংক্ষেপ</h3>
            {items.filter(i => i.product_id && resolvedKg(i) > 0).map(i => (
              <div key={i.key} className="flex justify-between text-sm py-0.5">
                <span className="text-gray-700">{i.product_name || '—'}</span>
                <span className="font-semibold text-gray-800">
                  {fmt1(resolvedPieces(i))} পিস ({fmt1(resolvedKg(i))} KG)
                </span>
              </div>
            ))}
            <div className="border-t border-indigo-200 mt-2 pt-2 flex justify-between text-sm font-bold text-indigo-800">
              <span>মোট</span>
              <span>
                {fmt1(items.reduce((s, i) => s + resolvedPieces(i), 0))} পিস
                ({fmt1(items.reduce((s, i) => s + resolvedKg(i), 0))} KG)
              </span>
            </div>
            {hasShortage && (
              <div className="mt-2 bg-red-100 border border-red-200 rounded-lg p-2 text-xs text-red-700 font-semibold text-center">
                ⚠️ বাড়তি পরিমাণের জন্য স্টক ঘাটতি আছে
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium text-center">
            {error}
          </div>
        )}

        <button onClick={handleSave} disabled={saving || !online}
          className="w-full bg-indigo-600 text-white font-bold py-4 rounded-2xl text-base active:bg-indigo-700 disabled:opacity-50 shadow-lg shadow-indigo-200">
          {saving ? 'সেভ হচ্ছে...' : '✓ পরিবর্তন সেভ করুন'}
        </button>
      </div>
    </MobileLayout>
  )
}
