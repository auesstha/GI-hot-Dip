import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import { useAuth } from '../../../contexts/AuthContext'

interface ExpenseItem {
  id: string
  name: string
  pl_group: string
  status: string
}

const GROUP_LABELS: Record<string, string> = {
  repairs_spares: 'মেরামত/যন্ত্রাংশ',
  utilities_rent: 'বিদ্যুৎ/ভাড়া',
  food: 'খাবার',
  local_transport: 'স্থানীয় পরিবহন',
  truck: 'ট্রাক',
  wages_expense: 'বেতন ব্যয়',
  office_other: 'অফিস/অন্যান্য',
  finance: 'অর্থায়ন',
}

const BLANK: Omit<ExpenseItem, 'id'> = { name: '', pl_group: 'repairs_spares', status: 'active' }

interface Toast { message: string; type: 'success' | 'error' }

// ── Extracted outside component to prevent remount on every render ──
function FormFields({ form, setForm, nameErr }: {
  form: Omit<ExpenseItem, 'id'>
  setForm: (f: Omit<ExpenseItem, 'id'>) => void
  nameErr: string
}) {
  return (
    <div className="space-y-3 mt-3">
      <div>
        <label className="text-xs text-gray-500 font-medium">নাম *</label>
        <input className={`w-full border rounded-xl px-3 py-2 text-sm mt-1 ${nameErr ? 'border-red-400' : 'border-gray-200'}`}
          value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="ব্যয়ের নাম" />
        {nameErr && <p className="text-xs text-red-500 mt-1">{nameErr}</p>}
      </div>
      <div>
        <label className="text-xs text-gray-500 font-medium">P&L গ্রুপ</label>
        <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
          value={form.pl_group} onChange={e => setForm({ ...form, pl_group: e.target.value })}>
          {Object.entries(GROUP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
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

export default function ExpenseMaster() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [items, setItems] = useState<ExpenseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<Toast | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [newForm, setNewForm] = useState({ ...BLANK })
  const [editId, setEditId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Omit<ExpenseItem, 'id'>>({ ...BLANK })
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState('')

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchAll = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase.from('expense_items').select('*').order('pl_group').order('name')
    setItems((data ?? []) as ExpenseItem[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function handleCreate() {
    setNameError('')
    if (!newForm.name.trim()) { setNameError('নাম আবশ্যক'); return }
    setSaving(true)
    const { error } = await supabase.from('expense_items').insert({
      name: newForm.name.trim(), pl_group: newForm.pl_group, status: newForm.status,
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
    const { error } = await supabase.from('expense_items').update({
      name: editForm.name.trim(), pl_group: editForm.pl_group, status: editForm.status,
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

  function startEdit(item: ExpenseItem) {
    setShowNew(false); setNameError('')
    setEditId(item.id)
    setEditForm({ name: item.name, pl_group: item.pl_group, status: item.status })
  }

  const activeItems = items.filter(i => i.status === 'active')
  const inactiveItems = items.filter(i => i.status === 'inactive')
  const grouped: Record<string, ExpenseItem[]> = {}
  for (const item of activeItems) {
    if (!grouped[item.pl_group]) grouped[item.pl_group] = []
    grouped[item.pl_group].push(item)
  }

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
        <h1 className="text-lg font-bold">ব্যয় আইটেম</h1>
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
            <p className="text-sm font-bold text-gray-700">নতুন ব্যয় আইটেম</p>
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
          <div className="space-y-4">
            {Object.entries(GROUP_LABELS).map(([grp, grpLabel]) => {
              const grpItems = grouped[grp] ?? []
              if (grpItems.length === 0) return null
              return (
                <div key={grp}>
                  <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2 px-1">{grpLabel}</p>
                  <div className="space-y-2">
                    {grpItems.map(item => (
                      <div key={item.id} className="bg-white rounded-2xl shadow-sm overflow-hidden">
                        <button onClick={() => editId === item.id ? setEditId(null) : startEdit(item)}
                          className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-gray-50">
                          <p className="text-sm font-semibold text-gray-800 truncate flex-1">{item.name}</p>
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
                </div>
              )
            })}
            {inactiveItems.length > 0 && (
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2 px-1">নিষ্ক্রিয়</p>
                <div className="space-y-2">
                  {inactiveItems.map(item => (
                    <div key={item.id} className="bg-white rounded-2xl shadow-sm overflow-hidden opacity-60">
                      <button onClick={() => editId === item.id ? setEditId(null) : startEdit(item)}
                        className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-gray-50">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <p className="text-sm font-semibold text-gray-800 truncate">{item.name}</p>
                          <span className="text-xs bg-gray-200 text-gray-500 px-2 py-0.5 rounded-full shrink-0">নিষ্ক্রিয়</span>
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
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
