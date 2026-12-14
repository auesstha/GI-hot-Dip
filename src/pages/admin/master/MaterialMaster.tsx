import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import { useAuth } from '../../../contexts/AuthContext'

interface Material {
  id: string
  name: string
  unit: string
  category: string
  opening_qty: number
  opening_rate: number
  status: string
}

const CAT_LABELS: Record<string, string> = {
  raw: 'কাঁচামাল',
  packaging: 'প্যাকেজিং',
}

const BLANK: Omit<Material, 'id'> = {
  name: '', unit: 'KG', category: 'raw', opening_qty: 0, opening_rate: 0, status: 'active',
}

interface Toast { message: string; type: 'success' | 'error' }

// ── Extracted outside component to prevent remount on every render ──
function FormFields({ form, setForm, nameErr }: {
  form: Omit<Material, 'id'>
  setForm: (f: Omit<Material, 'id'>) => void
  nameErr: string
}) {
  return (
    <div className="space-y-3 mt-3">
      <div>
        <label className="text-xs text-gray-500 font-medium">নাম *</label>
        <input className={`w-full border rounded-xl px-3 py-2 text-sm mt-1 ${nameErr ? 'border-red-400' : 'border-gray-200'}`}
          value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="উপাদানের নাম" />
        {nameErr && <p className="text-xs text-red-500 mt-1">{nameErr}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">একক</label>
          <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} placeholder="KG" />
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">ক্যাটাগরি</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
            {Object.entries(CAT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">প্রারম্ভিক পরিমাণ</label>
          <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.opening_qty} onChange={e => setForm({ ...form, opening_qty: Number(e.target.value) })} />
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">প্রারম্ভিক দর</label>
          <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.opening_rate} onChange={e => setForm({ ...form, opening_rate: Number(e.target.value) })} />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <label className="text-xs text-gray-500 font-medium">স্ট্যাটাস</label>
        <button type="button"
          onClick={() => setForm({ ...form, status: form.status === 'active' ? 'inactive' : 'active' })}
          className={`px-3 py-1 rounded-full text-xs font-medium ${form.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
          {form.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
        </button>
      </div>
    </div>
  )
}

export default function MaterialMaster() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [items, setItems] = useState<Material[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<Toast | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [newForm, setNewForm] = useState({ ...BLANK })
  const [editId, setEditId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Omit<Material, 'id'>>({ ...BLANK })
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState('')

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchAll = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase.from('materials').select('*').order('status').order('name')
    setItems((data ?? []) as Material[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function handleCreate() {
    setNameError('')
    if (!newForm.name.trim()) { setNameError('নাম আবশ্যক'); return }
    setSaving(true)
    const { error } = await supabase.from('materials').insert({
      name: newForm.name.trim(), unit: newForm.unit || 'KG',
      category: newForm.category, opening_qty: newForm.opening_qty,
      opening_rate: newForm.opening_rate, status: newForm.status,
    })
    setSaving(false)
    if (error) {
      if (error.code === '23505') setNameError('এই নামটি ইতিমধ্যে আছে')
      else showToast('সংরক্ষণ ব্যর্থ হয়েছে', 'error')
      return
    }
    showToast('সফলভাবে যোগ করা হয়েছে', 'success')
    setShowNew(false); setNewForm({ ...BLANK }); fetchAll()
  }

  async function handleUpdate() {
    if (!editId) return
    setNameError('')
    if (!editForm.name.trim()) { setNameError('নাম আবশ্যক'); return }
    setSaving(true)
    const { error } = await supabase.from('materials').update({
      name: editForm.name.trim(), unit: editForm.unit || 'KG',
      category: editForm.category, opening_qty: editForm.opening_qty,
      opening_rate: editForm.opening_rate, status: editForm.status,
    }).eq('id', editId)
    setSaving(false)
    if (error) {
      if (error.code === '23505') setNameError('এই নামটি ইতিমধ্যে আছে')
      else showToast('আপডেট ব্যর্থ হয়েছে', 'error')
      return
    }
    showToast('আপডেট হয়েছে', 'success')
    setEditId(null); fetchAll()
  }

  function startEdit(item: Material) {
    setShowNew(false); setNameError('')
    setEditId(item.id)
    setEditForm({ name: item.name, unit: item.unit, category: item.category,
      opening_qty: item.opening_qty, opening_rate: item.opening_rate, status: item.status })
  }

  const sorted = [...items].sort((a, b) => {
    if (a.status === b.status) return a.name.localeCompare(b.name)
    return a.status === 'active' ? -1 : 1
  })

  return (
    <div className="min-h-screen bg-gray-50">
      {toast && (
        <div className={`fixed top-4 left-4 right-4 z-50 px-4 py-3 rounded-xl text-white text-sm font-medium shadow-lg ${toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'}`}>
          {toast.message}
        </div>
      )}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate('/admin/master')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">কাঁচামাল তালিকা</h1>
      </div>

      <div className="px-4 py-4">
        {isAdmin && (
          <button
            onClick={() => { setShowNew(v => !v); setEditId(null); setNameError('') }}
            className="w-full bg-blue-700 text-white rounded-xl py-3 text-sm font-semibold mb-4 active:opacity-80"
          >
            + নতুন যোগ করুন
          </button>
        )}

        {showNew && (
          <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
            <p className="text-sm font-bold text-gray-700">নতুন উপাদান</p>
            <FormFields form={newForm} setForm={setNewForm} nameErr={nameError} />
            <div className="flex gap-2 mt-4">
              <button onClick={handleCreate} disabled={saving}
                className="flex-1 bg-blue-700 text-white rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60 active:opacity-80">
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
              <button onClick={() => { setShowNew(false); setNameError('') }}
                className="flex-1 bg-gray-100 text-gray-700 rounded-xl py-2.5 text-sm font-semibold active:opacity-80">
                বাতিল
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="space-y-2">
            {sorted.map(item => (
              <div key={item.id} className={`bg-white rounded-2xl shadow-sm overflow-hidden ${item.status === 'inactive' ? 'opacity-60' : ''}`}>
                <button onClick={() => editId === item.id ? setEditId(null) : startEdit(item)}
                  className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-gray-50">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-gray-800 truncate">{item.name}</p>
                      {item.status === 'inactive' && (
                        <span className="text-xs bg-gray-200 text-gray-500 px-2 py-0.5 rounded-full shrink-0">নিষ্ক্রিয়</span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">{CAT_LABELS[item.category] ?? item.category} · {item.unit}</p>
                  </div>
                  <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 text-gray-300 transition-transform ${editId === item.id ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
                {editId === item.id && isAdmin && (
                  <div className="px-4 pb-4 border-t border-gray-100">
                    <FormFields form={editForm} setForm={setEditForm} nameErr={nameError} />
                    <div className="flex gap-2 mt-4">
                      <button onClick={handleUpdate} disabled={saving}
                        className="flex-1 bg-blue-700 text-white rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60 active:opacity-80">
                        {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                      </button>
                      <button onClick={() => { setEditId(null); setNameError('') }}
                        className="flex-1 bg-gray-100 text-gray-700 rounded-xl py-2.5 text-sm font-semibold active:opacity-80">
                        বাতিল
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
