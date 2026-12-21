/**
 * PurchaseReturnForm — ক্রয় ফেরত
 *
 * Returns purchased goods/materials to suppliers.
 * Financial flow:
 *   - Inserts a `purchase_return` transaction (reduces supplier payable, deducts stock)
 *   - v_supplier_ledger auto-picks it up as credit
 *   - v_product_stock / v_material_stock auto-deducts via qty_out_kg
 */
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { formatBDT } from '../../utils/formatBDT'
import EvidenceAttachment, { type EvidenceItem } from '../../components/evidence/EvidenceAttachment'
import { saveEvidence } from '../../hooks/useEvidence'

interface Party  { id: string; name: string }
interface PurchaseTxn {
  id: string; txn_no: string; entry_date: string
  product_id: string | null; material_id: string | null
  item_name: string; qty_in_kg: number; rate: number | null; amount_input: number | null
}
interface PaymentAccount { id: string; name: string; type: string }

const RETURN_REASONS = [
  { value: 'quality_problem',          label: 'মানের সমস্যা' },
  { value: 'wrong_product',            label: 'ভুল পণ্য সরবরাহ' },
  { value: 'excess_supply',            label: 'অতিরিক্ত সরবরাহ' },
  { value: 'weight_discrepancy',       label: 'ওজনে গরমিল' },
  { value: 'damaged_goods',            label: 'ক্ষতিগ্রস্ত পণ্য' },
  { value: 'specification_mismatch',   label: 'স্পেসিফিকেশন মেলেনি' },
  { value: 'price_dispute',            label: 'মূল্য বিরোধ' },
  { value: 'other',                    label: 'অন্যান্য' },
]

const SETTLEMENT = [
  { value: 'reduce_payable', label: 'বকেয়া হ্রাস করুন' },
  { value: 'cash_refund',    label: 'নগদ ফেরত পাব' },
  { value: 'bank_refund',    label: 'ব্যাংক ফেরত পাব' },
  { value: 'debit_note',     label: 'ডেবিট নোট' },
  { value: 'pending',        label: 'পরে নিষ্পত্তি' },
]

function fmt(n: number) { return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function todayDhaka() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }
function genReturnNo() {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return `DNO-${d}-${Math.floor(1000 + Math.random() * 9000)}`
}

export default function PurchaseReturnForm() {
  const navigate  = useNavigate()
  const { profile } = useAuth()
  const online    = useOnline()

  const [returnDate,    setReturnDate]    = useState(todayDhaka())
  const [supplierId,    setSupplierId]    = useState('')
  const [purchaseTxnId, setPurchaseTxnId] = useState('')
  const [returnQty,     setReturnQty]     = useState('')
  const [returnReason,  setReturnReason]  = useState('')
  const [remarks,       setRemarks]       = useState('')
  const [settlement,    setSettlement]    = useState('reduce_payable')
  const [payAccountId,  setPayAccountId]  = useState('')
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>([])

  const [suppliers,     setSuppliers]     = useState<Party[]>([])
  const [purchaseTxns,  setPurchaseTxns]  = useState<PurchaseTxn[]>([])
  const [payAccounts,   setPayAccounts]   = useState<PaymentAccount[]>([])
  const [alreadyReturned, setAlreadyReturned] = useState(0)

  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const needsAccount = ['cash_refund', 'bank_refund'].includes(settlement)

  useEffect(() => {
    supabase.from('parties').select('id,name').eq('type','supplier').eq('status','active').order('name')
      .then(({ data }) => setSuppliers((data ?? []) as Party[]))
    supabase.from('payment_accounts').select('id,name,type').eq('status','active').order('name')
      .then(({ data }) => setPayAccounts((data ?? []) as PaymentAccount[]))
  }, [])

  useEffect(() => {
    setPurchaseTxnId(''); setPurchaseTxns([])
    if (!supplierId) return
    // Load purchase and material_purchase transactions
    supabase.from('transactions')
      .select('id,txn_no,entry_date,product_id,material_id,qty_in_kg,rate,amount_input,products(name),materials(name)')
      .in('entry_type', ['purchase','material_purchase'])
      .eq('party_id', supplierId)
      .is('is_deleted', false)
      .order('entry_date', { ascending: false })
      .then(({ data }) => {
        setPurchaseTxns((data ?? []).map((r: any) => ({
          id: r.id, txn_no: r.txn_no, entry_date: r.entry_date,
          product_id: r.product_id, material_id: r.material_id,
          item_name: r.products?.name ?? r.materials?.name ?? '—',
          qty_in_kg: Number(r.qty_in_kg ?? 0),
          rate: r.rate, amount_input: r.amount_input,
        })))
      })
  }, [supplierId])

  useEffect(() => {
    setAlreadyReturned(0); setReturnQty('')
    if (!purchaseTxnId) return
    supabase.from('purchase_returns')
      .select('total_qty_kg')
      .eq('original_txn_id', purchaseTxnId)
      .not('status', 'in', '("rejected","cancelled")')
      .then(({ data }) => {
        const total = (data ?? []).reduce((s: number, r: any) => s + Number(r.total_qty_kg ?? 0), 0)
        setAlreadyReturned(total)
      })
  }, [purchaseTxnId])

  const selectedPurchase = purchaseTxns.find(t => t.id === purchaseTxnId)
  const originalQty      = selectedPurchase?.qty_in_kg ?? 0
  const originalRate     = selectedPurchase?.rate ?? 0
  const remainingQty     = Math.max(0, originalQty - alreadyReturned)
  const returnKg         = parseFloat(returnQty) || 0
  const returnValue      = returnKg * originalRate

  async function handleSave() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই'); return }
    if (!profile) return
    if (!supplierId || !purchaseTxnId) { setError('সরবরাহকারী ও ক্রয় এন্ট্রি নির্বাচন করুন'); return }
    if (returnKg <= 0)   { setError('ফেরতের পরিমাণ ০ এর বেশি হতে হবে'); return }
    if (returnKg > remainingQty + 0.01) {
      setError(`সর্বোচ্চ ${fmt(remainingQty)} KG ফেরত দেওয়া যাবে`); return
    }
    if (!returnReason)   { setError('ফেরতের কারণ নির্বাচন করুন'); return }
    if (needsAccount && !payAccountId) { setError('পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন'); return }

    setSaving(true); setError(null)
    try {
      const returnNo = genReturnNo()

      // 1. Create cashbook transaction
      // qty_out_kg = returned qty (auto-deducts from product/material stock)
      // amount_input = return value (auto-credits supplier payable via v_supplier_ledger)
      const { data: txn, error: txnErr } = await supabase.from('transactions').insert({
        entry_date:        returnDate,
        entry_type:        'purchase_return',
        party_id:          supplierId,
        product_id:        selectedPurchase?.product_id ?? null,
        material_id:       selectedPurchase?.material_id ?? null,
        qty_in_kg:         0,
        qty_out_kg:        returnKg,
        rate:              originalRate || null,
        amount_input:      returnValue,
        payment_account_id: needsAccount ? (payAccountId || null) : null,
        description:       `ক্রয় ফেরত — ${selectedPurchase?.item_name ?? ''} ${returnKg} KG`,
        reference:         selectedPurchase?.txn_no ?? null,
        created_by:        profile.id,
        status:            'posted',
        rate_status:       'confirmed',
      }).select('id,txn_no').single()
      if (txnErr) throw txnErr

      // 2. Create purchase_returns master record
      const { data: pr, error: prErr } = await supabase.from('purchase_returns').insert({
        return_no:        returnNo,
        return_date:      returnDate,
        supplier_id:      supplierId,
        original_txn_id:  purchaseTxnId,
        original_txn_no:  selectedPurchase?.txn_no ?? null,
        return_reason:    returnReason,
        remarks:          remarks || null,
        total_qty_kg:     returnKg,
        total_value:      returnValue,
        settlement_method: settlement,
        cashbook_txn_id:  txn.id,
        status:           'completed',
        created_by:       profile.id,
      }).select('id').single()
      if (prErr) throw prErr

      // 3. Create return item
      const { error: itemErr } = await supabase.from('purchase_return_items').insert({
        return_id:    pr.id,
        product_id:   selectedPurchase?.product_id ?? null,
        material_id:  selectedPurchase?.material_id ?? null,
        return_qty_kg: returnKg,
        original_rate: originalRate || null,
        return_value:  returnValue,
      })
      if (itemErr) throw itemErr

      // 4. Audit log
      await supabase.from('audit_log').insert({
        performed_by: profile.id, action: 'create_purchase_return',
        target_table: 'purchase_returns', target_id: pr.id,
        new_value: { return_no: returnNo, supplier_id: supplierId, qty: returnKg, value: returnValue },
      })

      // 5. Evidence (non-blocking)
      if (evidenceItems.length > 0) {
        saveEvidence('cashbook', txn.id, evidenceItems.map(e => ({
          url: e.url, title: e.title, category: e.category,
        })), profile.id).catch(console.error)
      }

      setSuccess(true)
      setTimeout(() => navigate('/returns'), 1500)
    } catch (e: unknown) {
      setError((e as { message?: string })?.message ?? 'সংরক্ষণ ব্যর্থ হয়েছে')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500'
  const labelCls = 'block text-xs font-semibold text-gray-500 mb-1'

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {/* Header */}
      <div className="bg-gradient-to-r from-purple-700 to-blue-700 px-4 pt-10 pb-6 text-white">
        <button onClick={() => navigate(-1)} className="mb-3 text-purple-200 text-sm">← ফিরে যান</button>
        <h1 className="text-xl font-bold">ক্রয় ফেরত</h1>
        <p className="text-sm text-purple-200 mt-0.5">Purchase Return</p>
      </div>

      <div className="px-4 pt-4 space-y-4 max-w-xl mx-auto">

        <div>
          <label className={labelCls}>তারিখ</label>
          <input type="date" value={returnDate} onChange={e => setReturnDate(e.target.value)} className={inputCls} />
        </div>

        <div>
          <label className={labelCls}>সরবরাহকারী</label>
          <select value={supplierId} onChange={e => setSupplierId(e.target.value)} className={inputCls}>
            <option value="">— সরবরাহকারী নির্বাচন করুন —</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>

        {supplierId && (
          <div>
            <label className={labelCls}>মূল ক্রয় এন্ট্রি</label>
            {purchaseTxns.length === 0 ? (
              <p className="text-xs text-gray-400 py-2">কোনো ক্রয় এন্ট্রি পাওয়া যায়নি</p>
            ) : (
              <select value={purchaseTxnId} onChange={e => setPurchaseTxnId(e.target.value)} className={inputCls}>
                <option value="">— ক্রয় এন্ট্রি নির্বাচন করুন —</option>
                {purchaseTxns.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.txn_no} · {t.item_name} · {fmt(t.qty_in_kg)} KG · {t.entry_date}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {selectedPurchase && (
          <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-500">পণ্য/কাঁচামাল</span>
              <span className="font-medium">{selectedPurchase.item_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">মূল পরিমাণ</span>
              <span className="font-medium">{fmt(originalQty)} KG</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">ইতিমধ্যে ফেরত</span>
              <span className="font-medium text-orange-600">{fmt(alreadyReturned)} KG</span>
            </div>
            <div className="flex justify-between font-bold border-t border-purple-200 pt-1">
              <span className="text-gray-600">ফেরত দেওয়া যাবে</span>
              <span className="text-green-700">{fmt(remainingQty)} KG</span>
            </div>
            {originalRate > 0 && (
              <div className="flex justify-between text-xs text-gray-500">
                <span>মূল রেট</span><span>{formatBDT(originalRate)}/KG</span>
              </div>
            )}
          </div>
        )}

        {selectedPurchase && remainingQty > 0 && (
          <div>
            <label className={labelCls}>ফেরতের পরিমাণ (KG)</label>
            <input type="number" value={returnQty} onChange={e => setReturnQty(e.target.value)}
              placeholder="0.00" min="0.01" max={remainingQty} step="0.01" className={inputCls} />
            {returnKg > remainingQty + 0.01 && (
              <p className="text-xs text-red-600 mt-1">⚠ সর্বোচ্চ {fmt(remainingQty)} KG ফেরত দেওয়া যাবে</p>
            )}
            {returnKg > 0 && originalRate > 0 && (
              <p className="text-xs text-purple-700 mt-1 font-medium">
                ফেরতের মূল্য: {formatBDT(returnValue)}
              </p>
            )}
          </div>
        )}

        <div>
          <label className={labelCls}>ফেরতের কারণ</label>
          <select value={returnReason} onChange={e => setReturnReason(e.target.value)} className={inputCls}>
            <option value="">— কারণ নির্বাচন করুন —</option>
            {RETURN_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>

        <div>
          <label className={labelCls}>মন্তব্য — ঐচ্ছিক</label>
          <textarea rows={2} value={remarks} onChange={e => setRemarks(e.target.value)}
            placeholder="অতিরিক্ত তথ্য..." className={`${inputCls} resize-none`} />
        </div>

        <div>
          <label className={labelCls}>নিষ্পত্তির পদ্ধতি</label>
          <select value={settlement} onChange={e => setSettlement(e.target.value)} className={inputCls}>
            {SETTLEMENT.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>

        {needsAccount && (
          <div>
            <label className={labelCls}>পেমেন্ট অ্যাকাউন্ট</label>
            <select value={payAccountId} onChange={e => setPayAccountId(e.target.value)} className={inputCls}>
              <option value="">— অ্যাকাউন্ট নির্বাচন করুন —</option>
              {payAccounts.filter(a => settlement === 'cash_refund' ? a.type === 'cash' : a.type === 'bank')
                .map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        )}

        {returnKg > 0 && originalRate > 0 && (
          <div className="bg-purple-50 border border-purple-200 rounded-xl px-4 py-3 text-sm space-y-1.5">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">আর্থিক প্রভাব</p>
            <div className="flex justify-between">
              <span className="text-gray-600">ফেরতের পরিমাণ</span>
              <span>{fmt(returnKg)} KG × {formatBDT(originalRate)}</span>
            </div>
            <div className="flex justify-between font-bold border-t border-purple-200 pt-1">
              <span>ফেরতের মূল্য</span>
              <span className="text-purple-700">{formatBDT(returnValue)}</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500">
              <span>স্টক হ্রাস</span>
              <span>{fmt(returnKg)} KG</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500">
              <span>নিষ্পত্তি</span>
              <span>{SETTLEMENT.find(s => s.value === settlement)?.label}</span>
            </div>
          </div>
        )}

        <EvidenceAttachment items={evidenceItems} onChange={setEvidenceItems} />

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3">
        <button onClick={handleSave}
          disabled={saving || !online || success || !selectedPurchase || returnKg <= 0}
          className="w-full h-12 bg-purple-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60">
          {saving ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? '✓ সংরক্ষিত' : 'ক্রয় ফেরত সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
