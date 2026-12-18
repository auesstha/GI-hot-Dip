/**
 * SmartSalesForm — Unified Sales Entry
 * Replaces: CashbookForm?type=sale, SaleMultiForm
 * Supports: Direct Sale | From Market Order
 * Features: Multi-product, Bundle↔KG, Live stock, Pending rate, Payment summary
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

interface Customer       { id: string; name: string; phone: string | null }
interface ProductOption  { id: string; code: string; name: string; size: string | null; type: string }
interface PaymentAccount { id: string; name: string }

interface StockRow {
  product_id:    string
  factory_stock: number
}

interface MarketOrder {
  id:                  string
  order_no:            string
  order_date:          string
  total_remaining_kg:  number
  status:              string
}

interface OrderItem {
  product_id:   string
  qty_kg:       number
  qty_pieces:   number
  delivered_kg: number
  remaining_kg: number
}

const KG_PER_BUNDLE = 50

interface LineItem {
  uid:          number
  productId:    string
  bundles:      string   // display / input
  kg:           string   // display / input
  rate:         string
  ratePending:  boolean
  discount:     string
}

let _uid = 1
function newLine(partial?: Partial<LineItem>): LineItem {
  return { uid: _uid++, productId: '', bundles: '', kg: '', rate: '', ratePending: false, discount: '', ...partial }
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

async function nextSaleNo(date: string) {
  const prefix = 'SALE-' + date.replace(/-/g, '') + '-'
  const { data } = await supabase.from('transactions').select('reference')
    .like('reference', prefix + '%').order('reference', { ascending: false }).limit(1).maybeSingle()
  const last = (data as { reference: string } | null)?.reference
  const seq  = last ? parseInt(last.slice(prefix.length)) + 1 : 1
  return prefix + String(seq).padStart(4, '0')
}

function lineKg(l: LineItem): number {
  if (l.kg) return parseFloat(l.kg) || 0
  return (parseFloat(l.bundles) || 0) * KG_PER_BUNDLE
}

function lineNet(l: LineItem): number | null {
  if (l.ratePending) return null
  const kg   = lineKg(l)
  const rate = parseFloat(l.rate) || 0
  const disc = parseFloat(l.discount) || 0
  if (!kg || !rate) return null
  return kg * rate - disc
}

const inputCls  = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-400 focus:border-transparent'
const selectCls = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-400 focus:border-transparent'

// ── Component ─────────────────────────────────────────────────────────────────

type SaleMode = 'direct' | 'order'

export default function SmartSalesForm() {
  const navigate       = useNavigate()
  const [params]       = useSearchParams()
  const { profile }    = useAuth()
  const online         = useOnline()
  const isAdmin        = profile?.role === 'super_admin' || profile?.role === 'admin'
  const today          = todayDhaka()

  // ── Header fields ──────────────────────────────────────────────────────────
  const [mode,            setMode]            = useState<SaleMode>('direct')
  const [entryDate,       setEntryDate]       = useState(today)
  const [partyId,         setPartyId]         = useState(params.get('customer') ?? '')
  const [payAccountId,    setPayAccountId]    = useState('')
  const [receivedAmount,  setReceivedAmount]  = useState('')
  const [description,     setDescription]     = useState('')
  const [closedUpTo,      setClosedUpTo]      = useState<string | null>(null)

  // ── Order mode ─────────────────────────────────────────────────────────────
  const [orders,          setOrders]          = useState<MarketOrder[]>([])
  const [orderId,         setOrderId]         = useState('')
  const [ordersLoading,   setOrdersLoading]   = useState(false)

  // ── Lines ──────────────────────────────────────────────────────────────────
  const [lines, setLines] = useState<LineItem[]>([newLine()])

  // ── Lookup data ────────────────────────────────────────────────────────────
  const [customers, setCustomers] = useState<Customer[]>([])
  const [products,  setProducts]  = useState<ProductOption[]>([])
  const [accounts,  setAccounts]  = useState<PaymentAccount[]>([])
  const [stockMap,  setStockMap]  = useState<Record<string, number>>({})
  const [customerSearch, setCustomerSearch] = useState('')

  // ── UI state ───────────────────────────────────────────────────────────────
  const [showConfirm, setShowConfirm] = useState(false)
  const [invoiceNo,   setInvoiceNo]   = useState<string | null>(null)
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [success,     setSuccess]     = useState(false)

  // ── Load master data ───────────────────────────────────────────────────────
  useEffect(() => {
    async function load() {
      const [{ data: cust }, { data: prd }, { data: acc }, { data: bc }] = await Promise.all([
        supabase.from('parties').select('id,name,phone').eq('type','customer').eq('status','active').order('name'),
        supabase.from('products').select('id,code,name,size,type').eq('status','active').order('name'),
        supabase.from('payment_accounts').select('id,name').eq('status','active').order('name'),
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to',{ascending:false}).limit(1).maybeSingle(),
      ])
      setCustomers((cust ?? []) as Customer[])
      setProducts((prd ?? []) as ProductOption[])
      setAccounts((acc ?? []) as PaymentAccount[])
      if (bc) setClosedUpTo((bc as {closed_up_to:string}).closed_up_to)
    }
    load()
  }, [])

  // ── Fetch stock for all products ──────────────────────────────────────────
  const refreshStock = useCallback(async (productIds: string[]) => {
    if (productIds.length === 0) return
    const { data } = await supabase.from('v_product_stock')
      .select('product_id,factory_stock').in('product_id', productIds)
    const map: Record<string, number> = {}
    for (const r of (data ?? [])) map[(r as StockRow).product_id] = (r as StockRow).factory_stock
    setStockMap(prev => ({ ...prev, ...map }))
  }, [])

  // Refresh stock whenever selected products change
  const selectedProductIds = lines.map(l => l.productId).filter(Boolean)
  useEffect(() => {
    if (selectedProductIds.length > 0) refreshStock(selectedProductIds)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProductIds.join(',')])

  // ── Load market orders for selected customer ───────────────────────────────
  useEffect(() => {
    if (mode !== 'order' || !partyId) { setOrders([]); setOrderId(''); return }
    setOrdersLoading(true)
    supabase.from('v_market_orders')
      .select('id,order_no,order_date,total_remaining_kg,status')
      .eq('party_id', partyId)
      .in('status', ['confirmed','partial_delivery','stock_shortage'])
      .order('order_date', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        setOrders((data ?? []) as MarketOrder[])
        setOrdersLoading(false)
      })
  }, [mode, partyId])

  // ── Load order items when order selected ──────────────────────────────────
  useEffect(() => {
    if (!orderId) return
    supabase.from('market_order_items')
      .select('product_id,qty_kg,qty_pieces,delivered_kg,remaining_kg')
      .eq('order_id', orderId)
      .gt('remaining_kg', 0)
      .then(({ data }) => {
        const items = (data ?? []) as OrderItem[]
        if (items.length === 0) return
        const orderLines: LineItem[] = items.map(item => {
          const bundles = Math.floor(item.remaining_kg / KG_PER_BUNDLE)
          const looseKg = item.remaining_kg % KG_PER_BUNDLE
          return newLine({
            productId: item.product_id,
            bundles:   bundles > 0 ? String(bundles) : '',
            kg:        looseKg > 0 ? String(item.remaining_kg) : String(item.remaining_kg),
          })
        })
        setLines(orderLines)
        const ids = items.map(i => i.product_id)
        refreshStock(ids)
      })
  }, [orderId, refreshStock])

  // ── Line helpers ───────────────────────────────────────────────────────────
  function updateLine(uid: number, patch: Partial<LineItem>) {
    setLines(prev => prev.map(l => l.uid === uid ? { ...l, ...patch } : l))
  }
  function removeLine(uid: number) {
    setLines(prev => prev.length > 1 ? prev.filter(l => l.uid !== uid) : prev)
  }

  function handleBundleChange(uid: number, val: string) {
    const bundles = parseFloat(val) || 0
    const kg = bundles * KG_PER_BUNDLE
    updateLine(uid, { bundles: val, kg: kg > 0 ? String(kg) : '' })
  }
  function handleKgChange(uid: number, val: string) {
    const kg = parseFloat(val) || 0
    const fullBundles = Math.floor(kg / KG_PER_BUNDLE)
    updateLine(uid, { kg: val, bundles: fullBundles > 0 ? String(fullBundles) : '' })
  }

  // ── Totals ─────────────────────────────────────────────────────────────────
  const filledLines    = lines.filter(l => l.productId && lineKg(l) > 0)
  const totalKg        = filledLines.reduce((s, l) => s + lineKg(l), 0)
  const totalBundles   = Math.floor(totalKg / KG_PER_BUNDLE)
  const looseKg        = totalKg % KG_PER_BUNDLE
  const grossAmount    = filledLines.reduce((s, l) => s + (lineNet(l) ?? 0), 0)
  const totalDiscount  = filledLines.reduce((s, l) => s + (parseFloat(l.discount) || 0), 0)
  const pendingCount   = filledLines.filter(l => l.ratePending).length
  const received       = parseFloat(receivedAmount) || 0
  const netDue         = grossAmount - received
  const hasPending     = pendingCount > 0

  // ── Validation ─────────────────────────────────────────────────────────────
  function validate(): string | null {
    if (!online)      return 'ইন্টারনেট সংযোগ নেই'
    if (!entryDate)   return 'তারিখ দিন'
    if (!isAdmin && entryDate !== today) return 'আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না'
    if (entryDate > today) return 'ভবিষ্যতের তারিখে এন্ট্রি করা যাবে না'
    if (closedUpTo && entryDate <= closedUpTo) return `বই বন্ধ আছে (${closedUpTo} পর্যন্ত)`
    if (!partyId)     return 'ক্রেতা নির্বাচন করুন'
    if (filledLines.length === 0) return 'কমপক্ষে একটি পণ্যের পরিমাণ দিন'
    for (const l of filledLines) {
      if (!l.ratePending && !l.rate) {
        const pName = products.find(p => p.id === l.productId)?.name ?? ''
        return `"${pName}" — রেট দিন অথবা "রেট বাকি" চেক করুন`
      }
    }
    const pIds = filledLines.map(l => l.productId)
    if (new Set(pIds).size !== pIds.length) return 'একই পণ্য দুইবার দেওয়া যাবে না'
    if (received > grossAmount && grossAmount > 0)
      return `নগদ প্রাপ্তি (${formatBDT(received)}) বিলের চেয়ে বেশি হতে পারে না`
    return null
  }

  async function handleReview() {
    setError(null)
    const err = validate()
    if (err) { setError(err); return }
    const no = await nextSaleNo(entryDate)
    setInvoiceNo(no)
    setShowConfirm(true)
  }

  // ── Submit ─────────────────────────────────────────────────────────────────
  async function handleSubmit() {
    if (!profile || !invoiceNo) return
    setError(null); setSaving(true)
    try {
      // Insert one sale transaction per line
      const rows = filledLines.map(l => ({
        entry_date:         entryDate,
        entry_type:         'sale',
        created_by:         profile.id,
        party_id:           partyId,
        product_id:         l.productId,
        qty_in_kg:          0,
        qty_out_kg:         lineKg(l),
        rate:               (!l.ratePending && l.rate) ? parseFloat(l.rate) : null,
        discount:           parseFloat(l.discount) || 0,
        rate_status:        l.ratePending ? 'pending' : 'confirmed',
        payment_account_id: null,     // credit; collection recorded separately below
        description:        description || null,
        reference:          invoiceNo,
        bundle_count:       Math.floor(lineKg(l) / KG_PER_BUNDLE),
        amount_input:       null,
      }))

      const { data: inserted, error: insErr } = await supabase.from('transactions').insert(rows).select('id')
      if (insErr) throw insErr

      // If cash received, record a customer_collection transaction
      if (received > 0 && payAccountId) {
        const { error: colErr } = await supabase.from('transactions').insert({
          entry_date:         entryDate,
          entry_type:         'customer_collection',
          created_by:         profile.id,
          party_id:           partyId,
          payment_account_id: payAccountId,
          amount_input:       received,
          description:        `নগদ আদায় — ${invoiceNo}`,
          reference:          invoiceNo,
          qty_in_kg:          0,
          qty_out_kg:         0,
        })
        if (colErr) throw colErr
      }

      // Audit log
      await supabase.from('audit_log').insert(
        (inserted ?? []).map((r: { id: string }, i: number) => ({
          performed_by: profile.id,
          action:       'create_sale',
          target_table: 'transactions',
          target_id:    r.id,
          new_value:    rows[i],
        }))
      )

      setSuccess(true)
      setTimeout(() => navigate('/ledger/cashbook'), 1400)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে')
      setShowConfirm(false)
    } finally {
      setSaving(false)
    }
  }

  const customerName = customers.find(c => c.id === partyId)?.name ?? '—'
  const isBackdate   = entryDate !== today
  const filteredCustomers = customerSearch
    ? customers.filter(c => c.name.toLowerCase().includes(customerSearch.toLowerCase()))
    : customers

  // ── Confirm screen ─────────────────────────────────────────────────────────
  if (showConfirm && invoiceNo) {
    return (
      <div className="min-h-screen bg-gray-50 pb-32">
        <div className="bg-green-700 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
          <button onClick={() => setShowConfirm(false)} className="text-white/70 active:text-white">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-lg font-bold flex-1">বিক্রয় নিশ্চিত করুন</h1>
        </div>

        <div className="px-4 py-4 space-y-3">
          {/* Invoice header */}
          <div className="bg-green-700 rounded-2xl px-4 py-4">
            <div className="flex items-center justify-between mb-2">
              <div>
                <p className="text-xs text-green-200">চালান নম্বর</p>
                <p className="text-xl font-black text-white tracking-wide">{invoiceNo}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-green-200">তারিখ</p>
                <p className="text-sm font-bold text-white">{entryDate}</p>
              </div>
            </div>
            <div className="pt-2 border-t border-green-600">
              <p className="text-xs text-green-200">ক্রেতা</p>
              <p className="text-base font-bold text-white">{customerName}</p>
            </div>
          </div>

          {/* Product lines */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-100 flex justify-between">
              <p className="text-xs font-bold text-gray-500 uppercase">পণ্যসমূহ ({filledLines.length}টি)</p>
              <p className="text-xs font-bold text-gray-500">
                {totalBundles > 0 && `${totalBundles} বান্ডেল`}
                {looseKg > 0 && ` + ${looseKg} KG`}
                {totalBundles === 0 && ` ${totalKg.toLocaleString()} KG`}
              </p>
            </div>
            {filledLines.map((l, i) => {
              const p    = products.find(x => x.id === l.productId)
              const kg   = lineKg(l)
              const net  = lineNet(l)
              const bun  = Math.floor(kg / KG_PER_BUNDLE)
              const lkg  = kg % KG_PER_BUNDLE
              return (
                <div key={l.uid} className={`px-4 py-3 ${i > 0 ? 'border-t border-gray-100' : ''}`}>
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-gray-800 truncate">{p?.name ?? '—'}</p>
                      <div className="flex flex-wrap gap-2 mt-1">
                        <span className="text-xs text-gray-500">
                          {bun > 0 ? `${bun} বান্ডেল` : ''}{lkg > 0 ? ` ${lkg} KG` : ''}{bun === 0 && lkg === 0 ? `${kg} KG` : ''}
                        </span>
                        {!l.ratePending && l.rate && <span className="text-xs text-gray-500">× ৳{l.rate}/KG</span>}
                        {parseFloat(l.discount) > 0 && <span className="text-xs text-gray-500">ছাড় ৳{l.discount}</span>}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      {net !== null
                        ? <span className="text-sm font-bold text-green-700">{formatBDT(net)}</span>
                        : <span className="text-xs font-semibold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full">রেট বাকি</span>}
                    </div>
                  </div>
                </div>
              )
            })}

            {/* Totals */}
            <div className="border-t-2 border-gray-100 bg-green-50">
              {totalDiscount > 0 && (
                <div className="flex justify-between px-4 py-2 border-b border-green-100">
                  <span className="text-xs text-gray-500">মোট ছাড়</span>
                  <span className="text-xs font-semibold text-orange-600">− {formatBDT(totalDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between px-4 py-3">
                <div>
                  <span className="text-sm font-bold text-gray-700">নেট বিল</span>
                  {hasPending && <p className="text-xs text-orange-500 mt-0.5">* রেট বাকি বাদে</p>}
                </div>
                <span className="text-xl font-black text-green-700">{formatBDT(grossAmount)}</span>
              </div>
            </div>
          </div>

          {/* Payment summary */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm divide-y divide-gray-100 overflow-hidden">
            {received > 0 && payAccountId && (
              <div className="flex justify-between px-4 py-3">
                <span className="text-xs text-gray-500">নগদ প্রাপ্তি ({accounts.find(a=>a.id===payAccountId)?.name})</span>
                <span className="text-sm font-bold text-green-700">+ {formatBDT(received)}</span>
              </div>
            )}
            <div className="flex justify-between px-4 py-3">
              <span className="text-sm font-semibold text-gray-700">
                {received > 0 ? 'বাকি / খাতায়' : 'খাতায় (ক্রেডিট)'}
              </span>
              <span className={`text-sm font-black ${netDue > 0 ? 'text-red-600' : 'text-green-600'}`}>
                {formatBDT(Math.max(0, netDue))}
              </span>
            </div>
          </div>

          {hasPending && (
            <div className="bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3">
              <p className="text-sm font-semibold text-orange-700">⚠ {pendingCount}টি পণ্যের রেট বাকি</p>
              <p className="text-xs text-orange-500 mt-1">সেভ করার পরে "রেট বাকি" পেজ থেকে রেট দিতে পারবেন।</p>
            </div>
          )}
          {description && (
            <div className="bg-white rounded-2xl border border-gray-200 px-4 py-3 text-sm text-gray-700">{description}</div>
          )}
          {error && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>}
        </div>

        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 flex gap-3">
          <button onClick={() => setShowConfirm(false)}
            className="flex-1 h-12 rounded-xl border-2 border-gray-300 text-gray-700 font-semibold text-sm active:bg-gray-50">
            সংশোধন করুন
          </button>
          <button onClick={handleSubmit} disabled={saving || success}
            className="flex-1 h-12 rounded-xl bg-green-700 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:bg-green-800">
            {saving
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : success
                ? <><svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg> সংরক্ষিত</>
                : `সেভ করুন — ${filledLines.length}টি পণ্য`}
          </button>
        </div>
      </div>
    )
  }

  // ── Main form ──────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50 pb-40">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট নেই — সংযোগ করুন</div>
      )}

      {/* Header */}
      <div className="bg-green-700 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-black leading-tight">পণ্য বিক্রয় — Smart Sales</h1>
            <p className="text-xs text-green-200 mt-0.5">{filledLines.length > 0 ? `${filledLines.length}টি পণ্য · ${totalKg.toLocaleString()} KG` : 'ক্রেতা ও পণ্য নির্বাচন করুন'}</p>
          </div>
        </div>

        {/* Mode tabs */}
        <div className="flex gap-2">
          {(['direct','order'] as SaleMode[]).map(m => (
            <button key={m} onClick={() => { setMode(m); if (m === 'direct') { setOrderId(''); setLines([newLine()]) } }}
              className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-colors ${mode === m ? 'bg-white text-green-700' : 'bg-white/15 text-white'}`}>
              {m === 'direct' ? '🏪 সরাসরি বিক্রয়' : '📋 অর্ডার থেকে'}
            </button>
          ))}
        </div>
      </div>

      {isBackdate && isAdmin && (
        <div className="mx-4 mt-3 bg-orange-100 border border-orange-300 rounded-xl px-3 py-2 text-orange-700 text-xs font-semibold">
          ব্যাকডেট এন্ট্রি — {entryDate}
        </div>
      )}

      <div className="px-4 py-4 space-y-4">

        {/* Date */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1.5">তারিখ</label>
          <input type="date" value={entryDate} max={today}
            onChange={e => setEntryDate(e.target.value)}
            readOnly={!isAdmin} disabled={!isAdmin}
            className={inputCls + (!isAdmin ? ' bg-gray-100 text-gray-400' : '')} />
          {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
        </div>

        {/* Customer */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1.5">ক্রেতা</label>
          {customers.length > 8 && (
            <input type="search" placeholder="নাম দিয়ে খুঁজুন…" value={customerSearch}
              onChange={e => setCustomerSearch(e.target.value)}
              className={inputCls + ' mb-2'} />
          )}
          <select value={partyId} onChange={e => { setPartyId(e.target.value); setOrderId('') }} className={selectCls}>
            <option value="">— ক্রেতা নির্বাচন করুন —</option>
            {filteredCustomers.map(c => (
              <option key={c.id} value={c.id}>{c.name}{c.phone ? ` (${c.phone})` : ''}</option>
            ))}
          </select>
        </div>

        {/* Market order selector */}
        {mode === 'order' && partyId && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">অর্ডার নির্বাচন করুন</label>
            {ordersLoading ? (
              <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-gray-400 border border-gray-200 rounded-xl">
                <span className="w-4 h-4 border-2 border-green-500 border-t-transparent rounded-full animate-spin inline-block" /> লোড হচ্ছে…
              </div>
            ) : orders.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-gray-400 border border-gray-200 rounded-xl">এই ক্রেতার কোনো খোলা অর্ডার নেই</div>
            ) : (
              <select value={orderId} onChange={e => setOrderId(e.target.value)} className={selectCls}>
                <option value="">— অর্ডার নির্বাচন করুন —</option>
                {orders.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.order_no} — {o.total_remaining_kg.toLocaleString()} KG বাকি ({o.order_date})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Product rows */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold text-gray-500">পণ্যসমূহ</label>
            {filledLines.length > 0 && (
              <span className="text-xs font-semibold text-green-700">{filledLines.length}টি · {totalKg.toLocaleString()} KG</span>
            )}
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => {
              const stock      = stockMap[line.productId] ?? null
              const kg         = lineKg(line)
              const net        = lineNet(line)
              const remaining  = stock !== null ? stock - kg : null
              const lowStock   = remaining !== null && remaining < 0

              return (
                <div key={line.uid} className={`bg-white rounded-2xl border shadow-sm p-3 ${lowStock ? 'border-red-300' : 'border-gray-200'}`}>
                  {/* Row header */}
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-gray-400">#{idx + 1}</span>
                    {lines.length > 1 && (
                      <button onClick={() => removeLine(line.uid)} className="text-red-400 text-xs font-semibold active:text-red-700">✕ সরান</button>
                    )}
                  </div>

                  {/* Product selector */}
                  <select value={line.productId}
                    onChange={e => updateLine(line.uid, { productId: e.target.value, bundles: '', kg: '' })}
                    className={selectCls + ' mb-2'}>
                    <option value="">— পণ্য নির্বাচন করুন —</option>
                    {products.map(p => (
                      <option key={p.id} value={p.id}>{p.name}{p.size ? ` (${p.size})` : ''}</option>
                    ))}
                  </select>

                  {/* Stock chip */}
                  {line.productId && (
                    <div className={`flex items-center gap-2 mb-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      stock === null ? 'bg-gray-50 text-gray-400'
                      : lowStock ? 'bg-red-50 text-red-600 border border-red-200'
                      : stock < 500 ? 'bg-orange-50 text-orange-600'
                      : 'bg-green-50 text-green-700'
                    }`}>
                      <span>📦 স্টক:</span>
                      {stock === null
                        ? 'লোড হচ্ছে…'
                        : <>
                            <span>{Math.floor(stock / KG_PER_BUNDLE)} বান্ডেল + {(stock % KG_PER_BUNDLE).toFixed(0)} KG</span>
                            <span className="text-gray-400">({stock.toLocaleString()} KG)</span>
                          </>}
                      {remaining !== null && kg > 0 && (
                        <span className={`ml-auto font-bold ${lowStock ? 'text-red-600' : 'text-green-600'}`}>
                          → {remaining.toFixed(0)} KG বাকি
                        </span>
                      )}
                    </div>
                  )}

                  {/* Bundle + KG inputs */}
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">বান্ডেল (×{KG_PER_BUNDLE} KG)</label>
                      <input type="number" inputMode="decimal" placeholder="0"
                        value={line.bundles}
                        onChange={e => handleBundleChange(line.uid, e.target.value)}
                        className={inputCls} />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">KG</label>
                      <input type="number" inputMode="decimal" placeholder="0"
                        value={line.kg}
                        onChange={e => handleKgChange(line.uid, e.target.value)}
                        className={inputCls} />
                    </div>
                  </div>

                  {/* Rate + discount */}
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">রেট (৳/KG)</label>
                      <input type="number" inputMode="decimal" placeholder="0.00"
                        value={line.rate}
                        disabled={line.ratePending}
                        onChange={e => updateLine(line.uid, { rate: e.target.value })}
                        className={inputCls + (line.ratePending ? ' bg-gray-100 text-gray-400' : '')} />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">ছাড় (৳)</label>
                      <input type="number" inputMode="decimal" placeholder="0"
                        value={line.discount}
                        onChange={e => updateLine(line.uid, { discount: e.target.value })}
                        className={inputCls} />
                    </div>
                  </div>

                  {/* Rate pending toggle */}
                  <label className="flex items-center gap-2 cursor-pointer select-none mb-1">
                    <input type="checkbox" checked={line.ratePending}
                      onChange={e => updateLine(line.uid, { ratePending: e.target.checked, rate: '' })}
                      className="w-4 h-4 accent-orange-500" />
                    <span className="text-xs text-orange-600 font-medium">রেট বাকি (এখন অজানা)</span>
                  </label>

                  {/* Line total */}
                  {kg > 0 && (
                    <div className="mt-2 pt-2 border-t border-gray-100 flex justify-between items-center">
                      <span className="text-xs text-gray-500">
                        {Math.floor(kg / KG_PER_BUNDLE) > 0 && `${Math.floor(kg / KG_PER_BUNDLE)} বান্ডেল`}
                        {kg % KG_PER_BUNDLE > 0 && ` + ${(kg % KG_PER_BUNDLE).toFixed(1)} KG`}
                        {Math.floor(kg / KG_PER_BUNDLE) === 0 && `${kg} KG`}
                        {!line.ratePending && line.rate && ` × ৳${line.rate}`}
                      </span>
                      <span className={`text-sm font-bold ${line.ratePending ? 'text-orange-500' : 'text-green-700'}`}>
                        {line.ratePending ? 'রেট বাকি' : net !== null ? formatBDT(net) : '—'}
                      </span>
                    </div>
                  )}

                  {/* Low stock warning */}
                  {lowStock && (
                    <div className="mt-2 bg-red-50 rounded-lg px-3 py-1.5 text-xs text-red-600 font-semibold">
                      ⚠ স্টক কম — {Math.abs(remaining!).toFixed(0)} KG ঘাটতি
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Add more button */}
          <button onClick={() => setLines(prev => [...prev, newLine()])}
            className="mt-3 w-full border-2 border-dashed border-green-300 rounded-2xl py-3.5 flex items-center justify-center gap-2 text-sm text-green-700 font-semibold active:bg-green-50 transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            আরও পণ্য যোগ করুন
          </button>
        </div>

        {/* Payment section */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 space-y-3">
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">পেমেন্ট তথ্য</p>

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">নগদ প্রাপ্তির মাধ্যম — ঐচ্ছিক</label>
            <select value={payAccountId} onChange={e => setPayAccountId(e.target.value)} className={selectCls}>
              <option value="">— বাকিতে / খাতায় (নগদ নয়) —</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>

          {payAccountId && (
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">নগদ প্রাপ্তি (৳)</label>
              <input type="number" inputMode="decimal" placeholder="০"
                value={receivedAmount} onChange={e => setReceivedAmount(e.target.value)}
                className={inputCls} />
              {grossAmount > 0 && received > 0 && (
                <div className="mt-1.5 flex justify-between text-xs">
                  <span className="text-gray-500">বিল: {formatBDT(grossAmount)}</span>
                  <span className={netDue > 0 ? 'text-red-600 font-semibold' : 'text-green-600 font-semibold'}>
                    {netDue > 0 ? `বাকি: ${formatBDT(netDue)}` : 'সম্পূর্ণ পরিশোধ'}
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">বিবরণ / চালান রেফারেন্স — ঐচ্ছিক</label>
            <textarea rows={2} placeholder="চালান নম্বর, গন্তব্য, মন্তব্য…"
              value={description} onChange={e => setDescription(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-400 resize-none" />
          </div>
        </div>

        {/* Summary */}
        {filledLines.length > 0 && (
          <div className="bg-green-700 rounded-2xl px-4 py-4 text-white">
            <p className="text-xs text-green-200 font-semibold uppercase tracking-wide mb-3">বিক্রয় সারসংক্ষেপ</p>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="text-center">
                <p className="text-xs text-green-200">পণ্য</p>
                <p className="text-lg font-black">{filledLines.length}টি</p>
              </div>
              <div className="text-center border-x border-green-600">
                <p className="text-xs text-green-200">বান্ডেল</p>
                <p className="text-lg font-black">{totalBundles}</p>
                {looseKg > 0 && <p className="text-xs text-green-300">+{looseKg.toFixed(0)} KG</p>}
              </div>
              <div className="text-center">
                <p className="text-xs text-green-200">মোট KG</p>
                <p className="text-lg font-black">{totalKg.toLocaleString()}</p>
              </div>
            </div>
            <div className="border-t border-green-600 pt-3 space-y-1.5">
              {totalDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-green-200">ছাড়</span>
                  <span className="text-orange-300">− {formatBDT(totalDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black">
                <span className="text-green-100">নেট বিল {hasPending ? '(আংশিক)' : ''}</span>
                <span>{formatBDT(grossAmount)}</span>
              </div>
              {received > 0 && (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-green-200">নগদ প্রাপ্তি</span>
                    <span className="text-green-300">+ {formatBDT(received)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold border-t border-green-600 pt-1.5">
                    <span className="text-green-100">বাকি / খাতায়</span>
                    <span className={netDue > 0 ? 'text-red-300' : 'text-green-300'}>{formatBDT(Math.max(0, netDue))}</span>
                  </div>
                </>
              )}
              {hasPending && (
                <p className="text-xs text-orange-300 mt-1">⚠ {pendingCount}টি পণ্যের রেট এখনো নির্ধারিত হয়নি</p>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      {/* Sticky bottom button */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button onClick={handleReview} disabled={!online || success}
          className="w-full h-12 bg-green-700 text-white font-bold text-base rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 active:bg-green-800">
          {success
            ? <><svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg> সংরক্ষিত</>
            : filledLines.length > 0
              ? `পর্যালোচনা করুন — ${formatBDT(grossAmount)} →`
              : 'পণ্য যোগ করুন'}
        </button>
      </div>
    </div>
  )
}
