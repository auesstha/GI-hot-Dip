/**
 * SmartPurchaseForm — Unified Purchase Entry
 * Replaces: CashbookForm?type=purchase, PurchaseMultiForm
 * Features: Multi-product, Live stock, Pending rate, Cost center, Payment summary
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

interface Supplier    { id: string; name: string; phone: string | null }
interface ProductOpt  { id: string; code: string; name: string; size: string | null; type: string; unit: string }
interface Account     { id: string; name: string }
interface CostCenter  { id: string; name: string }

interface StockRow    { product_id: string; factory_stock: number }

const KG_PER_BUNDLE = 50

interface LineItem {
  uid:          number
  productId:    string
  qty:          string   // in product unit (KG for wire)
  bundles:      string   // for GI/BW wire only
  rate:         string
  ratePending:  boolean
  discount:     string
  costCenterId: string
}

let _uid = 1
function newLine(partial?: Partial<LineItem>): LineItem {
  return { uid: _uid++, productId: '', qty: '', bundles: '', rate: '', ratePending: false, discount: '', costCenterId: '', ...partial }
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

async function nextBillNo(date: string) {
  const prefix = 'BILL-' + date.replace(/-/g, '') + '-'
  const { data } = await supabase.from('transactions').select('reference')
    .like('reference', prefix + '%').order('reference', { ascending: false }).limit(1).maybeSingle()
  const last = (data as { reference: string } | null)?.reference
  const seq  = last ? parseInt(last.slice(prefix.length)) + 1 : 1
  return prefix + String(seq).padStart(4, '0')
}

// Bundle input only for GI/Jhar wire — black wire is purchased by KG, no bundle counting
function isBundleType(type: string) {
  return ['gi_wire','jhar_wire'].includes(type)
}

function lineQty(l: LineItem, product?: ProductOpt): number {
  // For bundle-type products: if bundles entered, use bundles × 50; else use qty directly
  if (product && isBundleType(product.type) && l.bundles) {
    return (parseFloat(l.bundles) || 0) * KG_PER_BUNDLE
  }
  return parseFloat(l.qty) || 0
}

function lineNet(l: LineItem, product?: ProductOpt): number | null {
  if (l.ratePending) return null
  const qty  = lineQty(l, product)
  const rate = parseFloat(l.rate) || 0
  const disc = parseFloat(l.discount) || 0
  if (!qty || !rate) return null
  return qty * rate - disc
}

const inputCls  = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent'
const selectCls = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent'

// ── Component ─────────────────────────────────────────────────────────────────

export default function SmartPurchaseForm() {
  const navigate       = useNavigate()
  const { profile }    = useAuth()
  const online         = useOnline()
  const isAdmin        = profile?.role === 'super_admin' || profile?.role === 'admin'
  const today          = todayDhaka()

  // ── Header fields ──────────────────────────────────────────────────────────
  const [entryDate,       setEntryDate]       = useState(today)
  const [partyId,         setPartyId]         = useState('')
  const [challanNo,       setChallanNo]       = useState('')
  const [payAccountId,    setPayAccountId]    = useState('')
  const [paidAmount,      setPaidAmount]      = useState('')
  const [defaultCCId,     setDefaultCCId]     = useState('')
  const [description,     setDescription]     = useState('')
  const [closedUpTo,      setClosedUpTo]      = useState<string | null>(null)

  // ── Lines ──────────────────────────────────────────────────────────────────
  const [lines, setLines] = useState<LineItem[]>([newLine()])

  // ── Lookup data ────────────────────────────────────────────────────────────
  const [suppliers,     setSuppliers]     = useState<Supplier[]>([])
  const [products,      setProducts]      = useState<ProductOpt[]>([])
  const [accounts,      setAccounts]      = useState<Account[]>([])
  const [costCenters,   setCostCenters]   = useState<CostCenter[]>([])
  const [stockMap,      setStockMap]      = useState<Record<string, number>>({})
  const [supplierSearch, setSupplierSearch] = useState('')
  const [advanceBalance, setAdvanceBalance] = useState<number | null>(null)

  // ── UI state ───────────────────────────────────────────────────────────────
  const [showConfirm, setShowConfirm] = useState(false)
  const [billNo,      setBillNo]      = useState<string | null>(null)
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [success,     setSuccess]     = useState(false)

  // ── Load master data ───────────────────────────────────────────────────────
  useEffect(() => {
    async function load() {
      const [{ data: sup }, { data: prd }, { data: acc }, { data: cc }, { data: bc }] = await Promise.all([
        supabase.from('parties').select('id,name,phone').eq('type','supplier').eq('status','active').order('name'),
        supabase.from('products').select('id,code,name,size,type,unit').eq('status','active').order('type').order('name'),
        supabase.from('payment_accounts').select('id,name').eq('status','active').order('name'),
        supabase.from('cost_centers').select('id,name').eq('status','active').order('name'),
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to',{ascending:false}).limit(1).maybeSingle(),
      ])
      setSuppliers((sup ?? []) as Supplier[])
      setProducts((prd ?? []) as ProductOpt[])
      setAccounts((acc ?? []) as Account[])
      setCostCenters((cc ?? []) as CostCenter[])
      if (bc) setClosedUpTo((bc as {closed_up_to:string}).closed_up_to)
    }
    load()
  }, [])

  // ── Supplier advance balance ──────────────────────────────────────────────
  useEffect(() => {
    if (!partyId) { setAdvanceBalance(null); return }
    supabase.from('v_supplier_ledger')
      .select('advance_balance')
      .eq('party_id', partyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setAdvanceBalance((data as {advance_balance: number}).advance_balance ?? 0)
        else setAdvanceBalance(0)
      })
  }, [partyId])

  // ── Live stock per selected product ───────────────────────────────────────
  const refreshStock = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return
    const { data } = await supabase.from('v_product_stock')
      .select('product_id,factory_stock').in('product_id', ids)
    const map: Record<string, number> = {}
    for (const r of (data ?? [])) map[(r as StockRow).product_id] = (r as StockRow).factory_stock
    setStockMap(prev => ({ ...prev, ...map }))
  }, [])

  const selectedIds = lines.map(l => l.productId).filter(Boolean)
  useEffect(() => {
    if (selectedIds.length > 0) refreshStock(selectedIds)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds.join(',')])

  // ── Line helpers ───────────────────────────────────────────────────────────
  function updateLine(uid: number, patch: Partial<LineItem>) {
    setLines(prev => prev.map(l => l.uid === uid ? { ...l, ...patch } : l))
  }
  function removeLine(uid: number) {
    setLines(prev => prev.length > 1 ? prev.filter(l => l.uid !== uid) : prev)
  }
  function handleBundleChange(uid: number, val: string) {
    const bundles = parseFloat(val) || 0
    updateLine(uid, { bundles: val, qty: bundles > 0 ? String(bundles * KG_PER_BUNDLE) : '' })
  }
  function handleQtyChange(uid: number, val: string, product?: ProductOpt) {
    if (product && isBundleType(product.type)) {
      const kg = parseFloat(val) || 0
      updateLine(uid, { qty: val, bundles: Math.floor(kg / KG_PER_BUNDLE) > 0 ? String(Math.floor(kg / KG_PER_BUNDLE)) : '' })
    } else {
      updateLine(uid, { qty: val, bundles: '' })
    }
  }

  // ── Totals ─────────────────────────────────────────────────────────────────
  const filledLines   = lines.filter(l => l.productId && lineQty(l, products.find(p=>p.id===l.productId)) > 0)
  const confirmedNet  = filledLines.reduce((s,l) => s + (lineNet(l, products.find(p=>p.id===l.productId)) ?? 0), 0)
  const totalDiscount = filledLines.reduce((s,l) => s + (parseFloat(l.discount) || 0), 0)
  const pendingCount  = filledLines.filter(l => l.ratePending).length
  const paid          = parseFloat(paidAmount) || 0
  const outstanding   = confirmedNet - paid
  const totalKg       = filledLines.filter(l => {
    const p = products.find(x=>x.id===l.productId)
    return p?.unit === 'KG'
  }).reduce((s,l) => s + lineQty(l, products.find(p=>p.id===l.productId)), 0)

  // ── Validation ─────────────────────────────────────────────────────────────
  function validate(): string | null {
    if (!online)      return 'ইন্টারনেট সংযোগ নেই'
    if (!entryDate)   return 'তারিখ দিন'
    if (!isAdmin && entryDate !== today) return 'আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না'
    if (entryDate > today) return 'ভবিষ্যতের তারিখে এন্ট্রি করা যাবে না'
    if (closedUpTo && entryDate <= closedUpTo) return `বই বন্ধ আছে (${closedUpTo} পর্যন্ত)`
    if (!partyId)     return 'সরবরাহকারী নির্বাচন করুন'
    if (filledLines.length === 0) return 'কমপক্ষে একটি পণ্যের পরিমাণ দিন'
    for (const l of filledLines) {
      if (!l.ratePending && !l.rate) {
        const pName = products.find(p=>p.id===l.productId)?.name ?? ''
        return `"${pName}" — রেট দিন অথবা "রেট বাকি" চেক করুন`
      }
    }
    const pIds = filledLines.map(l => l.productId)
    if (new Set(pIds).size !== pIds.length) return 'একই পণ্য দুইবার দেওয়া যাবে না'
    if (paid > confirmedNet && confirmedNet > 0) return `পরিশোধ (${formatBDT(paid)}) বিলের চেয়ে বেশি হতে পারে না`
    return null
  }

  async function handleReview() {
    setError(null)
    const err = validate()
    if (err) { setError(err); return }
    const bn = await nextBillNo(entryDate)
    setBillNo(bn)
    setShowConfirm(true)
  }

  // ── Submit ─────────────────────────────────────────────────────────────────
  async function handleSubmit() {
    if (!profile || !billNo) return
    setError(null); setSaving(true)
    try {
      const rows = filledLines.map(l => {
        const prd = products.find(p => p.id === l.productId)
        const qty = lineQty(l, prd)
        return {
          entry_date:         entryDate,
          entry_type:         'purchase',
          created_by:         profile.id,
          party_id:           partyId,
          product_id:         l.productId,
          qty_in_kg:          qty,
          qty_out_kg:         0,
          rate:               (!l.ratePending && l.rate) ? parseFloat(l.rate) : null,
          discount:           parseFloat(l.discount) || 0,
          rate_status:        l.ratePending ? 'pending' : 'confirmed',
          payment_account_id: null,  // cash recorded separately below
          cost_center_id:     l.costCenterId || defaultCCId || null,
          description:        description || (challanNo ? `চালান: ${challanNo}` : null),
          reference:          billNo,
          bundle_count:       prd && isBundleType(prd.type) ? Math.floor(qty / KG_PER_BUNDLE) : 0,
          amount_input:       null,
        }
      })

      const { data: inserted, error: insErr } = await supabase.from('transactions').insert(rows).select('id')
      if (insErr) throw insErr

      // Cash payment: record purchase_payment
      if (paid > 0 && payAccountId) {
        const { error: pyErr } = await supabase.from('transactions').insert({
          entry_date:         entryDate,
          entry_type:         'purchase_payment',
          created_by:         profile.id,
          party_id:           partyId,
          payment_account_id: payAccountId,
          amount_input:       paid,
          description:        `নগদ পরিশোধ — ${billNo}`,
          reference:          billNo,
          qty_in_kg:          0,
          qty_out_kg:         0,
        })
        if (pyErr) throw pyErr
      }

      // Audit log
      await supabase.from('audit_log').insert(
        (inserted ?? []).map((r: { id: string }, i: number) => ({
          performed_by: profile.id,
          action:       'create_purchase',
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

  const supplierName    = suppliers.find(s => s.id === partyId)?.name ?? '—'
  const isBackdate      = entryDate !== today
  const filteredSuppliers = supplierSearch
    ? suppliers.filter(s => s.name.toLowerCase().includes(supplierSearch.toLowerCase()))
    : suppliers

  // ── Type label ────────────────────────────────────────────────────────────
  function typeLabel(type: string) {
    const map: Record<string,string> = {
      gi_wire: 'GI তার', black_wire: 'BW তার', black_wire_pora: 'পোড়া BW',
      jhar_wire: 'ঝার তার', scrap: 'স্ক্র্যাপ',
    }
    return map[type] ?? type
  }

  // ── Confirm screen ─────────────────────────────────────────────────────────
  if (showConfirm && billNo) {
    return (
      <div className="min-h-screen bg-gray-50 pb-32">
        <div className="bg-red-700 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
          <button onClick={() => setShowConfirm(false)} className="text-white/70 active:text-white">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-lg font-bold flex-1">ক্রয় নিশ্চিত করুন</h1>
        </div>

        <div className="px-4 py-4 space-y-3">
          {/* Invoice header */}
          <div className="bg-red-700 rounded-2xl px-4 py-4">
            <div className="flex items-center justify-between mb-2">
              <div>
                <p className="text-xs text-red-200">বিল নম্বর</p>
                <p className="text-xl font-black text-white tracking-wide">{billNo}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-red-200">তারিখ</p>
                <p className="text-sm font-bold text-white">{entryDate}</p>
              </div>
            </div>
            <div className="pt-2 border-t border-red-600">
              <p className="text-xs text-red-200">সরবরাহকারী</p>
              <p className="text-base font-bold text-white">{supplierName}</p>
              {challanNo && <p className="text-xs text-red-300 mt-0.5">চালান: {challanNo}</p>}
            </div>
          </div>

          {/* Product lines */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-100 flex justify-between">
              <p className="text-xs font-bold text-gray-500 uppercase">পণ্যসমূহ ({filledLines.length}টি)</p>
              {totalKg > 0 && <p className="text-xs font-bold text-gray-500">{totalKg.toLocaleString()} KG মোট</p>}
            </div>
            {filledLines.map((l, i) => {
              const prd  = products.find(p => p.id === l.productId)
              const qty  = lineQty(l, prd)
              const net  = lineNet(l, prd)
              const bun  = prd && isBundleType(prd.type) ? Math.floor(qty / KG_PER_BUNDLE) : 0
              const lkgr = qty % KG_PER_BUNDLE
              const cc   = costCenters.find(c => c.id === (l.costCenterId || defaultCCId))
              return (
                <div key={l.uid} className={`px-4 py-3 ${i > 0 ? 'border-t border-gray-100' : ''}`}>
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-gray-800 truncate">{prd?.name ?? '—'}</p>
                      <div className="flex flex-wrap gap-2 mt-0.5">
                        {bun > 0 && <span className="text-xs text-gray-500">{bun} বান্ডেল{lkgr > 0 ? ` + ${lkgr.toFixed(0)} KG` : ''}</span>}
                        {bun === 0 && <span className="text-xs text-gray-500">{qty.toLocaleString()} {prd?.unit ?? 'KG'}</span>}
                        {!l.ratePending && l.rate && <span className="text-xs text-gray-500">× ৳{l.rate}/{prd?.unit ?? 'KG'}</span>}
                        {parseFloat(l.discount) > 0 && <span className="text-xs text-gray-500">ছাড় ৳{l.discount}</span>}
                        {cc && <span className="text-xs text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full">{cc.name}</span>}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      {net !== null
                        ? <span className="text-sm font-bold text-red-700">{formatBDT(net)}</span>
                        : <span className="text-xs font-semibold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full">রেট বাকি</span>}
                    </div>
                  </div>
                </div>
              )
            })}
            <div className="border-t-2 border-gray-100 bg-red-50">
              {totalDiscount > 0 && (
                <div className="flex justify-between px-4 py-2 border-b border-red-100">
                  <span className="text-xs text-gray-500">মোট ছাড়</span>
                  <span className="text-xs font-semibold text-orange-600">− {formatBDT(totalDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between px-4 py-3">
                <div>
                  <span className="text-sm font-bold text-gray-700">নেট বিল</span>
                  {pendingCount > 0 && <p className="text-xs text-orange-500 mt-0.5">* {pendingCount}টি রেট বাকি বাদে</p>}
                </div>
                <span className="text-xl font-black text-red-700">{formatBDT(confirmedNet)}</span>
              </div>
            </div>
          </div>

          {/* Payment summary */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm divide-y divide-gray-100 overflow-hidden">
            {paid > 0 && payAccountId && (
              <div className="flex justify-between px-4 py-3">
                <span className="text-xs text-gray-500">নগদ পরিশোধ ({accounts.find(a=>a.id===payAccountId)?.name})</span>
                <span className="text-sm font-bold text-green-700">− {formatBDT(paid)}</span>
              </div>
            )}
            <div className="flex justify-between px-4 py-3">
              <span className="text-sm font-semibold text-gray-700">
                {paid > 0 ? 'বাকি দেনা' : 'বাকিতে (ক্রেডিট)'}
              </span>
              <span className={`text-sm font-black ${outstanding > 0 ? 'text-red-600' : 'text-green-600'}`}>
                {formatBDT(Math.max(0, outstanding))}
              </span>
            </div>
            {advanceBalance !== null && advanceBalance > 0 && (
              <div className="flex justify-between px-4 py-2 bg-blue-50">
                <span className="text-xs text-blue-600">সরবরাহকারীর অগ্রিম ব্যালেন্স</span>
                <span className="text-xs font-bold text-blue-700">{formatBDT(advanceBalance)}</span>
              </div>
            )}
          </div>

          {pendingCount > 0 && (
            <div className="bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3">
              <p className="text-sm font-semibold text-orange-700">⚠ {pendingCount}টি পণ্যের রেট বাকি</p>
              <p className="text-xs text-orange-500 mt-1">সেভ করার পরে "রেট বাকি" পেজ থেকে রেট নির্ধারণ করুন।</p>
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
            className="flex-1 h-12 rounded-xl bg-red-700 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 active:bg-red-800">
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
      <div className="bg-red-700 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-black leading-tight">পণ্য ক্রয় — Smart Purchase</h1>
            <p className="text-xs text-red-200 mt-0.5">
              {filledLines.length > 0 ? `${filledLines.length}টি পণ্য · ${totalKg.toLocaleString()} KG` : 'সরবরাহকারী ও পণ্য নির্বাচন করুন'}
            </p>
          </div>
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

        {/* Supplier */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1.5">সরবরাহকারী</label>
          {suppliers.length > 8 && (
            <input type="search" placeholder="নাম দিয়ে খুঁজুন…" value={supplierSearch}
              onChange={e => setSupplierSearch(e.target.value)}
              className={inputCls + ' mb-2'} />
          )}
          <select value={partyId} onChange={e => setPartyId(e.target.value)} className={selectCls}>
            <option value="">— সরবরাহকারী নির্বাচন করুন —</option>
            {filteredSuppliers.map(s => (
              <option key={s.id} value={s.id}>{s.name}{s.phone ? ` (${s.phone})` : ''}</option>
            ))}
          </select>
          {advanceBalance !== null && advanceBalance > 0 && (
            <p className="text-xs text-blue-600 mt-1 font-semibold">
              এই সরবরাহকারীর অগ্রিম ব্যালেন্স: {formatBDT(advanceBalance)}
            </p>
          )}
        </div>

        {/* Challan + Default cost center */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">সরবরাহকারীর চালান নং</label>
            <input type="text" placeholder="চালান নম্বর…" value={challanNo}
              onChange={e => setChallanNo(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">ডিফল্ট কস্ট সেন্টার</label>
            <select value={defaultCCId} onChange={e => setDefaultCCId(e.target.value)} className={selectCls}>
              <option value="">— নির্বাচন করুন —</option>
              {costCenters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>

        {/* Product rows */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold text-gray-500">পণ্যসমূহ</label>
            {filledLines.length > 0 && (
              <span className="text-xs font-semibold text-red-700">{filledLines.length}টি যোগ</span>
            )}
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => {
              const prd      = products.find(p => p.id === line.productId)
              const isBundle = prd ? isBundleType(prd.type) : false
              const qty      = lineQty(line, prd)
              const net      = lineNet(line, prd)
              const stock    = stockMap[line.productId] ?? null
              const afterPurchase = stock !== null ? stock + qty : null

              return (
                <div key={line.uid} className="bg-white border border-gray-200 rounded-2xl p-3 shadow-sm">
                  {/* Row header */}
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-gray-400">#{idx + 1}</span>
                    {lines.length > 1 && (
                      <button onClick={() => removeLine(line.uid)} className="text-red-400 text-xs font-semibold active:text-red-700">✕ সরান</button>
                    )}
                  </div>

                  {/* Product selector — grouped by type */}
                  <select value={line.productId}
                    onChange={e => updateLine(line.uid, { productId: e.target.value, qty: '', bundles: '' })}
                    className={selectCls + ' mb-2'}>
                    <option value="">— পণ্য নির্বাচন করুন —</option>
                    {['gi_wire','black_wire','black_wire_pora','jhar_wire','scrap'].map(type => {
                      const group = products.filter(p => p.type === type)
                      if (group.length === 0) return null
                      return (
                        <optgroup key={type} label={typeLabel(type)}>
                          {group.map(p => (
                            <option key={p.id} value={p.id}>{p.name}{p.size ? ` — ${p.size}` : ''}</option>
                          ))}
                        </optgroup>
                      )
                    })}
                    {/* Other products not in above types */}
                    {(() => {
                      const other = products.filter(p => !['gi_wire','black_wire','black_wire_pora','jhar_wire','scrap'].includes(p.type))
                      if (other.length === 0) return null
                      return (
                        <optgroup label="অন্যান্য">
                          {other.map(p => <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}
                        </optgroup>
                      )
                    })()}
                  </select>

                  {/* Stock chip */}
                  {line.productId && (
                    <div className={`flex items-center gap-2 mb-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      stock === null ? 'bg-gray-50 text-gray-400' : 'bg-blue-50 text-blue-700'
                    }`}>
                      <span>📦 বর্তমান স্টক:</span>
                      {stock === null ? 'লোড হচ্ছে…' : (
                        <>
                          <span>{isBundle ? `${Math.floor(stock / KG_PER_BUNDLE)} বান্ডেল` : `${stock.toLocaleString()} ${prd?.unit ?? 'KG'}`}</span>
                          {afterPurchase !== null && qty > 0 && (
                            <span className="ml-auto text-green-700">→ ক্রয়ের পর: {isBundle ? `${Math.floor(afterPurchase / KG_PER_BUNDLE)} বান্ডেল` : `${afterPurchase.toLocaleString()} ${prd?.unit ?? 'KG'}`}</span>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Qty inputs: bundles + KG for GI/Jhar only; plain KG for black wire & others */}
                  {isBundle ? (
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
                          value={line.qty}
                          onChange={e => handleQtyChange(line.uid, e.target.value, prd)}
                          className={inputCls} />
                      </div>
                    </div>
                  ) : (
                    <div className="mb-2">
                      <label className="block text-xs text-gray-400 mb-1">KG</label>
                      <input type="number" inputMode="decimal" placeholder="0"
                        value={line.qty}
                        onChange={e => updateLine(line.uid, { qty: e.target.value })}
                        className={inputCls} />
                    </div>
                  )}

                  {/* Rate + discount */}
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">রেট (৳/{prd?.unit ?? 'KG'})</label>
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

                  {/* Rate pending + cost center */}
                  <div className="flex items-center gap-4 mb-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={line.ratePending}
                        onChange={e => updateLine(line.uid, { ratePending: e.target.checked, rate: '' })}
                        className="w-4 h-4 accent-orange-500" />
                      <span className="text-xs text-orange-600 font-medium">রেট বাকি</span>
                    </label>
                    {costCenters.length > 0 && (
                      <select
                        value={line.costCenterId}
                        onChange={e => updateLine(line.uid, { costCenterId: e.target.value })}
                        className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-red-300">
                        <option value="">{defaultCCId ? costCenters.find(c=>c.id===defaultCCId)?.name ?? 'কস্ট সেন্টার' : '— কস্ট সেন্টার —'}</option>
                        {costCenters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    )}
                  </div>

                  {/* Line total */}
                  {qty > 0 && (
                    <div className="mt-2 pt-2 border-t border-gray-100 flex justify-between items-center">
                      <span className="text-xs text-gray-500">
                        {isBundle && Math.floor(qty / KG_PER_BUNDLE) > 0
                          ? `${Math.floor(qty / KG_PER_BUNDLE)} বান্ডেল${qty % KG_PER_BUNDLE > 0 ? ` + ${(qty % KG_PER_BUNDLE).toFixed(0)} KG` : ''}`
                          : `${qty.toLocaleString()} ${prd?.unit ?? 'KG'}`}
                        {!line.ratePending && line.rate && ` × ৳${line.rate}`}
                      </span>
                      <span className={`text-sm font-bold ${line.ratePending ? 'text-orange-500' : 'text-red-700'}`}>
                        {line.ratePending ? 'রেট বাকি' : net !== null ? formatBDT(net) : '—'}
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Add more */}
          <button onClick={() => setLines(prev => [...prev, newLine()])}
            className="mt-3 w-full border-2 border-dashed border-red-300 rounded-2xl py-3.5 flex items-center justify-center gap-2 text-sm text-red-700 font-semibold active:bg-red-50 transition-colors">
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
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">নগদ পরিশোধের মাধ্যম — ঐচ্ছিক</label>
            <select value={payAccountId} onChange={e => setPayAccountId(e.target.value)} className={selectCls}>
              <option value="">— বাকিতে / ক্রেডিট (নগদ নয়) —</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>

          {payAccountId && (
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">এখন পরিশোধ (৳)</label>
              <input type="number" inputMode="decimal" placeholder="০"
                value={paidAmount} onChange={e => setPaidAmount(e.target.value)}
                className={inputCls} />
              {confirmedNet > 0 && paid > 0 && (
                <div className="mt-1.5 flex justify-between text-xs">
                  <span className="text-gray-500">বিল: {formatBDT(confirmedNet)}</span>
                  <span className={outstanding > 0 ? 'text-red-600 font-semibold' : 'text-green-600 font-semibold'}>
                    {outstanding > 0 ? `বাকি: ${formatBDT(outstanding)}` : 'সম্পূর্ণ পরিশোধ'}
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1.5">বিবরণ / নোট — ঐচ্ছিক</label>
            <textarea rows={2} placeholder="অতিরিক্ত তথ্য, পণ্যের বিবরণ…"
              value={description} onChange={e => setDescription(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-400 resize-none" />
          </div>
        </div>

        {/* Summary */}
        {filledLines.length > 0 && (
          <div className="bg-red-700 rounded-2xl px-4 py-4 text-white">
            <p className="text-xs text-red-200 font-semibold uppercase tracking-wide mb-3">ক্রয় সারসংক্ষেপ</p>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="text-center">
                <p className="text-xs text-red-200">পণ্য</p>
                <p className="text-lg font-black">{filledLines.length}টি</p>
              </div>
              <div className="text-center border-x border-red-600">
                <p className="text-xs text-red-200">মোট KG</p>
                <p className="text-lg font-black">{totalKg.toLocaleString()}</p>
              </div>
              <div className="text-center">
                <p className="text-xs text-red-200">রেট বাকি</p>
                <p className="text-lg font-black">{pendingCount}টি</p>
              </div>
            </div>
            <div className="border-t border-red-600 pt-3 space-y-1.5">
              {totalDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-red-200">ছাড়</span>
                  <span className="text-orange-300">− {formatBDT(totalDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-black">
                <span className="text-red-100">নেট বিল {pendingCount > 0 ? '(আংশিক)' : ''}</span>
                <span>{formatBDT(confirmedNet)}</span>
              </div>
              {paid > 0 && (
                <>
                  <div className="flex justify-between text-sm">
                    <span className="text-red-200">এখন পরিশোধ</span>
                    <span className="text-green-300">− {formatBDT(paid)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold border-t border-red-600 pt-1.5">
                    <span className="text-red-100">বাকি দেনা</span>
                    <span className={outstanding > 0 ? 'text-orange-300' : 'text-green-300'}>{formatBDT(Math.max(0, outstanding))}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      {/* Sticky bottom */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button onClick={handleReview} disabled={!online || success}
          className="w-full h-12 bg-red-700 text-white font-bold text-base rounded-xl flex items-center justify-center gap-2 disabled:opacity-60 active:bg-red-800">
          {success
            ? <><svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg> সংরক্ষিত</>
            : filledLines.length > 0
              ? `পর্যালোচনা করুন — ${formatBDT(confirmedNet)} →`
              : 'পণ্য যোগ করুন'}
        </button>
      </div>
    </div>
  )
}
