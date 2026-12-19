import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import { usePushNotifications } from '../../hooks/usePushNotifications'
import { TASK_TYPES, TYPE_MAP, STATUSES, PRIORITIES, todayDhaka, formatDate } from './taskConstants'

interface Task {
  id: string; title: string; task_type: string; priority: string; status: string
  due_date: string; due_time: string | null; notes: string | null
  collection_target: number | null; market_area: string | null
  party: { name: string } | null
  assigned_profile: { full_name: string | null } | null
}

// Never expose super_admin identity to non-super-admin viewers
// The join will return null for super_admin rows due to RLS; this is an extra frontend guard
const AUTHORITY_LABEL = 'কর্তৃপক্ষ কর্তৃক নির্ধারিত'

const FILTER_TABS = [
  { key: 'today',    label: 'আজ' },
  { key: 'active',   label: 'সক্রিয়' },
  { key: 'overdue',  label: 'বিলম্বিত' },
  { key: 'submitted',label: 'জমা' },
  { key: 'done',     label: 'সম্পন্ন' },
  { key: 'all',      label: 'সব' },
]

export default function TaskList() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { profile } = useAuth()
  const { permission, isSubscribed, promptAndSubscribe } = usePushNotifications()

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [dateFilter, setDateFilter] = useState(() => params.get('date') ?? todayDhaka())
  const [tab,        setTab]        = useState<string>(() => params.get('date') ? 'today' : 'active')
  const [typeF,      setTypeF]      = useState<string>('all')
  const [tasks,      setTasks]      = useState<Task[]>([])
  const [loading,    setLoading]    = useState(true)
  const [pushDismissed, setPushDismissed] = useState(
    () => localStorage.getItem('push_dismissed') === '1'
  )

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    const today = todayDhaka()

    let q = supabase
      .from('tasks')
      .select('id,title,task_type,priority,status,due_date,due_time,notes,collection_target,market_area,party:parties(name),assigned_profile:profiles!assigned_to(full_name)')
      .order('priority', { ascending: false })
      .order('due_time',  { ascending: true,  nullsFirst: false })
      .order('due_date',  { ascending: true })

    if (!isAdmin) q = q.eq('assigned_to', profile?.id)

    if (tab === 'today') {
      q = q.eq('due_date', dateFilter)
    } else if (tab === 'overdue') {
      q = q.lt('due_date', today).in('status', ['assigned','pending','acknowledged','in_progress','follow_up_required','reopened'])
    } else if (tab === 'submitted') {
      q = q.eq('status', 'submitted')
    } else if (tab === 'done') {
      q = q.in('status', ['completed','done']).gte('due_date', new Date(Date.now() - 7 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }))
    } else if (tab === 'active') {
      q = q.in('status', ['assigned','pending','acknowledged','in_progress','follow_up_required','reopened','overdue'])
    }
    // 'all' has no extra filter

    if (typeF !== 'all') q = q.eq('task_type', typeF)

    const { data } = await q.limit(100)
    setTasks((data ?? []) as unknown as Task[])
    setLoading(false)
  }, [tab, dateFilter, typeF, isAdmin, profile?.id])

  useEffect(() => { fetchTasks() }, [fetchTasks])

  function prevDay() { setDateFilter(d => { const dt = new Date(d); dt.setDate(dt.getDate() - 1); return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }) }
  function nextDay() { setDateFilter(d => { const dt = new Date(d); dt.setDate(dt.getDate() + 1); return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }) }) }

  const today = todayDhaka()
  const isToday = dateFilter === today

  // Stats
  const countsByStatus = tasks.reduce((acc, t) => {
    acc[t.status] = (acc[t.status] ?? 0) + 1
    return acc
  }, {} as Record<string, number>)

  // Visible task types (non-legacy)
  const visibleTypes = TASK_TYPES.filter(t => !['general','shop_visit','follow_up'].includes(t.value))

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-green-800 to-green-600 text-white px-4 pt-5 pb-3 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <h1 className="text-base font-bold flex-1">কাজের তালিকা</h1>
          <button onClick={() => navigate('/tasks/calendar')}
            className="text-xs bg-white/15 px-2.5 py-1.5 rounded-full active:bg-white/30">📅</button>
          {isAdmin && (
            <button onClick={() => navigate('/admin/tasks')}
              className="text-xs bg-white/15 px-2.5 py-1.5 rounded-full active:bg-white/30">📊</button>
          )}
          <button onClick={() => navigate('/tasks/new')}
            className="bg-white text-green-800 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">+ নতুন</button>
        </div>

        {/* Tab filter */}
        <div className="flex gap-1 overflow-x-auto no-scrollbar mb-2">
          {FILTER_TABS.map(ft => (
            <button key={ft.key} onClick={() => setTab(ft.key)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                tab === ft.key ? 'bg-white text-green-800' : 'bg-white/15 text-white'
              }`}>{ft.label}</button>
          ))}
        </div>

        {/* Date navigator (only for 'today' tab) */}
        {tab === 'today' && (
          <div className="flex items-center justify-between bg-white/15 rounded-xl px-3 py-2">
            <button onClick={prevDay} className="p-1 active:opacity-60">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
              </svg>
            </button>
            <div className="text-center">
              <p className="text-sm font-bold">{formatDate(dateFilter)}</p>
              {isToday && <p className="text-[10px] text-green-200">আজ</p>}
            </div>
            <div className="flex items-center gap-2">
              {!isToday && (
                <button onClick={() => setDateFilter(today)}
                  className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full">আজ</button>
              )}
              <button onClick={nextDay} className="p-1 active:opacity-60">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/>
                </svg>
              </button>
            </div>
          </div>
        )}

        {/* Summary badges */}
        {!loading && (
          <div className="flex gap-1.5 mt-2 flex-wrap text-xs">
            <span className="bg-white/15 rounded-lg px-2 py-0.5">{tasks.length} কাজ</span>
            {Object.entries(countsByStatus).map(([s, c]) => {
              const def = STATUSES[s]
              if (!def || c === 0) return null
              return <span key={s} className={`${def.color} rounded-lg px-2 py-0.5`}>{c} {def.label}</span>
            })}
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
            className="text-xs font-bold text-blue-700 border border-blue-300 px-2.5 py-1 rounded-lg active:bg-blue-100">চালু</button>
          <button onClick={() => { localStorage.setItem('push_dismissed', '1'); setPushDismissed(true) }}
            className="text-gray-400 p-1">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/>
            </svg>
          </button>
        </div>
      )}

      {/* Type filter */}
      <div className="bg-white border-b border-gray-100 px-4 py-2">
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          <button onClick={() => setTypeF('all')}
            className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
              typeF === 'all' ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-500'
            }`}>সব ধরন</button>
          {visibleTypes.map(t => (
            <button key={t.value} onClick={() => setTypeF(t.value)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                typeF === t.value ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500'
              }`}>{t.icon} {t.label}</button>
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
            <p className="text-sm">কোনো কাজ নেই</p>
            <button onClick={() => navigate('/tasks/new')}
              className="mt-4 text-xs text-green-700 border border-green-300 px-4 py-2 rounded-xl active:bg-green-50">
              + নতুন কাজ যোগ করুন
            </button>
          </div>
        ) : tasks.map(task => {
          const typeDef   = TYPE_MAP[task.task_type]
          const statusDef = STATUSES[task.status] ?? { label: task.status, color: 'bg-gray-100 text-gray-500' }
          const priDef    = PRIORITIES.find(p => p.value === task.priority)
          const isOverdue = task.due_date < today && ['assigned','pending','acknowledged','in_progress','follow_up_required','reopened'].includes(task.status)
          const isDone    = ['completed','done','cancelled'].includes(task.status)

          return (
            <button key={task.id} onClick={() => navigate(`/tasks/${task.id}`)}
              className="w-full bg-white rounded-2xl shadow-sm text-left active:bg-gray-50 border border-gray-100 overflow-hidden flex">
              {/* Priority strip */}
              <div className={`w-1 flex-shrink-0 ${
                isOverdue        ? 'bg-red-500' :
                task.priority === 'urgent' ? 'bg-red-400' :
                task.priority === 'high'   ? 'bg-orange-400' :
                task.priority === 'normal' ? 'bg-blue-400' : 'bg-gray-300'
              }`} />

              <div className="flex-1 px-3 py-3 min-w-0">
                <div className="flex items-start gap-2">
                  <span className="text-lg flex-shrink-0 mt-0.5">{typeDef?.icon ?? '📝'}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-sm font-semibold leading-snug ${isDone ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                        {task.title}
                      </p>
                      <span className={`flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${priDef?.color ?? ''}`}>
                        {priDef?.label}
                      </span>
                    </div>

                    {task.party && <p className="text-xs text-gray-500 mt-0.5">🏪 {task.party.name}</p>}
                    {task.market_area && <p className="text-xs text-gray-400 mt-0.5">📍 {task.market_area}</p>}
                    {task.collection_target && task.collection_target > 0 && (
                      <p className="text-xs text-orange-600 mt-0.5 font-semibold">
                        💰 লক্ষ্য: ৳{Math.round(task.collection_target).toLocaleString()}
                      </p>
                    )}

                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${statusDef.color}`}>
                        {statusDef.label}
                      </span>
                      {isOverdue && (
                        <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full">বিলম্বিত!</span>
                      )}
                      <span className="text-[10px] text-gray-400">{formatDate(task.due_date)}{task.due_time ? ` ${task.due_time.slice(0,5)}` : ''}</span>
                      {isAdmin && task.assigned_profile && (
                        <span className="text-[10px] text-gray-400">
                          👤 {task.assigned_profile.full_name ?? AUTHORITY_LABEL}
                        </span>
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
          )
        })}
      </div>

      {isAdmin && (
        <div className="px-4 pb-4">
          <button onClick={() => navigate('/admin/tasks')}
            className="w-full text-center text-xs text-green-700 py-2 border border-green-200 rounded-xl active:bg-green-50">
            সব স্টাফের কাজ ও অ্যাডমিন ড্যাশবোর্ড →
          </button>
        </div>
      )}
    </MobileLayout>
  )
}
