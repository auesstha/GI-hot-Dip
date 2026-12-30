import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router'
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

interface OrderItemRow {
  order_id: string
  product_name: string
  product_size: string
  qty_pieces: number
  qty_kg: number
  kg_per_piece: number
}

type Mode = 'daily' | 'search'

// ─── Constants ────────────────────────────────────────────────────────────────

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

const SEARCH_STATUSES = [
  'all', 'confirmed', 'stock_shortage', 'pending_delivery',
  'partially_delivered', 'fully_delivered', 'cancelled',
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt1(n: number | null | undefined) {
  if (!n) return '0'
  return n.toLocaleString('en-BD', { maximumFractionDigits: 1 })
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function monthAgo() {
  const d = new Date()
  d.setMonth(d.getMonth() - 1)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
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

// ─── Order Card ───────────────────────────────────────────────────────────────

function OrderCard({
  order,
  items,
  copiedId,
  showDate,
  onNavigate,
  onCopy,
  onCollect,
}: {
  order: OrderRow
  items: OrderItemRow[]
  copiedId: string | null
  showDate: boolean
  onNavigate: () => void
  onCopy: () => void
  onCollect: () => void
}) {
  const myItems = items.filter(i => i.order_id === order.id)
  const pct = order.total_ordered_kg > 0
    ? Math.round((order.total_delivered_kg / order.total_ordered_kg) * 100)
    : 0

  return (
    <div className={`bg-white rounded-2xl border-2 shadow-sm overflow-hidden ${
      order.status === 'stock_shortage' ? 'border-red-200' :
      order.status === 'fully_delivered' ? 'border-emerald-200' :
      'border-gray-100'
    }`}>
      <div className="px-4 pt-3 pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_DOT[order.status] ?? 'bg-gray-300'}`} />
              <span className="text-xs font-bold text-gray-500">{order.order_no}</span>
              {showDate && (
                <span className="text-xs text-gray-400">{order.order_date}</span>
              )}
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

      {order.notes && (
        <div className="px-4 pb-2 text-xs text-gray-400 italic truncate">{order.notes}</div>
      )}

      <div className="flex border-t border-gray-100">
        <button onClick={onNavigate}
          className="flex-1 py-2.5 text-sm font-semibold text-indigo-600 active:bg-indigo-50">
          বিস্তারিত
        </button>
        <div className="w-px bg-gray-100" />
        {!['cancelled', 'fully_delivered'].includes(order.status) && order.total_delivered_kg > 0 && (
          <>
            <button onClick={onCollect}
              className="flex-1 py-2.5 text-sm font-bold text-emerald-700 bg-emerald-50 active:bg-emerald-100">
              💰 কালেকশন
            </button>
            <div className="w-px bg-gray-100" />
          </>
        )}
        <button onClick={onCopy}
          className={`px-4 py-2.5 text-sm font-semibold flex items-center gap-1.5 transition-colors ${
            copiedId === order.id ? 'text-green-600' : 'text-indigo-600 active:bg-indigo-50'
          }`}>
          {copiedId === order.id ? (
            <>✓ কপি হয়েছে</>
          ) : (
            <>📋 কপি করুন</>
          )}
        </button>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function OrderList() {
  const navigate = useNavigate()
  const location = useLocation()

  // Mode
  const [mode, setMode] = useState<Mode>('daily')

  // Daily mode state
  const [date, setDate] = useState(todayDhaka())
  const [dailyStatus, setDailyStatus] = useState('all')

  // Search mode state
  const [searchText, setSearchText] = useState('')
  const [searchStatus, setSearchStatus] = useState('all')
  const [searchFrom, setSearchFrom] = useState(monthAgo())
  const [searchTo, setSearchTo] = useState(todayDhaka())
  const [hasSearched, setHasSearched] = useState(false)

  // Shared data
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [allItems, setAllItems] = useState<OrderItemRow[]>([])
  const [loading, setLoading] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copiedAll, setCopiedAll] = useState(false)
  const [resultCount, setResultCount] = useState(0)
  const LIMIT = 50

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Fetch helpers ───────────────────────────────────────────────────────────

  async function loadItems(rows: OrderRow[]) {
    if (rows.length === 0) { setAllItems([]); return }
    const ids = rows.map(r => r.id)
    const { data } = await supabase
      .from('v_market_order_items_detail')
      .select('order_id,product_name,product_size,qty_pieces,qty_kg,kg_per_piece')
      .in('order_id', ids)
      .order('sort_order')
    setAllItems((data ?? []) as OrderItemRow[])
  }

  const fetchDaily = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_market_orders')
      .select('id,order_no,order_date,delivery_date,notes,status,party_id,party_name,party_phone,total_ordered_kg,total_ordered_pieces,total_delivered_kg,total_delivered_pieces,total_remaining_kg,created_at')
      .eq('order_date', date)
      .order('created_at', { ascending: false })
    const rows = (data ?? []) as OrderRow[]
    setOrders(rows)
    await loadItems(rows)
    setLoading(false)
  }, [date])

  const fetchSearch = useCallback(async () => {
    setLoading(true)
    setHasSearched(true)

    let q = supabase
      .from('v_market_orders')
      .select('id,order_no,order_date,delivery_date,notes,status,party_id,party_name,party_phone,total_ordered_kg,total_ordered_pieces,total_delivered_kg,total_delivered_pieces,total_remaining_kg,created_at', { count: 'exact' })
      .order('order_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(LIMIT)

    if (searchFrom)  q = q.gte('order_date', searchFrom)
    if (searchTo)    q = q.lte('order_date', searchTo)
    if (searchStatus !== 'all') q = q.eq('status', searchStatus)
    if (searchText.trim()) {
      // Search order_no or party_name
      const t = searchText.trim()
      q = q.or(`order_no.ilike.%${t}%,party_name.ilike.%${t}%`)
    }

    const { data, count } = await q
    const rows = (data ?? []) as OrderRow[]
    setOrders(rows)
    setResultCount(count ?? rows.length)
    await loadItems(rows)
    setLoading(false)
  }, [searchText, searchStatus, searchFrom, searchTo])

  // ── Effects ─────────────────────────────────────────────────────────────────

  // Daily mode: auto-fetch on date change
  useEffect(() => {
    if (mode === 'daily') fetchDaily()
  }, [mode, fetchDaily])

  // Re-fetch when navigating back to this page (location.key changes on each navigation)
  useEffect(() => {
    if (mode === 'daily') fetchDaily()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  // Re-fetch when tab/window regains focus (handles back-navigation from OrderNew/OrderDetail)
  useEffect(() => {
    function onFocus() { if (mode === 'daily') fetchDaily() }
    function onVisible() { if (document.visibilityState === 'visible' && mode === 'daily') fetchDaily() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [mode, fetchDaily])

  // Search mode: debounce on text change, immediate on other filter changes
  useEffect(() => {
    if (mode !== 'search') return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      fetchSearch()
    }, searchText ? 400 : 0)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [mode, searchText, searchStatus, searchFrom, searchTo, fetchSearch])

  // When switching to search mode, auto-run with current filters
  function switchMode(m: Mode) {
    setMode(m)
    if (m === 'search') {
      setOrders([])
      setAllItems([])
      setHasSearched(false)
    }
  }

  // ── Copy helpers ─────────────────────────────────────────────────────────────

  function copyOrder(order: OrderRow) {
    navigator.clipboard.writeText(buildWhatsApp(order, allItems)).then(() => {
      setCopiedId(order.id)
      setTimeout(() => setCopiedId(null), 2000)
    })
  }

  function copyAll() {
    const label = mode === 'daily' ? date : `${searchFrom} থেকে ${searchTo}`
    const blocks = filtered.map(o => buildWhatsApp(o, allItems))
    const full = `📦 অর্ডার রিপোর্ট — ${label}\n\n` + blocks.join('\n\n────────────────\n\n')
    navigator.clipboard.writeText(full).then(() => {
      setCopiedAll(true)
      setTimeout(() => setCopiedAll(false), 2500)
    })
  }

  // ── Derived ──────────────────────────────────────────────────────────────────

  const filtered = mode === 'daily'
    ? orders.filter(o => dailyStatus === 'all' || o.status === dailyStatus)
    : orders  // search mode: filtering already done server-side

  const totalOrdered   = filtered.reduce((s, o) => s + (o.total_ordered_kg ?? 0), 0)
  const totalDelivered = filtered.reduce((s, o) => s + (o.total_delivered_kg ?? 0), 0)
  const shortage       = filtered.filter(o => o.status === 'stock_shortage').length

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <MobileLayout>
      {/* ── Header ── */}
      <div className="bg-gradient-to-r from-indigo-700 to-indigo-500 text-white px-4 pt-5 pb-3 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h1 className="text-lg font-bold">মার্কেট অর্ডার</h1>
            <p className="text-xs text-indigo-200">
              {loading ? 'লোড হচ্ছে...' : `${filtered.length}টি অর্ডার · ${fmt1(totalOrdered)} KG`}
            </p>
          </div>
          <button onClick={() => navigate('/orders/new')}
            className="flex items-center gap-1.5 bg-white text-indigo-700 font-bold px-4 py-2 rounded-full text-sm active:bg-indigo-50 shadow-sm">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            নতুন
          </button>
        </div>

        {/* Mode tabs */}
        <div className="flex gap-1 bg-white/15 rounded-xl p-1">
          <button onClick={() => switchMode('daily')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
              mode === 'daily' ? 'bg-white text-indigo-700 shadow-sm' : 'text-indigo-200'
            }`}>
            📅 দৈনিক
          </button>
          <button onClick={() => switchMode('search')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
              mode === 'search' ? 'bg-white text-indigo-700 shadow-sm' : 'text-indigo-200'
            }`}>
            🔍 খোঁজুন
          </button>
        </div>
      </div>

      <div className="px-4 py-4 space-y-4 pb-24">

        {/* ── DAILY MODE filters ── */}
        {mode === 'daily' && (
          <div className="space-y-2">
            {/* Date navigator */}
            <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-2 shadow-sm">
              <button
                onClick={() => {
                  const d = new Date(date)
                  d.setDate(d.getDate() - 1)
                  setDate(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }))
                }}
                className="w-8 h-8 flex items-center justify-center rounded-lg active:bg-gray-100 text-gray-500 font-bold text-lg flex-shrink-0">
                ‹
              </button>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="flex-1 text-sm font-semibold text-gray-800 text-center outline-none bg-transparent" />
              <button
                onClick={() => {
                  const d = new Date(date)
                  d.setDate(d.getDate() + 1)
                  const next = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
                  if (next <= todayDhaka()) setDate(next)
                }}
                disabled={date >= todayDhaka()}
                className="w-8 h-8 flex items-center justify-center rounded-lg active:bg-gray-100 text-gray-500 font-bold text-lg flex-shrink-0 disabled:opacity-30">
                ›
              </button>
              {date !== todayDhaka() && (
                <button onClick={() => setDate(todayDhaka())}
                  className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg flex-shrink-0 active:bg-indigo-100">
                  আজ
                </button>
              )}
            </div>

            {/* Status filter chips */}
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {SEARCH_STATUSES.map(s => (
                <button key={s} onClick={() => setDailyStatus(s)}
                  className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    dailyStatus === s ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
                  }`}>
                  {s === 'all' ? 'সব' : STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── SEARCH MODE filters ── */}
        {mode === 'search' && (
          <div className="space-y-3">
            {/* Text search */}
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
              </svg>
              <input
                type="text"
                value={searchText}
                onChange={e => setSearchText(e.target.value)}
                placeholder="কাস্টমার নাম বা অর্ডার নম্বর..."
                className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:border-indigo-400"
                autoFocus
              />
              {searchText && (
                <button onClick={() => setSearchText('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 flex items-center justify-center rounded-full active:bg-gray-100 text-lg leading-none">
                  ×
                </button>
              )}
            </div>

            {/* Date range */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ থেকে</label>
                <input type="date" value={searchFrom} onChange={e => setSearchFrom(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-indigo-400" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ পর্যন্ত</label>
                <input type="date" value={searchTo} onChange={e => setSearchTo(e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-indigo-400" />
              </div>
            </div>

            {/* Quick date presets */}
            <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
              {[
                { label: 'আজ',         from: todayDhaka(),  to: todayDhaka() },
                { label: 'এই সপ্তাহ', from: (() => { const d = new Date(); d.setDate(d.getDate() - d.getDay()); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) })(), to: todayDhaka() },
                { label: 'এই মাস',    from: (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01` })(), to: todayDhaka() },
                { label: 'গত ৩০ দিন', from: monthAgo(),     to: todayDhaka() },
              ].map(p => (
                <button key={p.label}
                  onClick={() => { setSearchFrom(p.from); setSearchTo(p.to) }}
                  className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    searchFrom === p.from && searchTo === p.to
                      ? 'bg-indigo-600 text-white'
                      : 'bg-gray-100 text-gray-600 active:bg-gray-200'
                  }`}>
                  {p.label}
                </button>
              ))}
            </div>

            {/* Status filter */}
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {SEARCH_STATUSES.map(s => (
                <button key={s} onClick={() => setSearchStatus(s)}
                  className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    searchStatus === s ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
                  }`}>
                  {s === 'all' ? 'সব স্ট্যাটাস' : STATUS_LABEL[s]}
                </button>
              ))}
            </div>

            {/* Result count */}
            {hasSearched && !loading && (
              <p className="text-xs text-gray-500 font-medium">
                {resultCount > LIMIT
                  ? `${resultCount}টির মধ্যে প্রথম ${LIMIT}টি দেখানো হচ্ছে`
                  : `${resultCount}টি ফলাফল`}
              </p>
            )}
          </div>
        )}

        {/* ── Summary cards ── */}
        {(mode === 'daily' || hasSearched) && filtered.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-3 text-center">
              <div className="text-xl font-black text-indigo-700">{filtered.length}</div>
              <div className="text-xs text-gray-400">অর্ডার</div>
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
        )}

        {/* ── Copy all ── */}
        {filtered.length > 0 && (
          <button onClick={copyAll}
            className="w-full flex items-center justify-center gap-2 bg-white border border-indigo-200 text-indigo-700 font-semibold py-2.5 rounded-xl text-sm active:bg-indigo-50">
            {copiedAll ? '✓ সব কপি হয়েছে!' : '📋 সব অর্ডার কপি করুন (WhatsApp)'}
          </button>
        )}

        {/* ── Order list ── */}
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-10 text-center">
            <div className="text-4xl mb-2">📋</div>
            {mode === 'daily' ? (
              <>
                <p className="text-sm text-gray-400">এই তারিখে কোনো অর্ডার নেই</p>
                <button onClick={() => navigate('/orders/new')}
                  className="mt-3 text-indigo-600 text-sm font-semibold">
                  + নতুন অর্ডার দিন
                </button>
              </>
            ) : hasSearched ? (
              <p className="text-sm text-gray-400">কোনো ফলাফল পাওয়া যায়নি</p>
            ) : (
              <p className="text-sm text-gray-400">উপরে নাম বা তারিখ দিয়ে খুঁজুন</p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(order => (
              <OrderCard
                key={order.id}
                order={order}
                items={allItems}
                copiedId={copiedId}
                showDate={mode === 'search'}
                onNavigate={() => navigate(`/orders/${order.id}`)}
                onCopy={() => copyOrder(order)}
                onCollect={() => {
                  const url = new URLSearchParams({
                    type: 'customer_collection',
                    ...(order.party_id ? { party_id: order.party_id } : {}),
                    ref: order.order_no,
                    desc: `কালেকশন: ${order.order_no}${order.party_name ? ` — ${order.party_name}` : ''}`,
                  })
                  navigate(`/entry/cashbook?${url.toString()}`)
                }}
              />
            ))}

            {mode === 'search' && resultCount > LIMIT && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700 text-center font-medium">
                আরও {resultCount - LIMIT}টি অর্ডার আছে — ফিল্টার ব্যবহার করে সংকীর্ণ করুন
              </div>
            )}
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
