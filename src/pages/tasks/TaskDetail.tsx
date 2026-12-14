import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'

interface Task {
  id: string
  title: string
  description: string | null
  task_type: string
  priority: string
  status: string
  due_date: string
  due_time: string | null
  recurrence: string
  recurrence_end: string | null
  notes: string | null
  completed_at: string | null
  cancelled_at: string | null
  created_at: string
  party: { id: string; name: string } | null
  assigned_profile: { full_name: string | null; email: string } | null
  creator: { full_name: string | null; email: string } | null
}

const TYPE_LABEL: Record<string, string>  = { general:'সাধারণ', shop_visit:'শপ ভিজিট', follow_up:'ফলো-আপ', payment_collection:'পেমেন্ট', reminder:'রিমাইন্ডার' }
const TYPE_ICON: Record<string, string>   = { general:'📝', shop_visit:'🏪', follow_up:'📞', payment_collection:'💰', reminder:'🔔' }
const STATUS_LABEL: Record<string, string>= { pending:'অপেক্ষমাণ', in_progress:'চলছে', done:'সম্পন্ন', cancelled:'বাতিল' }
const PRIORITY_LABEL: Record<string,string>={ low:'কম', normal:'সাধারণ', high:'উচ্চ', urgent:'জরুরি' }
const RECURRENCE_LABEL: Record<string,string>={ none:'একবার', daily:'প্রতিদিন', weekly:'সাপ্তাহিক', monthly:'মাসিক' }

function formatDate(iso: string) {
  const [y,m,d] = iso.split('-'); return `${d}/${m}/${y}`
}

export default function TaskDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [task,    setTask]    = useState<Task | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving,  setSaving]  = useState(false)

  useEffect(() => {
    if (!id) return
    supabase
      .from('tasks')
      .select('*,party:parties(id,name),assigned_profile:profiles!assigned_to(full_name,email),creator:profiles!created_by(full_name,email)')
      .eq('id', id)
      .single()
      .then(({ data }) => { setTask(data as Task); setLoading(false) })
  }, [id])

  async function updateStatus(status: string) {
    if (!task) return
    setSaving(true)
    const extra: Record<string,string | null> = {}
    if (status === 'done')      extra.completed_at = new Date().toISOString()
    if (status === 'cancelled') extra.cancelled_at = new Date().toISOString()
    await supabase.from('tasks').update({ status, ...extra }).eq('id', task.id)
    setTask(t => t ? { ...t, status, ...extra } : t)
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

  const canEdit = isAdmin || task.assigned_profile?.email === profile?.email || task.creator?.email === profile?.email
  const isDone  = task.status === 'done' || task.status === 'cancelled'

  return (
    <MobileLayout>
      {/* Header */}
      <div className={`text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm ${
        task.priority === 'urgent' ? 'bg-gradient-to-r from-red-700 to-red-500' :
        task.priority === 'high'   ? 'bg-gradient-to-r from-orange-700 to-orange-500' :
        'bg-gradient-to-r from-green-800 to-green-600'
      }`}>
        <div className="flex items-center gap-3 mb-2">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-lg">{TYPE_ICON[task.task_type] ?? '📝'}</span>
              <p className="text-xs text-white/70">{TYPE_LABEL[task.task_type]}</p>
            </div>
          </div>
          {canEdit && (
            <button onClick={() => navigate(`/tasks/${task.id}/edit`)}
              className="text-xs bg-white/15 px-3 py-1.5 rounded-full active:bg-white/30">
              সম্পাদনা
            </button>
          )}
        </div>
        <h1 className="text-base font-bold leading-snug">{task.title}</h1>

        <div className="flex gap-2 mt-2 flex-wrap">
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20`}>
            {PRIORITY_LABEL[task.priority]} অগ্রাধিকার
          </span>
          <span className="text-[10px] text-white/70">{formatDate(task.due_date)}{task.due_time ? ` · ${task.due_time.slice(0,5)}` : ''}</span>
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* Status */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
          <p className="text-xs font-semibold text-gray-400 mb-2">অবস্থা</p>
          <div className="flex gap-2 flex-wrap">
            {(['pending','in_progress','done','cancelled'] as const).map(s => (
              <button key={s}
                disabled={saving || isDone || task.status === s}
                onClick={() => updateStatus(s)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors disabled:opacity-50 ${
                  task.status === s
                    ? s === 'pending'     ? 'bg-yellow-100 text-yellow-700 border-yellow-200' :
                      s === 'in_progress' ? 'bg-blue-100 text-blue-700 border-blue-200' :
                      s === 'done'        ? 'bg-green-100 text-green-700 border-green-200' :
                                            'bg-gray-100 text-gray-500 border-gray-200'
                    : 'bg-gray-50 text-gray-400 border-gray-200 active:bg-gray-100'
                }`}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          {task.completed_at && (
            <p className="text-[10px] text-gray-400 mt-2">
              সম্পন্ন: {new Date(task.completed_at).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })}
            </p>
          )}
        </div>

        {/* Details */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 space-y-3">
          {task.description && (
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-1">বিবরণ</p>
              <p className="text-sm text-gray-700 leading-relaxed">{task.description}</p>
            </div>
          )}

          {task.party && (
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-1">পার্টি</p>
              <button
                onClick={() => navigate(`/ledger/customer/${task.party!.id}`)}
                className="text-sm text-green-700 font-semibold active:opacity-70">
                {task.party.name} →
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-0.5">দায়িত্বপ্রাপ্ত</p>
              <p className="text-gray-700">{task.assigned_profile?.full_name ?? task.assigned_profile?.email ?? '—'}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-0.5">তৈরি করেছেন</p>
              <p className="text-gray-700">{task.creator?.full_name ?? task.creator?.email ?? '—'}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-400 mb-0.5">পুনরাবৃত্তি</p>
              <p className="text-gray-700">{RECURRENCE_LABEL[task.recurrence]}</p>
            </div>
            {task.recurrence !== 'none' && task.recurrence_end && (
              <div>
                <p className="text-xs font-semibold text-gray-400 mb-0.5">শেষ তারিখ</p>
                <p className="text-gray-700">{formatDate(task.recurrence_end)}</p>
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

        {/* Quick action buttons */}
        {!isDone && (
          <div className="flex gap-3">
            {task.status === 'pending' && (
              <button onClick={() => updateStatus('in_progress')} disabled={saving}
                className="flex-1 bg-blue-600 text-white font-bold py-3 rounded-2xl active:bg-blue-700 disabled:opacity-50">
                শুরু করুন
              </button>
            )}
            {task.status !== 'done' && (
              <button onClick={() => updateStatus('done')} disabled={saving}
                className="flex-1 bg-green-700 text-white font-bold py-3 rounded-2xl active:bg-green-800 disabled:opacity-50">
                ✓ সম্পন্ন
              </button>
            )}
            {task.status !== 'cancelled' && (
              <button onClick={() => updateStatus('cancelled')} disabled={saving}
                className="px-4 bg-gray-100 text-gray-600 font-bold py-3 rounded-2xl active:bg-gray-200 disabled:opacity-50">
                বাতিল
              </button>
            )}
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
