import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'

interface AssetRow {
  id: string
  reference_id: string
  name: string
  category: string | null
  qty: number
  location: string | null
  status: string
  purchase_date: string | null
  purchase_cost: number
  sale_amount: number
  notes: string | null
}

const STATUS_BN: Record<string, string> = {
  in_use:   'ব্যবহারে',
  stored:   'সংরক্ষিত',
  for_sale: 'বিক্রয়ের জন্য',
  sold:     'বিক্রিত',
  scrapped: 'বাতিল',
}

const STATUS_COLOR: Record<string, string> = {
  in_use:   'bg-green-100 text-green-700',
  stored:   'bg-blue-100 text-blue-700',
  for_sale: 'bg-yellow-100 text-yellow-700',
  sold:     'bg-gray-100 text-gray-500',
  scrapped: 'bg-red-100 text-red-500',
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

const inputCls = 'w-full h-11 border border-gray-200 rounded-2xl px-3.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:border-transparent focus:bg-white transition-colors'
const labelCls = 'block text-xs font-semibold text-gray-500 mb-1.5'

export default function AssetAdmin() {
  const navigate = useNavigate()

  const [rows, setRows] = useState<AssetRow[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [filterStatus, setFilterStatus] = useState<string>('all')

  // Form state
  const [referenceId, setReferenceId] = useState('')
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [qty, setQty] = useState('1')
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState<string>('in_use')
  const [purchaseDate, setPurchaseDate] = useState(todayDhaka())
  const [purchaseCost, setPurchaseCost] = useState('')
  const [saleAmount, setSaleAmount] = useState('0')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('assets')
      .select('*')
      .order('purchase_date', { ascending: false })
    setRows((data ?? []) as AssetRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  function openNew() {
    setEditId(null)
    setReferenceId(`ASSET-${Date.now()}`)
    setName('')
    setCategory('')
    setQty('1')
    setLocation('')
    setStatus('in_use')
    setPurchaseDate(todayDhaka())
    setPurchaseCost('')
    setSaleAmount('0')
    setNotes('')
    setError(null)
    setShowForm(true)
  }

  function openEdit(r: AssetRow) {
    setEditId(r.id)
    setReferenceId(r.reference_id)
    setName(r.name)
    setCategory(r.category ?? '')
    setQty(String(r.qty))
    setLocation(r.location ?? '')
    setStatus(r.status)
    setPurchaseDate(r.purchase_date ?? todayDhaka())
    setPurchaseCost(String(r.purchase_cost))
    setSaleAmount(String(r.sale_amount))
    setNotes(r.notes ?? '')
    setError(null)
    setShowForm(true)
  }

  async function handleSave() {
    setError(null)
    if (!referenceId.trim()) { setError('রেফারেন্স আইডি দিন।'); return }
    if (!name.trim()) { setError('সম্পদের নাম দিন।'); return }

    setSaving(true)
    try {
      const payload = {
        reference_id: referenceId.trim(),
        name: name.trim(),
        category: category.trim() || null,
        qty: parseInt(qty) || 1,
        location: location.trim() || null,
        status,
        purchase_date: purchaseDate || null,
        purchase_cost: parseFloat(purchaseCost) || 0,
        sale_amount: parseFloat(saleAmount) || 0,
        notes: notes.trim() || null,
      }

      if (editId) {
        const { error: err } = await supabase.from('assets').update(payload).eq('id', editId)
        if (err) throw err
      } else {
        const { error: err } = await supabase.from('assets').insert({ ...payload, created_at: new Date().toISOString() })
        if (err) throw err
      }

      setShowForm(false)
      await fetchData()
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ।'
      setError(msg.includes('unique') ? 'এই রেফারেন্স আইডি আগেই আছে।' : msg)
    } finally {
      setSaving(false)
    }
  }

  const filtered = filterStatus === 'all' ? rows : rows.filter(r => r.status === filterStatus)

  const totalCost = rows.reduce((s, r) => s + r.purchase_cost * r.qty, 0)
  const inUseCount = rows.filter(r => r.status === 'in_use').length

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-800 to-slate-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-base font-bold flex-1">সম্পদ রেজিস্টার</h1>
          <button onClick={openNew} className="bg-white text-slate-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80 press">
            + নতুন
          </button>
        </div>
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-rose-50 border-b border-rose-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">মোট ক্রয়মূল্য: </span>
            <span className="font-bold text-rose-700">{formatBDT(totalCost)}</span>
          </div>
          <div>
            <span className="text-gray-400">ব্যবহারে: </span>
            <span className="font-bold text-gray-600">{inUseCount}টি</span>
          </div>
          <div>
            <span className="text-gray-400">মোট: </span>
            <span className="font-bold text-gray-600">{rows.length}টি</span>
          </div>
        </div>
      )}

      {/* Form */}
      {showForm && (
        <div className="bg-white border-b border-gray-200 px-4 py-4 space-y-3">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-sm font-bold text-gray-700">{editId ? 'সম্পদ সম্পাদনা' : 'নতুন সম্পদ'}</h2>
            <button onClick={() => setShowForm(false)} className="text-gray-400 text-xs">বাতিল</button>
          </div>

          <div>
            <label className={labelCls}>সম্পদের নাম *</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} className={inputCls} placeholder="যেমন: ড্রয়িং মেশিন #৩" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>বিভাগ</label>
              <input type="text" value={category} onChange={e => setCategory(e.target.value)} className={inputCls} placeholder="যন্ত্রপাতি, যানবাহন..." />
            </div>
            <div>
              <label className={labelCls}>পরিমাণ</label>
              <input type="number" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div>
            <label className={labelCls}>রেফারেন্স আইডি (অনন্য)</label>
            <input type="text" value={referenceId} onChange={e => setReferenceId(e.target.value)} className={inputCls} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>ক্রয়মূল্য (৳)</label>
              <input type="number" inputMode="decimal" value={purchaseCost} onChange={e => setPurchaseCost(e.target.value)} placeholder="০" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>বিক্রয়মূল্য (৳)</label>
              <input type="number" inputMode="decimal" value={saleAmount} onChange={e => setSaleAmount(e.target.value)} placeholder="০" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>ক্রয়ের তারিখ</label>
              <input type="date" value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>অবস্থা</label>
              <select value={status} onChange={e => setStatus(e.target.value)} className={inputCls}>
                {Object.entries(STATUS_BN).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>স্থান / লোকেশন</label>
            <input type="text" value={location} onChange={e => setLocation(e.target.value)} className={inputCls} placeholder="কারখানা, গুদাম..." />
          </div>

          <div>
            <label className={labelCls}>নোট — ঐচ্ছিক</label>
            <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} className="w-full border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:border-transparent focus:bg-white transition-colors resize-none" />
          </div>

          {error && <p className="text-red-600 text-xs bg-red-50 rounded-lg px-3 py-2">{error}</p>}

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full h-11 bg-rose-700 text-white text-sm font-semibold rounded-xl disabled:opacity-60"
          >
            {saving ? 'সংরক্ষণ হচ্ছে...' : editId ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}
          </button>
        </div>
      )}

      {/* Filter */}
      {!loading && rows.length > 0 && (
        <div className="px-4 pt-3 pb-1 flex gap-2 overflow-x-auto scrollbar-none">
          {['all', 'in_use', 'stored', 'for_sale', 'sold', 'scrapped'].map(s => (
            <button
              key={s}
              onClick={() => setFilterStatus(s)}
              className={`text-xs px-3 py-1.5 rounded-full whitespace-nowrap flex-shrink-0 font-medium transition-colors ${
                filterStatus === s
                  ? 'bg-rose-700 text-white'
                  : 'bg-white text-gray-500 border border-gray-200'
              }`}
            >
              {s === 'all' ? 'সব' : STATUS_BN[s]}
            </button>
          ))}
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-rose-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏭</p>
            <p className="text-sm">{filterStatus === 'all' ? 'কোনো সম্পদ নেই। "+ নতুন" বোতামে চাপুন।' : 'এই অবস্থায় কোনো সম্পদ নেই।'}</p>
          </div>
        ) : (
          filtered.map(r => (
            <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-gray-800 truncate">{r.name}</p>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${STATUS_COLOR[r.status] ?? 'bg-gray-100 text-gray-500'}`}>
                      {STATUS_BN[r.status] ?? r.status}
                    </span>
                  </div>
                  <div className="flex gap-3 mt-1 text-xs text-gray-500 flex-wrap">
                    {r.category && <span>{r.category}</span>}
                    {r.qty > 1 && <span>পরিমাণ: {r.qty}</span>}
                    {r.location && <span>📍 {r.location}</span>}
                    {r.purchase_date && (
                      <span>{new Date(r.purchase_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    )}
                  </div>
                  {r.notes && <p className="text-xs text-gray-400 mt-1 truncate">{r.notes}</p>}
                  <p className="text-[10px] text-gray-300 mt-1">{r.reference_id}</p>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-bold text-gray-700">{formatBDT(r.purchase_cost * r.qty)}</p>
                  {r.sale_amount > 0 && (
                    <p className="text-xs text-green-600 mt-0.5">বিক্রয়: {formatBDT(r.sale_amount)}</p>
                  )}
                  <button
                    onClick={() => openEdit(r)}
                    className="mt-2 text-[10px] bg-blue-50 text-blue-700 px-2 py-1 rounded-lg"
                  >
                    সম্পাদনা
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
