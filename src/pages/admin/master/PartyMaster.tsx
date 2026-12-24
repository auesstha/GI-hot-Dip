import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import { useAuth } from '../../../contexts/AuthContext'

interface Party {
  id: string
  name: string
  phone: string | null
  address: string | null
  type: string
  opening_due: number
  credit_limit: number
  status: string
}

interface PartyContact {
  id?: string
  contact_name: string
  phone: string
  designation: string
  is_primary: boolean
  notes: string
  status: 'active' | 'inactive'
}

interface PartySardar {
  id?: string
  sardar_name: string
  phones: string[]
  notes: string
  is_primary: boolean
  status: 'active' | 'inactive'
}

const TYPE_LABELS: Record<string, string> = {
  supplier: 'সরবরাহকারী',
  customer: 'ক্রেতা',
  worker: 'শ্রমিক',
  outside_labour: 'বাইরের শ্রম',
  bhatti_owner: 'ভাটি মালিক',
  driver: 'ড্রাইভার',
  lender: 'ঋণদাতা',
  investor: 'বিনিয়োগকারী',
  borrower: 'ঋণগ্রহীতা',
  internal: 'অভ্যন্তরীণ',
}

type FilterTab = 'all' | 'supplier' | 'customer' | 'worker' | 'others'

const BLANK_PARTY: Omit<Party, 'id'> = {
  name: '', phone: '', address: '', type: 'supplier',
  opening_due: 0, credit_limit: 0, status: 'active',
}

function blankContact(): PartyContact {
  return { contact_name: '', phone: '', designation: '', is_primary: false, notes: '', status: 'active' }
}

function blankSardar(): PartySardar {
  return { sardar_name: '', phones: [''], notes: '', is_primary: false, status: 'active' }
}

interface Toast { message: string; type: 'success' | 'error' }

// ── Contact editor sub-component ──────────────────────────────────────────────

function ContactEditor({
  contacts, onChange, disabled,
}: {
  contacts: PartyContact[]
  onChange: (c: PartyContact[]) => void
  disabled?: boolean
}) {
  function update(idx: number, patch: Partial<PartyContact>) {
    onChange(contacts.map((c, i) => i === idx ? { ...c, ...patch } : c))
  }
  function add() { onChange([...contacts, blankContact()]) }
  function remove(idx: number) { onChange(contacts.filter((_, i) => i !== idx)) }
  function setPrimary(idx: number) {
    onChange(contacts.map((c, i) => ({ ...c, is_primary: i === idx })))
  }

  return (
    <div className="space-y-3">
      {contacts.map((c, idx) => (
        <div key={idx} className={`border rounded-xl p-3 space-y-2 ${c.status === 'inactive' ? 'opacity-60 border-gray-200' : 'border-blue-200 bg-blue-50/40'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-blue-700">যোগাযোগ #{idx + 1}</span>
            <div className="flex items-center gap-2">
              {!c.is_primary && contacts.length > 1 && (
                <button type="button" onClick={() => setPrimary(idx)}
                  className="text-[10px] text-blue-600 font-semibold px-2 py-0.5 bg-blue-100 rounded-full">
                  প্রাথমিক করুন
                </button>
              )}
              {c.is_primary && (
                <span className="text-[10px] text-blue-700 font-bold px-2 py-0.5 bg-blue-200 rounded-full">★ প্রাথমিক</span>
              )}
              {!disabled && contacts.length > 1 && (
                <button type="button" onClick={() => remove(idx)}
                  className="text-xs text-red-500 font-bold w-6 h-6 flex items-center justify-center rounded-full hover:bg-red-50">✕</button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-gray-500 font-medium">নাম</label>
              <input disabled={disabled}
                className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm mt-0.5"
                value={c.contact_name} onChange={e => update(idx, { contact_name: e.target.value })}
                placeholder="যোগাযোগের নাম" />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 font-medium">পদবি</label>
              <input disabled={disabled}
                className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm mt-0.5"
                value={c.designation} onChange={e => update(idx, { designation: e.target.value })}
                placeholder="পদবি / সম্পর্ক" />
            </div>
          </div>
          <div>
            <label className="text-[10px] text-gray-500 font-medium">মোবাইল নম্বর *</label>
            <div className="flex items-center gap-1 mt-0.5">
              <input disabled={disabled}
                className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm"
                value={c.phone} onChange={e => update(idx, { phone: e.target.value })}
                placeholder="০১XXXXXXXXX" type="tel" />
              {c.phone && (
                <a href={`tel:${c.phone}`} className="text-green-600 text-lg" title="কল করুন">📞</a>
              )}
            </div>
          </div>
          <div>
            <label className="text-[10px] text-gray-500 font-medium">নোট</label>
            <input disabled={disabled}
              className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm mt-0.5"
              value={c.notes} onChange={e => update(idx, { notes: e.target.value })}
              placeholder="অতিরিক্ত তথ্য" />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => update(idx, { status: c.status === 'active' ? 'inactive' : 'active' })}
              className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${c.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
              {c.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
            </button>
          </div>
        </div>
      ))}
      {!disabled && (
        <button type="button" onClick={add}
          className="w-full border-2 border-dashed border-blue-200 rounded-xl py-2 text-sm text-blue-600 font-semibold hover:border-blue-300 hover:bg-blue-50 transition-colors">
          + আরও যোগাযোগ যোগ করুন
        </button>
      )}
    </div>
  )
}

// ── Sardar editor sub-component ───────────────────────────────────────────────

function SardarEditor({
  sardars, onChange, disabled,
}: {
  sardars: PartySardar[]
  onChange: (s: PartySardar[]) => void
  disabled?: boolean
}) {
  function update(idx: number, patch: Partial<PartySardar>) {
    onChange(sardars.map((s, i) => i === idx ? { ...s, ...patch } : s))
  }
  function addPhone(idx: number) {
    const updated = [...sardars]
    updated[idx] = { ...updated[idx], phones: [...updated[idx].phones, ''] }
    onChange(updated)
  }
  function updatePhone(sardarIdx: number, phoneIdx: number, val: string) {
    const updated = [...sardars]
    const phones = [...updated[sardarIdx].phones]
    phones[phoneIdx] = val
    updated[sardarIdx] = { ...updated[sardarIdx], phones }
    onChange(updated)
  }
  function removePhone(sardarIdx: number, phoneIdx: number) {
    const updated = [...sardars]
    updated[sardarIdx] = { ...updated[sardarIdx], phones: updated[sardarIdx].phones.filter((_, i) => i !== phoneIdx) }
    onChange(updated)
  }
  function add() { onChange([...sardars, blankSardar()]) }
  function remove(idx: number) { onChange(sardars.filter((_, i) => i !== idx)) }

  return (
    <div className="space-y-3">
      {sardars.map((s, idx) => (
        <div key={idx} className={`border rounded-xl p-3 space-y-2 ${s.status === 'inactive' ? 'opacity-60 border-gray-200' : 'border-orange-200 bg-orange-50/40'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-orange-700">লেবার সর্দার #{idx + 1}</span>
            {!disabled && sardars.length > 1 && (
              <button type="button" onClick={() => remove(idx)}
                className="text-xs text-red-500 font-bold w-6 h-6 flex items-center justify-center rounded-full hover:bg-red-50">✕</button>
            )}
          </div>
          <div>
            <label className="text-[10px] text-gray-500 font-medium">লেবার সর্দারের নাম *</label>
            <input disabled={disabled}
              className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm mt-0.5"
              value={s.sardar_name} onChange={e => update(idx, { sardar_name: e.target.value })}
              placeholder="সর্দারের নাম" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 font-medium">মোবাইল নম্বর</label>
            <div className="space-y-1 mt-0.5">
              {s.phones.map((ph, pIdx) => (
                <div key={pIdx} className="flex items-center gap-1">
                  <input disabled={disabled}
                    className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm"
                    value={ph} onChange={e => updatePhone(idx, pIdx, e.target.value)}
                    placeholder="০১XXXXXXXXX" type="tel" />
                  {ph && <a href={`tel:${ph}`} className="text-green-600 text-lg">📞</a>}
                  {!disabled && s.phones.length > 1 && (
                    <button type="button" onClick={() => removePhone(idx, pIdx)}
                      className="text-xs text-red-400 font-bold w-5 h-5 flex items-center justify-center">✕</button>
                  )}
                </div>
              ))}
            </div>
            {!disabled && (
              <button type="button" onClick={() => addPhone(idx)}
                className="mt-1 text-[10px] text-orange-600 font-semibold">
                + আরও মোবাইল নম্বর যোগ করুন
              </button>
            )}
          </div>
          <div>
            <label className="text-[10px] text-gray-500 font-medium">নোট</label>
            <input disabled={disabled}
              className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm mt-0.5"
              value={s.notes} onChange={e => update(idx, { notes: e.target.value })}
              placeholder="অতিরিক্ত তথ্য" />
          </div>
          <button type="button" onClick={() => update(idx, { status: s.status === 'active' ? 'inactive' : 'active' })}
            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${s.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
            {s.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
          </button>
        </div>
      ))}
      {!disabled && (
        <button type="button" onClick={add}
          className="w-full border-2 border-dashed border-orange-200 rounded-xl py-2 text-sm text-orange-600 font-semibold hover:border-orange-300 hover:bg-orange-50 transition-colors">
          + আরও লেবার সর্দার যোগ করুন
        </button>
      )}
    </div>
  )
}

// ── Main form fields ──────────────────────────────────────────────────────────

function FormFields({ form, setForm, nameErr, contacts, setContacts, sardars, setSardars, disabled }: {
  form: Omit<Party, 'id'>
  setForm: (f: Omit<Party, 'id'>) => void
  nameErr: string
  contacts: PartyContact[]
  setContacts: (c: PartyContact[]) => void
  sardars: PartySardar[]
  setSardars: (s: PartySardar[]) => void
  disabled?: boolean
}) {
  const showSardars = ['supplier', 'outside_labour'].includes(form.type)

  return (
    <div className="space-y-3 mt-3">
      {/* Basic info */}
      <div>
        <label className="text-xs text-gray-500 font-medium">নাম *</label>
        <input disabled={disabled}
          className={`w-full border rounded-xl px-3 py-2 text-sm mt-1 ${nameErr ? 'border-red-400' : 'border-gray-200'}`}
          value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="পার্টির নাম" />
        {nameErr && <p className="text-xs text-red-500 mt-1">{nameErr}</p>}
      </div>
      <div>
        <label className="text-xs text-gray-500 font-medium">ধরন</label>
        <select disabled={disabled}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
          value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
          {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div>
        <label className="text-xs text-gray-500 font-medium">প্রাথমিক ফোন (লিগ্যাসি)</label>
        <input disabled={disabled}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
          value={form.phone ?? ''} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="মোবাইল নম্বর" />
      </div>
      <div>
        <label className="text-xs text-gray-500 font-medium">ঠিকানা</label>
        <input disabled={disabled}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
          value={form.address ?? ''} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="ঠিকানা" />
      </div>
      <div>
        <label className="text-xs text-gray-500 font-medium">প্রারম্ভিক বকেয়া</label>
        <input disabled={disabled} type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
          value={form.opening_due} onChange={e => setForm({ ...form, opening_due: Number(e.target.value) })} />
      </div>
      {form.type === 'customer' && (
        <div>
          <label className="text-xs text-gray-500 font-medium">ক্রেডিট লিমিট</label>
          <input disabled={disabled} type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.credit_limit} onChange={e => setForm({ ...form, credit_limit: Number(e.target.value) })} />
        </div>
      )}
      <div className="flex items-center gap-3">
        <label className="text-xs text-gray-500 font-medium">স্ট্যাটাস</label>
        <button disabled={disabled} type="button"
          onClick={() => setForm({ ...form, status: form.status === 'active' ? 'inactive' : 'active' })}
          className={`px-3 py-1 rounded-full text-xs font-medium ${form.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
          {form.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
        </button>
      </div>

      {/* Contacts section */}
      <div className="border-t border-gray-100 pt-3">
        <p className="text-xs font-bold text-gray-600 mb-2">📞 যোগাযোগের তথ্য</p>
        <ContactEditor contacts={contacts} onChange={setContacts} disabled={disabled} />
      </div>

      {/* Sardars section — only for supplier / outside_labour types */}
      {showSardars && (
        <div className="border-t border-gray-100 pt-3">
          <p className="text-xs font-bold text-gray-600 mb-2">🏗️ লেবার সর্দারের তথ্য</p>
          <SardarEditor sardars={sardars} onChange={setSardars} disabled={disabled} />
        </div>
      )}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function PartyMaster() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [items, setItems] = useState<Party[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<Toast | null>(null)
  const [filterTab, setFilterTab] = useState<FilterTab>('all')
  const [showNew, setShowNew] = useState(false)
  const [newForm, setNewForm] = useState({ ...BLANK_PARTY })
  const [newContacts, setNewContacts] = useState<PartyContact[]>([blankContact()])
  const [newSardars, setNewSardars] = useState<PartySardar[]>([blankSardar()])
  const [editId, setEditId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Omit<Party, 'id'>>({ ...BLANK_PARTY })
  const [editContacts, setEditContacts] = useState<PartyContact[]>([])
  const [editSardars, setEditSardars] = useState<PartySardar[]>([])
  const [saving, setSaving] = useState(false)
  const [nameError, setNameError] = useState('')
  const [loadingContacts, setLoadingContacts] = useState(false)

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchAll = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase.from('parties').select('*').order('status').order('name')
    setItems((data ?? []) as Party[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function loadContactsForParty(partyId: string) {
    setLoadingContacts(true)
    const [cRes, sRes] = await Promise.all([
      supabase.from('party_contacts').select('*').eq('party_id', partyId).order('is_primary', { ascending: false }).order('created_at'),
      supabase.from('party_sardars').select('*').eq('party_id', partyId).order('is_primary', { ascending: false }).order('created_at'),
    ])
    setEditContacts(
      (cRes.data ?? []).map(c => ({
        id: c.id, contact_name: c.contact_name ?? '', phone: c.phone ?? '',
        designation: c.designation ?? '', is_primary: c.is_primary,
        notes: c.notes ?? '', status: c.status as 'active' | 'inactive',
      }))
    )
    setEditSardars(
      (sRes.data ?? []).map(s => ({
        id: s.id, sardar_name: s.sardar_name ?? '', phones: s.phones ?? [''],
        notes: s.notes ?? '', is_primary: s.is_primary,
        status: s.status as 'active' | 'inactive',
      }))
    )
    setLoadingContacts(false)
  }

  async function saveContacts(partyId: string, contacts: PartyContact[], sardars: PartySardar[]) {
    // Upsert contacts
    for (const c of contacts) {
      if (!c.phone.trim()) continue
      if (c.id) {
        await supabase.from('party_contacts').update({
          contact_name: c.contact_name || null,
          phone: c.phone.trim(),
          designation: c.designation || null,
          is_primary: c.is_primary,
          notes: c.notes || null,
          status: c.status,
        }).eq('id', c.id)
      } else {
        await supabase.from('party_contacts').insert({
          party_id: partyId,
          contact_name: c.contact_name || null,
          phone: c.phone.trim(),
          designation: c.designation || null,
          is_primary: c.is_primary,
          notes: c.notes || null,
          status: c.status,
          created_by: profile!.id,
        })
      }
    }
    // Upsert sardars
    for (const s of sardars) {
      if (!s.sardar_name.trim()) continue
      const cleanPhones = s.phones.filter(p => p.trim())
      if (s.id) {
        await supabase.from('party_sardars').update({
          sardar_name: s.sardar_name.trim(),
          phones: cleanPhones,
          notes: s.notes || null,
          is_primary: s.is_primary,
          status: s.status,
        }).eq('id', s.id)
      } else {
        await supabase.from('party_sardars').insert({
          party_id: partyId,
          sardar_name: s.sardar_name.trim(),
          phones: cleanPhones,
          notes: s.notes || null,
          is_primary: s.is_primary,
          status: s.status,
          created_by: profile!.id,
        })
      }
    }
  }

  async function handleCreate() {
    setNameError('')
    if (!newForm.name.trim()) { setNameError('নাম আবশ্যক'); return }
    setSaving(true)
    const { data: created, error } = await supabase.from('parties').insert({
      name: newForm.name.trim(), phone: newForm.phone?.trim() || null,
      address: newForm.address?.trim() || null, type: newForm.type,
      opening_due: newForm.opening_due,
      credit_limit: newForm.type === 'customer' ? newForm.credit_limit : 0,
      status: newForm.status,
      created_by: profile!.id,
    }).select('id').single()
    if (error) {
      setSaving(false)
      if (error.code === '23505') setNameError('এই নামটি ইতিমধ্যে আছে')
      else showToast(`সংরক্ষণ ব্যর্থ হয়েছে: ${error.message}`, 'error')
      return
    }
    if (created) {
      await saveContacts(created.id, newContacts, newSardars)
    }
    setSaving(false)
    showToast('সফলভাবে যোগ করা হয়েছে', 'success')
    setShowNew(false)
    setNewForm({ ...BLANK_PARTY })
    setNewContacts([blankContact()])
    setNewSardars([blankSardar()])
    fetchAll()
  }

  async function handleUpdate() {
    if (!editId) return
    setNameError('')
    if (!editForm.name.trim()) { setNameError('নাম আবশ্যক'); return }
    setSaving(true)
    const { error } = await supabase.from('parties').update({
      name: editForm.name.trim(), phone: editForm.phone?.trim() || null,
      address: editForm.address?.trim() || null, type: editForm.type,
      opening_due: editForm.opening_due,
      credit_limit: editForm.type === 'customer' ? editForm.credit_limit : 0,
      status: editForm.status,
    }).eq('id', editId)
    if (error) {
      setSaving(false)
      if (error.code === '23505') setNameError('এই নামটি ইতিমধ্যে আছে')
      else showToast(`আপডেট ব্যর্থ হয়েছে: ${error.message}`, 'error')
      return
    }
    await saveContacts(editId, editContacts, editSardars)
    setSaving(false)
    showToast('আপডেট হয়েছে', 'success')
    setEditId(null)
    fetchAll()
  }

  function startEdit(item: Party) {
    setShowNew(false); setNameError('')
    setEditId(item.id)
    setEditForm({
      name: item.name, phone: item.phone ?? '', address: item.address ?? '',
      type: item.type, opening_due: item.opening_due, credit_limit: item.credit_limit,
      status: item.status,
    })
    setEditContacts([])
    setEditSardars([])
    loadContactsForParty(item.id)
  }

  function filterItems(list: Party[]) {
    if (filterTab === 'all') return list
    if (filterTab === 'supplier') return list.filter(i => i.type === 'supplier')
    if (filterTab === 'customer') return list.filter(i => i.type === 'customer')
    if (filterTab === 'worker') return list.filter(i => i.type === 'worker')
    return list.filter(i => !['supplier', 'customer', 'worker'].includes(i.type))
  }

  const sorted = [...items].sort((a, b) => {
    if (a.status === b.status) return a.name.localeCompare(b.name)
    return a.status === 'active' ? -1 : 1
  })
  const filtered = filterItems(sorted)

  const tabs: { key: FilterTab; label: string }[] = [
    { key: 'all', label: 'সব' },
    { key: 'supplier', label: 'সরবরাহকারী' },
    { key: 'customer', label: 'ক্রেতা' },
    { key: 'worker', label: 'শ্রমিক' },
    { key: 'others', label: 'অন্যান্য' },
  ]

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
        <h1 className="text-lg font-bold">পার্টি তালিকা</h1>
      </div>

      {/* Filter tabs */}
      <div className="flex bg-white border-b border-gray-200 overflow-x-auto sticky top-0 z-10">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setFilterTab(t.key)}
            className={`flex-shrink-0 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${filterTab === t.key ? 'border-blue-700 text-blue-700' : 'border-transparent text-gray-500'}`}>
            {t.label}
          </button>
        ))}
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
            <p className="text-sm font-bold text-gray-700">নতুন পার্টি</p>
            <FormFields
              form={newForm} setForm={setNewForm} nameErr={nameError}
              contacts={newContacts} setContacts={setNewContacts}
              sardars={newSardars} setSardars={setNewSardars}
            />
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
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400 text-sm">কোনো পার্টি নেই</div>
        ) : (
          <div className="space-y-2">
            {filtered.map(item => (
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
                    <p className="text-xs text-gray-400 mt-0.5">
                      {TYPE_LABELS[item.type] ?? item.type}
                      {item.phone && (
                        <>
                          {' · '}
                          <a href={`tel:${item.phone}`}
                            onClick={e => e.stopPropagation()}
                            className="text-blue-500 active:text-blue-700">
                            📞 {item.phone}
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 text-gray-300 transition-transform ${editId === item.id ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
                {editId === item.id && isAdmin && (
                  <div className="px-4 pb-4 border-t border-gray-100">
                    {loadingContacts ? (
                      <div className="flex justify-center py-6">
                        <div className="w-6 h-6 border-3 border-blue-500 border-t-transparent rounded-full animate-spin" />
                      </div>
                    ) : (
                      <FormFields
                        form={editForm} setForm={setEditForm} nameErr={nameError}
                        contacts={editContacts.length > 0 ? editContacts : [blankContact()]}
                        setContacts={setEditContacts}
                        sardars={editSardars.length > 0 ? editSardars : [blankSardar()]}
                        setSardars={setEditSardars}
                      />
                    )}
                    <div className="flex gap-2 mt-4">
                      <button onClick={handleUpdate} disabled={saving || loadingContacts}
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
