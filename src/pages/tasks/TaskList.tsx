import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import { usePushNotifications } from '../../hooks/usePushNotifications'

interface Task {
  id: string
  title: string
  task_type: string
  priority: string
  status: string
  due_date: string
  due_time: string | null
  notes: string | null
  party: { name: string } | null
  assigned_profile: { full_name: string } | null
}

const TYPE_LABEL: Record<string, string> = {
  general:            'সাধারণ',
  shop_visit:         'শপ ভিজিট',
  follow_up:          'ফলো-আপ',
  payment_collection: 'পেমেন্ট',
  reminder:           'রিমাইন্ডার',
}

const TYPE_ICON: Record<string, string> = {
  general:            '📝',
  shop_visit:         '🏪',
  follow_up:          '📞',
  payment_collection: '💰',
  reminder:           '🔔',
}

const STATUS_LABEL: Record<string, string> = {
  pending:     'অপেক্ষমাণ',
  in_progress: 'চলছে',
  done:        'সম্পন্ন',
  cancelled:   'বাতিল',
}

const PRIORITY_COLOR: Record<string, string> = {
  urgent: 'bg-red-100 text-red-700 border-red-200',
  high:   'bg-orange-100 text-orange-700 border-orange-200',
  normal: 'bg-blue-100 text-blue-700 border-blue-200',
  low:    'bg-gray-100 text-gray-500 border-gray-200',
}

const PRIORITY_LABEL: Record<string, string> = {
  urgent: 'জরুরি',
  high:   'উচ্চ',
  normal: 'সাধারণ',
  low:    'কম',
}

const STATUS_COLOR: Record<string, string> = {
  pending:     'bg-yellow-100 text-yellow-700',
  in_progress: 'bg-blue-100 text-blue-700',
  done:        'bg-green-100 text-green-700',
  cancelled:   'bg-gray-100 text-gray-500',
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function formatDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export default function TaskList() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { profile } = useAuth()
  const { permission, isSubscribed, promptAndSubscribe } = usePushNotifications()

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [date,      setDate]      = useState(() => params.get('date') ?? todayDhaka())
  const [tasks,     setTasks]     = useState<Task[]>([])
  const [loading,   setLoading]   = useState(true)
  const [statusF,   setStatusF]   = useState<string>('active') // 'active'=pending+in_progress, or specific
  const [typeF,     setTypeF]     = useState<string>('all')
  const [pushDismissed, setPushDismissed] = useState(
    () => localStorage.getItem('push_dismissed') === '1'
  )

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    let q = supabase
      .from('tasks')
      .select('id,title,task_type,priority,status,due_date,due_time,notes,party:parties(name),assigned_profile:profiles!assigned_to(full_name)')
      .eq('due_date', date)
      .order('due_time', { ascending: true, nullsFirst: false })

    if (!isAdmin) q = q.eq('assigned_to', profile?.id)
    if (statusF === 'active') q = q.in('status', ['pending', 'in_progress'])
    else if (statusF !== 'all') q = q.eq('status', statusF)
    if (typeF !== 'all') q = q.eq('task_type', typeF)

    const { data } = await q
    setTasks((data ?? []) as unknown as Task[])
    setLoading(false)
  }, [date, statusF, typeF, isAdmin, profile?.id])

  useEffect(() => { fetchTasks() }, [fetchTasks])

  function prevDay() { setDate(d => { const dt = new Date(d); dt.setDate(dt.getDate() - 1); return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }) }
  function nextDay() { setDate(d => { const dt = new Date(d); dt.setDate(dt.getDate() + 1); return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }) }
  const isToday = date === todayDhaka()

  const pendingCount = tasks.filter(t => t.status === 'pending').length
  const doneCount    = tasks.filter(t => t.status === 'done').length

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-green-800 to-green-600 text-white px-4 pt-5 pb-3 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <h1 className="text-base font-bold flex-1">কাজের তালিকা</h1>
          <button
            onClick={() => navigate('/tasks/calendar')}
            className="text-xs bg-white/15 px-3 py-1.5 rounded-full active:bg-white/30"
          >
            📅 ক্যালেন্ডার
          </button>
          <button
            onClick={() => navigate('/tasks/new')}
            className="bg-white text-green-800 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80"
          >
            + নতুন
          </button>
        </div>

        {/* Date navigator */}
        <div className="flex items-center justify-between bg-white/15 rounded-xl px-3 py-2">
          <button onClick={prevDay} className="p-1 active:opacity-60">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <div className="text-center">
            <p className="text-sm font-bold">{formatDate(date)}</p>
            {isToday && <p className="text-[10px] text-green-200">আজ</p>}
          </div>
          <div className="flex items-center gap-2">
            {!isToday && (
              <button onClick={() => setDate(todayDhaka())}
                className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full active:opacity-60">আজ</button>
            )}
            <button onClick={nextDay} className="p-1 active:opacity-60">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Summary */}
        {!loading && (
          <div className="flex gap-2 mt-2 text-xs">
            <span className="bg-white/15 rounded-lg px-2 py-1">{tasks.length} কাজ</span>
            {pendingCount > 0 && <span className="bg-yellow-500/40 rounded-lg px-2 py-1">{pendingCount} বাকি</span>}
            {doneCount > 0    && <span className="bg-green-500/40 rounded-lg px-2 py-1">{doneCount} সম্পন্ন</span>}
          </div>
        )}
      </div>

      {/* Push notification banner */}
      {!pushDismissed && permission === 'default' && !isSubscribed && (
        <div className="bg-blue-50 border-b border-blue-200 px-4 py-3 flex items-center gap-3">
          <span className="text-lg">🔔</span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-blue-800">নোটিফিকেশন চালু করুন</p>
            <p className="text-[10px] text-blue-600">নতুন কাজ ও রিমাইন্ডার পান</p>
          </div>
          <button onClick={() => promptAndSubscribe()}
            className="text-xs font-bold text-blue-700 border border-blue-300 px-2.5 py-1 rounded-lg active:bg-blue-100">
            চালু
          </button>
          <button onClick={() => { localStorage.setItem('push_dismissed', '1'); setPushDismissed(true) }}
            className="text-gray-400 p-1 active:text-gray-600">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-2 space-y-2 sticky top-[120px] z-10">
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {[
            ['active', 'সক্রিয়'],
            ['all',    'সব'],
            ['pending',     STATUS_LABEL.pending],
            ['in_progress', STATUS_LABEL.in_progress],
            ['done',        STATUS_LABEL.done],
            ['cancelled',   STATUS_LABEL.cancelled],
          ].map(([k, l]) => (
            <button key={k} onClick={() => setStatusF(k)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                statusF === k ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-500'
              }`}>{l}</button>
          ))}
        </div>
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {[['all', 'সব ধরন'], ...Object.entries(TYPE_LABEL)].map(([k, l]) => (
            <button key={k} onClick={() => setTypeF(k)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                typeF === k ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500'
              }`}>{l}</button>
          ))}
        </div>
      </div>

      {/* Task list */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-green-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">✅</p>
            <p className="text-sm">এই দিনে কোনো কাজ নেই</p>
            <button onClick={() => navigate('/tasks/new')}
              className="mt-4 text-xs text-green-700 border border-green-300 px-4 py-2 rounded-xl active:bg-green-50">
              + নতুন কাজ যোগ করুন
            </button>
          </div>
        ) : (
          tasks.map(task => (
            <button key={task.id} onClick={() => navigate(`/tasks/${task.id}`)}
              className="w-full bg-white rounded-2xl shadow-sm text-left active:bg-gray-50 border border-gray-100 overflow-hidden flex">

              {/* Priority strip */}
              <div className={`w-1 flex-shrink-0 ${
                task.priority === 'urgent' ? 'bg-red-500' :
                task.priority === 'high'   ? 'bg-orange-400' :
                task.priority === 'normal' ? 'bg-blue-400' : 'bg-gray-300'
              }`} />

              <div className="flex-1 px-3 py-3 min-w-0">
                <div className="flex items-start gap-2">
                  <span className="text-lg flex-shrink-0 mt-0.5">{TYPE_ICON[task.task_type] ?? '📝'}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-sm font-semibold leading-snug ${
                        task.status === 'done' ? 'text-gray-400 line-through' : 'text-gray-800'
                      }`}>{task.title}</p>
                      <span className={`flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${PRIORITY_COLOR[task.priority]}`}>
                        {PRIORITY_LABEL[task.priority]}
                      </span>
                    </div>

                    {task.party && (
                      <p className="text-xs text-gray-500 mt-0.5">{task.party.name}</p>
                    )}

                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_COLOR[task.status]}`}>
                        {STATUS_LABEL[task.status]}
                      </span>
                      {task.due_time && (
                        <span className="text-[10px] text-gray-400">{task.due_time.slice(0,5)}</span>
                      )}
                      {isAdmin && task.assigned_profile && (
                        <span className="text-[10px] text-gray-400">👤 {task.assigned_profile.full_name}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center pr-3">
                <svg className="w-4 h-4 text-gray-300" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
                </svg>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Admin quick link */}
      {isAdmin && (
        <div className="px-4 pb-4">
          <button onClick={() => navigate('/admin/tasks')}
            className="w-full text-center text-xs text-green-700 py-2 border border-green-200 rounded-xl active:bg-green-50">
            সব ব্যবহারকারীর কাজ দেখুন →
          </button>
        </div>
      )}
    </MobileLayout>
  )
}
