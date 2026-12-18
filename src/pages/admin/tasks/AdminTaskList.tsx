import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import MobileLayout from '../../../components/layout/MobileLayout'
import { TYPE_MAP, STATUSES, todayDhaka, formatDate } from '../../tasks/taskConstants'

interface Task {
  id: string; title: string; task_type: string; priority: string; status: string
  due_date: string; due_time: string | null; collection_target: number | null
  party: { name: string } | null
  assigned_profile: { full_name: string | null; email: string } | null
}

interface Profile { id: string; full_name: string | null; email: string }

interface CollectionStat {
  total_target: number; total_collected: number
}

function formatBDT(n: number) { return '৳' + Math.round(n).toLocaleString() }

export default function AdminTaskList() {
  const navigate = useNavigate()

  const [tasks,     setTasks]     = useState<Task[]>([])
  const [profiles,  setProfiles]  = useState<Profile[]>([])
  const [collStats, setCollStats] = useState<CollectionStat>({ total_target: 0, total_collected: 0 })
  const [loading,   setLoading]   = useState(true)

  const [userF,    setUserF]    = useState<string>('all')
  const [statusF,  setStatusF]  = useState<string>('active')
  const [dateFrom, setDateFrom] = useState(todayDhaka())
  const [dateTo,   setDateTo]   = useState(todayDhaka())

  useEffect(() => {
    supabase.from('profiles').select('id,full_name,email').eq('status', 'active')
      .then(({ data }) => setProfiles((data ?? []) as Profile[]))
  }, [])

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    const today = todayDhaka()

    let q = supabase
      .from('tasks')
      .select('id,title,task_type,priority,status,due_date,due_time,collection_target,party:parties(name),assigned_profile:profiles!assigned_to(full_name,email)')
      .gte('due_date', dateFrom)
      .lte('due_date', dateTo)
      .order('priority', { ascending: false })
      .order('due_date', { ascending: true })

    if (userF !== 'all')      q = q.eq('assigned_to', userF)
    if (statusF === 'active') q = q.in('status', ['assigned','pending','acknowledged','in_progress','follow_up_required','reopened','overdue'])
    else if (statusF === 'overdue') q = q.lt('due_date', today).in('status', ['assigned','pending','acknowledged','in_progress'])
    else if (statusF === 'submitted') q = q.eq('status', 'submitted')
    else if (statusF !== 'all') q = q.in('status', [statusF, statusF === 'completed' ? 'done' : ''])

    const { data } = await q.limit(200)
    const taskList = (data ?? []) as unknown as Task[]
    setTasks(taskList)

    // Fetch collection stats for tasks with collection_target in date range
    const taskIds = taskList.filter(t => (t.collection_target ?? 0) > 0).map(t => t.id)
    if (taskIds.length > 0) {
      const { data: results } = await supabase
        .from('task_results')
        .select('task_id,amount_collected')
        .in('task_id', taskIds)
      const collected = (results ?? []).reduce((s, r) => s + Number(r.amount_collected ?? 0), 0)
      const target    = taskList.reduce((s, t) => s + Number(t.collection_target ?? 0), 0)
      setCollStats({ total_target: target, total_collected: collected })
    } else {
      setCollStats({ total_target: 0, total_collected: 0 })
    }

    setLoading(false)
  }, [dateFrom, dateTo, userF, statusF])

  useEffect(() => { fetchTasks() }, [fetchTasks])

  const today = todayDhaka()

  // Summary counts
  const total      = tasks.length
  const pending    = tasks.filter(t => ['assigned','pending','acknowledged','in_progress'].includes(t.status)).length
  const inProgress = tasks.filter(t => t.status === 'in_progress').length
  const submitted  = tasks.filter(t => t.status === 'submitted').length
  const done       = tasks.filter(t => ['completed','done'].includes(t.status)).length
  const overdue    = tasks.filter(t => t.due_date < today && ['assigned','pending','acknowledged','in_progress'].includes(t.status)).length

  const STATUS_FILTERS = [
    ['active','সক্রিয়'],['overdue','বিলম্বিত'],['submitted','জমা'],
    ['completed','সম্পন্ন'],['all','সব'],['cancelled','বাতিল'],
  ]

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-green-900 to-green-700 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
            </svg>
          </button>
          <h1 className="text-base font-bold flex-1">টাস্ক অ্যাডমিন ড্যাশবোর্ড</h1>
          <button onClick={() => navigate('/tasks/new')}
            className="bg-white text-green-800 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">+ নতুন</button>
        </div>

        {/* Summary grid */}
        {!loading && (
          <div className="grid grid-cols-3 gap-1.5 mb-2">
            {[
              ['মোট', total,      'white/20'],
              ['বাকি', pending,   'yellow-400/40'],
              ['চলছে', inProgress,'blue-400/40'],
              ['জমা',  submitted, 'purple-400/40'],
              ['সম্পন্ন', done,   'green-400/40'],
              ['বিলম্বিত',overdue,'red-400/40'],
            ].map(([l,v,c]) => (
              <div key={l as string} className={`bg-${c as string} rounded-xl py-2 text-center`}>
                <p className="text-base font-black leading-none">{v as number}</p>
                <p className="text-[10px] text-white/70 mt-0.5">{l as string}</p>
              </div>
            ))}
          </div>
        )}

        {/* Collection stats */}
        {collStats.total_target > 0 && (
          <div className="bg-white/15 rounded-xl px-3 py-2 grid grid-cols-3 gap-2 text-center text-xs">
            <div>
              <p className="text-white/60">লক্ষ্যমাত্রা</p>
              <p className="font-black">{formatBDT(collStats.total_target)}</p>
            </div>
            <div>
              <p className="text-white/60">সংগৃহীত</p>
              <p className="font-black text-green-200">{formatBDT(collStats.total_collected)}</p>
            </div>
            <div>
              <p className="text-white/60">বাকি</p>
              <p className="font-black text-yellow-200">{formatBDT(collStats.total_target - collStats.total_collected)}</p>
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-gray-400 font-semibold">থেকে</label>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none" />
          </div>
          <div>
            <label className="text-[10px] text-gray-400 font-semibold">পর্যন্ত</label>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-1.5 text-xs focus:outline-none" />
          </div>
        </div>
        <select value={userF} onChange={e => setUserF(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-1.5 text-xs bg-white focus:outline-none">
          <option value="all">সব ব্যবহারকারী</option>
          {profiles.map(p => (
            <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>
          ))}
        </select>
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {STATUS_FILTERS.map(([k, l]) => (
            <button key={k} onClick={() => setStatusF(k)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                statusF === k ? 'bg-green-700 text-white' : 'bg-gray-100 text-gray-500'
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
            <p className="text-4xl mb-3">✅</p><p className="text-sm">কোনো কাজ নেই</p>
          </div>
        ) : tasks.map(task => {
          const typeDef   = TYPE_MAP[task.task_type]
          const statusDef = STATUSES[task.status] ?? { label: task.status, color: 'bg-gray-100 text-gray-500' }
          const isOv      = task.due_date < today && ['assigned','pending','acknowledged','in_progress'].includes(task.status)
          return (
            <button key={task.id} onClick={() => navigate(`/tasks/${task.id}`)}
              className="w-full bg-white rounded-2xl shadow-sm text-left active:bg-gray-50 border border-gray-100 overflow-hidden flex">
              <div className={`w-1 flex-shrink-0 ${
                isOv             ? 'bg-red-500' :
                task.priority === 'urgent' ? 'bg-red-400' :
                task.priority === 'high'   ? 'bg-orange-400' : 'bg-green-400'
              }`} />
              <div className="flex-1 px-3 py-3 min-w-0">
                <div className="flex items-start gap-2">
                  <span className="text-base flex-shrink-0">{typeDef?.icon ?? '📝'}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-1">
                      <p className="text-sm font-semibold text-gray-800 leading-snug flex-1">{task.title}</p>
                      <span className={`flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${statusDef.color}`}>
                        {statusDef.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap text-[10px] text-gray-400">
                      {task.assigned_profile && <span>👤 {task.assigned_profile.full_name ?? task.assigned_profile.email}</span>}
                      {task.party && <span>🏪 {task.party.name}</span>}
                      <span>· {formatDate(task.due_date)}{task.due_time ? ` ${task.due_time.slice(0,5)}` : ''}</span>
                      {isOv && <span className="text-red-500 font-bold">বিলম্বিত!</span>}
                      {(task.collection_target ?? 0) > 0 && (
                        <span className="text-orange-600 font-semibold">💰 {formatBDT(task.collection_target!)}</span>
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
    </MobileLayout>
  )
}
