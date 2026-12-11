import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { ENTRY_TYPE_MAP, type EntryType } from './entryTypes'

interface Party { id: string; name: string; type: string }
interface Product { id: string; code: string; name: string; type: string }
interface Material { id: string; name: string; unit: string }
interface ExpenseItem { id: string; name: string; pl_group: string }
interface PaymentAccount { id: string; name: string; type: string }
interface CostCenter { id: string; name: string }

const PARTY_TYPE_MAP: Record<string, string[]> = {
  supplier: ['supplier'],
  customer: ['customer'],
  worker: ['worker'],
  outside_labour: ['outside_labour'],
  driver: ['driver'],
  bhatti_owner: ['bhatti_owner'],
  lender: ['lender', 'investor', 'borrower'],
  any: ['supplier','customer','worker','outside_labour','driver','bhatti_owner','lender','investor','borrower','internal'],
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function CashbookForm() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { profile } = useAuth()
  const online = useOnline()

  const entryTypeKey = params.get('type') as EntryType | null
  const meta = entryTypeKey ? ENTRY_TYPE_MAP[entryTypeKey] : null

  // Form fields
  const [entryDate, setEntryDate] = useState(todayDhaka())
  const [partyId, setPartyId] = useState('')
  const [productId, setProductId] = useState('')
  const [materialId, setMaterialId] = useState('')
  const [expenseItemId, setExpenseItemId] = useState('')
  const [qtyInKg, setQtyInKg] = useState('')
  const [qtyOutKg, setQtyOutKg] = useState('')
  const [rate, setRate] = useState('')
  const [ratePending, setRatePending] = useState(false)
  const [amountInput, setAmountInput] = useState('')
  const [discount, setDiscount] = useState('')
  const [paymentAccountId, setPaymentAccountId] = useState('')
  const [costCenterId, setCostCenterId] = useState('')
  const [description, setDescription] = useState('')
  const [reference, setReference] = useState('')

  // Lookup data
  const [parties, setParties] = useState<Party[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [expenseItems, setExpenseItems] = useState<ExpenseItem[]>([])
  const [accounts, setAccounts] = useState<PaymentAccount[]>([])
  const [costCenters, setCostCenters] = useState<CostCenter[]>([])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const loadLookups = useCallback(async () => {
    if (!meta) return
    const promises: Promise<void>[] = []

    if (meta.needsParty) {
      const types = PARTY_TYPE_MAP[meta.needsParty] ?? []
      promises.push((async () => {
        const { data } = await supabase.from('parties').select('id,name,type').in('type', types).eq('status','active').order('name')
        setParties((data ?? []) as Party[])
      })())
    }
    if (meta.needsProduct) {
      promises.push((async () => {
        const { data } = await supabase.from('products').select('id,code,name,type').eq('status','active').order('name')
        setProducts((data ?? []) as Product[])
      })())
    }
    if (meta.needsMaterial) {
      promises.push((async () => {
        const { data } = await supabase.from('materials').select('id,name,unit').eq('status','active').order('name')
        setMaterials((data ?? []) as Material[])
      })())
    }
    if (meta.needsExpenseItem) {
      promises.push((async () => {
        const { data } = await supabase.from('expense_items').select('id,name,pl_group').eq('status','active').order('name')
        setExpenseItems((data ?? []) as ExpenseItem[])
      })())
    }
    if (meta.needsAccount) {
      promises.push((async () => {
        const { data } = await supabase.from('payment_accounts').select('id,name,type').eq('status','active').order('name')
        setAccounts((data ?? []) as PaymentAccount[])
      })())
    }
    if (meta.needsCostCenter) {
      promises.push((async () => {
        const { data } = await supabase.from('cost_centers').select('id,name').eq('status','active').order('name')
        setCostCenters((data ?? []) as CostCenter[])
      })())
    }
    await Promise.all(promises)
  }, [meta])

  useEffect(() => { loadLookups() }, [loadLookups])

  // Computed amount preview
  const qty = parseFloat(meta?.needsQty
    ? (meta.category === 'receipt' ? qtyInKg : qtyOutKg) || '0'
    : '0') || 0
  const rateVal = parseFloat(rate) || 0
  const computed = amountInput ? parseFloat(amountInput) || 0 : qty * rateVal
  const discountVal = parseFloat(discount) || 0
  const net = computed - discountVal

  async function handleSubmit() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    if (!meta || !entryTypeKey) return
    setError(null)

    // Validation
    if (!entryDate) { setError('তারিখ দিন।'); return }
    if (meta.needsParty && !partyId) { setError('পার্টি নির্বাচন করুন।'); return }
    if (meta.needsProduct && !productId) { setError('পণ্য নির্বাচন করুন।'); return }
    if (meta.needsMaterial && !materialId) { setError('কাঁচামাল নির্বাচন করুন।'); return }
    if (meta.needsExpenseItem && !expenseItemId) { setError('ব্যয় আইটেম নির্বাচন করুন।'); return }
    if (meta.needsAccount && !meta.accountOptional && !paymentAccountId) {
      setError('পেমেন্ট অ্যাকাউন্ট নির্বাচন করুন।'); return
    }
    if (!amountInput && !ratePending && meta.needsRate && !rate) {
      setError('রেট দিন অথবা "রেট পরে" নির্বাচন করুন।'); return
    }
    if (!amountInput && !meta.needsRate && net <= 0 && meta.needsAccount) {
      setError('পরিমাণ দিন।'); return
    }

    // Back-date check for non-admin
    if (!isAdmin && entryDate !== todayDhaka()) {
      setError('আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না।'); return
    }

    setSaving(true)
    try {
      const isReceipt = meta.category === 'receipt'
      const row: Record<string, unknown> = {
        entry_date: entryDate,
        entry_type: entryTypeKey,
        created_by: profile!.id,
        discount: discountVal || 0,
        description: description || null,
        reference: reference || null,
        rate_status: ratePending ? 'pending' : 'confirmed',
        party_id: partyId || null,
        product_id: productId || null,
        material_id: materialId || null,
        expense_item_id: expenseItemId || null,
        payment_account_id: paymentAccountId || null,
        cost_center_id: costCenterId || null,
        qty_in_kg: isReceipt && qtyInKg ? parseFloat(qtyInKg) : 0,
        qty_out_kg: !isReceipt && qtyOutKg ? parseFloat(qtyOutKg) : 0,
        rate: !ratePending && rate ? parseFloat(rate) : null,
        amount_input: amountInput ? parseFloat(amountInput) : null,
      }

      const { error: insertErr } = await supabase.from('transactions').insert(row)
      if (insertErr) throw insertErr

      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setSaving(false)
    }
  }

  if (!meta) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 mb-4">এন্ট্রি ধরন নির্বাচন করুন</p>
          <button onClick={() => navigate('/entry')} className="text-blue-700 font-medium">
            ফিরে যান
          </button>
        </div>
      </div>
    )
  }

  const categoryColors: Record<string, string> = {
    receipt: 'bg-green-700',
    payment: 'bg-red-700',
    noncash: 'bg-purple-700',
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {/* Offline banner */}
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2 px-4">
          ইন্টারনেট সংযোগ নেই — এন্ট্রি করা যাবে না
        </div>
      )}

      {/* Header */}
      <div className={`${categoryColors[meta.category]} text-white px-4 py-4 flex items-center gap-3`}>
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">{meta.label}</h1>
      </div>

      {success && (
        <div className="mx-4 mt-4 bg-green-100 border border-green-300 rounded-xl px-4 py-3 text-green-800 text-sm font-medium text-center">
          এন্ট্রি সংরক্ষিত হয়েছে ✓
        </div>
      )}

      <div className="px-4 py-4 space-y-4">

        {/* Date */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ</label>
          <input
            type="date"
            value={entryDate}
            max={todayDhaka()}
            onChange={e => setEntryDate(e.target.value)}
            readOnly={!isAdmin}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
          />
          {!isAdmin && (
            <p className="text-xs text-gray-400 mt-1">শুধুমাত্র আজকের তারিখে এন্ট্রি করা যাবে</p>
          )}
        </div>

        {/* Party */}
        {meta.needsParty && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">পার্টি</label>
            <select
              value={partyId}
              onChange={e => setPartyId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">— নির্বাচন করুন —</option>
              {parties.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Product */}
        {meta.needsProduct && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">পণ্য</label>
            <select
              value={productId}
              onChange={e => setProductId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">— নির্বাচন করুন —</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
              ))}
            </select>
          </div>
        )}

        {/* Material */}
        {meta.needsMaterial && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">কাঁচামাল</label>
            <select
              value={materialId}
              onChange={e => setMaterialId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">— নির্বাচন করুন —</option>
              {materials.map(m => (
                <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>
              ))}
            </select>
          </div>
        )}

        {/* Expense Item */}
        {meta.needsExpenseItem && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">ব্যয় আইটেম</label>
            <select
              value={expenseItemId}
              onChange={e => setExpenseItemId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">— নির্বাচন করুন —</option>
              {expenseItems.map(ei => (
                <option key={ei.id} value={ei.id}>{ei.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Qty */}
        {meta.needsQty && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              পরিমাণ (KG)
            </label>
            <input
              type="number"
              inputMode="decimal"
              placeholder="০"
              value={meta.category === 'receipt' ? qtyInKg : qtyOutKg}
              onChange={e => meta.category === 'receipt' ? setQtyInKg(e.target.value) : setQtyOutKg(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            />
          </div>
        )}

        {/* Rate */}
        {meta.needsRate && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">রেট (৳/KG)</label>
            {!ratePending && (
              <input
                type="number"
                inputMode="decimal"
                placeholder="০.০০"
                value={rate}
                onChange={e => setRate(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
              />
            )}
            {meta.rateCanBePending && (
              <label className="flex items-center gap-2 mt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ratePending}
                  onChange={e => { setRatePending(e.target.checked); if (e.target.checked) setRate('') }}
                  className="w-4 h-4 accent-orange-600"
                />
                <span className="text-sm text-orange-600 font-medium">রেট পরে নির্ধারণ হবে</span>
              </label>
            )}
          </div>
        )}

        {/* Amount override */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">
            পরিমাণ (৳) {meta.needsRate && !ratePending ? '— ঐচ্ছিক (qty×rate থেকে হিসাব হয়)' : ''}
          </label>
          <input
            type="number"
            inputMode="decimal"
            placeholder="০.০০"
            value={amountInput}
            onChange={e => setAmountInput(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* Discount */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">ছাড় (৳) — ঐচ্ছিক</label>
          <input
            type="number"
            inputMode="decimal"
            placeholder="০"
            value={discount}
            onChange={e => setDiscount(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* Amount preview */}
        {(computed > 0 || ratePending) && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
            {ratePending ? (
              <p className="text-sm font-semibold text-orange-600">রেট নির্ধারণ পরে — পরিমাণ অনির্ধারিত</p>
            ) : (
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">নিট পরিমাণ</span>
                <span className="font-bold text-blue-800">৳ {net.toLocaleString('bn-BD', { maximumFractionDigits: 2 })}</span>
              </div>
            )}
          </div>
        )}

        {/* Payment Account */}
        {meta.needsAccount && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              পেমেন্ট অ্যাকাউন্ট {meta.accountOptional ? '— ঐচ্ছিক (ক্রেডিট হলে খালি রাখুন)' : ''}
            </label>
            <select
              value={paymentAccountId}
              onChange={e => setPaymentAccountId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">— ক্রেডিট / নগদ নয় —</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Cost Center */}
        {meta.needsCostCenter && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">কস্ট সেন্টার</label>
            <select
              value={costCenterId}
              onChange={e => setCostCenterId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="">— নির্বাচন করুন —</option>
              {costCenters.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Reference */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">রেফারেন্স — ঐচ্ছিক</label>
          <input
            type="text"
            placeholder="চালান নম্বর / ব্যাচ..."
            value={reference}
            onChange={e => setReference(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">বিবরণ — ঐচ্ছিক</label>
          <textarea
            rows={2}
            placeholder="অতিরিক্ত তথ্য..."
            value={description}
            onChange={e => setDescription(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500 resize-none"
          />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">
            {error}
          </div>
        )}
      </div>

      {/* Sticky footer */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button
          onClick={handleSubmit}
          disabled={saving || !online || success}
          className={`w-full h-12 rounded-xl text-white text-base font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${categoryColors[meta.category]}`}
        >
          {saving
            ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? 'সংরক্ষিত ✓' : 'সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
