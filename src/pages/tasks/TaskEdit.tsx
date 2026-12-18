import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import {
  TASK_TYPES, PRIORITIES, CUSTOMER_TASK_TYPES, COLLECTION_TASK_TYPES,
  todayDhaka,
} from './taskConstants'

interface Party { id: string; name: string; type: string; phone: string | null; address: string | null }

const RECURRENCES = [
  { value: 'none', label: 'একবার' }, { value: 'daily', label: 'প্রতিদিন' },
  { value: 'weekly', label: 'সাপ্তাহিক' }, { value: 'monthly', label: 'মাসিক' },
]

const TYPE_GROUPS = ['ব্যবসা', 'বাজার', 'উৎপাদন', 'অন্যান্য']

export default function TaskEdit() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [parties,   setParties]   = useState<Party[]>([])
  const [partyQ,    setPartyQ]    = useState('')
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState<string | null>(null)
  const [loading,   setLoading]   = useState(true)
  const [typeGroup, setTypeGroup] = useState('ব্যবসা')

  const [form, setForm] = useState({
    title: '', description: '', task_type: 'general_instruction', priority: 'normal',
    due_date: todayDhaka(), due_time: '', deadline: '', party_id: '',
    market_area: '', contact_person: '', contact_number: '', address: '',
    expected_result: '', collection_target: '', requires_evidence: false,
    recurrence: 'none', recurrence_end: '', notes: '',
  })

  useEffect(() => {
    if (!id) return
    supabase.from('tasks').select('*,party:parties(id,name,type,phone,address)').eq('id', id).single()
      .then(({ data }) => {
        if (!data) return
        const t = data as Record<string, unknown>
        const party = t.party as Party | null
        setForm({
          title:            String(t.title ?? ''),
          description:      String(t.description ?? ''),
          task_type:        String(t.task_type ?? 'general_instruction'),
          priority:         String(t.priority ?? 'normal'),
          due_date:         String(t.due_date ?? todayDhaka()),
          due_time:         t.due_time ? String(t.due_time).slice(0,5) : '',
          deadline:         String(t.deadline ?? ''),
          party_id:         String(t.party_id ?? ''),
          market_area:      String(t.market_area ?? ''),
          contact_person:   String(t.contact_person ?? ''),
          contact_number:   String(t.contact_number ?? ''),
          address:          String(t.address ?? ''),
          expected_result:  String(t.expected_result ?? ''),
          collection_target:t.collection_target ? String(t.collection_target) : '',
          requires_evidence:Boolean(t.requires_evidence),
          recurrence:       String(t.recurrence ?? 'none'),
          recurrence_end:   String(t.recurrence_end ?? ''),
          notes:            String(t.notes ?? ''),
        })
        if (party) setPartyQ(party.name)
        // Set appropriate group
        const typeDef = TASK_TYPES.find(tt => tt.value === String(t.task_type))
        if (typeDef) setTypeGroup(typeDef.group)
        setLoading(false)
      })
    supabase.from('parties').select('id,name,type,phone,address').eq('status', 'active').order('name')
      .then(({ data }) => setParties((data ?? []) as Party[]))
  }, [id])

  function set(field: string, value: string | boolean) { setForm(f => ({ ...f, [field]: value })) }

  async function handleSubmit() {
    if (!form.title.trim()) { setError('শিরোনাম আবশ্যক'); return }
    setSaving(true); setError(null)

    const { error: err } = await supabase.from('tasks').update({
      title:            form.title.trim(),
      description:      form.description.trim() || null,
      task_type:        form.task_type,
      priority:         form.priority,
      due_date:         form.due_date,
      due_time:         form.due_time || null,
      deadline:         form.deadline || null,
      party_id:         form.party_id || null,
      market_area:      form.market_area.trim() || null,
      contact_person:   form.contact_person.trim() || null,
      contact_number:   form.contact_number.trim() || null,
      address:          form.address.trim() || null,
      expected_result:  form.expected_result.trim() || null,
      collection_target:form.collection_target ? parseFloat(form.collection_target) : null,
      requires_evidence:form.requires_evidence,
      recurrence:       form.recurrence,
      recurrence_end:   form.recurrence_end || null,
      notes:            form.notes.trim() || null,
    }).eq('id', id!)

    setSaving(false)
    if (err) { setError(err.message); return }
    navigate(`/tasks/${id}`)
  }

  const needsCollection = COLLECTION_TASK_TYPES.has(form.task_type)
  const needsCustomer   = CUSTOMER_TASK_TYPES.has(form.task_type)
  const isMarketVisit   = form.task_type === 'market_visit'
  const isNewCustomer   = form.task_type === 'new_customer_visit'

  const filteredParties = parties.filter(p => {
    if (!partyQ) return false
    const matchName = p.name.toLowerCase().includes(partyQ.toLowerCase())
    if (needsCustomer) return p.type === 'customer' && matchName
    return matchName
  })

  const displayedTypes = TASK_TYPES.filter(t =>
    t.group === typeGroup && !['general','shop_visit','follow_up'].includes(t.value)
  )

  if (loading) return (
    <MobileLayout>
      <div className="flex justify-center py-24">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    </MobileLayout>
  )

  return (
    <MobileLayout>
      <div className="bg-gradient-to-r from-green-800 to-green-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">কাজ সম্পাদনা</h1>
        </div>
      </div>

      <div className="px-4 py-4 space-y-5">
        {/* Task type */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-2">ধরন</label>
          <div className="flex gap-1 mb-2 overflow-x-auto no-scrollbar">
            {TYPE_GROUPS.map(g => (
              <button key={g} onClick={() => setTypeGroup(g)}
                className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  typeGroup === g ? 'bg-green-700 text-white border-green-700' : 'bg-gray-100 text-gray-500 border-gray-200'
                }`}>{g}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {displayedTypes.map(t => (
              <button key={t.value} onClick={() => set('task_type', t.value)}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors text-left ${
                  form.task_type === t.value ? 'bg-green-700 text-white border-green-700' : 'bg-white text-gray-600 border-gray-200'
                }`}>
                <span className="text-sm flex-shrink-0">{t.icon}</span>
                <span className="leading-tight">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">শিরোনাম *</label>
          <input type="text" value={form.title} onChange={e => set('title', e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">বিস্তারিত</label>
          <textarea value={form.description} onChange={e => set('description', e.target.value)} rows={3}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none" />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-2">অগ্রাধিকার</label>
          <div className="flex gap-2">
            {PRIORITIES.map(p => (
              <button key={p.value} onClick={() => set('priority', p.value)}
                className={`flex-1 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                  form.priority === p.value ? p.color : 'bg-gray-50 text-gray-400 border-gray-200'
                }`}>{p.label}</button>
            ))}
          </div>
        </div>

        {/* Party */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">পার্টি (ঐচ্ছিক)</label>
          <input type="text" placeholder="নাম খুঁজুন…" value={partyQ}
            onChange={e => { setPartyQ(e.target.value); if (!e.target.value) set('party_id', '') }}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 mb-1" />
          {partyQ && filteredParties.length > 0 && !parties.find(p => p.id === form.party_id && p.name === partyQ) && (
            <div className="border border-gray-200 rounded-xl overflow-hidden max-h-36 overflow-y-auto">
              {filteredParties.slice(0, 6).map(p => (
                <button key={p.id} onClick={() => { set('party_id', p.id); setPartyQ(p.name) }}
                  className="w-full text-left px-4 py-2 text-sm border-b border-gray-100 last:border-0 active:bg-gray-50 text-gray-700">
                  {p.name}
                </button>
              ))}
            </div>
          )}
          {form.party_id && (
            <button onClick={() => { set('party_id', ''); setPartyQ('') }} className="text-xs text-red-500 mt-1">× সরান</button>
          )}
        </div>

        {/* Collection target */}
        {needsCollection && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">সংগ্রহ লক্ষ্যমাত্রা</label>
            <input type="number" inputMode="numeric" value={form.collection_target}
              onChange={e => set('collection_target', e.target.value)} placeholder="0"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        )}

        {/* Market area */}
        {(isMarketVisit || isNewCustomer) && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">মার্কেট / এলাকা</label>
            <input type="text" value={form.market_area} onChange={e => set('market_area', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        )}

        {/* Contact */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">যোগাযোগ ব্যক্তি</label>
            <input type="text" value={form.contact_person} onChange={e => set('contact_person', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">মোবাইল নম্বর</label>
            <input type="tel" value={form.contact_number} onChange={e => set('contact_number', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">ঠিকানা</label>
          <input type="text" value={form.address} onChange={e => set('address', e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ *</label>
            <input type="date" value={form.due_date} onChange={e => set('due_date', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">সময়</label>
            <input type="time" value={form.due_time} onChange={e => set('due_time', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">শেষ সময়সীমা (ঐচ্ছিক)</label>
          <input type="date" value={form.deadline} onChange={e => set('deadline', e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-2">পুনরাবৃত্তি</label>
          <div className="flex gap-2">
            {RECURRENCES.map(r => (
              <button key={r.value} onClick={() => set('recurrence', r.value)}
                className={`flex-1 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  form.recurrence === r.value ? 'bg-green-700 text-white border-green-700' : 'bg-gray-50 text-gray-500 border-gray-200'
                }`}>{r.label}</button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-3 bg-white border border-gray-200 rounded-xl px-4 py-3 cursor-pointer">
          <input type="checkbox" checked={form.requires_evidence}
            onChange={e => set('requires_evidence', e.target.checked)} className="w-4 h-4 accent-green-700" />
          <span className="text-sm font-semibold text-gray-700">প্রমাণ আবশ্যক</span>
        </label>

        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">নোট</label>
          <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none" />
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 px-4 py-2 rounded-xl">{error}</p>}

        <button onClick={handleSubmit} disabled={saving}
          className="w-full bg-green-700 text-white font-bold py-3.5 rounded-2xl active:bg-green-800 disabled:opacity-50">
          {saving ? 'সংরক্ষণ হচ্ছে…' : 'পরিবর্তন সংরক্ষণ করুন'}
        </button>
        {!isAdmin && (
          <p className="text-xs text-gray-400 text-center">শুধুমাত্র অ্যাডমিন কাজ সম্পাদনা করতে পারেন</p>
        )}
      </div>
    </MobileLayout>
  )
}
