/**
 * SalesReturnForm — বিক্রয় ফেরত
 *
 * Creates a sales return linked to an original sale transaction.
 * Financial flow:
 *   - Inserts a `sales_return` transaction (reduces customer receivable, restores good stock)
 *   - Inserts sales_returns + sales_return_items master records for traceability
 *   - v_customer_ledger and v_product_stock auto-update from the transaction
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
interface SaleTxn {
  id: string; txn_no: string; entry_date: string
  product_id: string; product_name: string
  qty_out_kg: number; rate: number | null; amount_input: number | null
}
interface PaymentAccount { id: string; name: string; type: string }

const RETURN_REASONS = [
  { value: 'unable_to_sell',     label: 'বিক্রি করতে অক্ষম' },
  { value: 'quality_problem',    label: 'মানের সমস্যা' },
  { value: 'zinc_coating',       label: 'জিংক কোটিং সমস্যা' },
  { value: 'wrong_size',         label: 'ভুল সাইজ' },
  { value: 'weight_discrepancy', label: 'ওজনে গরমিল' },
  { value: 'wrong_product',      label: 'ভুল পণ্য সরবরাহ' },
  { value: 'excess_supply',      label: 'অতিরিক্ত সরবরাহ' },
  { value: 'transport_damage',   label: 'পরিবহনে ক্ষতি' },
  { value: 'replacement',        label: 'পণ্য পরিবর্তন' },
  { value: 'warranty',           label: 'ওয়ারেন্টি ফেরত' },
  { value: 'other',              label: 'অন্যান্য' },
]

const SETTLEMENT = [
  { value: 'reduce_receivable', label: 'বকেয়া হ্রাস করুন' },
  { value: 'cash_refund',       label: 'নগদ ফেরত' },
  { value: 'bank_refund',       label: 'ব্যাংক ফেরত' },
  { value: 'credit_note',       label: 'ক্রেডিট নোট (অগ্রিম)' },
  { value: 'pending',           label: 'পরে নিষ্পত্তি' },
]

function fmt(n: number) { return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function todayDhaka() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }
function genReturnNo() {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return `CRN-${d}-${Math.floor(1000 + Math.random() * 9000)}`
}

export default function SalesReturnForm() {
  const navigate  = useNavigate()
  const { profile } = useAuth()
  const online    = useOnline()

  const [returnDate,     setReturnDate]     = useState(todayDhaka())
  const [customerId,     setCustomerId]     = useState('')
  const [saleTxnId,      setSaleTxnId]      = useState('')
  const [returnQty,      setReturnQty]      = useState('')
  const [hontor,         setHontor]         = useState('')
  const [hontorWeight,   setHontorWeight]   = useState('50')
  const [looseKg,        setLooseKg]        = useState('')
  const [useHontor,      setUseHontor]      = useState(false)
  const [goodQty,        setGoodQty]        = useState('')
  const [reworkQty,      setReworkQty]      = useState('')
  const [damagedQty,     setDamagedQty]     = useState('')
  const [scrapQty,       setScrapQty]       = useState('')
  const [inspectionQty,  setInspectionQty]  = useState('')
  const [returnReason,   setReturnReason]   = useState('')
  const [remarks,        setRemarks]        = useState('')
  const [settlement,     setSettlement]     = useState('reduce_receivable')
  const [payAccountId,   setPayAccountId]   = useState('')
  const [evidenceItems,  setEvidenceItems]  = useState<EvidenceItem[]>([])

  const [customers,      setCustomers]      = useState<Party[]>([])
  const [saleTxns,       setSaleTxns]       = useState<SaleTxn[]>([])
  const [payAccounts,    setPayAccounts]    = useState<PaymentAccount[]>([])
  const [alreadyReturned, setAlreadyReturned] = useState(0)

  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const needsAccount = ['cash_refund', 'bank_refund'].includes(settlement)

  // Load customers + payment accounts
  useEffect(() => {
    supabase.from('parties').select('id,name').eq('type','customer').eq('status','active').order('name')
      .then(({ data }) => setCustomers((data ?? []) as Party[]))
    supabase.from('payment_accounts').select('id,name,type').eq('status','active').order('name')
      .then(({ data }) => setPayAccounts((data ?? []) as PaymentAccount[]))
  }, [])

  // Load sale transactions for selected customer
  useEffect(() => {
    setSaleTxnId(''); setSaleTxns([])
    if (!customerId) return
    supabase.from('transactions')
      .select('id,txn_no,entry_date,product_id,qty_out_kg,rate,amount_input,products(name)')
      .eq('entry_type','sale').eq('party_id', customerId)
      .is('is_deleted', false).order('entry_date', { ascending: false })
      .then(({ data }) => {
        setSaleTxns((data ?? []).map((r: any) => ({
          id: r.id, txn_no: r.txn_no, entry_date: r.entry_date,
          product_id: r.product_id,
          product_name: r.products?.name ?? '—',
          qty_out_kg: Number(r.qty_out_kg ?? 0),
          rate: r.rate, amount_input: r.amount_input,
        })))
      })
  }, [customerId])

  // Load already-returned qty for selected sale
  useEffect(() => {
    setAlreadyReturned(0); setReturnQty(''); setHontor(''); setLooseKg('')
    setGoodQty(''); setReworkQty(''); setDamagedQty(''); setScrapQty(''); setInspectionQty('')
    if (!saleTxnId) return
    supabase.from('sales_returns')
      .select('total_qty_kg')
      .eq('original_txn_id', saleTxnId)
      .not('status', 'in', '("rejected","cancelled")')
      .then(({ data }) => {
        const total = (data ?? []).reduce((s: number, r: any) => s + Number(r.total_qty_kg ?? 0), 0)
        setAlreadyReturned(total)
      })
  }, [saleTxnId])

  const selectedSale = saleTxns.find(t => t.id === saleTxnId)
  const originalQty  = selectedSale?.qty_out_kg ?? 0
  const remainingQty = Math.max(0, originalQty - alreadyReturned)
  const originalRate = selectedSale?.rate ?? 0

  // Compute return KG from hontor or direct
  const computedReturnQty = useHontor
    ? (parseInt(hontor) || 0) * (parseFloat(hontorWeight) || 50) + (parseFloat(looseKg) || 0)
    : parseFloat(returnQty) || 0

  const returnValue  = computedReturnQty * (originalRate ?? 0)
  const conditionSum = (parseFloat(goodQty)||0) + (parseFloat(reworkQty)||0) +
                       (parseFloat(damagedQty)||0) + (parseFloat(scrapQty)||0) +
                       (parseFloat(inspectionQty)||0)
  const conditionOK  = Math.abs(conditionSum - computedReturnQty) < 0.01

  // Auto-fill goodQty when returnQty changes
  useEffect(() => {
    if (computedReturnQty > 0 && !reworkQty && !damagedQty && !scrapQty && !inspectionQty) {
      setGoodQty(computedReturnQty.toFixed(2))
    }
  }, [computedReturnQty])

  async function handleSave() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই'); return }
    if (!profile) return
    if (!customerId || !saleTxnId) { setError('ক্রেতা ও ক্রয় এন্ট্রি নির্বাচন করুন'); return }
    if (computedReturnQty <= 0)   { setError('ফেরতের পরিমাণ ০ এর বেশি হতে হবে'); return }
    if (computedReturnQty > remainingQty + 0.01) {
      setError(`ফেরতের পরিমাণ সর্বোচ্চ ${fmt(remainingQty)} কেজি হতে পারে`); return
    }
    if (!conditionOK) {
      setError(`পণ্যের অবস্থার মোট ${fmt(conditionSum)} কেজি — ফেরতের পরিমাণ ${fmt(computedReturnQty)} কেজির সমান হতে হবে`); return
    }
    if (!returnReason) { setError('ফেরতের কারণ নির্বাচন করুন'); return }
    if (needsAccount && !payAccountId) { setError('পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন'); return }

    setSaving(true); setError(null)
    try {
      const returnNo = genReturnNo()
      const goodKg   = parseFloat(goodQty) || 0

      // 1. Create cashbook transaction
      // qty_in_kg = good-condition qty (auto-restores product stock via v_product_stock)
      // amount_input = total return value (adjusts customer receivable via v_customer_ledger)
      const { data: txn, error: txnErr } = await supabase.from('transactions').insert({
        entry_date:        returnDate,
        entry_type:        'sales_return',
        party_id:          customerId,
        product_id:        selectedSale?.product_id ?? null,
        qty_in_kg:         goodKg,       // good stock restored
        qty_out_kg:        0,
        rate:              originalRate || null,
        amount_input:      returnValue,
        payment_account_id: needsAccount ? (payAccountId || null) : null,
        description:       `ফেরত — ${selectedSale?.product_name ?? ''} ${computedReturnQty} KG`,
        reference:         selectedSale?.txn_no ?? null,
        created_by:        profile.id,
        status:            'posted',
        rate_status:       'confirmed',
      }).select('id,txn_no').single()
      if (txnErr) throw txnErr

      // 2. Create sales_returns master record
      const { data: sr, error: srErr } = await supabase.from('sales_returns').insert({
        return_no:        returnNo,
        return_date:      returnDate,
        customer_id:      customerId,
        original_txn_id:  saleTxnId,
        original_txn_no:  selectedSale?.txn_no ?? null,
        return_reason:    returnReason,
        remarks:          remarks || null,
        total_qty_kg:     computedReturnQty,
        total_value:      returnValue,
        settlement_method: settlement,
        cashbook_txn_id:  txn.id,
        status:           'completed',
        created_by:       profile.id,
      }).select('id').single()
      if (srErr) throw srErr

      // 3. Create return item with condition split
      const { error: itemErr } = await supabase.from('sales_return_items').insert({
        return_id:        sr.id,
        product_id:       selectedSale?.product_id,
        return_qty_kg:    computedReturnQty,
        hontor_count:     useHontor ? (parseInt(hontor) || 0) : 0,
        hontor_weight_kg: parseFloat(hontorWeight) || 50,
        loose_kg:         parseFloat(looseKg) || 0,
        original_rate:    originalRate || null,
        return_value:     returnValue,
        good_qty_kg:      parseFloat(goodQty) || 0,
        rework_qty_kg:    parseFloat(reworkQty) || 0,
        damaged_qty_kg:   parseFloat(damagedQty) || 0,
        scrap_qty_kg:     parseFloat(scrapQty) || 0,
        inspection_qty_kg: parseFloat(inspectionQty) || 0,
      })
      if (itemErr) throw itemErr

      // 4. Audit log
      await supabase.from('audit_log').insert({
        performed_by: profile.id, action: 'create_sales_return',
        target_table: 'sales_returns', target_id: sr.id,
        new_value: { return_no: returnNo, customer_id: customerId, qty: computedReturnQty, value: returnValue },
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
      <div className="bg-gradient-to-r from-orange-600 to-red-600 px-4 pt-10 pb-6 text-white">
        <button onClick={() => navigate(-1)} className="mb-3 text-orange-200 text-sm">← ফিরে যান</button>
        <h1 className="text-xl font-bold">বিক্রয় ফেরত</h1>
        <p className="text-sm text-orange-200 mt-0.5">Sales Return</p>
      </div>

      <div className="px-4 pt-4 space-y-4 max-w-xl mx-auto">

        {/* Date */}
        <div>
          <label className={labelCls}>তারিখ</label>
          <input type="date" value={returnDate} onChange={e => setReturnDate(e.target.value)} className={inputCls} />
        </div>

        {/* Customer */}
        <div>
          <label className={labelCls}>ক্রেতা</label>
          <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={inputCls}>
            <option value="">— ক্রেতা নির্বাচন করুন —</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        {/* Original sale */}
        {customerId && (
          <div>
            <label className={labelCls}>মূল বিক্রয় এন্ট্রি</label>
            {saleTxns.length === 0 ? (
              <p className="text-xs text-gray-400 py-2">কোনো বিক্রয় এন্ট্রি পাওয়া যায়নি</p>
            ) : (
              <select value={saleTxnId} onChange={e => setSaleTxnId(e.target.value)} className={inputCls}>
                <option value="">— বিক্রয় এন্ট্রি নির্বাচন করুন —</option>
                {saleTxns.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.txn_no} · {t.product_name} · {fmt(t.qty_out_kg)} KG · {t.entry_date}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Original sale details */}
        {selectedSale && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-500">পণ্য</span>
              <span className="font-medium">{selectedSale.product_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">মূল পরিমাণ</span>
              <span className="font-medium">{fmt(originalQty)} KG</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">ইতিমধ্যে ফেরত</span>
              <span className="font-medium text-orange-600">{fmt(alreadyReturned)} KG</span>
            </div>
            <div className="flex justify-between font-bold border-t border-blue-200 pt-1 mt-1">
              <span className="text-gray-600">ফেরত দেওয়া যাবে</span>
              <span className="text-green-700">{fmt(remainingQty)} KG</span>
            </div>
            {originalRate > 0 && (
              <div className="flex justify-between text-xs text-gray-500">
                <span>মূল রেট</span>
                <span>{formatBDT(originalRate)}/KG</span>
              </div>
            )}
          </div>
        )}

        {/* Return quantity */}
        {selectedSale && remainingQty > 0 && (
          <>
            <div>
              <label className="flex items-center gap-2 cursor-pointer mb-2">
                <input type="checkbox" checked={useHontor} onChange={e => setUseHontor(e.target.checked)}
                  className="w-4 h-4 accent-blue-600" />
                <span className="text-sm text-gray-600">হন্টর হিসাবে দিন</span>
              </label>

              {useHontor ? (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={labelCls}>হন্টর সংখ্যা</label>
                    <input type="number" value={hontor} onChange={e => setHontor(e.target.value)}
                      placeholder="0" min="0" className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>KG/হন্টর</label>
                    <input type="number" value={hontorWeight} onChange={e => setHontorWeight(e.target.value)}
                      placeholder="50" min="1" className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Loose KG</label>
                    <input type="number" value={looseKg} onChange={e => setLooseKg(e.target.value)}
                      placeholder="0" min="0" step="0.01" className={inputCls} />
                  </div>
                </div>
              ) : (
                <div>
                  <label className={labelCls}>ফেরতের পরিমাণ (KG)</label>
                  <input type="number" value={returnQty} onChange={e => setReturnQty(e.target.value)}
                    placeholder="0.00" min="0.01" max={remainingQty} step="0.01" className={inputCls} />
                </div>
              )}

              {computedReturnQty > 0 && (
                <p className="text-xs text-blue-700 mt-1 font-medium">
                  ফেরতের পরিমাণ: {fmt(computedReturnQty)} KG
                  {originalRate > 0 && ` · মূল্য: ${formatBDT(returnValue)}`}
                </p>
              )}
              {computedReturnQty > remainingQty + 0.01 && (
                <p className="text-xs text-red-600 mt-1">⚠ সর্বোচ্চ {fmt(remainingQty)} KG ফেরত দেওয়া যাবে</p>
              )}
            </div>

            {/* Condition split */}
            {computedReturnQty > 0 && (
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2">
                <p className="text-xs font-semibold text-gray-600">পণ্যের অবস্থা (মোট: {fmt(computedReturnQty)} KG)</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {[
                    { label: '✅ ভালো (বিক্রয়যোগ্য)',   val: goodQty,       set: setGoodQty },
                    { label: '🔧 মেরামত দরকার',           val: reworkQty,     set: setReworkQty },
                    { label: '⚠️ ক্ষতিগ্রস্ত',           val: damagedQty,    set: setDamagedQty },
                    { label: '♻️ স্ক্র্যাপ',              val: scrapQty,      set: setScrapQty },
                    { label: '🔍 পরীক্ষা বাকি',          val: inspectionQty, set: setInspectionQty },
                  ].map(({ label, val, set }) => (
                    <div key={label}>
                      <label className="block text-gray-500 mb-0.5">{label}</label>
                      <input type="number" value={val} onChange={e => set(e.target.value)}
                        placeholder="0.00" min="0" step="0.01"
                        className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm bg-white focus:outline-none focus:border-blue-500" />
                    </div>
                  ))}
                </div>
                <p className={`text-xs font-medium ${conditionOK ? 'text-green-600' : 'text-red-500'}`}>
                  মোট অবস্থা: {fmt(conditionSum)} KG {conditionOK ? '✓' : `(${fmt(computedReturnQty - conditionSum)} KG বাকি)`}
                </p>
              </div>
            )}
          </>
        )}

        {/* Return reason */}
        <div>
          <label className={labelCls}>ফেরতের কারণ</label>
          <select value={returnReason} onChange={e => setReturnReason(e.target.value)} className={inputCls}>
            <option value="">— কারণ নির্বাচন করুন —</option>
            {RETURN_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>

        {/* Remarks */}
        <div>
          <label className={labelCls}>মন্তব্য — ঐচ্ছিক</label>
          <textarea rows={2} value={remarks} onChange={e => setRemarks(e.target.value)}
            placeholder="অতিরিক্ত তথ্য..." className={`${inputCls} resize-none`} />
        </div>

        {/* Settlement */}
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

        {/* Financial preview */}
        {computedReturnQty > 0 && originalRate > 0 && (
          <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 text-sm space-y-1.5">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">আর্থিক প্রভাব</p>
            <div className="flex justify-between">
              <span className="text-gray-600">ফেরতের পরিমাণ</span>
              <span className="font-medium">{fmt(computedReturnQty)} KG × {formatBDT(originalRate)}</span>
            </div>
            <div className="flex justify-between font-bold border-t border-orange-200 pt-1">
              <span>ফেরতের মূল্য</span>
              <span className="text-orange-700">{formatBDT(returnValue)}</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500">
              <span>স্টক পুনরুদ্ধার</span>
              <span>{fmt(parseFloat(goodQty) || 0)} KG (ভালো পণ্য)</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500">
              <span>নিষ্পত্তি</span>
              <span>{SETTLEMENT.find(s => s.value === settlement)?.label}</span>
            </div>
          </div>
        )}

        {/* Evidence */}
        <EvidenceAttachment items={evidenceItems} onChange={setEvidenceItems} />

        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      {/* Footer */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3">
        <button onClick={handleSave}
          disabled={saving || !online || success || !selectedSale || computedReturnQty <= 0}
          className="w-full h-12 bg-orange-600 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60">
          {saving ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? '✓ সংরক্ষিত' : 'বিক্রয় ফেরত সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
