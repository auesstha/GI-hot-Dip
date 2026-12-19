import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import { useAuth } from '../../../contexts/AuthContext'

interface ExpenseItem {
  id: string
  name: string
  pl_group: string
  subcategory: string | null
  classification: string | null
  cost_center_default: string | null
  is_direct_cost: boolean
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

const CLASS_LABELS: Record<string, string> = {
  A: 'A — সরাসরি উৎপাদন',
  B: 'B — উৎপাদন ওভারহেড',
  C: 'C — বিপণন/বিক্রয়',
  D: 'D — প্রশাসনিক',
  E: 'E — আর্থিক',
  F: 'F — মূলধনী/অন্যান্য',
}

const CLASS_COLORS: Record<string, string> = {
  A: 'bg-red-100 text-red-700',
  B: 'bg-orange-100 text-orange-700',
  C: 'bg-yellow-100 text-yellow-700',
  D: 'bg-blue-100 text-blue-700',
  E: 'bg-purple-100 text-purple-700',
  F: 'bg-gray-100 text-gray-600',
}

type FormData = Omit<ExpenseItem, 'id'>

const BLANK: FormData = {
  name: '', pl_group: 'repairs_spares', subcategory: '', classification: 'D',
  cost_center_default: 'ADMIN', is_direct_cost: false, status: 'active',
}

interface Toast { message: string; type: 'success' | 'error' }

function FormFields({ form, setForm, nameErr }: {
  form: FormData
  setForm: (f: FormData) => void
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

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-gray-500 font-medium">P&L গ্রুপ</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={form.pl_group} onChange={e => setForm({ ...form, pl_group: e.target.value })}>
            {Object.entries(GROUP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">শ্রেণিবিভাগ (A–F)</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={form.classification ?? 'D'} onChange={e => setForm({ ...form, classification: e.target.value })}>
            {Object.entries(CLASS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>

      <div>
        <label className="text-xs text-gray-500 font-medium">উপ-বিভাগ (ঐচ্ছিক)</label>
        <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
          value={form.subcategory ?? ''} onChange={e => setForm({ ...form, subcategory: e.target.value })}
          placeholder="যেমন: Factory Utilities, Spare Parts…" />
      </div>

      <div>
        <label className="text-xs text-gray-500 font-medium">ডিফল্ট কস্ট সেন্টার</label>
        <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
          value={form.cost_center_default ?? 'ADMIN'} onChange={e => setForm({ ...form, cost_center_default: e.target.value })}>
          <option value="GI PRODUCTION">GI PRODUCTION</option>
          <option value="BHATTI">BHATTI</option>
          <option value="ADMIN">ADMIN</option>
        </select>
      </div>

      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2">
          <button type="button"
            onClick={() => setForm({ ...form, is_direct_cost: !form.is_direct_cost })}
            className={`w-10 h-5 rounded-full transition-colors ${form.is_direct_cost ? 'bg-blue-600' : 'bg-gray-200'}`}>
            <div className={`w-4 h-4 bg-white rounded-full shadow transition-transform mx-0.5 ${form.is_direct_cost ? 'translate-x-5' : ''}`} />
          </button>
          <span className="text-xs text-gray-600">সরাসরি উৎপাদন খরচ (COGS)</span>
        </div>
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
  const [newForm, setNewForm] = useState<FormData>({ ...BLANK })
  const [editId, setEditId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<FormData>({ ...BLANK })
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState('')
  const [viewMode, setViewMode] = useState<'classification' | 'pl_group'>('classification')

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchAll = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('expense_items')
      .select('id, name, pl_group, subcategory, classification, cost_center_default, is_direct_cost, status')
      .order('classification').order('pl_group').order('name')
    setItems((data ?? []) as ExpenseItem[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function handleCreate() {
    setNameError('')
    if (!newForm.name.trim()) { setNameError('নাম আবশ্যক'); return }
    setSaving(true)
    const { error } = await supabase.from('expense_items').insert({
      name: newForm.name.trim(),
      pl_group: newForm.pl_group,
      subcategory: newForm.subcategory || null,
      classification: newForm.classification || null,
      cost_center_default: newForm.cost_center_default || null,
      is_direct_cost: newForm.is_direct_cost,
      status: newForm.status,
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
      name: editForm.name.trim(),
      pl_group: editForm.pl_group,
      subcategory: editForm.subcategory || null,
      classification: editForm.classification || null,
      cost_center_default: editForm.cost_center_default || null,
      is_direct_cost: editForm.is_direct_cost,
      status: editForm.status,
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
    setEditForm({
      name: item.name, pl_group: item.pl_group,
      subcategory: item.subcategory ?? '',
      classification: item.classification ?? 'D',
      cost_center_default: item.cost_center_default ?? 'ADMIN',
      is_direct_cost: item.is_direct_cost ?? false,
      status: item.status,
    })
  }

  const activeItems = items.filter(i => i.status === 'active')
  const inactiveItems = items.filter(i => i.status === 'inactive')

  // Group by classification A-F or by pl_group
  function groupBy(arr: ExpenseItem[], key: 'classification' | 'pl_group') {
    const groups: Record<string, ExpenseItem[]> = {}
    for (const item of arr) {
      const k = (item[key] ?? 'other') as string
      if (!groups[k]) groups[k] = []
      groups[k].push(item)
    }
    return groups
  }

  const groupedActive = groupBy(activeItems, viewMode)
  const groupKeys = viewMode === 'classification'
    ? ['A', 'B', 'C', 'D', 'E', 'F']
    : Object.keys(GROUP_LABELS)

  function groupLabel(key: string) {
    return viewMode === 'classification'
      ? (CLASS_LABELS[key] ?? key)
      : (GROUP_LABELS[key] ?? key)
  }

  function ItemCard({ item }: { item: ExpenseItem }) {
    const isEditing = editId === item.id
    return (
      <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
        <button onClick={() => isEditing ? setEditId(null) : startEdit(item)}
          className="w-full px-4 py-3 flex items-center gap-3 text-left active:bg-gray-50">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-800 truncate">{item.name}</p>
            {item.subcategory && (
              <p className="text-xs text-gray-400 truncate mt-0.5">{item.subcategory}</p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {item.is_direct_cost && (
              <span className="text-xs bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full">COGS</span>
            )}
            {item.classification && viewMode !== 'classification' && (
              <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${CLASS_COLORS[item.classification] ?? 'bg-gray-100 text-gray-500'}`}>
                {item.classification}
              </span>
            )}
          </div>
          <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 text-gray-300 transition-transform ${isEditing ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>
        {isEditing && isAdmin && (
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
    )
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
        <h1 className="text-lg font-bold flex-1">ব্যয় আইটেম</h1>
        <span className="text-xs text-blue-200">{activeItems.length} সক্রিয়</span>
      </div>

      {/* Classification legend */}
      <div className="px-4 pt-3 pb-1">
        <div className="flex gap-1.5 flex-wrap">
          {Object.entries(CLASS_LABELS).map(([k, l]) => (
            <span key={k} className={`text-xs px-2 py-0.5 rounded-full font-semibold ${CLASS_COLORS[k]}`}>
              {k}: {l.split(' — ')[1]}
            </span>
          ))}
        </div>
      </div>

      {/* View toggle */}
      <div className="px-4 py-2">
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
          <button onClick={() => setViewMode('classification')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${viewMode === 'classification' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>
            শ্রেণি A–F
          </button>
          <button onClick={() => setViewMode('pl_group')}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-colors ${viewMode === 'pl_group' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>
            P&L গ্রুপ
          </button>
        </div>
      </div>

      <div className="px-4 pb-4">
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
            {groupKeys.map(grpKey => {
              const grpItems = groupedActive[grpKey] ?? []
              if (grpItems.length === 0) return null
              return (
                <div key={grpKey}>
                  <div className="flex items-center gap-2 mb-2 px-1">
                    {viewMode === 'classification' && (
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${CLASS_COLORS[grpKey] ?? 'bg-gray-100 text-gray-500'}`}>
                        {grpKey}
                      </span>
                    )}
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">
                      {groupLabel(grpKey)}
                    </p>
                    <span className="text-xs text-gray-400">({grpItems.length})</span>
                  </div>
                  <div className="space-y-2">
                    {grpItems.map(item => <ItemCard key={item.id} item={item} />)}
                  </div>
                </div>
              )
            })}

            {inactiveItems.length > 0 && (
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2 px-1">নিষ্ক্রিয় ({inactiveItems.length})</p>
                <div className="space-y-2">
                  {inactiveItems.map(item => (
                    <div key={item.id} className="opacity-60">
                      <ItemCard item={item} />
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
