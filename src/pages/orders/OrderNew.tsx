import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────

interface Customer { id: string; name: string; phone: string | null }

interface GIProduct {
  id: string
  code: string
  name: string
  size: string
  type: string
}

interface StockInfo {
  product_id: string
  factory_stock: number
  packed_bundles: number
  loose_kg: number
  reserved_kg: number
  available_kg: number
  available_pieces: number
}

type WireCategory = 'gi_wire' | 'black_wire'

interface OrderItem {
  key: number
  wire_category: WireCategory
  product_id: string
  product_name: string
  product_size: string
  kg_per_piece: number
  qty_pieces: string   // user input
  qty_kg: string       // user input (alternative)
  mode: 'pieces' | 'kg'
  stock: StockInfo | null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function fmt1(n: number) { return n.toLocaleString('en-BD', { maximumFractionDigits: 1 }) }

function resolvedKg(item: OrderItem): number {
  if (item.mode === 'pieces') {
    const p = parseFloat(item.qty_pieces) || 0
    return p * item.kg_per_piece
  }
  return parseFloat(item.qty_kg) || 0
}

function resolvedPieces(item: OrderItem): number {
  if (item.mode === 'kg') {
    const kg = parseFloat(item.qty_kg) || 0
    return kg / item.kg_per_piece
  }
  return parseFloat(item.qty_pieces) || 0
}

let _keyCounter = 0
function nextKey() { return ++_keyCounter }

// ─── Stock Panel for one item ─────────────────────────────────────────────────

function StockPanel({ item }: { item: OrderItem }) {
  const stock = item.stock
  if (!stock) return null

  const orderedKg = resolvedKg(item)
  const remainingAfter = stock.available_kg - orderedKg
  const shortage = remainingAfter < 0
  const orderedPieces = resolvedPieces(item)

  return (
    <div className={`mt-2 rounded-xl border-2 p-3 text-sm ${shortage ? 'border-red-400 bg-red-50' : 'border-emerald-300 bg-emerald-50'}`}>
      <div className="font-semibold text-gray-700 mb-2 text-xs uppercase tracking-wide">স্টক চেক — {item.product_name}</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <div className="text-gray-500">ফিজিক্যাল স্টক</div>
        <div className="font-semibold text-right">{fmt1(stock.factory_stock)} KG</div>

        <div className="text-gray-500">প্যাকড বান্ডেল</div>
        <div className="font-semibold text-right">{Math.floor(stock.packed_bundles)} পিস ({fmt1(Math.floor(stock.packed_bundles) * item.kg_per_piece)} KG)</div>

        <div className="text-gray-500">লুজ স্টক</div>
        <div className="font-semibold text-right">{fmt1(stock.loose_kg)} KG</div>

        <div className="text-gray-500">রিজার্ভড</div>
        <div className="font-semibold text-right text-orange-600">{fmt1(stock.reserved_kg)} KG</div>

        <div className="text-gray-600 font-medium">পাওয়া যাবে</div>
        <div className={`font-bold text-right ${stock.available_kg < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
          {fmt1(stock.available_kg)} KG ({Math.floor(stock.available_pieces)} পিস)
        </div>

        {orderedKg > 0 && <>
          <div className="text-blue-700 font-medium border-t border-blue-200 pt-1">এই অর্ডার</div>
          <div className="font-semibold text-right border-t border-blue-200 pt-1 text-blue-700">
            {fmt1(orderedKg)} KG ({fmt1(orderedPieces)} পিস)
          </div>

          <div className={`font-bold ${shortage ? 'text-red-600' : 'text-emerald-700'}`}>
            {shortage ? '⚠️ ঘাটতি' : '✓ বাকি স্টক'}
          </div>
          <div className={`font-bold text-right ${shortage ? 'text-red-600' : 'text-emerald-700'}`}>
            {shortage
              ? `${fmt1(Math.abs(remainingAfter))} KG (${fmt1(Math.abs(remainingAfter) / item.kg_per_piece)} পিস) ঘাটতি`
              : `${fmt1(remainingAfter)} KG`}
          </div>
        </>}
      </div>

      {shortage && orderedKg > 0 && (
        <div className="mt-2 bg-red-100 border border-red-300 rounded-lg px-3 py-1.5 text-xs text-red-700 font-semibold text-center">
          স্টক ঘাটতি — অর্ডার সেভ হবে কিন্তু STOCK SHORTAGE হিসেবে মার্ক থাকবে
        </div>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrderNew() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()

  const [orderDate, setOrderDate] = useState(todayDhaka())
  const [deliveryDate, setDeliveryDate] = useState('')
  const [partyId, setPartyId] = useState('')
  const [notes, setNotes] = useState('')

  const [customers, setCustomers] = useState<Customer[]>([])
  const [products, setProducts] = useState<GIProduct[]>([])
  const [items, setItems] = useState<OrderItem[]>([])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Load customers + products
  useEffect(() => {
    supabase.from('parties').select('id,name,phone').eq('type', 'customer').eq('status', 'active').order('name')
      .then(({ data }) => setCustomers((data ?? []) as Customer[]))

    supabase.from('products').select('id,code,name,size,type').in('type', ['gi_wire', 'jhar_wire', 'black_wire']).eq('status', 'active').order('type').order('name')
      .then(({ data }) => setProducts((data ?? []) as GIProduct[]))
  }, [])

  // Fetch stock for a single item by product_id
  const fetchStock = useCallback(async (productId: string): Promise<StockInfo | null> => {
    const { data } = await supabase
      .from('v_market_stock_live')
      .select('product_id,factory_stock,packed_bundles,loose_kg,reserved_kg,available_kg,available_pieces')
      .eq('product_id', productId)
      .single()
    return (data as StockInfo | null) ?? null
  }, [])

  function addItem() {
    setItems(prev => [...prev, {
      key: nextKey(),
      wire_category: 'gi_wire',
      product_id: '',
      product_name: '',
      product_size: '',
      kg_per_piece: 50,
      qty_pieces: '',
      qty_kg: '',
      mode: 'pieces',
      stock: null,
    }])
  }

  function handleWireCategoryChange(key: number, cat: WireCategory) {
    setItems(prev => prev.map(i => i.key === key
      ? { ...i, wire_category: cat, product_id: '', product_name: '', product_size: '', stock: null }
      : i
    ))
  }

  function removeItem(key: number) {
    setItems(prev => prev.filter(i => i.key !== key))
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

  // Recalculate qty_kg / qty_pieces display when mode switches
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

  const hasShortage = items.some(i => {
    if (!i.stock || !i.product_id) return false
    return i.stock.available_kg - resolvedKg(i) < 0
  })

  async function handleSave() {
    if (!online) { setError('অফলাইন — ইন্টারনেট সংযোগ করুন'); return }
    if (!orderDate) { setError('অর্ডারের তারিখ দিন'); return }
    if (items.length === 0) { setError('অন্তত একটি পণ্য যোগ করুন'); return }

    const validItems = items.filter(i => i.product_id && resolvedKg(i) > 0)
    if (validItems.length === 0) { setError('পণ্য এবং পরিমাণ দিন'); return }

    setSaving(true)
    setError('')

    try {
      // Generate order_no
      const { data: noData, error: noErr } = await supabase
        .rpc('fn_next_order_no', { p_date: orderDate })
      if (noErr) throw noErr

      const status = hasShortage ? 'stock_shortage' : 'confirmed'

      const { data: order, error: ordErr } = await supabase
        .from('market_orders')
        .insert({
          order_no: noData,
          order_date: orderDate,
          party_id: partyId || null,
          delivery_date: deliveryDate || null,
          notes: notes || null,
          status,
          created_by: profile!.id,
        })
        .select('id')
        .single()

      if (ordErr) throw ordErr

      const itemRows = validItems.map((i, idx) => ({
        order_id: order.id,
        product_id: i.product_id,
        qty_pieces: resolvedPieces(i),
        kg_per_piece: i.kg_per_piece,
        qty_kg: resolvedKg(i),
        sort_order: idx,
      }))

      const { error: itemErr } = await supabase.from('market_order_items').insert(itemRows)
      if (itemErr) throw itemErr

      navigate(`/orders/${order.id}`, { replace: true })
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সেভ করা যায়নি')
      setSaving(false)
    }
  }

  const usedProductIds = new Set(items.map(i => i.product_id).filter(Boolean))

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-700 to-indigo-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/orders')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-lg font-bold">নতুন অর্ডার</h1>
            <p className="text-xs text-indigo-200">মার্কেট অর্ডার কাটিং</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-4 space-y-5 pb-32">

        {!online && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium text-center">
            ⚠️ অফলাইন — অর্ডার দেওয়া যাবে না
          </div>
        )}

        {/* Order Header Fields */}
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
              placeholder="অর্ডার নোট / বিশেষ নির্দেশনা..."
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white resize-none" />
          </div>
        </div>

        {/* Order Items */}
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

          {items.length === 0 && (
            <div className="bg-gray-50 border border-dashed border-gray-200 rounded-2xl p-6 text-center text-gray-400 text-sm">
              উপরের বোতামে চাপ দিয়ে পণ্য যোগ করুন
            </div>
          )}

          {items.map((item, idx) => {
            const orderedKg = resolvedKg(item)
            const orderedPieces = resolvedPieces(item)
            const shortageKg = item.stock ? item.stock.available_kg - orderedKg : 0
            const isShort = item.stock && orderedKg > 0 && shortageKg < 0

            return (
              <div key={item.key} className={`bg-white rounded-2xl border-2 shadow-sm p-4 space-y-3 ${isShort ? 'border-red-300' : 'border-gray-100'}`}>
                {/* Item header */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-500">পণ্য #{idx + 1}</span>
                  <button onClick={() => removeItem(item.key)}
                    className="w-7 h-7 bg-red-50 text-red-500 rounded-full flex items-center justify-center active:bg-red-100 text-lg leading-none">×</button>
                </div>

                {/* Wire category toggle */}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1.5">তারের ধরন *</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleWireCategoryChange(item.key, 'gi_wire')}
                      className={`flex-1 py-2 rounded-xl text-xs font-bold border-2 transition-colors ${
                        item.wire_category === 'gi_wire'
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-gray-200 text-gray-500'
                      }`}>
                      🔩 জিআই ওয়্যার
                    </button>
                    <button
                      type="button"
                      onClick={() => handleWireCategoryChange(item.key, 'black_wire')}
                      className={`flex-1 py-2 rounded-xl text-xs font-bold border-2 transition-colors ${
                        item.wire_category === 'black_wire'
                          ? 'bg-gray-700 border-gray-700 text-white'
                          : 'bg-white border-gray-200 text-gray-500'
                      }`}>
                      ⚫ ব্ল্যাক ওয়্যার
                    </button>
                  </div>
                </div>

                {/* Product select — filtered by wire category */}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    {item.wire_category === 'gi_wire' ? 'সাইজ (SWG) *' : 'পণ্য (SWG) *'}
                  </label>
                  <select value={item.product_id} onChange={e => handleProductChange(item.key, e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white">
                    <option value="">— {item.wire_category === 'gi_wire' ? 'সাইজ বেছে নিন' : 'পণ্য বেছে নিন'} —</option>
                    {products
                      .filter(p => p.type === item.wire_category)
                      .map(p => (
                        <option key={p.id} value={p.id}
                          disabled={usedProductIds.has(p.id) && p.id !== item.product_id}>
                          {item.wire_category === 'gi_wire'
                            ? `GI-${p.size} SWG`
                            : `${p.name}${p.size ? ` (${p.size} SWG)` : ''}`}
                          {usedProductIds.has(p.id) && p.id !== item.product_id ? ' ✓' : ''}
                        </option>
                      ))}
                  </select>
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
                    <button
                      onClick={() => switchMode(item.key, 'pieces')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${item.mode === 'pieces' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      পিসে দিন
                    </button>
                    <button
                      onClick={() => switchMode(item.key, 'kg')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${item.mode === 'kg' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      KG তে দিন
                    </button>
                  </div>

                  {item.mode === 'pieces' ? (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">পরিমাণ (পিস) *</label>
                      <input type="number" value={item.qty_pieces} min={0} step={1}
                        onChange={e => handleQtyChange(item.key, 'qty_pieces', e.target.value)}
                        placeholder="যেমন: 5"
                        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white" />
                      {orderedKg > 0 && (
                        <p className="text-xs text-indigo-600 mt-1 font-semibold">= {fmt1(orderedKg)} KG</p>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">পরিমাণ (KG) *</label>
                      <input type="number" value={item.qty_kg} min={0} step={0.5}
                        onChange={e => handleQtyChange(item.key, 'qty_kg', e.target.value)}
                        placeholder="যেমন: 250"
                        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 focus:bg-white" />
                      {orderedKg > 0 && (
                        <p className="text-xs text-indigo-600 mt-1 font-semibold">= {fmt1(orderedPieces)} পিস</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Live stock panel */}
                <StockPanel item={item} />
              </div>
            )
          })}
        </div>

        {/* Summary */}
        {items.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-4">
            <h3 className="text-xs font-bold text-indigo-700 mb-2 uppercase tracking-wide">অর্ডার সারসংক্ষেপ</h3>
            {items.filter(i => i.product_id && resolvedKg(i) > 0).map(i => (
              <div key={i.key} className="flex justify-between text-sm py-0.5">
                <span className="text-gray-700">
                  {i.wire_category === 'gi_wire' && i.product_size
                    ? `GI-${i.product_size} SWG`
                    : i.product_name || '—'}
                </span>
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
                ⚠️ কিছু পণ্যে স্টক ঘাটতি আছে — STOCK SHORTAGE হিসেবে সেভ হবে
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium text-center">
            {error}
          </div>
        )}

        {/* Save button */}
        <button onClick={handleSave} disabled={saving || !online}
          className="w-full bg-indigo-600 text-white font-bold py-4 rounded-2xl text-base active:bg-indigo-700 disabled:opacity-50 shadow-lg shadow-indigo-200">
          {saving ? 'সেভ হচ্ছে...' : '✓ অর্ডার সেভ করুন'}
        </button>
      </div>
    </MobileLayout>
  )
}
