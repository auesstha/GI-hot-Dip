import { useState, useEffect } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { ENTRY_TYPE_MAP, type EntryType } from './entryTypes'

interface TxnRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  reference: string | null
  rate_status: string
  gross: number
  net: number
  qty_in_kg: number
  qty_out_kg: number
  rate: number | null
  discount: number
  amount_input: number | null
  party_id: string | null
  party_name: string | null
  product_id: string | null
  product_name: string | null
  material_id: string | null
  material_name: string | null
  expense_item_id: string | null
  expense_item_name: string | null
  payment_account_id: string | null
  account_name: string | null
  cost_center_id: string | null
  cost_center_name: string | null
}

interface Props {
  txn: TxnRow
  onClose: () => void
  onSaved: () => void
}

interface Option { id: string; name: string }

export default function TransactionEditModal({ txn, onClose, onSaved }: Props) {
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin = isSuperAdmin || profile?.role === 'admin'

  // Form state
  const [entryDate, setEntryDate] = useState(txn.entry_date)
  const [description, setDescription] = useState(txn.description ?? '')
  const [reference, setReference] = useState(txn.reference ?? '')
  const [qtyIn, setQtyIn] = useState(txn.qty_in_kg > 0 ? String(txn.qty_in_kg) : '')
  const [qtyOut, setQtyOut] = useState(txn.qty_out_kg > 0 ? String(txn.qty_out_kg) : '')
  const [rate, setRate] = useState(txn.rate != null ? String(txn.rate) : '')
  const [amountInput, setAmountInput] = useState(txn.amount_input != null ? String(txn.amount_input) : '')
  const [discount, setDiscount] = useState(txn.discount > 0 ? String(txn.discount) : '')
  const [rateStatus, setRateStatus] = useState(txn.rate_status)
  const [partyId, setPartyId] = useState(txn.party_id ?? '')
  const [productId, setProductId] = useState(txn.product_id ?? '')
  const [materialId, setMaterialId] = useState(txn.material_id ?? '')
  const [expenseItemId, setExpenseItemId] = useState(txn.expense_item_id ?? '')
  const [paymentAccountId, setPaymentAccountId] = useState(txn.payment_account_id ?? '')
  const [costCenterId, setCostCenterId] = useState(txn.cost_center_id ?? '')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Options
  const [parties, setParties] = useState<Option[]>([])
  const [products, setProducts] = useState<Option[]>([])
  const [materials, setMaterials] = useState<Option[]>([])
  const [expenseItems, setExpenseItems] = useState<Option[]>([])
  const [paymentAccounts, setPaymentAccounts] = useState<Option[]>([])
  const [costCenters, setCostCenters] = useState<Option[]>([])

  useEffect(() => {
    async function loadOptions() {
      const [p, pr, m, e, a, c] = await Promise.all([
        supabase.from('parties').select('id,name').eq('status','active').order('name').limit(200),
        supabase.from('products').select('id,name').eq('status','active').order('name'),
        supabase.from('materials').select('id,name').eq('status','active').order('name'),
        supabase.from('expense_items').select('id,name').eq('status','active').order('name'),
        supabase.from('payment_accounts').select('id,name').eq('status','active').order('name'),
        supabase.from('cost_centers').select('id,name').eq('status','active').order('name'),
      ])
      setParties((p.data ?? []) as Option[])
      setProducts((pr.data ?? []) as Option[])
      setMaterials((m.data ?? []) as Option[])
      setExpenseItems((e.data ?? []) as Option[])
      setPaymentAccounts((a.data ?? []) as Option[])
      setCostCenters((c.data ?? []) as Option[])
    }
    loadOptions()
  }, [])

  async function handleSave() {
    if (!reason.trim()) { setError('সংশোধনের কারণ লিখুন'); return }
    setSaving(true)
    setError(null)

    const oldSnapshot = {
      entry_date: txn.entry_date,
      description: txn.description,
      reference: txn.reference,
      qty_in_kg: txn.qty_in_kg,
      qty_out_kg: txn.qty_out_kg,
      rate: txn.rate,
      amount_input: txn.amount_input,
      discount: txn.discount,
      rate_status: txn.rate_status,
      party_id: txn.party_id,
      product_id: txn.product_id,
      material_id: txn.material_id,
      expense_item_id: txn.expense_item_id,
      payment_account_id: txn.payment_account_id,
      cost_center_id: txn.cost_center_id,
    }

    const updateData: Record<string, unknown> = {
      entry_date: entryDate,
      description: description || null,
      reference: reference || null,
      qty_in_kg: parseFloat(qtyIn) || 0,
      qty_out_kg: parseFloat(qtyOut) || 0,
      rate: rate ? parseFloat(rate) : null,
      amount_input: amountInput ? parseFloat(amountInput) : null,
      discount: parseFloat(discount) || 0,
      rate_status: rateStatus,
      party_id: partyId || null,
      product_id: productId || null,
      material_id: materialId || null,
      expense_item_id: expenseItemId || null,
      payment_account_id: paymentAccountId || null,
      cost_center_id: costCenterId || null,
      updated_by: profile!.id,
      updated_at: new Date().toISOString(),
    }

    const { error: upErr } = await supabase.from('transactions').update(updateData).eq('id', txn.id)
    if (upErr) { setError(upErr.message); setSaving(false); return }

    await supabase.from('audit_log').insert({
      performed_by: profile!.id,
      action: 'edit_transaction',
      target_table: 'transactions',
      target_id: txn.id,
      old_value: oldSnapshot,
      new_value: updateData,
      note: `${txn.txn_no} — ${reason}`,
    })

    setSaving(false)
    onSaved()
  }

  const typeMeta = ENTRY_TYPE_MAP[txn.entry_type as EntryType]

  return (
    <div className="fixed inset-0 z-[70] bg-black/40 flex items-end justify-center" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl shadow-2xl flex flex-col"
        style={{ maxHeight: 'calc(100dvh - env(safe-area-inset-top, 0px) - 8px)' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-gray-100 flex-shrink-0">
          <div>
            <p className="text-xs text-gray-400">{txn.txn_no}</p>
            <h2 className="text-base font-bold text-gray-900">এন্ট্রি সংশোধন</h2>
            <p className="text-xs text-blue-600 font-medium">{typeMeta?.label ?? txn.entry_type}</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 bg-gray-100 rounded-full flex items-center justify-center active:bg-gray-200 text-gray-500 font-bold text-lg">✕</button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-3">
          {!isAdmin && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700 font-semibold text-center">
              শুধুমাত্র অ্যাডমিন সংশোধন করতে পারবেন।
            </div>
          )}

          {/* Entry date — super admin only for backdating */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">তারিখ</label>
            <input type="date" value={entryDate} onChange={e => setEntryDate(e.target.value)}
              disabled={!isSuperAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50 disabled:text-gray-400" />
            {!isSuperAdmin && <p className="text-[10px] text-gray-400 mt-0.5">তারিখ পরিবর্তনের জন্য সুপার অ্যাডমিন প্রয়োজন</p>}
          </div>

          {/* Party */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">পক্ষ / পার্টি</label>
            <select value={partyId} onChange={e => setPartyId(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="">— কেউ নেই —</option>
              {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          {/* Product */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">পণ্য</label>
            <select value={productId} onChange={e => setProductId(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="">— নেই —</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          {/* Material */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">কাঁচামাল</label>
            <select value={materialId} onChange={e => setMaterialId(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="">— নেই —</option>
              {materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>

          {/* Expense item */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">খরচের ধরন</label>
            <select value={expenseItemId} onChange={e => setExpenseItemId(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="">— নেই —</option>
              {expenseItems.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>

          {/* Qty in / out */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-gray-500 font-medium block mb-1">পরিমাণ আসে (KG)</label>
              <input type="number" inputMode="decimal" value={qtyIn} onChange={e => setQtyIn(e.target.value)}
                disabled={!isAdmin}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50" />
            </div>
            <div>
              <label className="text-xs text-gray-500 font-medium block mb-1">পরিমাণ যায় (KG)</label>
              <input type="number" inputMode="decimal" value={qtyOut} onChange={e => setQtyOut(e.target.value)}
                disabled={!isAdmin}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50" />
            </div>
          </div>

          {/* Rate / Amount */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs text-gray-500 font-medium block mb-1">রেট (৳/KG)</label>
              <input type="number" inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)}
                disabled={!isAdmin}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50" />
            </div>
            <div>
              <label className="text-xs text-gray-500 font-medium block mb-1">পরিমাণ (৳)</label>
              <input type="number" inputMode="decimal" value={amountInput} onChange={e => setAmountInput(e.target.value)}
                disabled={!isAdmin}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50" />
            </div>
          </div>

          {/* Discount */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">ডিসকাউন্ট (৳)</label>
            <input type="number" inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50" />
          </div>

          {/* Rate status */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">রেট অবস্থা</label>
            <select value={rateStatus} onChange={e => setRateStatus(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="confirmed">নিশ্চিত</option>
              <option value="pending">বাকি</option>
            </select>
          </div>

          {/* Payment account */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">পেমেন্ট অ্যাকাউন্ট</label>
            <select value={paymentAccountId} onChange={e => setPaymentAccountId(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="">— ক্রেডিট / নন-ক্যাশ —</option>
              {paymentAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>

          {/* Cost center */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">কস্ট সেন্টার</label>
            <select value={costCenterId} onChange={e => setCostCenterId(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50">
              <option value="">— নেই —</option>
              {costCenters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          {/* Reference */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">রেফারেন্স</label>
            <input type="text" value={reference} onChange={e => setReference(e.target.value)}
              disabled={!isAdmin}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50" />
          </div>

          {/* Description */}
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">বিবরণ</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)}
              disabled={!isAdmin}
              rows={2}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300 disabled:bg-gray-50 resize-none" />
          </div>

          {/* Reason (required) */}
          {isAdmin && (
            <div>
              <label className="text-xs text-red-600 font-semibold block mb-1">সংশোধনের কারণ * (আবশ্যিক)</label>
              <textarea value={reason} onChange={e => setReason(e.target.value)}
                rows={2}
                placeholder="কেন সংশোধন করা হচ্ছে তা লিখুন…"
                className="w-full border border-red-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-300 resize-none" />
            </div>
          )}

          {error && <p className="text-xs text-red-600 font-semibold bg-red-50 p-2 rounded-lg">{error}</p>}
        </div>

        {/* Footer */}
        {isAdmin && (
          <div className="px-5 pt-3 border-t border-gray-100 flex gap-3 flex-shrink-0 safe-bottom pb-5">
            <button onClick={onClose}
              className="flex-1 border border-gray-300 text-gray-600 text-sm font-semibold py-3 rounded-2xl active:bg-gray-50">
              বাতিল
            </button>
            <button onClick={handleSave} disabled={saving}
              className="flex-2 flex-[2] bg-blue-700 text-white text-sm font-bold py-3 rounded-2xl active:bg-blue-800 disabled:opacity-50">
              {saving ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন ✓'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
