import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import MobileLayout from '../../../components/layout/MobileLayout'

interface Task {
  id: string
  title: string
  task_type: string
  priority: string
  status: string
  due_date: string
  due_time: string | null
  party: { name: string } | null
  assigned_profile: { full_name: string | null; email: string } | null
}

interface Profile { id: string; full_name: string | null; email: string }

const STATUS_LABEL: Record<string,string> = { pending:'অপেক্ষমাণ', in_progress:'চলছে', done:'সম্পন্ন', cancelled:'বাতিল' }
const TYPE_ICON: Record<string,string> = { general:'📝', shop_visit:'🏪', follow_up:'📞', payment_collection:'💰', reminder:'🔔' }

const STATUS_COLOR: Record<string,string> = {
  pending:'bg-yellow-100 text-yellow-700', in_progress:'bg-blue-100 text-blue-700',
  done:'bg-green-100 text-green-700', cancelled:'bg-gray-100 text-gray-500'
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function formatDate(iso: string) {
  const [y,m,d] = iso.split('-'); return `${d}/${m}/${y}`
}

export default function AdminTaskList() {
  const navigate = useNavigate()

  const [tasks,     setTasks]     = useState<Task[]>([])
  const [profiles,  setProfiles]  = useState<Profile[]>([])
  const [loading,   setLoading]   = useState(true)
  const [userF,     setUserF]     = useState<string>('all')
  const [statusF,   setStatusF]   = useState<string>('active')
  const [dateFrom,  setDateFrom]  = useState(todayDhaka())
  const [dateTo,    setDateTo]    = useState(todayDhaka())

  useEffect(() => {
    supabase.from('profiles').select('id,full_name,email').eq('status','active')
      .then(({ data }) => setProfiles((data ?? []) as Profile[]))
  }, [])

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    let q = supabase
      .from('tasks')
      .select('id,title,task_type,priority,status,due_date,due_time,party:parties(name),assigned_profile:profiles!assigned_to(full_name,email)')
      .gte('due_date', dateFrom)
      .lte('due_date', dateTo)
      .order('due_date', { ascending: true })
      .order('due_time', { ascending: true, nullsFirst: false })

    if (userF !== 'all')   q = q.eq('assigned_to', userF)
    if (statusF === 'active') q = q.in('status', ['pending','in_progress'])
    else if (statusF !== 'all') q = q.eq('status', statusF)

    const { data } = await q
    setTasks((data ?? []) as unknown as Task[])
    setLoading(false)
  }, [dateFrom, dateTo, userF, statusF])

  useEffect(() => { fetchTasks() }, [fetchTasks])

  // Summary stats
  const total      = tasks.length
  const pending    = tasks.filter(t => t.status === 'pending').length
  const inProgress = tasks.filter(t => t.status === 'in_progress').length
  const done       = tasks.filter(t => t.status === 'done').length
  const overdue    = tasks.filter(t => t.due_date < todayDhaka() && ['pending','in_progress'].includes(t.status)).length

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
          <h1 className="text-base font-bold flex-1">সব কাজ (অ্যাডমিন)</h1>
          <button onClick={() => navigate('/tasks/new')}
            className="bg-white text-green-800 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">
            + নতুন
          </button>
        </div>

        {/* Summary strip */}
        {!loading && (
          <div className="grid grid-cols-5 gap-1 text-center">
            {[['মোট',total,'white/20'],['বাকি',pending,'yellow-500/40'],['চলছে',inProgress,'blue-500/40'],['সম্পন্ন',done,'green-500/40'],['বিলম্বিত',overdue,'red-500/40']].map(([l,v,c]) => (
              <div key={l as string} className={`bg-${c as string} rounded-lg py-1.5`}>
                <p className="text-sm font-black">{v as number}</p>
                <p className="text-[10px] text-white/70">{l as string}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
        {/* Date range */}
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

        {/* User filter */}
        <select value={userF} onChange={e => setUserF(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-1.5 text-xs bg-white focus:outline-none">
          <option value="all">সব ব্যবহারকারী</option>
          {profiles.map(p => (
            <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>
          ))}
        </select>

        {/* Status filter */}
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {[['active','সক্রিয়'],['all','সব'],['pending',STATUS_LABEL.pending],['in_progress',STATUS_LABEL.in_progress],['done',STATUS_LABEL.done],['cancelled',STATUS_LABEL.cancelled]].map(([k,l]) => (
            <button key={k} onClick={() => setStatusF(k)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold ${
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
            <p className="text-4xl mb-3">✅</p>
            <p className="text-sm">কোনো কাজ নেই</p>
          </div>
        ) : (
          tasks.map(task => {
            const isOverdue = task.due_date < todayDhaka() && ['pending','in_progress'].includes(task.status)
            return (
              <button key={task.id} onClick={() => navigate(`/tasks/${task.id}`)}
                className="w-full bg-white rounded-2xl shadow-sm text-left active:bg-gray-50 border border-gray-100 overflow-hidden flex">
                <div className={`w-1 flex-shrink-0 ${
                  isOverdue ? 'bg-red-500' :
                  task.priority === 'urgent' ? 'bg-red-400' :
                  task.priority === 'high'   ? 'bg-orange-400' : 'bg-green-400'
                }`} />
                <div className="flex-1 px-3 py-3 min-w-0">
                  <div className="flex items-start gap-2">
                    <span className="text-base flex-shrink-0">{TYPE_ICON[task.task_type] ?? '📝'}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-1">
                        <p className="text-sm font-semibold text-gray-800 truncate">{task.title}</p>
                        <span className={`flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${STATUS_COLOR[task.status]}`}>
                          {STATUS_LABEL[task.status]}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 flex-wrap text-[10px] text-gray-400">
                        <span>👤 {task.assigned_profile?.full_name ?? task.assigned_profile?.email}</span>
                        {task.party && <span>· {task.party.name}</span>}
                        <span>· {formatDate(task.due_date)}{task.due_time ? ` ${task.due_time.slice(0,5)}` : ''}</span>
                        {isOverdue && <span className="text-red-500 font-bold">বিলম্বিত!</span>}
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
          })
        )}
      </div>
    </MobileLayout>
  )
}
