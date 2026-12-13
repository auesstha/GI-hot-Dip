import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface Party { id: string; name: string }
interface Product { id: string; code: string; name: string }
interface OpenBhatti {
  id: string
  send_date: string
  owner_name: string
  product_name: string
  sent_kg: number
  returned_kg: number
  at_bhatti_kg: number
  status: string
}

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

type Mode = 'send' | 'return'

export default function BhattiForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [mode, setMode] = useState<Mode>('send')

  // Send fields
  const [sendDate, setSendDate] = useState(todayDhaka())
  const [ownerId, setOwnerId] = useState('')
  const [productId, setProductId] = useState('')
  const [sentKg, setSentKg] = useState('')
  const [ratePerKg, setRatePerKg] = useState('')
  const [note, setNote] = useState('')

  // Return fields
  const [openRows, setOpenRows] = useState<OpenBhatti[]>([])
  const [selectedLogId, setSelectedLogId] = useState('')
  const [returnDate, setReturnDate] = useState(todayDhaka())
  const [returnedKg, setReturnedKg] = useState('')

  const [owners, setOwners] = useState<Party[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const [closedUpTo, setClosedUpTo] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      const [ownersRes, productsRes, openRes, bcRes] = await Promise.all([
        supabase.from('parties').select('id,name').eq('type','bhatti_owner').eq('status','active').order('name'),
        supabase.from('products').select('id,code,name').eq('status','active').order('name'),
        supabase.from('v_bhatti_statement').select('id,send_date,owner_name,product_code,sent_kg,returned_kg,at_bhatti_kg,status').neq('status','closed').order('send_date'),
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to', { ascending: false }).limit(1).maybeSingle(),
      ])
      if (bcRes.data) setClosedUpTo((bcRes.data as { closed_up_to: string }).closed_up_to)
      setOwners((ownersRes.data ?? []) as Party[])
      setProducts((productsRes.data ?? []) as Product[])
      setOpenRows((openRes.data ?? []).map((r: Record<string,unknown>) => ({
        id: r.id as string,
        send_date: r.send_date as string,
        owner_name: r.owner_name as string,
        product_name: r.product_code as string,
        sent_kg: Number(r.sent_kg),
        returned_kg: Number(r.returned_kg),
        at_bhatti_kg: Number(r.at_bhatti_kg),
        status: r.status as string,
      })))
    }
    load()
  }, [])

  async function handleSend() {
    if (!online) { setError('ইন্টারনেট নেই।'); return }
    setError(null)
    if (!sendDate || !ownerId || !productId || !sentKg || parseFloat(sentKg) <= 0) {
      setError('সব তথ্য দিন।'); return
    }
    if (!isAdmin && sendDate !== todayDhaka()) { setError('আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না।'); return }
    if (closedUpTo && sendDate <= closedUpTo) { setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই তারিখে এন্ট্রি করা যাবে না`); return }
    setSaving(true)
    try {
      const { error: err } = await supabase.from('bhatti_log').insert({
        send_date: sendDate,
        bhatti_owner_id: ownerId,
        product_id: productId,
        sent_kg: parseFloat(sentKg),
        rate_per_kg: ratePerKg ? parseFloat(ratePerKg) : null,
        note: note || null,
        created_by: profile!.id,
      })
      if (err) throw err
      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally { setSaving(false) }
  }

  async function handleReturn() {
    if (!online) { setError('ইন্টারনেট নেই।'); return }
    setError(null)
    if (!selectedLogId || !returnedKg || parseFloat(returnedKg) <= 0) {
      setError('ভাট্টি লগ এবং ফেরত পরিমাণ দিন।'); return
    }
    const row = openRows.find(r => r.id === selectedLogId)
    if (row && parseFloat(returnedKg) > row.at_bhatti_kg) {
      setError(`ভাট্টিতে আছে ${row.at_bhatti_kg} KG — এর বেশি ফেরত দেওয়া যাবে না।`); return
    }
    setSaving(true)
    try {
      const newReturned = (row?.returned_kg ?? 0) + parseFloat(returnedKg)
      const newStatus = newReturned >= (row?.sent_kg ?? 0) ? 'closed' : 'partial'
      const { error: err } = await supabase.from('bhatti_log')
        .update({ return_date: returnDate, returned_kg: newReturned, status: newStatus })
        .eq('id', selectedLogId)
      if (err) throw err
      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally { setSaving(false) }
  }

  const selectedRow = openRows.find(r => r.id === selectedLogId)

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {!online && <div className="bg-red-600 text-white text-sm text-center py-2">ইন্টারনেট নেই</div>}

      <div className="bg-orange-700 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">বাইরের ভাট্টি</h1>
      </div>

      {/* Mode toggle */}
      <div className="flex bg-white border-b border-gray-200">
        {(['send','return'] as Mode[]).map(m => (
          <button key={m} onClick={() => { setMode(m); setError(null); setSuccess(false) }}
            className={`flex-1 py-3 text-sm font-medium border-b-2 transition-colors ${
              mode === m ? 'border-orange-700 text-orange-700' : 'border-transparent text-gray-500'
            }`}>
            {m === 'send' ? 'পাঠানো' : 'ফেরত'}
          </button>
        ))}
      </div>

      {success && (
        <div className="mx-4 mt-4 bg-green-100 border border-green-300 rounded-xl px-4 py-3 text-green-800 text-sm text-center">
          সংরক্ষিত হয়েছে ✓
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        {mode === 'send' ? (
          <>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ</label>
              <input type="date" value={sendDate} max={todayDhaka()} readOnly={!isAdmin}
                onChange={e => setSendDate(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500" />
              {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">ভাট্টি মালিক</label>
              <select value={ownerId} onChange={e => setOwnerId(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500">
                <option value="">— নির্বাচন করুন —</option>
                {owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">পণ্য (Black Wire)</label>
              <select value={productId} onChange={e => setProductId(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500">
                <option value="">— নির্বাচন করুন —</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">পাঠানো (KG)</label>
              <input type="number" inputMode="decimal" placeholder="০"
                value={sentKg} onChange={e => setSentKg(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">রেট (৳/KG) — ঐচ্ছিক</label>
              <input type="number" inputMode="decimal" placeholder="০.০০"
                value={ratePerKg} onChange={e => setRatePerKg(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">নোট — ঐচ্ছিক</label>
              <textarea rows={2} value={note} onChange={e => setNote(e.target.value)}
                className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500 resize-none" />
            </div>
          </>
        ) : (
          <>
            {openRows.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <p className="text-3xl mb-2">🔥</p>
                <p className="text-sm">কোনো খোলা ভাট্টি লগ নেই</p>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">ভাট্টি লগ নির্বাচন করুন</label>
                  <select value={selectedLogId} onChange={e => setSelectedLogId(e.target.value)}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500">
                    <option value="">— নির্বাচন করুন —</option>
                    {openRows.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.owner_name} — {r.product_name} — {r.at_bhatti_kg} KG বাকি ({r.send_date})
                      </option>
                    ))}
                  </select>
                </div>
                {selectedRow && (
                  <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 text-sm space-y-1">
                    <div className="flex justify-between"><span className="text-gray-600">পাঠানো</span><span className="font-semibold">{selectedRow.sent_kg} KG</span></div>
                    <div className="flex justify-between"><span className="text-gray-600">আগে ফেরত</span><span className="font-semibold">{selectedRow.returned_kg} KG</span></div>
                    <div className="flex justify-between border-t border-orange-200 pt-1"><span className="text-gray-600">এখনও ভাট্টিতে</span><span className="font-bold text-orange-700">{selectedRow.at_bhatti_kg} KG</span></div>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">ফেরত তারিখ</label>
                  <input type="date" value={returnDate} max={todayDhaka()} readOnly={!isAdmin}
                    onChange={e => setReturnDate(e.target.value)}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">ফেরত পরিমাণ (KG)</label>
                  <input type="number" inputMode="decimal" placeholder="০"
                    value={returnedKg} onChange={e => setReturnedKg(e.target.value)}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-orange-500" />
                </div>
              </>
            )}
          </>
        )}

        {error && <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>}
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button
          onClick={mode === 'send' ? handleSend : handleReturn}
          disabled={saving || !online || success || (mode === 'return' && openRows.length === 0)}
          className="w-full h-12 bg-orange-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60">
          {saving ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? 'সংরক্ষিত ✓' : mode === 'send' ? 'পাঠানো সংরক্ষণ করুন' : 'ফেরত সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
