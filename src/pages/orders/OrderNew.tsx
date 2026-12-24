import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────

interface Customer { id: string; name: string; phone: string | null }

interface Product {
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

// Per-row entry in the quick grid
interface GridRow {
  product: Product
  stock: StockInfo | null
  kg_per_piece: number
  qty_pieces: string
  mode: 'pieces' | 'kg'
  qty_kg: string
}

type WireCategory = 'gi_wire' | 'black_wire'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function fmt1(n: number) { return n.toLocaleString('en-BD', { maximumFractionDigits: 1 }) }

function rowKg(row: GridRow): number {
  if (row.mode === 'pieces') return (parseFloat(row.qty_pieces) || 0) * row.kg_per_piece
  return parseFloat(row.qty_kg) || 0
}

function rowPieces(row: GridRow): number {
  if (row.mode === 'kg') return (parseFloat(row.qty_kg) || 0) / row.kg_per_piece
  return parseFloat(row.qty_pieces) || 0
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrderNew() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()

  // Order header
  const [orderDate, setOrderDate] = useState(todayDhaka())
  const [deliveryDate, setDeliveryDate] = useState('')
  const [partyId, setPartyId] = useState('')
  const [notes, setNotes] = useState('')

  // Wire category toggle — applies to all rows
  const [wireCategory, setWireCategory] = useState<WireCategory>('gi_wire')

  // Data
  const [customers, setCustomers] = useState<Customer[]>([])
  const [giProducts, setGiProducts] = useState<Product[]>([])
  const [bwProducts, setBwProducts] = useState<Product[]>([])
  const [stockMap, setStockMap] = useState<Record<string, StockInfo>>({})
  const [stockLoading, setStockLoading] = useState(false)

  // Grid rows — one per product, qty starts empty
  const [giRows, setGiRows] = useState<GridRow[]>([])
  const [bwRows, setBwRows] = useState<GridRow[]>([])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // ── Load customers + products ──────────────────────────────────────────────

  useEffect(() => {
    supabase.from('parties').select('id,name,phone')
      .eq('type', 'customer').eq('status', 'active').order('name')
      .then(({ data }) => setCustomers((data ?? []) as Customer[]))

    Promise.all([
      supabase.from('products').select('id,code,name,size,type')
        .eq('type', 'gi_wire').eq('status', 'active').order('size'),
      supabase.from('products').select('id,code,name,size,type')
        .eq('type', 'black_wire').eq('status', 'active').order('name'),
    ]).then(([giRes, bwRes]) => {
      setGiProducts((giRes.data ?? []) as Product[])
      setBwProducts((bwRes.data ?? []) as Product[])
    })
  }, [])

  // ── Load stock for all products when category changes ──────────────────────

  const [stockError, setStockError] = useState(false)

  const loadStock = useCallback(async (prods: Product[]) => {
    if (prods.length === 0) return
    setStockLoading(true)
    setStockError(false)
    const ids = prods.map(p => p.id)
    const { data, error } = await supabase
      .from('v_market_stock_live')
      .select('product_id,factory_stock,packed_bundles,loose_kg,reserved_kg,available_kg,available_pieces')
      .in('product_id', ids)
    if (error) {
      setStockError(true)
      setStockLoading(false)
      return
    }
    const map: Record<string, StockInfo> = {}
    for (const s of (data ?? [])) map[(s as StockInfo).product_id] = s as StockInfo
    setStockMap(prev => ({ ...prev, ...map }))
    setStockLoading(false)
  }, [])

  // Build/refresh GI rows whenever products load
  useEffect(() => {
    if (giProducts.length === 0) return
    setGiRows(giProducts.map(p => ({
      product: p, stock: null,
      kg_per_piece: 50, qty_pieces: '', qty_kg: '', mode: 'pieces',
    })))
    loadStock(giProducts)
  }, [giProducts, loadStock])

  // Build/refresh BW rows whenever products load
  useEffect(() => {
    if (bwProducts.length === 0) return
    setBwRows(bwProducts.map(p => ({
      product: p, stock: null,
      kg_per_piece: 50, qty_pieces: '', qty_kg: '', mode: 'pieces',
    })))
    loadStock(bwProducts)
  }, [bwProducts, loadStock])

  // Merge fresh stock into rows
  useEffect(() => {
    setGiRows(prev => prev.map(r => ({ ...r, stock: stockMap[r.product.id] ?? r.stock })))
    setBwRows(prev => prev.map(r => ({ ...r, stock: stockMap[r.product.id] ?? r.stock })))
  }, [stockMap])

  // ── Row helpers ───────────────────────────────────────────────────────────

  const activeRows = wireCategory === 'gi_wire' ? giRows : bwRows
  const setActiveRows = wireCategory === 'gi_wire' ? setGiRows : setBwRows

  function updateRow(id: string, patch: Partial<GridRow>) {
    setActiveRows(prev => prev.map(r => r.product.id === id ? { ...r, ...patch } : r))
  }

  function switchMode(id: string, mode: 'pieces' | 'kg') {
    setActiveRows(prev => prev.map(r => {
      if (r.product.id !== id) return r
      if (mode === 'kg') {
        const kg = rowKg(r)
        return { ...r, mode: 'kg', qty_kg: kg > 0 ? String(kg) : '' }
      }
      const pieces = rowPieces(r)
      return { ...r, mode: 'pieces', qty_pieces: pieces > 0 ? String(pieces) : '' }
    }))
  }

  // All rows across both categories that have qty > 0
  const allFilledRows = [
    ...giRows.filter(r => rowKg(r) > 0).map(r => ({ ...r, category: 'gi_wire' as WireCategory })),
    ...bwRows.filter(r => rowKg(r) > 0).map(r => ({ ...r, category: 'black_wire' as WireCategory })),
  ]

  const totalKg = allFilledRows.reduce((s, r) => s + rowKg(r), 0)
  const totalPieces = allFilledRows.reduce((s, r) => s + rowPieces(r), 0)
  const hasShortage = allFilledRows.some(r => r.stock && rowKg(r) > r.stock.available_kg)

  // ── Save ──────────────────────────────────────────────────────────────────

  async function handleSave() {
    if (!online) { setError('অফলাইন — ইন্টারনেট সংযোগ করুন'); return }
    if (!orderDate) { setError('অর্ডারের তারিখ দিন'); return }
    if (allFilledRows.length === 0) { setError('অন্তত একটি পণ্যের পরিমাণ দিন'); return }

    setSaving(true); setError('')

    try {
      const { data: noData, error: noErr } = await supabase.rpc('fn_next_order_no', { p_date: orderDate })
      if (noErr) throw noErr

      const status = hasShortage ? 'stock_shortage' : 'confirmed'

      const { data: order, error: ordErr } = await supabase.from('market_orders').insert({
        order_no: noData, order_date: orderDate,
        party_id: partyId || null,
        delivery_date: deliveryDate || null,
        notes: notes || null, status,
        created_by: profile!.id,
      }).select('id').single()

      if (ordErr) throw ordErr

      const itemRows = allFilledRows.map((r, idx) => ({
        order_id: order.id,
        product_id: r.product.id,
        qty_pieces: rowPieces(r),
        kg_per_piece: r.kg_per_piece,
        qty_kg: rowKg(r),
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

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-700 to-indigo-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/orders')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">নতুন অর্ডার</h1>
            <p className="text-xs text-indigo-200">মার্কেট অর্ডার কাটিং</p>
          </div>
          {allFilledRows.length > 0 && (
            <div className="text-right">
              <p className="text-xs text-indigo-200">{allFilledRows.length}টি আইটেম</p>
              <p className="text-sm font-bold">{fmt1(totalKg)} KG</p>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 py-4 space-y-4 pb-32">

        {!online && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium text-center">
            ⚠️ অফলাইন — অর্ডার দেওয়া যাবে না
          </div>
        )}

        {/* Order Header */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
          <h2 className="font-bold text-gray-800 text-sm">অর্ডার তথ্য</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">অর্ডার তারিখ *</label>
              <input type="date" value={orderDate} onChange={e => setOrderDate(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">ডেলিভারি তারিখ</label>
              <input type="date" value={deliveryDate} onChange={e => setDeliveryDate(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">শপ / কাস্টমার</label>
            <select value={partyId} onChange={e => setPartyId(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400">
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
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-indigo-400 resize-none" />
          </div>
        </div>

        {/* Wire category toggle */}
        <div className="flex gap-2">
          <button onClick={() => setWireCategory('gi_wire')}
            className={`flex-1 py-3 rounded-2xl text-sm font-bold border-2 transition-all ${
              wireCategory === 'gi_wire'
                ? 'bg-indigo-600 border-indigo-600 text-white shadow-md shadow-indigo-200'
                : 'bg-white border-gray-200 text-gray-500'
            }`}>
            🔩 জিআই ওয়্যার
            {giRows.filter(r => rowKg(r) > 0).length > 0 && (
              <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${wireCategory === 'gi_wire' ? 'bg-white/20' : 'bg-indigo-100 text-indigo-700'}`}>
                {giRows.filter(r => rowKg(r) > 0).length}
              </span>
            )}
          </button>
          <button onClick={() => setWireCategory('black_wire')}
            className={`flex-1 py-3 rounded-2xl text-sm font-bold border-2 transition-all ${
              wireCategory === 'black_wire'
                ? 'bg-gray-800 border-gray-800 text-white shadow-md'
                : 'bg-white border-gray-200 text-gray-500'
            }`}>
            ⚫ এমএস ওয়্যার
            {bwRows.filter(r => rowKg(r) > 0).length > 0 && (
              <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${wireCategory === 'black_wire' ? 'bg-white/20' : 'bg-gray-100 text-gray-700'}`}>
                {bwRows.filter(r => rowKg(r) > 0).length}
              </span>
            )}
          </button>
        </div>

        {/* Quick entry grid */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">

          {/* Column headers */}
          <div className="grid grid-cols-12 gap-0 bg-gray-50 border-b border-gray-100 px-3 py-2">
            <div className="col-span-3 text-xs font-bold text-gray-500">সাইজ</div>
            <div className="col-span-4 text-xs font-bold text-gray-500 text-center">স্টক (পিস / KG)</div>
            <div className="col-span-5 text-xs font-bold text-gray-500 text-right">পরিমাণ</div>
          </div>

          {stockLoading && (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-gray-400">
              <div className="w-4 h-4 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
              স্টক তথ্য লোড হচ্ছে…
            </div>
          )}
          {!stockLoading && stockError && (
            <div className="mx-3 my-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
              <p className="text-xs text-amber-700 font-semibold">স্টক তথ্য পাওয়া যায়নি</p>
              <button onClick={() => loadStock(wireCategory === 'gi_wire' ? giProducts : bwProducts)}
                className="text-xs text-amber-700 font-bold underline">আবার চেষ্টা করুন</button>
            </div>
          )}

          {activeRows.map((row, idx) => {
            const kg = rowKg(row)
            const pieces = rowPieces(row)
            const stock = row.stock
            const avail = stock?.available_kg ?? 0
            const availPieces = stock ? Math.floor(stock.available_pieces) : 0
            const shortage = kg > 0 && avail < kg
            const hasQty = kg > 0

            return (
              <div key={row.product.id}
                className={`border-b border-gray-50 last:border-0 transition-colors ${
                  hasQty
                    ? shortage ? 'bg-red-50' : 'bg-emerald-50'
                    : idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'
                }`}>

                {/* Main row */}
                <div className="grid grid-cols-12 gap-0 px-3 py-2.5 items-center">

                  {/* Size label */}
                  <div className="col-span-3">
                    <span className={`text-sm font-bold ${hasQty ? shortage ? 'text-red-700' : 'text-emerald-700' : 'text-gray-800'}`}>
                      {wireCategory === 'gi_wire' ? `GI-${row.product.size}` : row.product.name}
                    </span>
                    {wireCategory === 'gi_wire' && (
                      <div className="text-xs text-gray-400">{row.product.size} SWG</div>
                    )}
                  </div>

                  {/* Stock */}
                  <div className="col-span-4 text-center">
                    {stock ? (
                      <>
                        <div className={`text-sm font-bold ${avail <= 0 ? 'text-red-500' : availPieces < 5 ? 'text-orange-500' : 'text-gray-700'}`}>
                          {availPieces} পিস
                        </div>
                        <div className="text-xs text-gray-400">{fmt1(avail)} KG</div>
                      </>
                    ) : stockError ? (
                      <div className="text-xs text-amber-500 font-semibold">তথ্য নেই</div>
                    ) : stockLoading ? (
                      <div className="text-xs text-gray-300">লোড…</div>
                    ) : (
                      <div className="text-xs text-gray-300">—</div>
                    )}
                  </div>

                  {/* Qty input */}
                  <div className="col-span-5 flex flex-col items-end gap-1">
                    <div className="flex gap-1 items-center">
                      <input
                        type="number" min={0} step={1}
                        value={row.mode === 'pieces' ? row.qty_pieces : row.qty_kg}
                        onChange={e => {
                          if (row.mode === 'pieces') updateRow(row.product.id, { qty_pieces: e.target.value })
                          else updateRow(row.product.id, { qty_kg: e.target.value })
                        }}
                        placeholder="0"
                        className={`w-20 text-right border rounded-lg px-2 py-1.5 text-sm font-semibold focus:outline-none ${
                          shortage
                            ? 'border-red-300 bg-red-50 focus:border-red-500 text-red-700'
                            : hasQty
                              ? 'border-emerald-300 bg-white focus:border-emerald-500 text-emerald-700'
                              : 'border-gray-200 bg-white focus:border-indigo-400 text-gray-800'
                        }`}
                      />
                      <span className="text-xs text-gray-500 w-7">
                        {row.mode === 'pieces' ? 'পিস' : 'KG'}
                      </span>
                    </div>

                    {/* Mode toggle — tiny */}
                    <div className="flex gap-1">
                      <button onClick={() => switchMode(row.product.id, 'pieces')}
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${row.mode === 'pieces' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-400'}`}>
                        পিস
                      </button>
                      <button onClick={() => switchMode(row.product.id, 'kg')}
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${row.mode === 'kg' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-400'}`}>
                        KG
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expanded detail when qty entered */}
                {hasQty && (
                  <div className={`px-3 pb-2.5 flex items-center justify-between text-xs font-semibold ${shortage ? 'text-red-600' : 'text-emerald-700'}`}>
                    <span>
                      {row.mode === 'pieces'
                        ? `= ${fmt1(kg)} KG`
                        : `= ${fmt1(pieces)} পিস`}
                    </span>
                    {!stock ? (
                      <span className="bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
                        স্টক তথ্য নেই
                      </span>
                    ) : shortage ? (
                      <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
                        ⚠️ স্টক ঘাটতি: {fmt1(kg - avail)} KG
                      </span>
                    ) : (
                      <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                        ✓ বর্তমান স্টক: {fmt1(avail)} KG
                      </span>
                    )}
                  </div>
                )}

                {/* KG per piece — only shown when qty > 0 */}
                {hasQty && (
                  <div className="px-3 pb-2.5 flex items-center gap-2">
                    <span className="text-xs text-gray-400">প্রতি পিস:</span>
                    <input type="number" min={1} value={row.kg_per_piece}
                      onChange={e => updateRow(row.product.id, { kg_per_piece: parseFloat(e.target.value) || 50 })}
                      className="w-16 border border-gray-200 rounded-lg px-2 py-1 text-xs text-center bg-white focus:outline-none focus:border-indigo-400" />
                    <span className="text-xs text-gray-400">KG</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Order summary — only when items filled */}
        {allFilledRows.length > 0 && (
          <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-4 space-y-2">
            <h3 className="text-xs font-bold text-indigo-700 uppercase tracking-wide">অর্ডার সারসংক্ষেপ</h3>
            {allFilledRows.map((r, i) => {
              const shortage = r.stock && rowKg(r) > r.stock.available_kg
              return (
                <div key={i} className="flex justify-between text-sm">
                  <span className={shortage ? 'text-red-600 font-semibold' : 'text-gray-700'}>
                    {r.category === 'gi_wire'
                      ? `GI-${r.product.size} SWG`
                      : r.product.name}
                    {shortage && ' ⚠️'}
                  </span>
                  <span className="font-semibold text-gray-800">
                    {fmt1(rowPieces(r))} পিস ({fmt1(rowKg(r))} KG)
                  </span>
                </div>
              )
            })}
            <div className="border-t border-indigo-200 pt-2 flex justify-between text-sm font-black text-indigo-800">
              <span>মোট</span>
              <span>{fmt1(totalPieces)} পিস ({fmt1(totalKg)} KG)</span>
            </div>
            {hasShortage && (
              <div className="bg-red-100 border border-red-200 rounded-xl p-2 text-xs text-red-700 font-semibold text-center">
                ⚠️ কিছু পণ্যে স্টক ঘাটতি — STOCK SHORTAGE হিসেবে সেভ হবে
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-medium text-center">
            {error}
          </div>
        )}

        <button onClick={handleSave} disabled={saving || !online || allFilledRows.length === 0}
          className="w-full bg-indigo-600 text-white font-bold py-4 rounded-2xl text-base active:bg-indigo-700 disabled:opacity-50 shadow-lg shadow-indigo-200">
          {saving ? 'সেভ হচ্ছে...' : `✓ অর্ডার সেভ করুন${allFilledRows.length > 0 ? ` (${allFilledRows.length} আইটেম)` : ''}`}
        </button>
      </div>
    </MobileLayout>
  )
}
