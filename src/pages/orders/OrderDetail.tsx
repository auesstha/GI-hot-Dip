import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────

interface OrderItem {
  id: string
  product_id: string
  product_code: string
  product_name: string
  product_size: string
  qty_pieces: number
  qty_kg: number
  kg_per_piece: number
  delivered_kg: number
  delivered_pieces: number
  remaining_kg: number
  remaining_pieces: number
  sort_order: number
}

interface Delivery {
  id: string
  delivery_date: string
  notes: string | null
  items: DeliveryItem[]
  created_at: string
}

interface DeliveryItem {
  id: string
  order_item_id: string
  delivered_kg: number
}

interface Order {
  id: string
  order_no: string
  order_date: string
  delivery_date: string | null
  notes: string | null
  status: string
  party_id: string | null
  party_name: string | null
  party_phone: string | null
  total_ordered_kg: number
  total_ordered_pieces: number
  total_delivered_kg: number
  total_delivered_pieces: number
  total_remaining_kg: number
  created_at: string
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  draft:               'ড্রাফট',
  pending_confirmation:'অনুমোদনের অপেক্ষা',
  confirmed:           'নিশ্চিত',
  stock_shortage:      'স্টক ঘাটতি',
  pending_delivery:    'ডেলিভারি বাকি',
  partially_delivered: 'আংশিক ডেলিভারি',
  fully_delivered:     'সম্পূর্ণ ডেলিভারি',
  cancelled:           'বাতিল',
}

const STATUS_COLOR: Record<string, string> = {
  draft:               'bg-gray-100 text-gray-600',
  pending_confirmation:'bg-yellow-100 text-yellow-700',
  confirmed:           'bg-blue-100 text-blue-700',
  stock_shortage:      'bg-red-100 text-red-700',
  pending_delivery:    'bg-orange-100 text-orange-700',
  partially_delivered: 'bg-purple-100 text-purple-700',
  fully_delivered:     'bg-emerald-100 text-emerald-700',
  cancelled:           'bg-gray-100 text-gray-500 line-through',
}

function fmt1(n: number | undefined | null) {
  if (!n) return '0'
  return n.toLocaleString('en-BD', { maximumFractionDigits: 1 })
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('bn-BD', { day: '2-digit', month: 'short', year: 'numeric' })
}

// ─── Delivery Form ────────────────────────────────────────────────────────────

function DeliveryForm({
  items,
  onSave,
  onCancel,
}: {
  items: OrderItem[]
  onSave: (date: string, notes: string, quantities: Record<string, string>) => Promise<void>
  onCancel: () => void
}) {
  const [delivDate, setDelivDate] = useState(
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
  )
  const [notes, setNotes] = useState('')
  const [qtys, setQtys] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const pendingItems = items.filter(i => i.remaining_kg > 0)

  async function handleSubmit() {
    const hasQty = Object.values(qtys).some(v => parseFloat(v) > 0)
    if (!hasQty) { setErr('অন্তত একটি পণ্যের পরিমাণ দিন'); return }
    setSaving(true)
    setErr('')
    try {
      await onSave(delivDate, notes, qtys)
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'সেভ হয়নি')
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl border-2 border-orange-200 shadow-sm p-4 space-y-3">
      <h3 className="font-bold text-orange-700 text-sm">নতুন ডেলিভারি রেকর্ড</h3>

      <div>
        <label className="block text-xs font-semibold text-gray-500 mb-1">ডেলিভারি তারিখ *</label>
        <input type="date" value={delivDate} onChange={e => setDelivDate(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-orange-400" />
      </div>

      {pendingItems.map(item => (
        <div key={item.id}>
          <label className="block text-xs font-semibold text-gray-500 mb-1">
            {item.product_name} — বাকি {fmt1(item.remaining_kg)} KG ({fmt1(item.remaining_pieces)} পিস)
          </label>
          <div className="flex gap-2 items-center">
            <input type="number" min={0} max={item.remaining_kg} step={0.5}
              value={qtys[item.id] ?? ''}
              onChange={e => setQtys(prev => ({ ...prev, [item.id]: e.target.value }))}
              placeholder={`সর্বোচ্চ ${fmt1(item.remaining_kg)} KG`}
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-orange-400" />
            <span className="text-xs text-gray-400 w-6">KG</span>
          </div>
          {qtys[item.id] && parseFloat(qtys[item.id]) > 0 && (
            <p className="text-xs text-orange-600 mt-0.5 font-semibold ml-1">
              = {fmt1(parseFloat(qtys[item.id]) / item.kg_per_piece)} পিস
            </p>
          )}
        </div>
      ))}

      <div>
        <label className="block text-xs font-semibold text-gray-500 mb-1">নোট</label>
        <input type="text" value={notes} onChange={e => setNotes(e.target.value)}
          placeholder="ডেলিভারি নোট..."
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-gray-50 focus:outline-none focus:border-orange-400" />
      </div>

      {err && <p className="text-xs text-red-600 font-medium">{err}</p>}

      <div className="flex gap-2">
        <button onClick={onCancel}
          className="flex-1 bg-gray-100 text-gray-600 font-semibold py-2.5 rounded-xl text-sm active:bg-gray-200">
          বাতিল
        </button>
        <button onClick={handleSubmit} disabled={saving}
          className="flex-1 bg-orange-500 text-white font-bold py-2.5 rounded-xl text-sm active:bg-orange-600 disabled:opacity-50">
          {saving ? 'সেভ...' : '✓ ডেলিভারি সেভ'}
        </button>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()

  const [order, setOrder] = useState<Order | null>(null)
  const [items, setItems] = useState<OrderItem[]>([])
  const [deliveries, setDeliveries] = useState<Delivery[]>([])
  const [loading, setLoading] = useState(true)
  const [showDeliveryForm, setShowDeliveryForm] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [copied, setCopied] = useState(false)

  const fetchOrder = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: ord }, { data: its }, { data: delivs }] = await Promise.all([
      supabase.from('v_market_orders').select('*').eq('id', id).single(),
      supabase.from('v_market_order_items_detail').select('*').eq('order_id', id).order('sort_order'),
      supabase.from('market_deliveries').select('id,delivery_date,notes,created_at').eq('order_id', id).order('delivery_date'),
    ])

    setOrder(ord as Order | null)
    setItems((its ?? []) as OrderItem[])

    // Fetch delivery items for each delivery
    if (delivs && delivs.length > 0) {
      const delivIds = delivs.map((d: { id: string }) => d.id)
      const { data: dItems } = await supabase
        .from('market_delivery_items')
        .select('id,delivery_id,order_item_id,delivered_kg')
        .in('delivery_id', delivIds)

      const grouped: Record<string, DeliveryItem[]> = {}
      ;(dItems ?? []).forEach((di: DeliveryItem & { delivery_id: string }) => {
        if (!grouped[di.delivery_id]) grouped[di.delivery_id] = []
        grouped[di.delivery_id].push(di)
      })

      setDeliveries((delivs as Array<{ id: string; delivery_date: string; notes: string | null; created_at: string }>)
        .map(d => ({ ...d, items: grouped[d.id] ?? [] })))
    } else {
      setDeliveries([])
    }

    setLoading(false)
  }, [id])

  useEffect(() => { fetchOrder() }, [fetchOrder])

  async function handleDeliverySave(
    delivDate: string,
    notes: string,
    quantities: Record<string, string>
  ) {
    const { data: deliv, error: dErr } = await supabase
      .from('market_deliveries')
      .insert({ order_id: id, delivery_date: delivDate, notes: notes || null, created_by: profile!.id })
      .select('id').single()
    if (dErr) throw dErr

    const delivItems = Object.entries(quantities)
      .filter(([, v]) => parseFloat(v) > 0)
      .map(([order_item_id, delivered_kg]) => ({
        delivery_id: deliv.id,
        order_item_id,
        delivered_kg: parseFloat(delivered_kg),
      }))

    if (delivItems.length > 0) {
      const { error: diErr } = await supabase.from('market_delivery_items').insert(delivItems)
      if (diErr) throw diErr
    }

    // Recompute status
    await updateOrderStatus()
    setShowDeliveryForm(false)
    fetchOrder()
  }

  async function updateOrderStatus() {
    // Fetch fresh item data to decide status
    const { data: its } = await supabase
      .from('v_market_order_items_detail')
      .select('qty_kg,delivered_kg,remaining_kg')
      .eq('order_id', id)

    if (!its || its.length === 0) return

    const totalDelivered = (its as Array<{ delivered_kg: number }>).reduce((s, i) => s + i.delivered_kg, 0)
    const totalRemaining = (its as Array<{ remaining_kg: number }>).reduce((s, i) => s + i.remaining_kg, 0)

    // Fetch current status so we don't clobber 'stock_shortage' or other flags
    const { data: currentOrder } = await supabase
      .from('market_orders').select('status').eq('id', id).single()
    const currentStatus = (currentOrder as { status: string } | null)?.status ?? 'confirmed'

    let status = currentStatus
    if (totalRemaining <= 0) status = 'fully_delivered'
    else if (totalDelivered > 0) status = 'partially_delivered'
    else status = 'pending_delivery'

    await supabase.from('market_orders').update({ status, updated_by: profile!.id, updated_at: new Date().toISOString() }).eq('id', id)
  }

  async function handleCancel() {
    if (!window.confirm('অর্ডারটি বাতিল করবেন?')) return
    setCancelling(true)
    await supabase.from('market_orders').update({ status: 'cancelled', updated_by: profile!.id }).eq('id', id)
    setCancelling(false)
    fetchOrder()
  }

  function buildWhatsAppText(): string {
    if (!order) return ''
    const lines: string[] = []
    if (order.party_name) lines.push(`শপ: ${order.party_name}`)
    lines.push(`তারিখ: ${order.order_date}`)
    lines.push(`অর্ডার নং: ${order.order_no}`)
    lines.push('')
    items.forEach(i => {
      lines.push(`${i.product_size} SWG — ${fmt1(i.qty_pieces)} পিস (${fmt1(i.qty_kg)} KG)`)
    })
    lines.push('')
    lines.push(`মোট: ${fmt1(order.total_ordered_pieces)} পিস (${fmt1(order.total_ordered_kg)} KG)`)
    if (order.delivery_date) lines.push(`ডেলিভারি: ${order.delivery_date}`)
    if (order.notes) lines.push(`নোট: ${order.notes}`)
    return lines.join('\n')
  }

  function handleCopy() {
    navigator.clipboard.writeText(buildWhatsAppText()).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  if (loading) {
    return (
      <MobileLayout>
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      </MobileLayout>
    )
  }

  if (!order) {
    return (
      <MobileLayout>
        <div className="flex flex-col items-center justify-center h-64 gap-3 text-gray-400">
          <span className="text-4xl">📋</span>
          <p className="text-sm">অর্ডার পাওয়া যায়নি</p>
          <button onClick={() => navigate('/orders')} className="text-indigo-600 text-sm font-semibold">ফিরে যান</button>
        </div>
      </MobileLayout>
    )
  }

  const isCancellable = !['cancelled', 'fully_delivered'].includes(order.status)
  const canDeliver = !['cancelled', 'fully_delivered'].includes(order.status) && items.some(i => i.remaining_kg > 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-700 to-indigo-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-2">
          <button onClick={() => navigate('/orders')}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold">{order.order_no}</h1>
            <p className="text-xs text-indigo-200 truncate">{order.party_name ?? 'কাস্টমার নেই'} · {order.order_date}</p>
          </div>
          {!['cancelled', 'fully_delivered'].includes(order.status) && (
            <button onClick={() => navigate(`/orders/${order.id}/edit`)}
              className="flex items-center gap-1 bg-white/20 px-3 py-1.5 rounded-full text-xs font-semibold active:bg-white/30">
              ✏️ সম্পাদনা
            </button>
          )}
          <button onClick={handleCopy}
            className="flex items-center gap-1.5 bg-white/20 px-3 py-1.5 rounded-full text-xs font-semibold active:bg-white/30">
            {copied ? '✓ কপি' : '📋 কপি'}
          </button>
        </div>
        <span className={`inline-block px-3 py-0.5 rounded-full text-xs font-bold ${STATUS_COLOR[order.status] ?? 'bg-gray-100 text-gray-600'}`}>
          {STATUS_LABEL[order.status] ?? order.status}
        </span>
      </div>

      <div className="px-4 py-4 space-y-4 pb-24">

        {/* Quick collection button */}
        {!['cancelled'].includes(order.status) && order.total_delivered_kg > 0 && (
          <button
            onClick={() => {
              const url = new URLSearchParams({
                type: 'customer_collection',
                ...(order.party_id ? { party_id: order.party_id } : {}),
                ref: order.order_no,
                desc: `কালেকশন: ${order.order_no}${order.party_name ? ` — ${order.party_name}` : ''}`,
              })
              navigate(`/entry/cashbook?${url.toString()}`)
            }}
            className="w-full bg-emerald-500 text-white font-bold py-3.5 rounded-2xl text-sm active:bg-emerald-600 shadow-sm flex items-center justify-center gap-2">
            💰 কালেকশন এন্ট্রি করুন
          </button>
        )}

        {/* Order summary */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-3">অর্ডার তথ্য</h2>
          <div className="space-y-1.5 text-sm">
            {order.party_name && (
              <div className="flex justify-between">
                <span className="text-gray-500">শপ/কাস্টমার</span>
                <span className="font-semibold">{order.party_name}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-gray-500">অর্ডার তারিখ</span>
              <span className="font-semibold">{formatDate(order.order_date)}</span>
            </div>
            {order.delivery_date && (
              <div className="flex justify-between">
                <span className="text-gray-500">ডেলিভারি তারিখ</span>
                <span className="font-semibold">{formatDate(order.delivery_date)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-gray-100 pt-1.5">
              <span className="text-gray-500">মোট অর্ডার</span>
              <span className="font-bold text-indigo-700">{fmt1(order.total_ordered_pieces)} পিস ({fmt1(order.total_ordered_kg)} KG)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">ডেলিভারি হয়েছে</span>
              <span className="font-bold text-emerald-700">{fmt1(order.total_delivered_pieces)} পিস ({fmt1(order.total_delivered_kg)} KG)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">বাকি</span>
              <span className="font-bold text-orange-600">{fmt1(items.reduce((s, i) => s + i.remaining_pieces, 0))} পিস ({fmt1(order.total_remaining_kg)} KG)</span>
            </div>
          </div>
          {order.notes && (
            <div className="mt-3 bg-gray-50 rounded-xl px-3 py-2 text-sm text-gray-600 italic">
              {order.notes}
            </div>
          )}
        </div>

        {/* Progress bar */}
        {order.total_ordered_kg > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>ডেলিভারি অগ্রগতি</span>
              <span className="font-bold text-emerald-700">
                {Math.round((order.total_delivered_kg / order.total_ordered_kg) * 100)}%
              </span>
            </div>
            <div className="h-2.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, (order.total_delivered_kg / order.total_ordered_kg) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Items */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
            <h2 className="text-xs font-bold text-gray-700 uppercase tracking-wide">পণ্যের তালিকা</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {items.map(item => {
              const pct = item.qty_kg > 0 ? (item.delivered_kg / item.qty_kg) * 100 : 0
              return (
                <div key={item.id} className="px-4 py-3">
                  <div className="flex justify-between items-start mb-1">
                    <div>
                      <span className="font-semibold text-sm text-gray-800">{item.product_name}</span>
                      <span className="ml-1.5 text-xs text-gray-400">{item.product_size} SWG</span>
                    </div>
                    <span className="text-xs font-bold text-indigo-700">
                      {fmt1(item.qty_pieces)} পিস
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 flex gap-3">
                    <span>অর্ডার: {fmt1(item.qty_kg)} KG</span>
                    <span className="text-emerald-600">ডেলিভারি: {fmt1(item.delivered_kg)} KG</span>
                    <span className="text-orange-600">বাকি: {fmt1(item.remaining_kg)} KG</span>
                  </div>
                  <div className="mt-1.5 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Delivery form */}
        {canDeliver && !showDeliveryForm && online && (
          <button onClick={() => setShowDeliveryForm(true)}
            className="w-full bg-orange-500 text-white font-bold py-3.5 rounded-2xl text-sm active:bg-orange-600 shadow-sm">
            + ডেলিভারি রেকর্ড করুন
          </button>
        )}

        {showDeliveryForm && (
          <DeliveryForm
            items={items}
            onSave={handleDeliverySave}
            onCancel={() => setShowDeliveryForm(false)}
          />
        )}

        {/* Delivery history */}
        {deliveries.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
              <h2 className="text-xs font-bold text-gray-700 uppercase tracking-wide">ডেলিভারি ইতিহাস</h2>
            </div>
            <div className="divide-y divide-gray-50">
              {deliveries.map((d, idx) => {
                const totalKg = d.items.reduce((s, di) => s + di.delivered_kg, 0)
                const totalPieces = d.items.reduce((s, di) => {
                  const item = items.find(i => i.id === di.order_item_id)
                  if (!item || item.kg_per_piece <= 0) return s
                  return s + di.delivered_kg / item.kg_per_piece
                }, 0)
                return (
                  <div key={d.id} className="px-4 py-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-xs font-bold text-gray-500">ডেলিভারি #{idx + 1}</span>
                        <div className="text-sm font-semibold text-gray-800">{formatDate(d.delivery_date)}</div>
                        {d.notes && <div className="text-xs text-gray-400 mt-0.5">{d.notes}</div>}
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-emerald-700">{fmt1(totalPieces)} পিস</div>
                        <div className="text-xs text-gray-500">{fmt1(totalKg)} KG</div>
                      </div>
                    </div>
                    {d.items.map(di => {
                      const item = items.find(i => i.id === di.order_item_id)
                      return item ? (
                        <div key={di.id} className="mt-1 flex justify-between text-xs text-gray-500">
                          <span>{item.product_name}</span>
                          <span>{fmt1(di.delivered_kg)} KG ({fmt1(di.delivered_kg / item.kg_per_piece)} পিস)</span>
                        </div>
                      ) : null
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Billing section */}
        {!['cancelled'].includes(order.status) && order.total_delivered_kg > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
            <h3 className="text-xs font-bold text-blue-700 mb-2 uppercase tracking-wide">বিলিং</h3>
            <p className="text-xs text-blue-600 mb-3">
              ডেলিভারি করা পণ্যের জন্য বিক্রয় এন্ট্রি তৈরি করুন। প্রতিটি আইটেমের জন্য আলাদা এন্ট্রি দিন।
            </p>
            <div className="space-y-2">
              {items.filter(i => i.delivered_kg > 0).map(item => {
                const url = new URLSearchParams({
                  type: 'sale',
                  ...(order.party_id ? { party_id: order.party_id } : {}),
                  product_id: item.product_id,
                  qty: String(item.delivered_kg),
                  ref: order.order_no,
                  desc: `অর্ডার: ${order.order_no}${order.party_name ? ` — ${order.party_name}` : ''}`,
                })
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(`/entry/cashbook?${url.toString()}`)}
                    className="w-full flex items-center justify-between bg-white border border-blue-200 rounded-xl px-4 py-3 active:bg-blue-50 text-left">
                    <div>
                      <div className="text-sm font-semibold text-blue-800">{item.product_name}</div>
                      <div className="text-xs text-blue-500">{fmt1(item.delivered_kg)} KG ডেলিভারি হয়েছে</div>
                    </div>
                    <span className="text-xs font-bold text-blue-600 bg-blue-100 px-2 py-1 rounded-lg">বিল →</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {order.total_delivered_kg === 0 && !['cancelled', 'fully_delivered'].includes(order.status) && (
          <div className="bg-gray-50 border border-dashed border-gray-200 rounded-2xl p-4 text-center text-xs text-gray-400">
            ডেলিভারি রেকর্ড করার পর বিলিং অপশন দেখাবে
          </div>
        )}

        {/* Cancel */}
        {isCancellable && (
          <button onClick={handleCancel} disabled={cancelling}
            className="w-full bg-white border border-red-200 text-red-500 font-semibold py-3 rounded-2xl text-sm active:bg-red-50 disabled:opacity-50">
            {cancelling ? 'বাতিল হচ্ছে...' : '× অর্ডার বাতিল করুন'}
          </button>
        )}
      </div>
    </MobileLayout>
  )
}
