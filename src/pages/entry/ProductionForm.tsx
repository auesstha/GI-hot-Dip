import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface Product { id: string; code: string; name: string; type: string; coating_kg_per_1000: number }

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function ProductionForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [entryDate, setEntryDate] = useState(todayDhaka())
  const [productId, setProductId] = useState('')
  const [sourceProductId, setSourceProductId] = useState('')
  const [outputKg, setOutputKg] = useState('')
  const [leadKg, setLeadKg] = useState('')
  const [note, setNote] = useState('')

  const [finishedProducts, setFinishedProducts] = useState<Product[]>([])
  const [blackWireProducts, setBlackWireProducts] = useState<Product[]>([])
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [closedUpTo, setClosedUpTo] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      const [{ data: products }, { data: bc }] = await Promise.all([
        supabase.from('products')
          .select('id,code,name,type,coating_kg_per_1000')
          .eq('status', 'active')
          .order('name'),
        supabase.from('books_closed')
          .select('closed_up_to')
          .order('closed_up_to', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])
      if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to)
      const all = (products ?? []) as Product[]
      setFinishedProducts(all.filter(p => p.type === 'gi_wire' || p.type === 'jhar_wire'))
      setBlackWireProducts(all.filter(p => p.type === 'black_wire' || p.type === 'black_wire_pora'))
    }
    load()
  }, [])

  function handleProductChange(id: string) {
    setProductId(id)
    const p = finishedProducts.find(x => x.id === id) ?? null
    setSelectedProduct(p)
    setLeadKg('')
    // Auto-select same-size black wire if possible
    if (p) {
      const sameSizeBW = blackWireProducts.find(bw => bw.code === p.code || bw.name.includes(p.name.split(' ')[0]))
      setSourceProductId(sameSizeBW?.id ?? '')
    }
  }

  const isJhar = selectedProduct?.type === 'jhar_wire'
  const isGI   = selectedProduct?.type === 'gi_wire'
  const showCoating = isJhar || isGI

  // Computed BW used preview
  const output = parseFloat(outputKg) || 0
  const lead   = parseFloat(leadKg) || 0
  const coating = selectedProduct?.coating_kg_per_1000 ?? 0
  const bwUsed = isJhar
    ? output - lead
    : output * (1 - coating / 1000)

  async function handleSubmit() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!entryDate) { setError('তারিখ দিন।'); return }
    if (!productId) { setError('উৎপাদিত পণ্য নির্বাচন করুন।'); return }
    if (!sourceProductId) { setError('কাঁচামাল (BW) নির্বাচন করুন।'); return }
    if (!outputKg || parseFloat(outputKg) <= 0) { setError('উৎপাদন (KG) দিন।'); return }
    if (!isAdmin && entryDate !== todayDhaka()) { setError('আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না।'); return }
    if (closedUpTo && entryDate <= closedUpTo) { setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই তারিখে এন্ট্রি করা যাবে না`); return }

    setSaving(true)
    try {
      const { error: err } = await supabase.from('production_log').insert({
        entry_date: entryDate,
        product_id: productId,
        source_product_id: sourceProductId,
        output_kg: parseFloat(outputKg),
        lead_kg: showCoating ? (parseFloat(leadKg) || 0) : 0,
        note: note || null,
        created_by: profile!.id,
      })
      if (err) {
        if (err.code === '23505') {
          throw new Error('এই তারিখে এই পণ্যের উৎপাদন ইতিমধ্যে এন্ট্রি করা হয়েছে। একই দিনে একই পণ্য দুইবার দেওয়া যাবে না।')
        }
        throw err
      }
      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      const msg = (e as { message?: string })?.message ?? 'সংরক্ষণ ব্যর্থ হয়েছে।'
      setError(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {!online && (
        <div className="bg-red-600 text-white text-sm font-medium text-center py-2">ইন্টারনেট নেই</div>
      )}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">উৎপাদন এন্ট্রি</h1>
      </div>

      {success && (
        <div className="mx-4 mt-4 bg-green-100 border border-green-300 rounded-xl px-4 py-3 text-green-800 text-sm font-medium text-center">
          উৎপাদন সংরক্ষিত হয়েছে ✓
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        {/* Date */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ</label>
          <input type="date" value={entryDate} max={todayDhaka()}
            onChange={e => setEntryDate(e.target.value)}
            readOnly={!isAdmin}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500" />
          {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
        </div>

        {/* Finished product */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">উৎপাদিত পণ্য</label>
          <select value={productId} onChange={e => handleProductChange(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500">
            <option value="">— GI Wire / Jhar Wire নির্বাচন করুন —</option>
            {finishedProducts.map(p => (
              <option key={p.id} value={p.id}>{p.name} ({p.code}) — {p.type === 'jhar_wire' ? 'ঝার' : 'জিআই'}</option>
            ))}
          </select>
        </div>

        {/* Source BW */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">কাঁচামাল (MS Wire)</label>
          <select value={sourceProductId} onChange={e => setSourceProductId(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500">
            <option value="">— নির্বাচন করুন —</option>
            {blackWireProducts.map(p => (
              <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
            ))}
          </select>
        </div>

        {/* Output KG */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">উৎপাদন (KG)</label>
          <input type="number" inputMode="decimal" placeholder="০"
            value={outputKg} onChange={e => setOutputKg(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500" />
        </div>

        {/* Zinc (GI) or Lead (Jhar) — actual consumed */}
        {showCoating && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              {isJhar ? 'প্রকৃত সীসা/লেড (KG)' : 'প্রকৃত জিঙ্ক (KG)'}
            </label>
            <input type="number" inputMode="decimal" placeholder="০"
              value={leadKg} onChange={e => setLeadKg(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500" />
            <p className="text-xs text-gray-400 mt-1">
              {isJhar
                ? 'ঝার ওয়্যারে প্রকৃত সীসা ব্যবহার'
                : 'জিআই ওয়্যারে প্রকৃত জিঙ্ক ব্যবহার (স্টক থেকে কাটা হবে)'}
            </p>
          </div>
        )}

        {/* Preview */}
        {output > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-sm space-y-1">
            <div className="flex justify-between">
              <span className="text-gray-600">উৎপাদন</span>
              <span className="font-semibold text-blue-800">{output.toLocaleString()} KG</span>
            </div>
            {showCoating && lead > 0 && (
              <div className="flex justify-between">
                <span className="text-gray-600">{isJhar ? 'সীসা ব্যবহার' : 'জিঙ্ক ব্যবহার'}</span>
                <span className="font-semibold text-orange-700">{lead.toLocaleString()} KG</span>
              </div>
            )}
            <div className="flex justify-between border-t border-blue-200 pt-1">
              <span className="text-gray-600">BW প্রয়োজন (আনুমানিক)</span>
              <span className="font-semibold text-gray-800">{bwUsed.toLocaleString()} KG</span>
            </div>
          </div>
        )}

        {/* Note */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">নোট — ঐচ্ছিক</label>
          <textarea rows={2} placeholder="অতিরিক্ত তথ্য..."
            value={note} onChange={e => setNote(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500 resize-none" />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button onClick={handleSubmit} disabled={saving || !online || success}
          className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60">
          {saving ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? 'সংরক্ষিত ✓' : 'সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
