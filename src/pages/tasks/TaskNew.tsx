import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import {
  TASK_TYPES, PRIORITIES, CUSTOMER_TASK_TYPES, SUPPLIER_TASK_TYPES,
  COLLECTION_TASK_TYPES, todayDhaka, formatBDT,
} from './taskConstants'

interface Profile { id: string; full_name: string | null; email: string }
interface Party   { id: string; name: string; type: string; phone: string | null; address: string | null }
interface CustomerSummary {
  party_id: string; balance: number; credit_limit: number
  phone: string | null; address: string | null
}

const RECURRENCES = [
  { value: 'none',    label: 'একবার' },
  { value: 'daily',   label: 'প্রতিদিন' },
  { value: 'weekly',  label: 'সাপ্তাহিক' },
  { value: 'monthly', label: 'মাসিক' },
]

const TYPE_GROUPS = ['ব্যবসা', 'বাজার', 'উৎপাদন', 'অন্যান্য']

export default function TaskNew() {
  const navigate = useNavigate()
  const { profile, user } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [profiles,   setProfiles]   = useState<Profile[]>([])
  const [parties,    setParties]    = useState<Party[]>([])
  const [partyQ,     setPartyQ]     = useState('')
  const [custSummary,setCustSummary] = useState<CustomerSummary | null>(null)
  const [saving,     setSaving]     = useState(false)
  const [error,      setError]      = useState<string | null>(null)
  const [typeGroup,  setTypeGroup]  = useState('ব্যবসা')

  const [form, setForm] = useState({
    title:            '',
    description:      '',
    task_type:        'payment_collection',
    priority:         'normal',
    due_date:         todayDhaka(),
    due_time:         '',
    deadline:         '',
    assigned_to:      user?.id ?? '',
    party_id:         '',
    market_area:      '',
    contact_person:   '',
    contact_number:   '',
    address:          '',
    expected_result:  '',
    collection_target:'',
    requires_evidence: false,
    recurrence:       'none',
    recurrence_end:   '',
    notes:            '',
  })

  useEffect(() => {
    if (isAdmin) {
      supabase.from('profiles').select('id,full_name,email').eq('status', 'active').neq('role', 'super_admin')
        .then(({ data }) => setProfiles((data ?? []) as Profile[]))
    }
    supabase.from('parties').select('id,name,type,phone,address').eq('status', 'active').order('name')
      .then(({ data }) => setParties((data ?? []) as Party[]))
  }, [isAdmin])

  // Load customer balance when a customer party is selected
  useEffect(() => {
    if (!form.party_id) { setCustSummary(null); return }
    const party = parties.find(p => p.id === form.party_id)
    if (!party || party.type !== 'customer') { setCustSummary(null); return }
    supabase.from('v_customer_summary').select('party_id,balance,credit_limit,phone,address')
      .eq('party_id', form.party_id).maybeSingle()
      .then(({ data }) => setCustSummary(data as CustomerSummary | null))
  }, [form.party_id, parties])

  function set(field: string, value: string | boolean) {
    setForm(f => ({ ...f, [field]: value }))
  }

  function selectParty(party: Party) {
    set('party_id', party.id)
    setPartyQ(party.name)
    // Auto-fill contact info from party
    if (party.phone) set('contact_number', party.phone)
    if (party.address) set('address', party.address)
  }

  const needsCustomer  = CUSTOMER_TASK_TYPES.has(form.task_type)
  const needsSupplier  = SUPPLIER_TASK_TYPES.has(form.task_type)
  const needsParty     = needsCustomer || needsSupplier
  const needsCollection = COLLECTION_TASK_TYPES.has(form.task_type)
  const isNewCustomer  = form.task_type === 'new_customer_visit'
  const isMarketVisit  = form.task_type === 'market_visit'

  const filteredParties = parties.filter(p => {
    if (!partyQ) return false
    const matchesName = p.name.toLowerCase().includes(partyQ.toLowerCase())
    if (needsCustomer) return p.type === 'customer' && matchesName
    if (needsSupplier) return p.type === 'supplier' && matchesName
    return matchesName
  })

  async function handleSubmit() {
    if (!form.title.trim()) { setError('শিরোনাম আবশ্যক'); return }
    if (needsParty && !isNewCustomer && !form.party_id) { setError('পার্টি নির্বাচন করুন'); return }

    setSaving(true); setError(null)

    // Snapshot customer balance at assignment time
    let partySnapshot: Record<string, unknown> | null = null
    if (custSummary) {
      partySnapshot = { balance: custSummary.balance, credit_limit: custSummary.credit_limit, snapshot_at: new Date().toISOString() }
    }

    const { data, error: err } = await supabase.from('tasks').insert({
      title:            form.title.trim(),
      description:      form.description.trim() || null,
      task_type:        form.task_type,
      priority:         form.priority,
      status:           'assigned',
      due_date:         form.due_date,
      due_time:         form.due_time || null,
      deadline:         form.deadline || null,
      assigned_to:      form.assigned_to || user?.id,
      assigned_by:      user?.id,
      created_by:       user?.id,
      party_id:         form.party_id || null,
      market_area:      form.market_area.trim() || null,
      contact_person:   form.contact_person.trim() || null,
      contact_number:   form.contact_number.trim() || null,
      address:          form.address.trim() || null,
      expected_result:  form.expected_result.trim() || null,
      collection_target: form.collection_target ? parseFloat(form.collection_target) : null,
      requires_evidence: form.requires_evidence,
      recurrence:       form.recurrence,
      recurrence_end:   form.recurrence_end || null,
      notes:            form.notes.trim() || null,
      party_snapshot:   partySnapshot,
    }).select('id').single()

    setSaving(false)
    if (err) { setError(err.message); return }

    // Insert status history
    if (data?.id) {
      await supabase.from('task_status_history').insert({
        task_id: data.id, old_status: null, new_status: 'assigned',
        changed_by: user?.id, note: 'কাজ তৈরি করা হয়েছে'
      })

      // Create notification for assignee (if different from creator)
      if (form.assigned_to && form.assigned_to !== user?.id) {
        const typeDef = TASK_TYPES.find(t => t.value === form.task_type)
        await supabase.from('notifications').insert({
          user_id: form.assigned_to,
          task_id: data.id,
          type: 'task_assigned',
          title: 'নতুন কাজ নির্ধারিত হয়েছে',
          body: form.title.trim(),
          url: `/tasks/${data.id}`,
        })
        // Try push notification
        try {
          await supabase.functions.invoke('notify-task', {
            body: { task_id: data.id, task_type: typeDef?.icon ?? '📝', title: form.title }
          })
        } catch { /* push not critical */ }
      }
    }

    navigate(`/tasks?date=${form.due_date}`)
  }

  const displayedTypes = TASK_TYPES.filter(t =>
    t.group === typeGroup &&
    !['general','shop_visit','follow_up'].includes(t.value) // hide legacy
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

        {/* Task type — group tabs */}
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
                  form.task_type === t.value
                    ? 'bg-green-700 text-white border-green-700'
                    : 'bg-white text-gray-600 border-gray-200'
                }`}>
                <span className="text-sm flex-shrink-0">{t.icon}</span>
                <span className="leading-tight">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Title */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">শিরোনাম *</label>
          <input type="text" value={form.title} onChange={e => set('title', e.target.value)}
            placeholder="কাজের বিবরণ লিখুন…"
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">বিস্তারিত নির্দেশনা</label>
          <textarea value={form.description} onChange={e => set('description', e.target.value)} rows={3}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none"
            placeholder="কাজের বিস্তারিত নির্দেশনা…" />
        </div>

        {/* Priority */}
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

        {/* Party selector — customer or supplier */}
        {(needsParty || (!isNewCustomer && !isMarketVisit)) && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              {needsCustomer ? 'ক্রেতা নির্বাচন' + (needsParty ? ' *' : '') : needsSupplier ? 'সরবরাহকারী *' : 'পার্টি (ঐচ্ছিক)'}
            </label>
            <input type="text" placeholder="নাম খুঁজুন…" value={partyQ}
              onChange={e => { setPartyQ(e.target.value); if (!e.target.value) set('party_id', '') }}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 mb-1" />
            {partyQ && filteredParties.length > 0 && (
              <div className="border border-gray-200 rounded-xl overflow-hidden max-h-40 overflow-y-auto">
                {filteredParties.slice(0, 8).map(p => (
                  <button key={p.id} onClick={() => selectParty(p)}
                    className={`w-full text-left px-4 py-2.5 text-sm border-b border-gray-100 last:border-0 active:bg-gray-50 ${
                      form.party_id === p.id ? 'bg-green-50 text-green-700 font-semibold' : 'text-gray-700'
                    }`}>
                    <p className="font-semibold">{p.name}</p>
                    {p.phone && <p className="text-xs text-gray-400">📞 {p.phone}</p>}
                  </button>
                ))}
              </div>
            )}
            {partyQ && filteredParties.length === 0 && form.party_id === '' && (
              <p className="text-xs text-gray-400 px-1">কোনো ফলাফল নেই</p>
            )}
            {form.party_id && (
              <button onClick={() => { set('party_id', ''); setPartyQ(''); setCustSummary(null) }}
                className="text-xs text-red-500 mt-1 active:opacity-70">× সরান</button>
            )}
          </div>
        )}

        {/* Customer balance panel */}
        {custSummary && (
          <div className={`rounded-2xl p-3.5 border ${custSummary.balance > 0 ? 'bg-orange-50 border-orange-200' : 'bg-green-50 border-green-200'}`}>
            <p className="text-xs font-bold text-gray-500 mb-2">ক্রেতার হিসাব</p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-gray-400">বর্তমান বকেয়া</p>
                <p className={`font-black text-base ${custSummary.balance > 0 ? 'text-orange-700' : 'text-green-700'}`}>
                  {formatBDT(custSummary.balance)}
                </p>
              </div>
              {custSummary.credit_limit > 0 && (
                <div>
                  <p className="text-gray-400">ক্রেডিট সীমা</p>
                  <p className="font-semibold text-gray-700">{formatBDT(custSummary.credit_limit)}</p>
                </div>
              )}
              {custSummary.phone && (
                <div className="col-span-2">
                  <p className="text-gray-400">ফোন</p>
                  <a href={`tel:${custSummary.phone}`} className="font-semibold text-blue-700">{custSummary.phone}</a>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Collection target */}
        {needsCollection && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">সংগ্রহ লক্ষ্যমাত্রা (টাকা)</label>
            <input type="number" inputMode="numeric" value={form.collection_target}
              onChange={e => set('collection_target', e.target.value)}
              placeholder="0"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        )}

        {/* Market area (market visit or new customer) */}
        {(isMarketVisit || isNewCustomer) && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">মার্কেট / এলাকা</label>
            <input type="text" value={form.market_area} onChange={e => set('market_area', e.target.value)}
              placeholder="বাজার বা এলাকার নাম"
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        )}

        {/* Contact info */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">যোগাযোগ ব্যক্তি</label>
            <input type="text" value={form.contact_person} onChange={e => set('contact_person', e.target.value)}
              placeholder="নাম"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">মোবাইল নম্বর</label>
            <input type="tel" value={form.contact_number} onChange={e => set('contact_number', e.target.value)}
              placeholder="01XXXXXXXXX"
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
          </div>
        </div>

        {/* Address */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">ঠিকানা (ঐচ্ছিক)</label>
          <input type="text" value={form.address} onChange={e => set('address', e.target.value)}
            placeholder="দোকান বা অফিসের ঠিকানা"
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
        </div>

        {/* Due date, time, deadline */}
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
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">শেষ সময়সীমা (ঐচ্ছিক)</label>
          <input type="date" value={form.deadline} onChange={e => set('deadline', e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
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

        {/* Expected result */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1">প্রত্যাশিত ফলাফল (ঐচ্ছিক)</label>
          <input type="text" value={form.expected_result} onChange={e => set('expected_result', e.target.value)}
            placeholder="কাজ শেষে কী পাওয়া উচিত"
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
        </div>

        {/* Evidence requirement */}
        <label className="flex items-center gap-3 bg-white border border-gray-200 rounded-xl px-4 py-3 cursor-pointer active:bg-gray-50">
          <input type="checkbox" checked={form.requires_evidence}
            onChange={e => set('requires_evidence', e.target.checked)}
            className="w-4 h-4 accent-green-700" />
          <div>
            <p className="text-sm font-semibold text-gray-700">প্রমাণ আবশ্যক</p>
            <p className="text-xs text-gray-400">সম্পন্ন করতে ছবি বা নথি আপলোড করতে হবে</p>
          </div>
        </label>

        {/* Recurrence */}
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
          <label className="block text-xs font-semibold text-gray-500 mb-1">অতিরিক্ত নোট (ঐচ্ছিক)</label>
          <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2}
            className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none" />
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 px-4 py-2 rounded-xl">{error}</p>}

        <button onClick={handleSubmit} disabled={saving}
          className="w-full bg-green-700 text-white font-bold py-3.5 rounded-2xl active:bg-green-800 disabled:opacity-50">
          {saving ? 'সংরক্ষণ হচ্ছে…' : 'কাজ নির্ধারণ করুন'}
        </button>
      </div>
    </MobileLayout>
  )
}
