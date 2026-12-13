import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────

interface OrderRow {
  id: string
  order_no: string
  order_date: string
  delivery_date: string | null
  notes: string | null
  status: string
  party_name: string | null
  party_phone: string | null
  total_ordered_kg: number
  total_ordered_pieces: number
  total_delivered_kg: number
  total_delivered_pieces: number
  total_remaining_kg: number
}

interface OrderItemRow {
  order_id: string
  product_name: string
  product_size: string
  qty_pieces: number
  qty_kg: number
  kg_per_piece: number
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  draft:               'ড্রাফট',
  pending_confirmation:'অনুমোদনের অপেক্ষা',
  confirmed:           'নিশ্চিত',
  stock_shortage:      'স্টক ঘাটতি',
  pending_delivery:    'ডেলিভারি বাকি',
  partially_delivered: 'আংশিক ডেলিভারি',
  fully_delivered:     'সম্পূর্ণ',
  cancelled:           'বাতিল',
}

const STATUS_COLOR: Record<string, string> = {
  draft:               'bg-gray-100 text-gray-500',
  pending_confirmation:'bg-yellow-100 text-yellow-700',
  confirmed:           'bg-blue-100 text-blue-700',
  stock_shortage:      'bg-red-100 text-red-700',
  pending_delivery:    'bg-orange-100 text-orange-700',
  partially_delivered: 'bg-purple-100 text-purple-700',
  fully_delivered:     'bg-emerald-100 text-emerald-700',
  cancelled:           'bg-gray-100 text-gray-400',
}

const STATUS_DOT: Record<string, string> = {
  draft:               'bg-gray-400',
  pending_confirmation:'bg-yellow-500',
  confirmed:           'bg-blue-500',
  stock_shortage:      'bg-red-500',
  pending_delivery:    'bg-orange-500',
  partially_delivered: 'bg-purple-500',
  fully_delivered:     'bg-emerald-500',
  cancelled:           'bg-gray-300',
}

function fmt1(n: number | null | undefined) {
  if (!n) return '0'
  return n.toLocaleString('en-BD', { maximumFractionDigits: 1 })
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function buildWhatsApp(order: OrderRow, items: OrderItemRow[]): string {
  const myItems = items.filter(i => i.order_id === order.id)
  const lines: string[] = []
  if (order.party_name) lines.push(`শপ: ${order.party_name}`)
  lines.push(`তারিখ: ${order.order_date}`)
  lines.push(`অর্ডার নং: ${order.order_no}`)
  lines.push('')
  myItems.forEach(i => {
    lines.push(`${i.product_size} SWG — ${fmt1(i.qty_pieces)} পিস (${fmt1(i.qty_kg)} KG)`)
  })
  lines.push('')
  lines.push(`মোট: ${fmt1(order.total_ordered_pieces)} পিস (${fmt1(order.total_ordered_kg)} KG)`)
  if (order.delivery_date) lines.push(`ডেলিভারি: ${order.delivery_date}`)
  if (order.notes) lines.push(`নোট: ${order.notes}`)
  return lines.join('\n')
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrderList() {
  const navigate = useNavigate()

  const [date, setDate] = useState(todayDhaka())
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')

  const [orders, setOrders] = useState<OrderRow[]>([])
  const [allItems, setAllItems] = useState<OrderItemRow[]>([])
  const [loading, setLoading] = useState(true)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copiedAll, setCopiedAll] = useState(false)

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_market_orders')
      .select('id,order_no,order_date,delivery_date,notes,status,party_name,party_phone,total_ordered_kg,total_ordered_pieces,total_delivered_kg,total_delivered_pieces,total_remaining_kg')
      .eq('order_date', date)
      .order('created_at', { ascending: false })

    const rows = (data ?? []) as OrderRow[]
    setOrders(rows)

    if (rows.length > 0) {
      const ids = rows.map(r => r.id)
      const { data: its } = await supabase
        .from('v_market_order_items_detail')
        .select('order_id,product_name,product_size,qty_pieces,qty_kg,kg_per_piece')
        .in('order_id', ids)
        .order('sort_order')
      setAllItems((its ?? []) as OrderItemRow[])
    } else {
      setAllItems([])
    }

    setLoading(false)
  }, [date])

  useEffect(() => { fetchOrders() }, [fetchOrders])

  const filtered = orders.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return (
        o.order_no.toLowerCase().includes(q) ||
        (o.party_name ?? '').toLowerCase().includes(q)
      )
    }
    return true
  })

  function copyOrder(order: OrderRow) {
    const text = buildWhatsApp(order, allItems)
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(order.id)
      setTimeout(() => setCopiedId(null), 2000)
    })
  }

  function copyAll() {
    const blocks = filtered.map(o => buildWhatsApp(o, allItems))
    const full = `📦 অর্ডার রিপোর্ট — ${date}\n\n` + blocks.join('\n\n────────────────\n\n')
    navigator.clipboard.writeText(full).then(() => {
      setCopiedAll(true)
      setTimeout(() => setCopiedAll(false), 2500)
    })
  }

  // Summary
  const totalOrdered = filtered.reduce((s, o) => s + (o.total_ordered_kg ?? 0), 0)
  const totalDelivered = filtered.reduce((s, o) => s + (o.total_delivered_kg ?? 0), 0)
  const shortage = filtered.filter(o => o.status === 'stock_shortage').length

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-700 to-indigo-500 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h1 className="text-lg font-bold">মার্কেট অর্ডার</h1>
            <p className="text-xs text-indigo-200">{filtered.length}টি অর্ডার · {fmt1(totalOrdered)} KG</p>
          </div>
          <button onClick={() => navigate('/orders/new')}
            className="flex items-center gap-1.5 bg-white text-indigo-700 font-bold px-4 py-2 rounded-full text-sm active:bg-indigo-50 shadow-sm">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            নতুন
          </button>
        </div>

        {/* Date picker */}
        <div className="flex items-center gap-2 bg-white/15 rounded-xl px-3 py-1.5">
          <svg className="w-4 h-4 text-indigo-200 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>
          </svg>
          <input type="date" value={date} onChange={e => setDate(e.target.value)}
            className="flex-1 bg-transparent text-white text-sm font-semibold outline-none" />
        </div>
      </div>

      <div className="px-4 py-4 space-y-4 pb-24">

        {/* Summary cards */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-3 text-center">
            <div className="text-xl font-black text-indigo-700">{filtered.length}</div>
            <div className="text-xs text-gray-400">মোট অর্ডার</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-3 text-center">
            <div className="text-xl font-black text-emerald-600">{fmt1(totalDelivered)}</div>
            <div className="text-xs text-gray-400">ডেলিভারি KG</div>
          </div>
          <div className={`rounded-xl border shadow-sm p-3 text-center ${shortage > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
            <div className={`text-xl font-black ${shortage > 0 ? 'text-red-600' : 'text-gray-300'}`}>{shortage}</div>
            <div className="text-xs text-gray-400">স্টক ঘাটতি</div>
          </div>
        </div>

        {/* Filters */}
        <div className="space-y-2">
          <input type="text" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="🔍 অর্ডার নম্বর বা কাস্টমার..."
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:border-indigo-400" />

          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {['all', 'confirmed', 'stock_shortage', 'pending_delivery', 'partially_delivered', 'fully_delivered', 'cancelled'].map(s => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  statusFilter === s
                    ? 'bg-indigo-600 text-white'
                    : 'bg-gray-100 text-gray-500 active:bg-gray-200'
                }`}>
                {s === 'all' ? 'সব' : STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>

        {/* Copy all */}
        {filtered.length > 0 && (
          <button onClick={copyAll}
            className="w-full flex items-center justify-center gap-2 bg-white border border-indigo-200 text-indigo-700 font-semibold py-2.5 rounded-xl text-sm active:bg-indigo-50">
            <span>{copiedAll ? '✓ সব কপি হয়েছে!' : '📋 সব অর্ডার কপি করুন (WhatsApp)'}</span>
          </button>
        )}

        {/* Order list */}
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center">
            <div className="text-4xl mb-2">📋</div>
            <p className="text-sm text-gray-400">এই তারিখে কোনো অর্ডার নেই</p>
            <button onClick={() => navigate('/orders/new')}
              className="mt-3 text-indigo-600 text-sm font-semibold">
              + নতুন অর্ডার দিন
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(order => {
              const myItems = allItems.filter(i => i.order_id === order.id)
              const pct = order.total_ordered_kg > 0
                ? Math.round((order.total_delivered_kg / order.total_ordered_kg) * 100)
                : 0

              return (
                <div key={order.id}
                  className={`bg-white rounded-2xl border-2 shadow-sm overflow-hidden ${
                    order.status === 'stock_shortage' ? 'border-red-200' :
                    order.status === 'fully_delivered' ? 'border-emerald-200' :
                    order.status === 'cancelled' ? 'border-gray-100' : 'border-gray-100'
                  }`}>
                  {/* Card header */}
                  <div className="px-4 pt-3 pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <div className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_DOT[order.status] ?? 'bg-gray-300'}`} />
                          <span className="text-xs font-bold text-gray-500">{order.order_no}</span>
                        </div>
                        <div className="font-bold text-gray-800 text-sm mt-0.5 truncate">
                          {order.party_name ?? <span className="text-gray-400 font-normal">কাস্টমার নেই</span>}
                        </div>
                        {order.delivery_date && (
                          <div className="text-xs text-gray-400 mt-0.5">ডেলিভারি: {order.delivery_date}</div>
                        )}
                      </div>
                      <span className={`flex-shrink-0 text-xs font-bold px-2 py-0.5 rounded-full ${STATUS_COLOR[order.status] ?? ''}`}>
                        {STATUS_LABEL[order.status] ?? order.status}
                      </span>
                    </div>
                  </div>

                  {/* Items */}
                  <div className="px-4 pb-2 space-y-0.5">
                    {myItems.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-xs text-gray-600">
                        <span className="font-medium">{item.product_name}</span>
                        <span className="font-semibold">{fmt1(item.qty_pieces)} পিস ({fmt1(item.qty_kg)} KG)</span>
                      </div>
                    ))}
                    <div className="flex justify-between text-sm font-bold text-gray-800 border-t border-gray-100 pt-1 mt-1">
                      <span>মোট</span>
                      <span className="text-indigo-700">
                        {fmt1(order.total_ordered_pieces)} পিস ({fmt1(order.total_ordered_kg)} KG)
                      </span>
                    </div>
                  </div>

                  {/* Delivery progress */}
                  {order.total_ordered_kg > 0 && (
                    <div className="px-4 pb-2">
                      <div className="flex justify-between text-xs text-gray-400 mb-1">
                        <span>ডেলিভারি: {fmt1(order.total_delivered_kg)} KG</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${order.status === 'stock_shortage' ? 'bg-red-400' : 'bg-emerald-400'}`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  {order.notes && (
                    <div className="px-4 pb-2 text-xs text-gray-400 italic">{order.notes}</div>
                  )}

                  {/* Actions */}
                  <div className="flex border-t border-gray-100">
                    <button onClick={() => navigate(`/orders/${order.id}`)}
                      className="flex-1 py-2.5 text-sm font-semibold text-indigo-600 active:bg-indigo-50 transition-colors">
                      বিস্তারিত দেখুন
                    </button>
                    <div className="w-px bg-gray-100" />
                    <button onClick={() => copyOrder(order)}
                      className="px-5 py-2.5 text-sm font-semibold text-gray-600 active:bg-gray-50 transition-colors flex items-center gap-1">
                      {copiedId === order.id ? '✓' : '📋'} কপি
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
