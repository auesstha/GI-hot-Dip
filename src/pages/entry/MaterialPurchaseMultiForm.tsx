import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import { formatBDT } from '../../utils/formatBDT'

interface Party          { id: string; name: string }
interface Material       { id: string; name: string; unit: string }
interface PaymentAccount { id: string; name: string }

interface LineItem {
  id:          number
  materialId:  string
  qtyKg:       string
  rate:        string
  ratePending: boolean
  discount:    string
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

let nextId = 1
function newLine(): LineItem {
  return { id: nextId++, materialId: '', qtyKg: '', rate: '', ratePending: false, discount: '' }
}

async function generateBillNo(date: string): Promise<string> {
  const prefix = 'MATBILL-' + date.replace(/-/g, '') + '-'
  const { data } = await supabase
    .from('transactions')
    .select('reference')
    .like('reference', prefix + '%')
    .order('reference', { ascending: false })
    .limit(1)
    .maybeSingle()
  const last = (data as { reference: string } | null)?.reference
  const seq  = last ? parseInt(last.slice(prefix.length)) + 1 : 1
  return prefix + String(seq).padStart(4, '0')
}

const inputCls  = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-400'
const selectCls = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-400'

export default function MaterialPurchaseMultiForm() {
  const navigate       = useNavigate()
  const { profile }    = useAuth()
  const online         = useOnline()
  const isAdmin        = profile?.role === 'super_admin' || profile?.role === 'admin'
  const today          = todayDhaka()

  const [entryDate,        setEntryDate]        = useState(today)
  const [partyId,          setPartyId]          = useState('')
  const [paymentAccountId, setPaymentAccountId] = useState('')
  const [description,      setDescription]      = useState('')
  const [closedUpTo,       setClosedUpTo]       = useState<string | null>(null)
  const [cashBalance,      setCashBalance]       = useState<number | null>(null)

  const [lines, setLines] = useState<LineItem[]>([newLine(), newLine()])

  const [suppliers,  setSuppliers]  = useState<Party[]>([])
  const [materials,  setMaterials]  = useState<Material[]>([])
  const [accounts,   setAccounts]   = useState<PaymentAccount[]>([])

  const [showConfirm, setShowConfirm] = useState(false)
  const [billNo,      setBillNo]      = useState<string | null>(null)
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState<string | null>(null)
  const [success,     setSuccess]     = useState(false)

  useEffect(() => {
    async function load() {
      const [{ data: sup }, { data: mat }, { data: acc }, { data: bc }, { data: cb }] = await Promise.all([
        supabase.from('parties').select('id,name').eq('type','supplier').eq('status','active').order('name'),
        supabase.from('materials').select('id,name,unit').eq('status','active').order('name'),
        supabase.from('payment_accounts').select('id,name').eq('status','active').order('name'),
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to',{ascending:false}).limit(1).maybeSingle(),
        supabase.from('v_cash_position').select('balance').ilike('name','%cash%').limit(1).maybeSingle(),
      ])
      setSuppliers((sup ?? []) as Party[])
      setMaterials((mat ?? []) as Material[])
      setAccounts((acc ?? []) as PaymentAccount[])
      if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to)
      if (cb) setCashBalance((cb as { balance: number }).balance ?? null)
    }
    load()
  }, [])

  function updateLine(id: number, patch: Partial<LineItem>) {
    setLines(prev => prev.map(l => l.id === id ? { ...l, ...patch } : l))
  }
  function removeLine(id: number) {
    setLines(prev => prev.length > 1 ? prev.filter(l => l.id !== id) : prev)
  }
  function addLine() {
    setLines(prev => [...prev, newLine()])
  }

  const filledLines = lines.filter(l => l.materialId && parseFloat(l.qtyKg) > 0)
  const grandTotal  = filledLines.reduce((sum, l) => {
    if (l.ratePending) return sum
    const qty  = parseFloat(l.qtyKg) || 0
    const rate = parseFloat(l.rate)  || 0
    const disc = parseFloat(l.discount) || 0
    return sum + (qty * rate - disc)
  }, 0)
  const hasPendingRate = filledLines.some(l => l.ratePending)

  function validate(): string | null {
    if (!online)   return 'ইন্টারনেট সংযোগ নেই'
    if (!entryDate) return 'তারিখ দিন'
    if (!isAdmin && entryDate !== today) return 'আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না'
    if (entryDate > today)               return 'ভবিষ্যতের তারিখে এন্ট্রি করা যাবে না'
    if (closedUpTo && entryDate <= closedUpTo) return `বই বন্ধ আছে (${closedUpTo} পর্যন্ত)`
    if (!partyId) return 'সরবরাহকারী নির্বাচন করুন'
    if (filledLines.length === 0) return 'কমপক্ষে একটি কাঁচামাল যোগ করুন (উপাদান + পরিমাণ)'

    for (const l of filledLines) {
      if (!l.ratePending && !l.rate) {
        const mName = materials.find(m => m.id === l.materialId)?.name ?? ''
        return `"${mName}" — রেট দিন অথবা "রেট বাকি" চেক করুন`
      }
    }

    const mIds = filledLines.map(l => l.materialId)
    if (new Set(mIds).size !== mIds.length) return 'একই কাঁচামাল দুইবার দেওয়া যাবে না'

    return null
  }

  async function handleReview() {
    setError(null)
    const err = validate()
    if (err) { setError(err); return }
    const bn = await generateBillNo(entryDate)
    setBillNo(bn)
    setShowConfirm(true)
  }

  async function handleSubmit() {
    if (!profile || !billNo) return
    setError(null)
    setSaving(true)
    try {
      const rows = filledLines.map(l => ({
        entry_date:         entryDate,
        entry_type:         'material_purchase',
        created_by:         profile.id,
        party_id:           partyId,
        material_id:        l.materialId,
        qty_in_kg:          parseFloat(l.qtyKg),
        qty_out_kg:         0,
        rate:               (!l.ratePending && l.rate) ? parseFloat(l.rate) : null,
        discount:           parseFloat(l.discount) || 0,
        rate_status:        l.ratePending ? 'pending' : 'confirmed',
        payment_account_id: paymentAccountId || null,
        description:        description || null,
        reference:          billNo,
        amount_input:       null,
      }))

      const { data: inserted, error: insertErr } = await supabase
        .from('transactions').insert(rows).select('id')
      if (insertErr) throw insertErr

      await supabase.from('audit_log').insert(
        (inserted ?? []).map((r: { id: string }, i: number) => ({
          performed_by: profile.id,
          action:       'create_transaction',
          target_table: 'transactions',
          target_id:    r.id,
          new_value:    rows[i],
        }))
      )

      setSuccess(true)
      setTimeout(() => navigate('/ledger/cashbook'), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে')
      setShowConfirm(false)
    } finally {
      setSaving(false)
    }
  }

  const supplierName = suppliers.find(s => s.id === partyId)?.name ?? '—'
  const isBackdate   = entryDate !== today

  // ── Confirm screen ────────────────────────────────────────────────────────
  if (showConfirm) {
    return (
      <div className="min-h-screen bg-gray-50 pb-32">
        <div className="bg-orange-700 text-white px-4 py-4 flex items-center gap-3">
          <button onClick={() => setShowConfirm(false)} className="text-white/70 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-lg font-bold">নিশ্চিত করুন — কাঁচামাল ক্রয়</h1>
        </div>

        <div className="px-4 py-4 space-y-3">
          <div className="bg-orange-700 rounded-2xl px-4 py-3 flex items-center justify-between">
            <div>
              <p className="text-xs text-orange-200">বিল নম্বর</p>
              <p className="text-lg font-bold text-white tracking-wide">{billNo}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-orange-200">সরবরাহকারী</p>
              <p className="text-sm font-semibold text-white">{supplierName}</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 shadow-sm overflow-hidden">
            <div className="flex justify-between px-4 py-3">
              <span className="text-xs text-gray-500">তারিখ</span>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-800">{entryDate}</span>
                {isBackdate && <span className="bg-orange-100 text-orange-700 text-xs font-semibold px-2 py-0.5 rounded-full">ব্যাকডেট</span>}
              </div>
            </div>
            {paymentAccountId && (
              <div className="flex justify-between px-4 py-3">
                <span className="text-xs text-gray-500">পেমেন্ট</span>
                <span className="text-sm text-gray-800">{accounts.find(a => a.id === paymentAccountId)?.name}</span>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="bg-gray-50 px-4 py-2 border-b border-gray-100 flex justify-between">
              <p className="text-xs font-bold text-gray-500 uppercase">কাঁচামালসমূহ ({filledLines.length}টি)</p>
              <p className="text-xs font-bold text-gray-500">
                {filledLines.reduce((s,l)=>s+(parseFloat(l.qtyKg)||0),0).toLocaleString()} KG মোট
              </p>
            </div>
            {filledLines.map((l, i) => {
              const mName = materials.find(m => m.id === l.materialId)?.name ?? '—'
              const unit  = materials.find(m => m.id === l.materialId)?.unit ?? 'KG'
              const qty   = parseFloat(l.qtyKg) || 0
              const rate  = parseFloat(l.rate) || 0
              const disc  = parseFloat(l.discount) || 0
              const net   = l.ratePending ? null : qty * rate - disc
              return (
                <div key={l.id} className={`px-4 py-3 ${i > 0 ? 'border-t border-gray-100' : ''}`}>
                  <div className="flex justify-between items-start">
                    <span className="text-sm font-semibold text-gray-800">{mName}</span>
                    <span className="text-sm font-bold text-orange-700">
                      {net !== null
                        ? formatBDT(net)
                        : <span className="text-orange-600 text-xs font-semibold bg-orange-50 px-2 py-0.5 rounded-full">রেট বাকি</span>}
                    </span>
                  </div>
                  <div className="flex gap-3 mt-1">
                    <span className="text-xs text-gray-500">{qty.toLocaleString()} {unit}</span>
                    {!l.ratePending && <span className="text-xs text-gray-500">× ৳{rate}/{unit}</span>}
                    {disc > 0 && <span className="text-xs text-gray-500">ছাড় {formatBDT(disc)}</span>}
                  </div>
                </div>
              )
            })}
            <div className="border-t-2 border-gray-200 px-4 py-3 flex justify-between items-center">
              <div>
                <span className="text-sm font-bold text-gray-700">মোট বিল</span>
                {hasPendingRate && <p className="text-xs text-orange-600 mt-0.5">* রেট বাকি আইটেম বাদে</p>}
              </div>
              <span className="text-xl font-bold text-orange-700">{formatBDT(grandTotal)}</span>
            </div>
          </div>

          {description && (
            <div className="bg-white rounded-2xl border border-gray-200 px-4 py-3 shadow-sm">
              <p className="text-xs text-gray-500 mb-1">বিবরণ</p>
              <p className="text-sm text-gray-800">{description}</p>
            </div>
          )}

          {hasPendingRate && (
            <div className="bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3">
              <p className="text-sm font-semibold text-orange-700">⚠ কিছু কাঁচামালের রেট বাকি আছে</p>
              <p className="text-xs text-orange-600 mt-1">সেভ করার পরে "রেট বাকি" পেজ থেকে রেট দিতে পারবেন।</p>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
          )}
        </div>

        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 flex gap-3 lg:left-[240px] xl:left-[260px]">
          <button onClick={() => setShowConfirm(false)}
            className="flex-1 h-12 rounded-xl border-2 border-gray-300 text-gray-700 font-semibold text-sm active:bg-gray-50">
            সংশোধন করুন
          </button>
          <button onClick={handleSubmit} disabled={saving || success}
            className="flex-1 h-12 rounded-xl bg-orange-700 text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60">
            {saving
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : success ? 'সংরক্ষিত ✓' : `সংরক্ষণ করুন (${filledLines.length}টি)`}
          </button>
        </div>
      </div>
    )
  }

  // ── Main form ──────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gray-50 pb-36">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট নেই</div>
      )}

      {/* Header */}
      <div className="bg-orange-700 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-lg font-bold">একাধিক কাঁচামাল ক্রয়</h1>
          <p className="text-orange-200 text-xs">এক বিলে একাধিক উপাদান যোগ করুন</p>
        </div>
        {cashBalance !== null && (
          <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1 rounded-full">
            হাতে নগদ: {formatBDT(cashBalance)}
          </span>
        )}
      </div>

      {isBackdate && isAdmin && (
        <div className="mx-4 mt-3 bg-orange-100 border border-orange-300 rounded-xl px-3 py-2 text-orange-700 text-xs font-semibold">
          ব্যাকডেট এন্ট্রি — {entryDate}
        </div>
      )}

      <div className="px-4 py-4 space-y-4">

        {/* Date */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ</label>
          <input type="date" value={entryDate} max={today}
            onChange={e => setEntryDate(e.target.value)}
            readOnly={!isAdmin} disabled={!isAdmin}
            className={inputCls + (!isAdmin ? ' bg-gray-100 text-gray-400' : '')} />
          {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
        </div>

        {/* Supplier */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">সরবরাহকারী</label>
          <select value={partyId} onChange={e => setPartyId(e.target.value)} className={selectCls}>
            <option value="">— সরবরাহকারী বেছে নিন —</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>

        {/* Payment account */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">
            পেমেন্ট অ্যাকাউন্ট <span className="text-gray-400 font-normal">(ক্রেডিট হলে খালি রাখুন)</span>
          </label>
          <select value={paymentAccountId} onChange={e => setPaymentAccountId(e.target.value)} className={selectCls}>
            <option value="">— ক্রেডিট / নগদ নয় —</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>

        {/* Line items */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold text-gray-500">কাঁচামাল তালিকা</label>
            <span className="text-xs text-gray-400">{filledLines.length} আইটেম</span>
          </div>

          <div className="space-y-3">
            {lines.map((l, idx) => {
              const mat = materials.find(m => m.id === l.materialId)
              const unit = mat?.unit ?? 'KG'
              const lineTotal = !l.ratePending && l.qtyKg && l.rate
                ? (parseFloat(l.qtyKg) || 0) * (parseFloat(l.rate) || 0) - (parseFloat(l.discount) || 0)
                : null

              return (
                <div key={l.id} className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm">
                  {/* Row header */}
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold text-orange-700 bg-orange-50 px-2 py-0.5 rounded-full">
                      আইটেম {idx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      {lineTotal !== null && (
                        <span className="text-sm font-bold text-orange-700">{formatBDT(lineTotal)}</span>
                      )}
                      {lines.length > 1 && (
                        <button onClick={() => removeLine(l.id)}
                          className="w-7 h-7 bg-red-50 text-red-500 rounded-full flex items-center justify-center active:bg-red-100">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Material select */}
                  <select
                    value={l.materialId}
                    onChange={e => updateLine(l.id, { materialId: e.target.value })}
                    className={selectCls + ' mb-3'}
                  >
                    <option value="">— কাঁচামাল বেছে নিন —</option>
                    {materials.map(m => (
                      <option key={m.id} value={m.id}
                        disabled={lines.some(x => x.id !== l.id && x.materialId === m.id)}>
                        {m.name} ({m.unit})
                      </option>
                    ))}
                  </select>

                  {/* Qty + Rate */}
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">পরিমাণ ({unit})</label>
                      <input
                        type="number" inputMode="decimal" min="0" step="0.001"
                        value={l.qtyKg}
                        onChange={e => updateLine(l.id, { qtyKg: e.target.value })}
                        placeholder="0.000"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">রেট (৳/{unit})</label>
                      <input
                        type="number" inputMode="decimal" min="0" step="0.01"
                        value={l.rate}
                        onChange={e => updateLine(l.id, { rate: e.target.value })}
                        disabled={l.ratePending}
                        placeholder={l.ratePending ? 'বাকি' : '0.00'}
                        className={inputCls + (l.ratePending ? ' bg-gray-100 text-gray-400' : '')}
                      />
                    </div>
                  </div>

                  {/* Discount + Pending rate toggle */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1">
                      <input
                        type="number" inputMode="decimal" min="0" step="0.01"
                        value={l.discount}
                        onChange={e => updateLine(l.id, { discount: e.target.value })}
                        placeholder="ছাড় (৳) — ঐচ্ছিক"
                        className={inputCls + ' text-xs'}
                      />
                    </div>
                    <label className="flex items-center gap-1.5 text-xs text-orange-700 font-semibold cursor-pointer select-none flex-shrink-0">
                      <input
                        type="checkbox"
                        checked={l.ratePending}
                        onChange={e => updateLine(l.id, { ratePending: e.target.checked, rate: '' })}
                        className="accent-orange-600"
                      />
                      রেট বাকি
                    </label>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Add line button */}
          <button onClick={addLine}
            className="mt-3 w-full h-11 border-2 border-dashed border-orange-300 text-orange-700 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 active:bg-orange-50">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            আরও কাঁচামাল যোগ করুন
          </button>
        </div>

        {/* Grand total */}
        {filledLines.length > 0 && (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3 flex justify-between items-center">
            <div>
              <p className="text-xs text-orange-700 font-semibold">মোট বিল</p>
              {hasPendingRate && <p className="text-xs text-orange-500">* রেট বাকি আইটেম বাদে</p>}
            </div>
            <p className="text-xl font-bold text-orange-700">{formatBDT(grandTotal)}</p>
          </div>
        )}

        {/* Description */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">বিবরণ — ঐচ্ছিক</label>
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            rows={2}
            placeholder="চালান নম্বর, গাড়ি নম্বর বা অন্য তথ্য…"
            className={inputCls + ' resize-none'}
          />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      {/* Bottom action */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4 lg:left-[240px] xl:left-[260px]">
        <div className="flex gap-3">
          <button onClick={() => navigate(-1)}
            className="w-12 h-12 rounded-xl border-2 border-gray-300 text-gray-500 flex items-center justify-center active:bg-gray-50 flex-shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <button onClick={handleReview}
            className="flex-1 h-12 rounded-xl bg-orange-700 text-white font-bold text-sm flex items-center justify-center gap-2 active:bg-orange-800 disabled:opacity-50"
            disabled={!online || filledLines.length === 0}>
            পর্যালোচনা করুন →
          </button>
        </div>
      </div>
    </div>
  )
}
