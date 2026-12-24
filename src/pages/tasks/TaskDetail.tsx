import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import {
  TYPE_MAP, STATUSES, PRIORITIES, VISIT_RESULTS,
  COLLECTION_TASK_TYPES, ORDER_TASK_TYPES,
  isActive, formatDate, formatBDT,
} from './taskConstants'

interface Task {
  id: string; title: string; description: string | null; task_type: string
  priority: string; status: string; due_date: string; due_time: string | null
  deadline: string | null; recurrence: string; recurrence_end: string | null
  notes: string | null; completed_at: string | null; cancelled_at: string | null
  created_at: string; acknowledged_at: string | null; submitted_at: string | null
  market_area: string | null; contact_person: string | null; contact_number: string | null
  address: string | null; expected_result: string | null
  collection_target: number | null; requires_evidence: boolean; party_snapshot: Record<string,unknown> | null
  assigned_by: string | null
  party: { id: string; name: string; type: string } | null
  assigned_profile: { full_name: string | null; email: string } | null
  creator: { full_name: string | null; email: string } | null
}

interface TaskResult {
  id: string; visit_result: string | null; amount_collected: number
  payment_method: string | null; payment_reference: string | null
  next_payment_date: string | null; customer_note: string | null
  visit_notes: string | null; next_followup_date: string | null
  order_kg: number; order_pieces: number
  lead_shop_name: string | null; lead_owner_name: string | null
  lead_phone: string | null; lead_market_area: string | null
  lead_interest_level: string | null; lead_demand_kg: number | null
  created_at: string; is_approved: boolean | null
  submitted_profile: { full_name: string | null } | null
}

interface StatusHistory {
  id: string; old_status: string | null; new_status: string; note: string | null; created_at: string
  changer: { full_name: string | null } | null
}

// Mask super_admin identity — returns null when the join could not resolve the name
// (RLS returns null for the super_admin profile join for non-super-admin viewers)
// This is an additional frontend guard on top of RLS.
const AUTHORITY_LABEL = 'কর্তৃপক্ষ'

function maskName(name: string | null | undefined, email?: string | null): string {
  if (!name && !email) return AUTHORITY_LABEL
  return name ?? email ?? AUTHORITY_LABEL
}

export default function TaskDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile, user } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [task,     setTask]     = useState<Task | null>(null)
  const [result,   setResult]   = useState<TaskResult | null>(null)
  const [history,  setHistory]  = useState<StatusHistory[]>([])
  const [loading,  setLoading]  = useState(true)
  const [saving,   setSaving]   = useState(false)
  const [showResult, setShowResult] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  // Result form state
  const [rf, setRf] = useState({
    visit_result: '',
    amount_collected: '',
    payment_method: 'cash',
    payment_reference: '',
    next_payment_date: '',
    customer_note: '',
    visit_notes: '',
    next_followup_date: '',
    order_kg: '',
    order_pieces: '',
    lead_shop_name: '', lead_owner_name: '', lead_phone: '',
    lead_market_area: '', lead_interest_level: 'medium', lead_demand_kg: '',
    lead_credit_request: false,
    competitor_info: '',
    photo_url: '',
  })

  async function reload() {
    if (!id) return
    const [{ data: t }, { data: r }, { data: h }] = await Promise.all([
      supabase.from('tasks').select(
        '*,party:parties(id,name,type),assigned_profile:profiles!assigned_to(full_name,email),creator:profiles!created_by(full_name,email)'
      ).eq('id', id).single(),
      supabase.from('task_results').select(
        '*,submitted_profile:profiles!submitted_by(full_name)'
      ).eq('task_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('task_status_history').select(
        '*,changer:profiles!changed_by(full_name)'
      ).eq('task_id', id).order('created_at', { ascending: false }),
    ])
    setTask(t as Task)
    setResult(r as TaskResult | null)
    setHistory((h ?? []) as StatusHistory[])
    setLoading(false)
  }

  useEffect(() => { reload() }, [id])

  async function changeStatus(newStatus: string, note?: string) {
    if (!task || !user) return
    setSaving(true)
    const extra: Record<string, string | null> = {}
    if (newStatus === 'completed' || newStatus === 'done') extra.completed_at = new Date().toISOString()
    if (newStatus === 'cancelled')           extra.cancelled_at = new Date().toISOString()
    if (newStatus === 'acknowledged')        extra.acknowledged_at = new Date().toISOString()
    if (newStatus === 'submitted')           extra.submitted_at = new Date().toISOString()

    await supabase.from('tasks').update({ status: newStatus, ...extra }).eq('id', task.id)
    await supabase.from('task_status_history').insert({
      task_id: task.id, old_status: task.status, new_status: newStatus,
      changed_by: user.id, note: note ?? null
    })

    // Notify admin if staff submitted
    if (newStatus === 'submitted' && !isAdmin) {
      await supabase.from('notifications').insert({
        user_id: task.assigned_by ?? user.id,
        task_id: task.id, type: 'result_submitted',
        title: 'কাজের ফলাফল জমা দেওয়া হয়েছে',
        body: task.title, url: `/tasks/${task.id}`
      })
    }

    await reload()
    setSaving(false)
  }

  async function submitResult() {
    if (!task || !user) return
    if (!rf.visit_result) { alert('ফলাফল নির্বাচন করুন'); return }
    setSaving(true)

    const isNewCustomer = task.task_type === 'new_customer_visit'

    const { error: err } = await supabase.from('task_results').insert({
      task_id:           task.id,
      submitted_by:      user.id,
      visit_result:      rf.visit_result,
      amount_collected:  parseFloat(rf.amount_collected) || 0,
      payment_method:    rf.payment_method || null,
      payment_reference: rf.payment_reference || null,
      next_payment_date: rf.next_payment_date || null,
      customer_note:     rf.customer_note || null,
      visit_notes:       rf.visit_notes || null,
      next_followup_date:rf.next_followup_date || null,
      order_kg:          parseFloat(rf.order_kg) || 0,
      order_pieces:      parseInt(rf.order_pieces) || 0,
      lead_shop_name:    isNewCustomer ? rf.lead_shop_name || null : null,
      lead_owner_name:   isNewCustomer ? rf.lead_owner_name || null : null,
      lead_phone:        isNewCustomer ? rf.lead_phone || null : null,
      lead_market_area:  isNewCustomer ? rf.lead_market_area || null : null,
      lead_interest_level: isNewCustomer ? rf.lead_interest_level || null : null,
      lead_demand_kg:    isNewCustomer ? parseFloat(rf.lead_demand_kg) || null : null,
      lead_credit_request: isNewCustomer ? rf.lead_credit_request : false,
      competitor_info:   rf.competitor_info || null,
      photo_url:         rf.photo_url || null,
    })

    if (err) { alert(err.message); setSaving(false); return }

    // If new customer lead, create lead record
    if (isNewCustomer && rf.lead_shop_name) {
      await supabase.from('customer_leads').insert({
        task_id: task.id, shop_name: rf.lead_shop_name,
        owner_name: rf.lead_owner_name || null, phone: rf.lead_phone || null,
        market_area: rf.lead_market_area || null, demand_kg: parseFloat(rf.lead_demand_kg) || null,
        interest_level: rf.lead_interest_level || null, credit_request: rf.lead_credit_request,
        competitor_info: rf.competitor_info || null, visit_notes: rf.visit_notes || null,
        created_by: user.id,
      })
    }

    // Auto-advance status to submitted (requires admin review for collection tasks)
    const needsReview = COLLECTION_TASK_TYPES.has(task.task_type) || task.task_type === 'customer_complaint'
    const nextStatus = needsReview ? 'submitted' : 'completed'
    await changeStatus(nextStatus, 'ফলাফল জমা দেওয়া হয়েছে')

    setShowResult(false)
    setSaving(false)
  }

  if (loading) return (
    <MobileLayout>
      <div className="flex justify-center py-24">
        <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
      </div>
    </MobileLayout>
  )

  if (!task) return (
    <MobileLayout>
      <div className="text-center py-16 text-gray-400">কাজ পাওয়া যায়নি</div>
    </MobileLayout>
  )

  const typeDef    = TYPE_MAP[task.task_type]
  const statusDef  = STATUSES[task.status] ?? { label: task.status, color: 'bg-gray-100 text-gray-500' }
  const priorityDef = PRIORITIES.find(p => p.value === task.priority)
  const taskIsActive = isActive(task.status)
  const isMyTask   = task.assigned_profile?.email === profile?.email
  const canEdit    = isAdmin
  const canAck     = isMyTask && task.status === 'assigned'
  const canStart   = isMyTask && task.status === 'acknowledged'
  const canSubmit  = isMyTask && (task.status === 'in_progress' || task.status === 'acknowledged')
  const canApprove = isAdmin && task.status === 'submitted'
  const canReopen  = isAdmin && !taskIsActive
  const isNewCustomer = task.task_type === 'new_customer_visit'
  const needsCollection = COLLECTION_TASK_TYPES.has(task.task_type)
  const needsOrder = ORDER_TASK_TYPES.has(task.task_type)

  const headerColor =
    task.priority === 'urgent' ? 'from-red-700 to-red-500' :
    task.priority === 'high'   ? 'from-orange-700 to-orange-500' :
    'from-green-800 to-green-600'

  return (
    <MobileLayout>
      {/* Header */}
      <div className={`bg-gradient-to-r ${headerColor} text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm`}>
        <div className="flex items-center gap-3 mb-2">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-lg">{typeDef?.icon ?? '📝'}</span>
              <p className="text-xs text-white/70">{typeDef?.label ?? task.task_type}</p>
            </div>
          </div>
          {canEdit && (
            <button onClick={() => navigate(`/tasks/${task.id}/edit`)}
              className="text-xs bg-white/15 px-3 py-1.5 rounded-full active:bg-white/30">সম্পাদনা</button>
          )}
        </div>
        <h1 className="text-base font-bold leading-snug mb-2">{task.title}</h1>
        <div className="flex gap-2 flex-wrap">
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${statusDef.color}`}>{statusDef.label}</span>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${priorityDef?.color ?? ''}`}>{priorityDef?.label} অগ্রাধিকার</span>
          <span className="text-[10px] text-white/70">{formatDate(task.due_date)}{task.due_time ? ` · ${task.due_time.slice(0,5)}` : ''}</span>
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">

        {/* Quick actions */}
        <div className="flex gap-2 flex-wrap">
          {canAck && (
            <button onClick={() => changeStatus('acknowledged')} disabled={saving}
              className="flex-1 bg-blue-600 text-white font-bold py-3 rounded-2xl active:bg-blue-700 disabled:opacity-50 text-sm">
              ✓ গ্রহণ করুন
            </button>
          )}
          {canStart && (
            <button onClick={() => changeStatus('in_progress')} disabled={saving}
              className="flex-1 bg-indigo-600 text-white font-bold py-3 rounded-2xl active:bg-indigo-700 disabled:opacity-50 text-sm">
              ▶ শুরু করুন
            </button>
          )}
          {canSubmit && (
            <button onClick={() => setShowResult(true)} disabled={saving}
              className="flex-1 bg-green-700 text-white font-bold py-3 rounded-2xl active:bg-green-800 disabled:opacity-50 text-sm">
              📋 ফলাফল জমা দিন
            </button>
          )}
          {canApprove && (
            <>
              <button onClick={() => changeStatus('completed', 'অ্যাডমিন কর্তৃক অনুমোদিত')} disabled={saving}
                className="flex-1 bg-green-700 text-white font-bold py-3 rounded-2xl active:bg-green-800 disabled:opacity-50 text-sm">
                ✓ অনুমোদন
              </button>
              <button onClick={() => changeStatus('follow_up_required', 'আরও তথ্য দরকার')} disabled={saving}
                className="flex-1 bg-yellow-500 text-white font-bold py-3 rounded-2xl active:bg-yellow-600 disabled:opacity-50 text-sm">
                ফলো-আপ
              </button>
            </>
          )}
          {canReopen && isAdmin && (
            <button onClick={() => changeStatus('reopened', 'অ্যাডমিন কর্তৃক পুনরায় খোলা হয়েছে')} disabled={saving}
              className="flex-1 bg-cyan-600 text-white font-bold py-3 rounded-2xl active:bg-cyan-700 disabled:opacity-50 text-sm">
              ↺ পুনরায় খুলুন
            </button>
          )}
          {taskIsActive && (task.status === 'in_progress' || task.status === 'assigned' || task.status === 'acknowledged') && (
            <button onClick={() => changeStatus('unable_to_complete', 'সম্পন্ন করা সম্ভব হয়নি')} disabled={saving}
              className="bg-orange-100 text-orange-700 font-bold py-3 px-4 rounded-2xl active:bg-orange-200 disabled:opacity-50 text-sm">
              সম্ভব নয়
            </button>
          )}
          {taskIsActive && isAdmin && (
            <button onClick={() => changeStatus('cancelled')} disabled={saving}
              className="bg-gray-100 text-gray-600 font-bold py-3 px-4 rounded-2xl active:bg-gray-200 disabled:opacity-50 text-sm">
              বাতিল
            </button>
          )}
        </div>

        {/* Contact call button */}
        {task.contact_number && (
          <a href={`tel:${task.contact_number}`}
            className="flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3">
            <span className="text-xl">📞</span>
            <div className="flex-1">
              <p className="text-xs text-gray-500">{task.contact_person ?? 'যোগাযোগ'}</p>
              <p className="text-sm font-bold text-blue-700">{task.contact_number}</p>
            </div>
            <span className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-xl font-semibold">কল করুন</span>
          </a>
        )}

        {/* Address map link */}
        {task.address && (
          <a href={`https://maps.google.com/?q=${encodeURIComponent(task.address)}`} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-3 bg-gray-50 border border-gray-200 rounded-2xl px-4 py-3">
            <span className="text-xl">📍</span>
            <p className="text-sm text-gray-700 flex-1">{task.address}</p>
            <span className="text-xs text-blue-600 font-semibold">ম্যাপ →</span>
          </a>
        )}

        {/* Customer balance snapshot */}
        {task.party_snapshot && (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3.5">
            <p className="text-xs font-bold text-gray-500 mb-1.5">নির্ধারণকালীন বকেয়া (স্ন্যাপশট)</p>
            <p className="text-lg font-black text-orange-700">
              {formatBDT(Number(task.party_snapshot.balance ?? 0))}
            </p>
            <p className="text-[10px] text-gray-400 mt-0.5">
              {new Date(task.party_snapshot.snapshot_at as string).toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka' })}
            </p>
          </div>
        )}

        {/* Collection target */}
        {needsCollection && task.collection_target && task.collection_target > 0 && (
          <div className="bg-white border border-gray-200 rounded-2xl p-4">
            <p className="text-xs font-bold text-gray-400 mb-2">সংগ্রহ লক্ষ্যমাত্রা</p>
            <p className="text-xl font-black text-green-700">{formatBDT(task.collection_target)}</p>
            {result && result.amount_collected > 0 && (
              <div className="mt-2 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-500">সংগ্রহ হয়েছে</span>
                  <span className="font-bold text-green-700">{formatBDT(result.amount_collected)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">বাকি</span>
                  <span className="font-bold text-orange-700">{formatBDT(task.collection_target - result.amount_collected)}</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-1.5 mt-1">
                  <div className="bg-green-600 h-1.5 rounded-full"
                    style={{ width: `${Math.min(100, (result.amount_collected / task.collection_target) * 100)}%` }} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Task details */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 space-y-3">
          {task.description && (
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-1">বিবরণ</p>
              <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{task.description}</p>
            </div>
          )}
          {task.party && (
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-1">{task.party.type === 'customer' ? 'ক্রেতা' : 'সরবরাহকারী'}</p>
              <button onClick={() => navigate(`/ledger/${task.party!.type === 'customer' ? 'customer' : 'supplier'}/${task.party!.id}`)}
                className="text-sm text-green-700 font-semibold active:opacity-70">
                {task.party.name} →
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-gray-400">দায়িত্বপ্রাপ্ত</p>
              <p className="font-semibold text-gray-700">{maskName(task.assigned_profile?.full_name, task.assigned_profile?.email)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">তৈরি করেছেন</p>
              <p className="font-semibold text-gray-700">{maskName(task.creator?.full_name, task.creator?.email)}</p>
            </div>
            {task.market_area && (
              <div>
                <p className="text-xs text-gray-400">মার্কেট / এলাকা</p>
                <p className="font-semibold text-gray-700">{task.market_area}</p>
              </div>
            )}
            {task.deadline && (
              <div>
                <p className="text-xs text-gray-400">শেষ সময়সীমা</p>
                <p className="font-semibold text-orange-700">{formatDate(task.deadline)}</p>
              </div>
            )}
            {task.expected_result && (
              <div className="col-span-2">
                <p className="text-xs text-gray-400">প্রত্যাশিত ফলাফল</p>
                <p className="font-semibold text-gray-700">{task.expected_result}</p>
              </div>
            )}
          </div>
          {task.notes && (
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-1">নোট</p>
              <p className="text-sm text-gray-700 leading-relaxed">{task.notes}</p>
            </div>
          )}
          <p className="text-[10px] text-gray-300">তৈরি: {new Date(task.created_at).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })}</p>
        </div>

        {/* Latest result */}
        {result && (
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-bold text-gray-400">সর্বশেষ ফলাফল</p>
              {result.is_approved === true && <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-semibold">অনুমোদিত</span>}
              {result.is_approved === false && <span className="text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-semibold">প্রত্যাখ্যাত</span>}
            </div>
            {result.visit_result && (
              <p className="text-sm font-semibold text-gray-800 mb-2">
                {VISIT_RESULTS.find(r => r.value === result.visit_result)?.label ?? result.visit_result}
              </p>
            )}
            {result.amount_collected > 0 && (
              <p className="text-base font-black text-green-700 mb-2">সংগ্রহ: {formatBDT(result.amount_collected)}</p>
            )}
            {result.order_kg > 0 && (
              <p className="text-sm font-semibold text-indigo-700 mb-2">
                অর্ডার: {result.order_kg} KG / {result.order_pieces} পিস
              </p>
            )}
            {result.visit_notes && (
              <p className="text-xs text-gray-600 leading-relaxed mb-2">{result.visit_notes}</p>
            )}
            {result.next_payment_date && (
              <p className="text-xs text-orange-600">পরবর্তী পেমেন্ট: {formatDate(result.next_payment_date)}</p>
            )}
            {result.next_followup_date && (
              <p className="text-xs text-blue-600">পরবর্তী ফলো-আপ: {formatDate(result.next_followup_date)}</p>
            )}
            <p className="text-[10px] text-gray-300 mt-2">
              {maskName(result.submitted_profile?.full_name)} · {new Date(result.created_at).toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka' })}
            </p>
          </div>
        )}

        {/* Status history */}
        {history.length > 0 && (
          <div>
            <button onClick={() => setShowHistory(h => !h)}
              className="w-full text-left text-xs text-gray-500 font-semibold py-2 flex items-center gap-2">
              <span>📜 স্ট্যাটাস ইতিহাস ({history.length})</span>
              <span>{showHistory ? '▲' : '▼'}</span>
            </button>
            {showHistory && (
              <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
                {history.map((h, i) => (
                  <div key={h.id} className={`px-4 py-3 text-xs ${i < history.length - 1 ? 'border-b border-gray-100' : ''}`}>
                    <div className="flex items-center gap-2">
                      {h.old_status && <span className="text-gray-400">{STATUSES[h.old_status]?.label ?? h.old_status}</span>}
                      {h.old_status && <span className="text-gray-300">→</span>}
                      <span className={`font-semibold ${STATUSES[h.new_status]?.color ?? ''} px-1.5 py-0.5 rounded-full`}>
                        {STATUSES[h.new_status]?.label ?? h.new_status}
                      </span>
                    </div>
                    {h.note && <p className="text-gray-500 mt-0.5">{h.note}</p>}
                    <p className="text-gray-300 mt-0.5">
                      {maskName(h.changer?.full_name)} · {new Date(h.created_at).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Result submission bottom sheet ──────────────────────── */}
      {showResult && (
        <div className="fixed inset-0 z-[70] flex flex-col justify-end">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowResult(false)} />
          <div className="relative bg-white rounded-t-3xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white px-4 pt-4 pb-3 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-base font-bold text-gray-800">📋 ফলাফল জমা দিন</h2>
              <button onClick={() => setShowResult(false)} className="text-gray-400 p-1 active:text-gray-600">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
                </svg>
              </button>
            </div>

            <div className="px-4 py-4 space-y-4">
              {/* Visit result */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-2">ভিজিটের ফলাফল *</label>
                <div className="space-y-1.5">
                  {VISIT_RESULTS.map(r => (
                    <label key={r.value} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border cursor-pointer transition-colors ${
                      rf.visit_result === r.value ? 'bg-green-50 border-green-400' : 'bg-gray-50 border-gray-200'
                    }`}>
                      <input type="radio" name="visit_result" value={r.value}
                        checked={rf.visit_result === r.value}
                        onChange={() => setRf(f => ({ ...f, visit_result: r.value }))}
                        className="accent-green-700" />
                      <span className="text-sm text-gray-700">{r.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Collection fields */}
              {needsCollection && (
                <div className="space-y-3">
                  <p className="text-xs font-bold text-gray-500 border-t pt-3">পেমেন্ট তথ্য</p>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">সংগৃহীত পরিমাণ (টাকা)</label>
                    <input type="number" inputMode="numeric" value={rf.amount_collected}
                      onChange={e => setRf(f => ({ ...f, amount_collected: e.target.value }))}
                      placeholder="0"
                      className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                  </div>
                  {parseFloat(rf.amount_collected) > 0 && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">পেমেন্ট পদ্ধতি</label>
                        <div className="flex gap-2">
                          {[['cash','নগদ'],['bank_transfer','ব্যাংক'],['mobile_banking','মোবাইল'],['cheque','চেক']].map(([v,l]) => (
                            <button key={v} onClick={() => setRf(f => ({ ...f, payment_method: v }))}
                              className={`flex-1 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                rf.payment_method === v ? 'bg-green-700 text-white border-green-700' : 'bg-gray-50 text-gray-500 border-gray-200'
                              }`}>{l}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1">রেফারেন্স নম্বর (ঐচ্ছিক)</label>
                        <input type="text" value={rf.payment_reference}
                          onChange={e => setRf(f => ({ ...f, payment_reference: e.target.value }))}
                          className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">পরবর্তী পেমেন্টের প্রতিশ্রুতির তারিখ</label>
                    <input type="date" value={rf.next_payment_date}
                      onChange={e => setRf(f => ({ ...f, next_payment_date: e.target.value }))}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">ক্রেতার বক্তব্য</label>
                    <textarea value={rf.customer_note}
                      onChange={e => setRf(f => ({ ...f, customer_note: e.target.value }))} rows={2}
                      className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none" />
                  </div>
                </div>
              )}

              {/* Order fields */}
              {needsOrder && (
                <div className="space-y-3">
                  <p className="text-xs font-bold text-gray-500 border-t pt-3">অর্ডার তথ্য (পাওয়া গেলে)</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">পরিমাণ (KG)</label>
                      <input type="number" inputMode="numeric" value={rf.order_kg}
                        onChange={e => setRf(f => ({ ...f, order_kg: e.target.value }))}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">পিস (১ পিস=৫০ KG)</label>
                      <input type="number" inputMode="numeric" value={rf.order_pieces}
                        onChange={e => setRf(f => ({ ...f, order_pieces: e.target.value }))}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                    </div>
                  </div>
                </div>
              )}

              {/* New customer lead fields */}
              {isNewCustomer && (
                <div className="space-y-3">
                  <p className="text-xs font-bold text-gray-500 border-t pt-3">নতুন ক্রেতার তথ্য</p>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">দোকানের নাম</label>
                    <input type="text" value={rf.lead_shop_name}
                      onChange={e => setRf(f => ({ ...f, lead_shop_name: e.target.value }))}
                      className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">মালিকের নাম</label>
                      <input type="text" value={rf.lead_owner_name}
                        onChange={e => setRf(f => ({ ...f, lead_owner_name: e.target.value }))}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 mb-1">মোবাইল</label>
                      <input type="tel" value={rf.lead_phone}
                        onChange={e => setRf(f => ({ ...f, lead_phone: e.target.value }))}
                        className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">মার্কেট / এলাকা</label>
                    <input type="text" value={rf.lead_market_area}
                      onChange={e => setRf(f => ({ ...f, lead_market_area: e.target.value }))}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">চাহিদা (KG/মাস)</label>
                    <input type="number" inputMode="numeric" value={rf.lead_demand_kg}
                      onChange={e => setRf(f => ({ ...f, lead_demand_kg: e.target.value }))}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-2">আগ্রহের মাত্রা</label>
                    <div className="flex gap-2">
                      {[['high','উচ্চ'],['medium','মাঝারি'],['low','কম']].map(([v,l]) => (
                        <button key={v} onClick={() => setRf(f => ({ ...f, lead_interest_level: v }))}
                          className={`flex-1 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                            rf.lead_interest_level === v
                              ? v === 'high' ? 'bg-green-700 text-white border-green-700'
                                : v === 'medium' ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-gray-500 text-white border-gray-500'
                              : 'bg-gray-50 text-gray-500 border-gray-200'
                          }`}>{l}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Visit notes */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">ভিজিটের নোট</label>
                <textarea value={rf.visit_notes}
                  onChange={e => setRf(f => ({ ...f, visit_notes: e.target.value }))} rows={3}
                  placeholder="আলোচনার সারসংক্ষেপ, পরিস্থিতি বিবরণ…"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500 resize-none" />
              </div>

              {/* Next follow-up date */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">পরবর্তী ফলো-আপ তারিখ</label>
                <input type="date" value={rf.next_followup_date}
                  onChange={e => setRf(f => ({ ...f, next_followup_date: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-green-500" />
              </div>

              <button onClick={submitResult} disabled={saving}
                className="w-full bg-green-700 text-white font-bold py-3.5 rounded-2xl active:bg-green-800 disabled:opacity-50">
                {saving ? 'জমা হচ্ছে…' : 'ফলাফল জমা দিন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
