import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { QRCodeSVG } from 'qrcode.react'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { formatBDT } from '../../utils/formatBDT'
import { ENTRY_TYPE_MAP, type EntryType } from './entryTypes'
import EvidenceAttachment, { type EvidenceItem } from '../../components/evidence/EvidenceAttachment'
import { saveEvidence } from '../../hooks/useEvidence'

type SaveMode = 'standard' | 'save_new' | 'save_similar'

// ─── Types ──────────────────────────────────────────────────────────────────

interface Party { id: string; name: string; type: string }
interface Product { id: string; code: string; name: string; type: string }
interface Material { id: string; name: string; unit: string }
interface ExpenseItem { id: string; name: string; pl_group: string }
interface PaymentAccount { id: string; name: string; type: string }
interface CostCenter { id: string; name: string }

// ─── Helpers ─────────────────────────────────────────────────────────────────

// STRICT PARTY SEPARATION: each entry type maps to ONLY its own party category.
// Never mix customer / supplier / worker names in the same dropdown.
// 'any' is used only for job_work entries (sub-contracted work can be any external party).
const PARTY_TYPE_MAP: Record<string, string[]> = {
  supplier:       ['supplier'],
  customer:       ['customer'],
  worker:         ['worker'],
  outside_labour: ['outside_labour'],
  driver:         ['driver'],
  bhatti_owner:   ['bhatti_owner'],
  lender:         ['lender', 'investor', 'borrower'],
  // job_work: sub-contractors can be supplier, bhatti_owner, or outside_labour — NOT customers or workers
  any:            ['supplier', 'outside_labour', 'bhatti_owner'],
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

// Which entry types use qty_in_kg vs qty_out_kg
const QTY_IN_TYPES = new Set<EntryType>([
  'purchase', 'material_purchase', 'sales_return', 'job_work_return',
])
const QTY_OUT_TYPES = new Set<EntryType>([
  'sale', 'material_issue', 'job_work_issue',
])

// Which entry types show direct amount_input (no qty×rate)
const AMOUNT_ONLY_TYPES = new Set<EntryType>([
  'customer_collection','customer_advance','other_receipt','other_income',
  'opening_balance','loan_received',
  'purchase_payment','supplier_advance','wage_payment','worker_advance',
  'worker_bonus','worker_donation','outside_labour_advance','outside_labour_payment',
  'expense','maintenance_expense','other_expense','loan_installment',
  'other_payment','job_work_payment',
  'purchase_discount','sales_discount','worker_advance_adjustment',
])

// Which entry types show reference field
const REFERENCE_TYPES = new Set<EntryType>([
  'loan_received','loan_installment',
])

const CATEGORY_COLORS: Record<string, string> = {
  receipt:  'bg-green-700',
  payment:  'bg-red-700',
  noncash:  'bg-purple-700',
}

const AMOUNT_TEXT_COLORS: Record<string, string> = {
  receipt:  'text-green-700',
  payment:  'text-red-700',
  noncash:  'text-purple-700',
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function CashbookForm() {
  const navigate   = useNavigate()
  const [params]   = useSearchParams()
  const { profile } = useAuth()
  const online     = useOnline()

  const entryTypeKey = params.get('type') as EntryType | null
  const meta         = entryTypeKey ? ENTRY_TYPE_MAP[entryTypeKey] : null

  // ── Form state ──────────────────────────────────────────────────────────
  const [entryDate,         setEntryDate]         = useState(todayDhaka())
  const [partyId,           setPartyId]           = useState('')
  const [productId,         setProductId]         = useState('')
  const [materialId,        setMaterialId]        = useState('')
  const [expenseItemId,     setExpenseItemId]     = useState('')
  const [qtyInKg,           setQtyInKg]           = useState('')
  const [qtyOutKg,          setQtyOutKg]          = useState('')
  const [rate,              setRate]              = useState('')
  const [ratePending,       setRatePending]       = useState(false)
  const [amountInput,       setAmountInput]       = useState('')
  const [discount,          setDiscount]          = useState('')
  const [paymentAccountId,  setPaymentAccountId]  = useState('')
  const [costCenterId,      setCostCenterId]      = useState('')
  const [description,       setDescription]       = useState('')
  const [reference,         setReference]         = useState('')
  const [bundleCount,       setBundleCount]       = useState('')

  // ── Lookup data ──────────────────────────────────────────────────────────
  const [parties,       setParties]       = useState<Party[]>([])
  const [products,      setProducts]      = useState<Product[]>([])
  const [materials,     setMaterials]     = useState<Material[]>([])
  const [expenseItems,  setExpenseItems]  = useState<ExpenseItem[]>([])
  const [accounts,      setAccounts]      = useState<PaymentAccount[]>([])
  const [costCenters,   setCostCenters]   = useState<CostCenter[]>([])

  // ── UI state ─────────────────────────────────────────────────────────────
  const [cashBalance,     setCashBalance]     = useState<number | null>(null)
  const [closedUpTo,      setClosedUpTo]      = useState<string | null>(null)
  const [showConfirm,     setShowConfirm]     = useState(false)
  const [saving,          setSaving]          = useState(false)
  const [error,           setError]           = useState<string | null>(null)
  const [success,         setSuccess]         = useState(false)
  const [savedTxnNo,      setSavedTxnNo]      = useState<string | null>(null)
  const [photoUrl,        setPhotoUrl]        = useState<string>('')
  // Auto-fill suggestion
  const [rateSuggestion,  setRateSuggestion]  = useState<number | null>(null)
  // Duplicate prevention: once true, block re-submission until form resets
  const submittingRef = useRef(false)

  // ── Paid amount (purchase types only) ───────────────────────────────────
  const [paidAmount,      setPaidAmount]      = useState('')

  // ── Evidence links ───────────────────────────────────────────────────────
  const [evidenceItems,   setEvidenceItems]   = useState<EvidenceItem[]>([])

  // ── Extra costs (purchase types only) ───────────────────────────────────
  interface ExtraCost { _key: string; desc: string; amount: string }
  const [showExtraCosts,  setShowExtraCosts]  = useState(false)
  const [extraCosts,      setExtraCosts]      = useState<ExtraCost[]>([{ _key: '0', desc: '', amount: '' }])

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'
  const today   = todayDhaka()
  const isBackdate = entryDate !== today

  // ── Derived flags ────────────────────────────────────────────────────────
  const showQtyIn    = entryTypeKey ? QTY_IN_TYPES.has(entryTypeKey)  : false
  const showQtyOut   = entryTypeKey ? QTY_OUT_TYPES.has(entryTypeKey) : false
  const showQty      = showQtyIn || showQtyOut || (meta?.needsQty ?? false)
  const showRate     = meta?.needsRate ?? false
  const showAmount   = !showRate || (entryTypeKey ? AMOUNT_ONLY_TYPES.has(entryTypeKey) : false)
  const showDiscount = entryTypeKey === 'sale' || entryTypeKey === 'purchase' || entryTypeKey === 'sales_return'
  const showBundle   = entryTypeKey === 'sale'
  const showReference = entryTypeKey ? REFERENCE_TYPES.has(entryTypeKey) : false
  const showPhoto    = entryTypeKey === 'sale' || entryTypeKey === 'purchase'

  // Purchase-type extras
  const isPurchaseType   = entryTypeKey === 'purchase' || entryTypeKey === 'material_purchase'
  const showPaidAmount   = isPurchaseType && !!paymentAccountId

  // ── Mount: load cash balance + books_closed ──────────────────────────────
  useEffect(() => {
    async function loadMeta() {
      // Cash balance
      const { data: cb } = await supabase
        .from('v_cash_position')
        .select('balance,name')
        .ilike('name', '%cash%')
        .limit(1)
        .maybeSingle()
      if (cb) setCashBalance((cb as { balance: number }).balance ?? null)

      // Books closed
      const { data: bc } = await supabase
        .from('books_closed')
        .select('closed_up_to')
        .order('closed_up_to', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to)
    }
    loadMeta()
  }, [])

  // ── Load lookup data when meta changes ───────────────────────────────────
  const loadLookups = useCallback(async () => {
    if (!meta) return
    const promises: Promise<void>[] = []

    if (meta.needsParty) {
      const types = PARTY_TYPE_MAP[meta.needsParty] ?? []
      promises.push((async () => {
        const { data } = await supabase
          .from('parties').select('id,name,type')
          .in('type', types).eq('status','active').order('name')
        setParties((data ?? []) as Party[])
      })())
    }
    if (meta.needsProduct) {
      promises.push((async () => {
        const { data } = await supabase
          .from('products').select('id,code,name,type')
          .eq('status','active').order('name')
        setProducts((data ?? []) as Product[])
      })())
    }
    if (meta.needsMaterial) {
      promises.push((async () => {
        const { data } = await supabase
          .from('materials').select('id,name,unit')
          .eq('status','active').order('name')
        setMaterials((data ?? []) as Material[])
      })())
    }
    if (meta.needsExpenseItem) {
      promises.push((async () => {
        const { data } = await supabase
          .from('expense_items').select('id,name,pl_group')
          .eq('status','active').order('name')
        setExpenseItems((data ?? []) as ExpenseItem[])
      })())
    }
    if (meta.needsAccount) {
      promises.push((async () => {
        const { data } = await supabase
          .from('payment_accounts').select('id,name,type')
          .eq('status','active').order('name')
        setAccounts((data ?? []) as PaymentAccount[])
      })())
    }
    if (meta.needsCostCenter) {
      promises.push((async () => {
        const { data } = await supabase
          .from('cost_centers').select('id,name')
          .eq('status','active').order('name')
        setCostCenters((data ?? []) as CostCenter[])
      })())
    }
    await Promise.all(promises)
  }, [meta])

  useEffect(() => { loadLookups() }, [loadLookups])

  // ── Pre-fill from URL params after lookups load ──────────────────────────
  // Supports: ?party_id=X &product_id=Y &qty=Z &ref=ORD-... &desc=...
  useEffect(() => {
    const pid    = params.get('party_id')
    const prdId  = params.get('product_id')
    const qty    = params.get('qty')
    const ref    = params.get('ref')
    const desc   = params.get('desc')
    if (pid)   setPartyId(pid)
    if (prdId) setProductId(prdId)
    if (qty)   { showQtyIn ? setQtyInKg(qty) : setQtyOutKg(qty) }
    if (ref)   setReference(ref)
    if (desc)  setDescription(desc)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parties, products])   // runs once after lookups are populated

  // ── Auto-fill: suggest last rate for this party + entry_type + product ──
  useEffect(() => {
    if (!partyId || !entryTypeKey || !showRate) { setRateSuggestion(null); return }
    let cancelled = false
    async function fetchLastRate() {
      let q = supabase
        .from('transactions')
        .select('rate')
        .eq('party_id', partyId)
        .eq('entry_type', entryTypeKey!)
        .eq('is_deleted', false)
        .not('rate', 'is', null)
        .order('entry_date', { ascending: false })
        .limit(1)
      if (productId)  q = q.eq('product_id', productId)
      const { data } = await q.maybeSingle()
      if (!cancelled && data) {
        const r = (data as { rate: number }).rate
        if (r > 0) setRateSuggestion(r)
      }
    }
    fetchLastRate()
    return () => { cancelled = true }
  }, [partyId, productId, entryTypeKey, showRate])

  // ── Computed amount preview ──────────────────────────────────────────────
  const qtyVal      = parseFloat((showQtyIn ? qtyInKg : qtyOutKg) || '0') || 0
  const rateVal     = parseFloat(rate) || 0
  const discountVal = parseFloat(discount) || 0
  const amtBase     = amountInput ? (parseFloat(amountInput) || 0) : (showRate ? qtyVal * rateVal : 0)
  const netAmount   = amtBase - discountVal

  // ── Paid-amount split ────────────────────────────────────────────────────
  const paidAmt    = parseFloat(paidAmount) || 0
  const billAmt    = netAmount
  const paidExcess = paidAmt > billAmt && paidAmt > 0 ? paidAmt - billAmt : 0
  const paidShort  = paidAmt > 0 && paidAmt < billAmt ? billAmt - paidAmt : 0

  // ── Validation (called before showing confirm screen) ───────────────────
  function validate(): string | null {
    if (!online)              return 'ইন্টারনেট সংযোগ নেই — এন্ট্রি করা যাবে না'
    if (!meta || !entryTypeKey) return 'এন্ট্রি ধরন নির্বাচন করুন'
    if (!entryDate)           return 'তারিখ দিন'

    // back-date guard
    if (!isAdmin && entryDate !== today)
      return 'আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না'
    // future date guard
    if (entryDate > today)
      return 'ভবিষ্যতের তারিখে এন্ট্রি করা যাবে না'
    // books closed guard
    if (closedUpTo && entryDate <= closedUpTo)
      return `বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই তারিখে এন্ট্রি করা যাবে না`

    if (meta.needsParty && !partyId)         return 'পার্টি নির্বাচন করুন'
    if (meta.needsProduct && !productId)     return 'পণ্য নির্বাচন করুন'
    if (meta.needsMaterial && !materialId)   return 'কাঁচামাল নির্বাচন করুন'
    if (meta.needsExpenseItem && !expenseItemId) return 'ব্যয় আইটেম নির্বাচন করুন'

    if (showQty && qtyVal <= 0)              return 'পরিমাণ (KG) দিন'
    if (showRate && !ratePending && !rate)   return 'রেট দিন অথবা "রেট বাকি" চেকবক্স নির্বাচন করুন'

    if (!showRate && !amountInput)           return 'পরিমাণ (৳) দিন'
    if (showAmount && !showRate && !amountInput && netAmount <= 0)
      return 'পরিমাণ (৳) দিন'

    if (meta.needsAccount && !meta.accountOptional && !paymentAccountId)
      return 'পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন'

    return null
  }

  // ── Show confirmation screen ─────────────────────────────────────────────
  function handleReview() {
    setError(null)
    const err = validate()
    if (err) { setError(err); return }
    setShowConfirm(true)
  }

  // ── Form reset helpers ───────────────────────────────────────────────────
  function resetFull() {
    // Reset everything — for "Save & Add New"
    setPartyId(''); setProductId(''); setMaterialId(''); setExpenseItemId('')
    setQtyInKg(''); setQtyOutKg(''); setRate(''); setRatePending(false)
    setAmountInput(''); setDiscount(''); setPaymentAccountId('')
    setCostCenterId(''); setDescription(''); setReference(''); setBundleCount('')
    setPhotoUrl(''); setRateSuggestion(null)
    setPaidAmount('')
    setShowExtraCosts(false); setExtraCosts([{ _key: '0', desc: '', amount: '' }])
    setEvidenceItems([])
    setSuccess(false); setSavedTxnNo(null); setShowConfirm(false)
    submittingRef.current = false
  }

  function resetSimilar() {
    // Keep party, product, account, cost center — clear amounts for "Save & Add Similar"
    setQtyInKg(''); setQtyOutKg(''); setRate('')
    setRatePending(false); setAmountInput(''); setDiscount('')
    setDescription(''); setReference(''); setBundleCount('')
    setPhotoUrl(''); setRateSuggestion(null)
    setPaidAmount('')
    setShowExtraCosts(false); setExtraCosts([{ _key: '0', desc: '', amount: '' }])
    setEvidenceItems([])
    setSuccess(false); setSavedTxnNo(null); setShowConfirm(false)
    submittingRef.current = false
  }

  // ── Final submit ─────────────────────────────────────────────────────────
  async function handleSubmit(mode: SaveMode = 'standard') {
    if (!meta || !entryTypeKey || !profile) return
    // Duplicate-post guard
    if (submittingRef.current) return
    submittingRef.current = true
    setError(null)
    setSaving(true)
    // Super Admin posts directly; all others submit for approval
    const isSuperAdmin = profile.role === 'super_admin'
    try {
      const row: Record<string, unknown> = {
        entry_date:         entryDate,
        entry_type:         entryTypeKey,
        created_by:         profile.id,
        discount:           discountVal || 0,
        description:        description  || null,
        reference:          reference    || null,
        rate_status:        ratePending ? 'pending' : 'confirmed',
        party_id:           partyId        || null,
        product_id:         productId      || null,
        material_id:        materialId     || null,
        expense_item_id:    expenseItemId  || null,
        payment_account_id: paymentAccountId || null,
        cost_center_id:     costCenterId   || null,
        qty_in_kg:          showQtyIn  ? qtyVal : 0,
        qty_out_kg:         showQtyOut ? qtyVal : 0,
        rate:               (!ratePending && rate) ? parseFloat(rate) : null,
        amount_input:       amountInput ? parseFloat(amountInput) : null,
        bundle_count:       bundleCount ? parseInt(bundleCount, 10) : 0,
        photo_url:          photoUrl || null,
        status:             isSuperAdmin ? 'posted' : 'pending_approval',
      }

      // For purchase types: when paidAmount is set and differs from bill,
      // adjust the main row's payment to reflect what was actually paid.
      if (isPurchaseType && paidAmt > 0) {
        if (paidExcess > 0) {
          // User paid more than the bill — main row pays the full bill in cash (no change needed)
        } else if (paidShort > 0) {
          // User paid less — main row is credit (account = null); separate payment created below
          row.payment_account_id = null
        }
        // paidAmt === billAmt: normal, keep paymentAccountId as-is
      }

      const { data: inserted, error: insertErr } = await supabase
        .from('transactions').insert(row).select('id,txn_no').single()
      if (insertErr) throw insertErr

      // Audit log
      await supabase.from('audit_log').insert({
        performed_by:  profile.id,
        action:        'create_transaction',
        target_table:  'transactions',
        target_id:     inserted.id,
        new_value:     row,
      })

      // ── Auto-create advance/payment transactions for paid-amount split ──
      if (isPurchaseType && paidAmt > 0 && paidAmt !== billAmt) {
        const baseRow = {
          entry_date:         entryDate,
          created_by:         profile.id,
          party_id:           partyId || null,
          payment_account_id: paymentAccountId,
          rate_status:        'confirmed',
          status:             isSuperAdmin ? 'posted' : 'pending_approval',
        }
        if (paidExcess > 0) {
          // Record excess as supplier advance
          await supabase.from('transactions').insert({
            ...baseRow,
            entry_type:   'supplier_advance',
            amount_input: paidExcess,
            description:  `Auto: অতিরিক্ত অগ্রিম (${inserted.txn_no} এর বিপরীতে)`,
          })
        } else if (paidShort > 0) {
          // Record partial cash payment
          await supabase.from('transactions').insert({
            ...baseRow,
            entry_type:   'purchase_payment',
            amount_input: paidAmt,
            description:  `Auto: আংশিক পরিশোধ (${inserted.txn_no} এর বিপরীতে)`,
          })
        }
      }

      // ── Auto-create extra cost transactions (linked to master via parent_txn_id) ──
      if (isPurchaseType && showExtraCosts) {
        for (const ec of extraCosts) {
          const amt = parseFloat(ec.amount)
          if (!ec.desc.trim() || !(amt > 0)) continue
          await supabase.from('transactions').insert({
            entry_date:         entryDate,
            entry_type:         'other_expense',
            created_by:         profile.id,
            party_id:           partyId || null,
            payment_account_id: paymentAccountId || null,
            amount_input:       amt,
            description:        ec.desc.trim(),
            rate_status:        'confirmed',
            status:             isSuperAdmin ? 'posted' : 'pending_approval',
            parent_txn_id:      inserted.id,  // link child to master voucher
          })
        }
      }

      // ── Save evidence links (non-blocking: failure doesn't rollback transaction) ──
      if (evidenceItems.length > 0) {
        saveEvidence('cashbook', inserted.id, evidenceItems.map(e => ({
          url: e.url, title: e.title, category: e.category,
        })), profile.id).catch(console.error)
      }

      setSavedTxnNo((inserted as { txn_no: string }).txn_no ?? null)
      setSuccess(true)

      // Refresh cash balance
      const { data: cb } = await supabase
        .from('v_cash_position')
        .select('balance')
        .ilike('name','%cash%')
        .limit(1).maybeSingle()
      if (cb) setCashBalance((cb as { balance: number }).balance ?? null)

      if (mode === 'standard') {
        setTimeout(() => navigate('/ledger/cashbook', { state: { successTxn: inserted.id } }), 1200)
      }
      // For save_new and save_similar, user clicks the action button to continue
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে')
      setShowConfirm(false)
      submittingRef.current = false
    } finally {
      setSaving(false)
    }
  }

  // ── Party label helper ───────────────────────────────────────────────────
  const partyLabel  = parties.find(p => p.id === partyId)?.name ?? '—'
  const productLabel = products.find(p => p.id === productId)?.name ?? '—'
  const materialLabel = materials.find(m => m.id === materialId)?.name ?? '—'

  // ─── No entry type selected ──────────────────────────────────────────────
  if (!meta) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center px-6">
          <p className="text-gray-500 mb-4">এন্ট্রি ধরন নির্বাচন করুন</p>
          <button onClick={() => navigate('/entry')} className="text-blue-700 font-semibold">
            ফিরে যান
          </button>
        </div>
      </div>
    )
  }

  const headerBg   = CATEGORY_COLORS[meta.category]
  const amountColor = AMOUNT_TEXT_COLORS[meta.category]

  // ─── Confirmation overlay ────────────────────────────────────────────────
  if (showConfirm) {
    return (
      <div className="min-h-screen bg-gray-50 pb-32">
        <div className={`${headerBg} text-white px-4 py-4 flex items-center gap-3`}>
          <button onClick={() => setShowConfirm(false)} className="text-white/70 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-lg font-bold">নিশ্চিত করুন — {meta.label}</h1>
        </div>

        <div className="px-4 py-4 space-y-3">
          <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden shadow-sm">
            <Row label="ধরন"      value={meta.label} />
            <Row label="তারিখ"    value={entryDate} badge={isBackdate ? 'ব্যাকডেট' : undefined} />
            {meta.needsParty     && <Row label="পার্টি"      value={partyLabel} />}
            {meta.needsProduct   && <Row label="পণ্য"        value={productLabel} />}
            {meta.needsMaterial  && <Row label="কাঁচামাল"   value={materialLabel} />}
            {showQty             && <Row label="পরিমাণ (KG)" value={`${qtyVal} KG`} />}
            {showRate && !ratePending && <Row label="রেট"   value={`৳${rateVal}/KG`} />}
            {ratePending         && <Row label="রেট"         value="বাকি (পরে নির্ধারণ)" />}
            {showDiscount && discountVal > 0 && <Row label="ছাড়" value={formatBDT(discountVal)} />}
            {showBundle && bundleCount  && <Row label="বান্ডেল"  value={bundleCount} />}
            {amountInput         && <Row label="পরিমাণ (ইনপুট)" value={formatBDT(parseFloat(amountInput)||0)} />}
            {!ratePending && netAmount > 0 && <Row label="নিট পরিমাণ" value={formatBDT(netAmount)} bold />}
            {reference           && <Row label="রেফারেন্স"  value={reference} />}
            {description         && <Row label="বিবরণ"      value={description} />}
            {photoUrl            && <Row label="ডকুমেন্ট লিংক" value={photoUrl} />}
            {showPaidAmount && paidAmt > 0 && paidAmt !== billAmt && (
              paidExcess > 0
                ? <Row label="Paid Amount" value={`${formatBDT(paidAmt)} → Supplier advance: ${formatBDT(paidExcess)}`} />
                : <Row label="Paid Amount" value={`${formatBDT(paidAmt)} → Credit balance: ${formatBDT(paidShort)}`} />
            )}
            {isPurchaseType && showExtraCosts && extraCosts.some(ec => ec.desc && parseFloat(ec.amount) > 0) && (
              <Row label="Extra costs"
                value={`${extraCosts.filter(ec => ec.desc && parseFloat(ec.amount) > 0).length} item(s) — ${formatBDT(extraCosts.reduce((s, ec) => s + (parseFloat(ec.amount) || 0), 0))}`} />
            )}
          </div>

          {/* Negative balance warning for cash payments */}
          {meta.category === 'payment' && paymentAccountId && cashBalance !== null && netAmount > 0 && (() => {
            const projected = cashBalance - netAmount
            if (projected < 0) {
              return (
                <div className="bg-orange-50 border border-orange-300 rounded-xl px-4 py-3 text-orange-800 text-sm">
                  <p className="font-bold mb-1">⚠️ নগদ ঘাটতি সতর্কতা</p>
                  <p>বর্তমান নগদ: <span className={cashBalance < 0 ? 'text-red-700 font-bold' : 'font-semibold'}>{formatBDT(cashBalance)}</span></p>
                  <p>এই পরিশোধের পর: <span className="text-red-700 font-bold">{formatBDT(projected)}</span></p>
                  <p className="mt-1 text-xs text-orange-700">অনুমোদিত ব্যবহারকারী হিসেবে আপনি এটি নিশ্চিত করতে পারবেন।</p>
                </div>
              )
            }
            return null
          })()}

          {/* Approval workflow notice for non-super_admin */}
          {profile?.role !== 'super_admin' && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-blue-800 text-xs">
              এন্ট্রিটি সুপার অ্যাডমিনের অনুমোদনের জন্য জমা দেওয়া হবে। অনুমোদনের আগে এটি হিসাবে যোগ হবে না।
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">
              {error}
            </div>
          )}
        </div>

        {/* Success: QR + next action buttons */}
        {success && savedTxnNo && (
          <div className="mx-4 mt-4 bg-green-50 border border-green-200 rounded-2xl p-4 text-center">
            <p className="text-green-700 font-bold text-sm mb-3">
              {profile?.role === 'super_admin' ? '✓ এন্ট্রি সংরক্ষিত হয়েছে' : '⏳ অনুমোদনের জন্য জমা হয়েছে'}
            </p>
            <div className="flex justify-center mb-3">
              <QRCodeSVG value={savedTxnNo} size={96} level="M" />
            </div>
            <p className="text-xs font-mono text-gray-600">{savedTxnNo}</p>
          </div>
        )}

        <div className={`fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3 ${success ? 'space-y-2' : 'flex gap-3'}`}>
          {!success ? (
            <>
              <button
                onClick={() => setShowConfirm(false)}
                className="flex-1 h-12 rounded-xl border-2 border-gray-300 text-gray-700 font-semibold text-sm active:bg-gray-50"
              >
                সংশোধন করুন
              </button>
              {/* Primary save button */}
              <button
                onClick={() => handleSubmit('standard')}
                disabled={saving}
                className={`flex-1 h-12 rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60 ${headerBg}`}
              >
                {saving
                  ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  : profile?.role === 'super_admin' ? 'সেভ করুন' : 'জমা দিন'}
              </button>
            </>
          ) : (
            <>
              {/* Post-save action buttons */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => navigate('/ledger/cashbook')}
                  className="h-11 rounded-xl bg-gray-100 text-gray-700 text-xs font-semibold"
                >
                  ক্যাশবুক
                </button>
                <button
                  onClick={resetSimilar}
                  className={`h-11 rounded-xl text-white text-xs font-semibold ${headerBg} opacity-90`}
                >
                  একই রকম নতুন
                </button>
                <button
                  onClick={resetFull}
                  className={`h-11 rounded-xl text-white text-xs font-semibold ${headerBg}`}
                >
                  নতুন এন্ট্রি
                </button>
              </div>
              {/* Secondary: save another of a different type */}
              <button
                onClick={() => navigate('/entry')}
                className="w-full h-10 rounded-xl border border-gray-200 text-gray-600 text-xs font-medium"
              >
                অন্য ধরনের এন্ট্রি
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  // ─── Main form ────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50 pb-32">

      {/* Offline banner */}
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2 px-4">
          ইন্টারনেট সংযোগ নেই — এন্ট্রি করা যাবে না
        </div>
      )}

      {/* Header */}
      <div className={`${headerBg} text-white px-4 py-4 flex items-center gap-3`}>
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">{meta.label}</h1>
        {/* Cash in hand pill */}
        {cashBalance !== null && (
          <span className={`text-xs font-semibold px-3 py-1 rounded-full ${cashBalance < 0 ? 'bg-red-500/40 text-red-200' : 'bg-white/20 text-white'}`}>
            নগদ: {formatBDT(cashBalance)}
          </span>
        )}
      </div>

      {/* Backdate badge */}
      {isBackdate && isAdmin && (
        <div className="mx-4 mt-3 bg-orange-100 border border-orange-300 rounded-xl px-3 py-2 text-orange-700 text-xs font-semibold">
          ব্যাকডেট এন্ট্রি — {entryDate}
        </div>
      )}

      {success && (
        <div className={`mx-4 mt-3 rounded-xl px-4 py-3 text-sm font-medium text-center ${
          profile?.role === 'super_admin'
            ? 'bg-green-100 border border-green-300 text-green-800'
            : 'bg-orange-50 border border-orange-300 text-orange-800'
        }`}>
          {profile?.role === 'super_admin'
            ? 'এন্ট্রি সংরক্ষিত হয়েছে ✓'
            : 'এন্ট্রি জমা দেওয়া হয়েছে — সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় ⏳'}
        </div>
      )}

      <div className="px-4 py-4 space-y-4">

        {/* ── Date ── */}
        <FieldGroup label="তারিখ">
          <input
            type="date"
            value={entryDate}
            max={today}
            onChange={e => setEntryDate(e.target.value)}
            readOnly={!isAdmin}
            disabled={!isAdmin}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500 disabled:bg-gray-100 disabled:text-gray-400"
          />
          {!isAdmin && (
            <p className="text-xs text-gray-400 mt-1">শুধুমাত্র আজকের তারিখে এন্ট্রি করা যাবে</p>
          )}
          {closedUpTo && (
            <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>
          )}
        </FieldGroup>

        {/* ── Party ── */}
        {meta.needsParty && (
          <FieldGroup label="পার্টি">
            <select
              value={partyId}
              onChange={e => setPartyId(e.target.value)}
              className={selectCls}
            >
              <option value="">— নির্বাচন করুন —</option>
              {parties.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </FieldGroup>
        )}

        {/* ── Product ── */}
        {meta.needsProduct && (
          <FieldGroup label="পণ্য">
            <select
              value={productId}
              onChange={e => setProductId(e.target.value)}
              className={selectCls}
            >
              <option value="">— নির্বাচন করুন —</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
              ))}
            </select>
          </FieldGroup>
        )}

        {/* ── Material ── */}
        {meta.needsMaterial && (
          <FieldGroup label="কাঁচামাল">
            <select
              value={materialId}
              onChange={e => setMaterialId(e.target.value)}
              className={selectCls}
            >
              <option value="">— নির্বাচন করুন —</option>
              {materials.map(m => (
                <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>
              ))}
            </select>
          </FieldGroup>
        )}

        {/* ── Expense Item ── */}
        {meta.needsExpenseItem && (
          <FieldGroup label="ব্যয় আইটেম">
            <select
              value={expenseItemId}
              onChange={e => setExpenseItemId(e.target.value)}
              className={selectCls}
            >
              <option value="">— নির্বাচন করুন —</option>
              {expenseItems.map(ei => (
                <option key={ei.id} value={ei.id}>{ei.name}</option>
              ))}
            </select>
          </FieldGroup>
        )}

        {/* ── Qty ── */}
        {showQty && (
          <FieldGroup label={`পরিমাণ (KG) — ${showQtyIn ? 'ইন' : 'আউট'}`}>
            <input
              type="number"
              inputMode="decimal"
              placeholder="০"
              value={showQtyIn ? qtyInKg : qtyOutKg}
              onChange={e => showQtyIn ? setQtyInKg(e.target.value) : setQtyOutKg(e.target.value)}
              className={inputCls}
            />
          </FieldGroup>
        )}

        {/* ── Rate ── */}
        {showRate && (
          <FieldGroup label="রেট (৳/KG)">
            {!ratePending && (
              <input
                type="number"
                inputMode="decimal"
                placeholder="০.০০"
                value={rate}
                onChange={e => { setRate(e.target.value); setRateSuggestion(null) }}
                className={inputCls}
              />
            )}
            {/* Auto-fill suggestion */}
            {!ratePending && rateSuggestion !== null && !rate && (
              <button
                type="button"
                onClick={() => { setRate(String(rateSuggestion)); setRateSuggestion(null) }}
                className="mt-1.5 flex items-center gap-2 text-xs text-blue-600 font-medium"
              >
                <span className="w-4 h-4 rounded-full bg-blue-100 flex items-center justify-center text-[10px]">↑</span>
                আগের রেট ব্যবহার করুন: ৳{rateSuggestion?.toLocaleString('bn-BD')}/KG
              </button>
            )}
            {meta.rateCanBePending && (
              <label className="flex items-center gap-2 mt-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={ratePending}
                  onChange={e => { setRatePending(e.target.checked); if (e.target.checked) setRate('') }}
                  className="w-4 h-4 accent-orange-600"
                />
                <span className="text-sm text-orange-600 font-medium">রেট বাকি (পরে নির্ধারণ হবে)</span>
              </label>
            )}
          </FieldGroup>
        )}

        {/* ── Discount ── */}
        {showDiscount && (
          <FieldGroup label="ছাড় (৳) — ঐচ্ছিক">
            <input
              type="number"
              inputMode="decimal"
              placeholder="০"
              value={discount}
              onChange={e => setDiscount(e.target.value)}
              className={inputCls}
            />
          </FieldGroup>
        )}

        {/* ── Amount input (direct) ── */}
        {showAmount && (
          <FieldGroup label={showRate && !ratePending ? 'পরিমাণ (৳) — ঐচ্ছিক (qty×rate থেকে হিসাব হয়)' : 'পরিমাণ (৳)'}>
            <input
              type="number"
              inputMode="decimal"
              placeholder="০.০০"
              value={amountInput}
              onChange={e => setAmountInput(e.target.value)}
              className={inputCls}
            />
          </FieldGroup>
        )}

        {/* ── Computed amount preview ── */}
        {!ratePending && netAmount > 0 && (
          <div className={`rounded-xl px-4 py-3 border ${meta.category === 'receipt' ? 'bg-green-50 border-green-200' : meta.category === 'payment' ? 'bg-red-50 border-red-200' : 'bg-purple-50 border-purple-200'}`}>
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-600">মোট</span>
              <span className={`text-lg font-bold ${amountColor}`}>{formatBDT(netAmount)}</span>
            </div>
          </div>
        )}
        {ratePending && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3">
            <p className="text-sm font-semibold text-orange-700">রেট নির্ধারণ পরে — পরিমাণ অনির্ধারিত</p>
          </div>
        )}

        {/* ── Bundle count ── */}
        {showBundle && (
          <FieldGroup label="বান্ডেল সংখ্যা — ঐচ্ছিক">
            <input
              type="number"
              inputMode="numeric"
              placeholder="০"
              value={bundleCount}
              onChange={e => setBundleCount(e.target.value)}
              className={inputCls}
            />
          </FieldGroup>
        )}

        {/* ── Payment Account ── */}
        {meta.needsAccount && (
          <FieldGroup label={`পেমেন্ট অ্যাকাউন্ট${meta.accountOptional ? ' — ঐচ্ছিক (ক্রেডিট হলে খালি রাখুন)' : ''}`}>
            <select
              value={paymentAccountId}
              onChange={e => setPaymentAccountId(e.target.value)}
              className={selectCls}
            >
              <option value="">— ক্রেডিট / নগদ নয় —</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </FieldGroup>
        )}

        {/* ── Paid Amount (purchase types when cash account selected) ── */}
        {showPaidAmount && !ratePending && billAmt > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 space-y-2">
            <label className="block text-xs font-semibold text-blue-700">
              Paid Amount — optional
            </label>
            <p className="text-xs text-blue-500">
              Bill: <span className="font-bold">{formatBDT(billAmt)}</span>. Leave blank if you paid exactly this amount.
            </p>
            <input
              type="number"
              inputMode="decimal"
              placeholder={String(billAmt)}
              value={paidAmount}
              onChange={e => setPaidAmount(e.target.value)}
              className="w-full border border-blue-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            />
            {paidExcess > 0 && (
              <div className="bg-green-50 border border-green-200 rounded-xl px-3 py-2 text-xs text-green-800 space-y-0.5">
                <p className="font-semibold">Paid ৳{paidAmt.toLocaleString()} — bill is ৳{billAmt.toLocaleString()}</p>
                <p>→ Bill paid in full from cash</p>
                <p>→ Excess <span className="font-bold">{formatBDT(paidExcess)}</span> will be recorded as <span className="font-bold">Supplier Advance</span> automatically</p>
              </div>
            )}
            {paidShort > 0 && (
              <div className="bg-orange-50 border border-orange-200 rounded-xl px-3 py-2 text-xs text-orange-800 space-y-0.5">
                <p className="font-semibold">Paid ৳{paidAmt.toLocaleString()} — bill is ৳{billAmt.toLocaleString()}</p>
                <p>→ <span className="font-bold">{formatBDT(paidAmt)}</span> paid from cash</p>
                <p>→ Remaining <span className="font-bold">{formatBDT(paidShort)}</span> will stay as <span className="font-bold">credit balance</span> on supplier ledger</p>
              </div>
            )}
            {paidAmt === billAmt && paidAmt > 0 && (
              <p className="text-xs text-green-700 font-semibold">✓ Exact bill amount — no split needed</p>
            )}
          </div>
        )}

        {/* ── Extra Costs (purchase types only) ── */}
        {isPurchaseType && (
          <div className="border border-gray-200 rounded-2xl overflow-hidden">
            <label className="flex items-center gap-3 px-4 py-3 cursor-pointer bg-white active:bg-gray-50 select-none">
              <input
                type="checkbox"
                checked={showExtraCosts}
                onChange={e => setShowExtraCosts(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <div>
                <p className="text-sm font-semibold text-gray-700">Additional costs</p>
                <p className="text-xs text-gray-400">Labour, loading, transport, or any other charges</p>
              </div>
            </label>
            {showExtraCosts && (
              <div className="border-t border-gray-100 px-4 pb-4 pt-3 space-y-2 bg-gray-50">
                {extraCosts.map((ec) => (
                  <div key={ec._key} className="flex gap-2 items-start">
                    <div className="flex-1 space-y-1.5">
                      <input
                        type="text"
                        placeholder="Description (e.g. Loading charge)"
                        value={ec.desc}
                        onChange={e => setExtraCosts(prev => prev.map(x => x._key === ec._key ? { ...x, desc: e.target.value } : x))}
                        className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        placeholder="Amount (৳)"
                        value={ec.amount}
                        onChange={e => setExtraCosts(prev => prev.map(x => x._key === ec._key ? { ...x, amount: e.target.value } : x))}
                        className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    {extraCosts.length > 1 && (
                      <button
                        onClick={() => setExtraCosts(prev => prev.filter(x => x._key !== ec._key))}
                        className="mt-1 w-7 h-7 bg-red-50 rounded-full flex items-center justify-center text-red-500 text-xs flex-shrink-0">
                        ✕
                      </button>
                    )}
                  </div>
                ))}
                <button
                  onClick={() => setExtraCosts(prev => [...prev, { _key: String(Date.now()), desc: '', amount: '' }])}
                  className="text-xs text-blue-600 font-semibold mt-1">
                  + Add another cost
                </button>
                {extraCosts.some(ec => ec.desc && parseFloat(ec.amount) > 0) && (
                  <div className="bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-600">
                    Total extra costs: <span className="font-bold text-gray-800">
                      {formatBDT(extraCosts.reduce((s, ec) => s + (parseFloat(ec.amount) || 0), 0))}
                    </span>
                    <span className="text-gray-400"> — linked to this voucher, hidden from main list</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Cost Center ── */}
        {meta.needsCostCenter && (
          <FieldGroup label="কস্ট সেন্টার">
            <select
              value={costCenterId}
              onChange={e => setCostCenterId(e.target.value)}
              className={selectCls}
            >
              <option value="">— নির্বাচন করুন —</option>
              {costCenters.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </FieldGroup>
        )}

        {/* ── Reference ── */}
        {showReference && (
          <FieldGroup label="রেফারেন্স — ঐচ্ছিক">
            <input
              type="text"
              placeholder="চালান নম্বর / ব্যাচ..."
              value={reference}
              onChange={e => setReference(e.target.value)}
              className={inputCls}
            />
          </FieldGroup>
        )}

        {/* ── Description ── */}
        <FieldGroup label="বিবরণ — ঐচ্ছিক">
          <textarea
            rows={2}
            placeholder="অতিরিক্ত তথ্য..."
            value={description}
            onChange={e => setDescription(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500 resize-none"
          />
        </FieldGroup>

        {/* ── Document / memo link ── */}
        {showPhoto && (
          <FieldGroup label="মেমো / রসিদ / ভাউচার লিংক — ঐচ্ছিক">
            <input
              type="url"
              inputMode="url"
              placeholder="Google Drive / যেকোনো লিংক"
              value={photoUrl}
              onChange={e => setPhotoUrl(e.target.value)}
              className={inputCls}
            />
            <p className="text-xs text-gray-400 mt-1">
              Google Drive, Dropbox বা যেকোনো ডকুমেন্ট লিংক দিন
            </p>
          </FieldGroup>
        )}

        {/* ── Evidence links ── */}
        <EvidenceAttachment items={evidenceItems} onChange={setEvidenceItems} />

        {/* ── Error ── */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">
            {error}
          </div>
        )}

      </div>

      {/* ── Sticky footer ── */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3 safe-area-bottom space-y-2">
        <button
          onClick={handleReview}
          disabled={!online || success}
          className={`w-full h-12 rounded-xl text-white text-base font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${headerBg}`}
        >
          {success ? 'সংরক্ষিত ✓' : 'পর্যালোচনা করুন →'}
        </button>
      </div>
    </div>
  )
}

// ─── Small helpers ────────────────────────────────────────────────────────────

const inputCls  = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500'
const selectCls = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500'

function FieldGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-500 mb-1">{label}</label>
      {children}
    </div>
  )
}

function Row({ label, value, bold, badge }: { label: string; value: string; bold?: boolean; badge?: string }) {
  return (
    <div className="flex items-start justify-between px-4 py-3 gap-3">
      <span className="text-xs text-gray-500 w-32 shrink-0">{label}</span>
      <div className="flex items-center gap-2 text-right">
        <span className={`text-sm ${bold ? 'font-bold text-gray-900' : 'text-gray-800'}`}>{value}</span>
        {badge && (
          <span className="bg-orange-100 text-orange-700 text-xs font-semibold px-2 py-0.5 rounded-full">{badge}</span>
        )}
      </div>
    </div>
  )
}
