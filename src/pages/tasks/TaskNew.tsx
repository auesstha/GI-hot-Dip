import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'

interface Profile { id: string; full_name: string | null; email: string }
interface Party   { id: string; name: string; type: string }

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

const TASK_TYPES = [
  { value: 'general',            label: 'সাধারণ',      icon: '📝' },
  { value: 'shop_visit',         label: 'শপ ভিজিট',    icon: '🏪' },
  { value: 'follow_up',          label: 'ফলো-আপ',      icon: '📞' },
  { value: 'payment_collection', label: 'পেমেন্ট',     icon: '💰' },
  { value: 'reminder',           label: 'রিমাইন্ডার',  icon: '🔔' },
]

const PRIORITIES = [
  { value: 'low',    label: 'কম',      color: 'bg-gray-100 text-gray-600 border-gray-300' },
  { value: 'normal', label: 'সাধারণ',  color: 'bg-blue-100 text-blue-700 border-blue-300' },
  { value: 'high',   label: 'উচ্চ',    color: 'bg-orange-100 text-orange-700 border-orange-300' },
  { value: 'urgent', label: 'জরুরি',   color: 'bg-red-100 text-red-700 border-red-300' },
]

const RECURRENCES = [
  { value: 'none',    label: 'একবার' },
  { value: 'daily',   label: 'প্রতিদিন' },
  { value: 'weekly',  label: 'সাপ্তাহিক' },
  { value: 'monthly', label: 'মাসিক' },
]

export default function TaskNew() {
  const navigate = useNavigate()
  const { profile, user } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [profiles,  setProfiles]  = useState<Profile[]>([])
  const [parties,   setParties]   = useState<Party[]>([])
  const [partyQ,    setPartyQ]    = useState('')
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState<string | null>(null)

  const [form, setForm] = useState({
    title:          '',
    description:    '',
    task_type:      'general',
    priority:       'normal',
    due_date:       todayDhaka(),
    due_time:       '',
    assigned_to:    user?.id ?? '',
    party_id:       '',
    recurrence:     'none',
    recurrence_end: '',
    notes:          '',
  })

  useEffect(() => {
    if (isAdmin) {
      supabase.from('profiles').select('id,full_name,email').eq('status', 'active')
        .then(({ data }) => setProfiles((data ?? []) as Profile[]))
    }
    supabase.from('parties').select('id,name,type').eq('status', 'active').order('name')
      .then(({ data }) => setParties((data ?? []) as Party[]))
  }, [isAdmin])

  function set(field: string, value: string) {
    setForm(f => ({ ...f, [field]: value }))
  }

  async function handleSubmit() {
    if (!form.title.trim()) { setError('শিরোনাম আবশ্যক'); return }
    setSaving(true); setError(null)

    const { error: err } = await supabase.from('tasks').insert({
      title:          form.title.trim(),
      description:    form.description.trim() || null,
      task_type:      form.task_type,
      priority:       form.priority,
      due_date:       form.due_date,
      due_time:       form.due_time || null,
      assigned_to:    form.assigned_to || user?.id,
      created_by:     user?.id,
      party_id:       form.party_id || null,
      recurrence:     form.recurrence,
      recurrence_end: form.recurrence_end || null,
      notes:          form.notes.trim() || null,
    })

    setSaving(false)
    if (err) { setError(err.message); return }
    navigate(`/tasks?date=${form.due_date}`)
  }

  const filteredParties = parties.filter(p =>
    !partyQ || p.name.toLowerCase().includes(partyQ.toLowerCase())
  )

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-green-800 to-green-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">নতুন কাজ</h1>
        </div>
      </div>

      <div className="px-4 py-4 space-y-5">
        {/* Task type */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-2">ধরন</label>
          <div className="flex flex-wrap gap-2">
            {TASK_TYPES.map(t => (
              <button key={t.value} onClick={() => set('task_type', t.value)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  form.task_type === t.value
                    ? 'bg-green-700 text-white border-green-700'
                    : 'bg-white text-gray-600 border-gray-200'
                }`}>
                {t.icon} {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Title */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">শিরোনাম *</label>
          <input
            type="text"
            value={form.title}
            onChange={e => set('title', e.target.value)}
            placeholder="কাজের বিবরণ লিখুন…"
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">বিস্তারিত (ঐচ্ছিক)</label>
          <textarea
            value={form.description}
            onChange={e => set('description', e.target.value)}
            rows={2}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none"
          />
        </div>

        {/* Priority */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-2">অগ্রাধিকার</label>
          <div className="flex gap-2">
            {PRIORITIES.map(p => (
              <button key={p.value} onClick={() => set('priority', p.value)}
                className={`flex-1 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                  form.priority === p.value ? p.color : 'bg-gray-50 text-gray-400 border-gray-200'
                }`}>
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Date + Time */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">তারিখ *</label>
            <input type="date" value={form.due_date} onChange={e => set('due_date', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">সময় (ঐচ্ছিক)</label>
            <input type="time" value={form.due_time} onChange={e => set('due_time', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        </div>

        {/* Assigned to (admin only) */}
        {isAdmin && profiles.length > 0 && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">দায়িত্বপ্রাপ্ত ব্যক্তি</label>
            <select value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 bg-white">
              {profiles.map(p => (
                <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>
              ))}
            </select>
          </div>
        )}

        {/* Link party */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">পার্টি লিঙ্ক করুন (ঐচ্ছিক)</label>
          <input
            type="text"
            placeholder="নাম খুঁজুন…"
            value={partyQ}
            onChange={e => setPartyQ(e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 mb-1"
          />
          {partyQ && (
            <div className="border border-gray-200 rounded-xl overflow-hidden max-h-40 overflow-y-auto">
              {filteredParties.slice(0, 10).map(p => (
                <button key={p.id} onClick={() => { set('party_id', p.id); setPartyQ(p.name) }}
                  className={`w-full text-left px-4 py-2 text-sm border-b border-gray-100 last:border-0 active:bg-gray-50 ${
                    form.party_id === p.id ? 'bg-green-50 text-green-700 font-semibold' : 'text-gray-700'
                  }`}>
                  {p.name} <span className="text-xs text-gray-400">({p.type})</span>
                </button>
              ))}
              {filteredParties.length === 0 && (
                <p className="px-4 py-3 text-sm text-gray-400">কোনো ফলাফল নেই</p>
              )}
            </div>
          )}
          {form.party_id && (
            <button onClick={() => { set('party_id', ''); setPartyQ('') }}
              className="text-xs text-red-500 mt-1 active:opacity-70">× পার্টি সরান</button>
          )}
        </div>

        {/* Recurrence */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-2">পুনরাবৃত্তি</label>
          <div className="flex gap-2">
            {RECURRENCES.map(r => (
              <button key={r.value} onClick={() => set('recurrence', r.value)}
                className={`flex-1 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  form.recurrence === r.value
                    ? 'bg-green-700 text-white border-green-700'
                    : 'bg-gray-50 text-gray-500 border-gray-200'
                }`}>
                {r.label}
              </button>
            ))}
          </div>
          {form.recurrence !== 'none' && (
            <div className="mt-2">
              <label className="block text-xs font-semibold text-gray-500 mb-1">শেষ তারিখ (ঐচ্ছিক)</label>
              <input type="date" value={form.recurrence_end} onChange={e => set('recurrence_end', e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
            </div>
          )}
        </div>

        {/* Notes */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">নোট (ঐচ্ছিক)</label>
          <textarea
            value={form.notes}
            onChange={e => set('notes', e.target.value)}
            rows={2}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none"
          />
        </div>

        {error && (
          <p className="text-sm text-red-600 bg-red-50 px-4 py-2 rounded-xl">{error}</p>
        )}

        <button
          onClick={handleSubmit}
          disabled={saving}
          className="w-full bg-green-700 text-white font-bold py-3.5 rounded-2xl active:bg-green-800 disabled:opacity-50"
        >
          {saving ? 'সংরক্ষণ হচ্ছে…' : 'কাজ যোগ করুন'}
        </button>
      </div>
    </MobileLayout>
  )
}
