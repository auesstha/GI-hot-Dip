import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

interface Party { id: string; name: string }
interface CostCenter { id: string; name: string }

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function OutsideLabourForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [entryDate, setEntryDate] = useState(todayDhaka())
  const [partyId, setPartyId] = useState('')
  const [workDescription, setWorkDescription] = useState('')
  const [billType, setBillType] = useState<'daily' | 'lump'>('daily')
  const [days, setDays] = useState('')
  const [rate, setRate] = useState('')
  const [lumpSum, setLumpSum] = useState('')
  const [costCenterId, setCostCenterId] = useState('')

  const [parties, setParties] = useState<Party[]>([])
  const [costCenters, setCostCenters] = useState<CostCenter[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [closedUpTo, setClosedUpTo] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      const [{ data: p }, { data: cc }, { data: bc }] = await Promise.all([
        supabase.from('parties').select('id,name').eq('type', 'outside_labour').eq('status', 'active').order('name'),
        supabase.from('cost_centers').select('id,name').eq('status', 'active').order('name'),
        supabase.from('books_closed').select('closed_up_to').order('closed_up_to', { ascending: false }).limit(1).maybeSingle(),
      ])
      setParties((p ?? []) as Party[])
      setCostCenters((cc ?? []) as CostCenter[])
      if (bc) setClosedUpTo((bc as { closed_up_to: string }).closed_up_to)
    }
    load()
  }, [])

  const computedAmount = billType === 'lump'
    ? parseFloat(lumpSum) || 0
    : (parseFloat(days) || 0) * (parseFloat(rate) || 0)

  async function handleSubmit() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    setError(null)
    if (!entryDate) { setError('তারিখ দিন।'); return }
    if (!partyId) { setError('বাইরের শ্রমিক নির্বাচন করুন।'); return }
    if (!workDescription.trim()) { setError('কাজের বিবরণ দিন।'); return }
    if (billType === 'daily' && (!days || !rate)) { setError('দিন ও হার দিন।'); return }
    if (billType === 'lump' && !lumpSum) { setError('একমুঠো পরিমাণ দিন।'); return }
    if (!isAdmin && entryDate !== todayDhaka()) { setError('আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না।'); return }
    if (closedUpTo && entryDate <= closedUpTo) { setError(`বই বন্ধ আছে (${closedUpTo} পর্যন্ত) — এই তারিখে এন্ট্রি করা যাবে না`); return }

    setSaving(true)
    try {
      const { error: err } = await supabase.from('outside_labour_bills').insert({
        entry_date: entryDate,
        party_id: partyId,
        work_description: workDescription,
        days: billType === 'daily' ? parseFloat(days) : 0,
        rate: billType === 'daily' ? parseFloat(rate) : 0,
        lump_sum: billType === 'lump' ? parseFloat(lumpSum) : 0,
        cost_center_id: costCenterId || null,
        created_by: profile!.id,
      })
      if (err) throw err
      setSuccess(true)
      setTimeout(() => navigate(-1), 1200)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে।')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-500"
  const labelCls = "block text-xs font-semibold text-gray-500 mb-1"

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
        <h1 className="text-lg font-bold">বাইরের শ্রমিক বিল</h1>
      </div>

      {success && (
        <div className="mx-4 mt-4 bg-green-100 border border-green-300 rounded-xl px-4 py-3 text-green-800 text-sm font-medium text-center">
          বিল সংরক্ষিত হয়েছে ✓
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        <div>
          <label className={labelCls}>তারিখ</label>
          <input type="date" value={entryDate} max={todayDhaka()}
            onChange={e => setEntryDate(e.target.value)}
            readOnly={!isAdmin}
            className={inputCls} />
          {closedUpTo && <p className="text-xs text-orange-600 mt-1">বই বন্ধ: {closedUpTo} পর্যন্ত</p>}
        </div>

        <div>
          <label className={labelCls}>বাইরের শ্রমিক</label>
          <select value={partyId} onChange={e => setPartyId(e.target.value)} className={inputCls}>
            <option value="">— নির্বাচন করুন —</option>
            {parties.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>কাজের বিবরণ</label>
          <textarea rows={2} value={workDescription} onChange={e => setWorkDescription(e.target.value)}
            placeholder="কাজের ধরন লিখুন..."
            className={inputCls + ' resize-none'} />
        </div>

        {/* Bill type toggle */}
        <div>
          <label className={labelCls}>বিলের ধরন</label>
          <div className="flex gap-2">
            <button
              onClick={() => setBillType('daily')}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${billType === 'daily' ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-gray-600 border-gray-300'}`}
            >
              দৈনিক হার
            </button>
            <button
              onClick={() => setBillType('lump')}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${billType === 'lump' ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-gray-600 border-gray-300'}`}
            >
              একমুঠো
            </button>
          </div>
        </div>

        {billType === 'daily' ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>দিনের সংখ্যা</label>
              <input type="number" inputMode="decimal" step="0.5" min="0"
                value={days} onChange={e => setDays(e.target.value)}
                placeholder="০" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>হার (৳/দিন)</label>
              <input type="number" inputMode="decimal" min="0"
                value={rate} onChange={e => setRate(e.target.value)}
                placeholder="০" className={inputCls} />
            </div>
          </div>
        ) : (
          <div>
            <label className={labelCls}>একমুঠো পরিমাণ (৳)</label>
            <input type="number" inputMode="decimal" min="0"
              value={lumpSum} onChange={e => setLumpSum(e.target.value)}
              placeholder="০" className={inputCls} />
          </div>
        )}

        {/* Amount preview */}
        {computedAmount > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex justify-between text-sm">
            <span className="text-gray-600">মোট বিল</span>
            <span className="font-bold text-blue-800">৳{computedAmount.toLocaleString()}</span>
          </div>
        )}

        <div>
          <label className={labelCls}>কস্ট সেন্টার — ঐচ্ছিক</label>
          <select value={costCenterId} onChange={e => setCostCenterId(e.target.value)} className={inputCls}>
            <option value="">— নির্বাচন করুন —</option>
            {costCenters.map(cc => (
              <option key={cc.id} value={cc.id}>{cc.name}</option>
            ))}
          </select>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm">{error}</div>
        )}
      </div>

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-4">
        <button onClick={handleSubmit} disabled={saving || !online || success}
          className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-xl flex items-center justify-center gap-2 disabled:opacity-60">
          {saving
            ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : success ? 'সংরক্ষিত ✓' : 'সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )
}
