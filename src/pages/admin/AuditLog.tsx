import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

// ─── Types ───────────────────────────────────────────────────────────────────

interface AuditRow {
  id: string
  performed_by: string | null
  action: string
  target_table: string | null
  target_id: string | null
  old_value: Record<string, unknown> | null
  new_value: Record<string, unknown> | null
  note: string | null
  created_at: string
  performer_name: string | null
  performer_email: string | null
}

// ─── Action label map ─────────────────────────────────────────────────────────

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  approve_user:       { label: 'ব্যবহারকারী অনুমোদন',   color: 'bg-green-100 text-green-800' },
  reject_user:        { label: 'ব্যবহারকারী প্রত্যাখ্যান', color: 'bg-red-100 text-red-700' },
  deactivate_user:    { label: 'নিষ্ক্রিয় করা হয়েছে',   color: 'bg-gray-200 text-gray-700' },
  reactivate_user:    { label: 'পুনরায় সক্রিয়',         color: 'bg-blue-100 text-blue-700' },
  delete_user:        { label: 'ব্যবহারকারী মুছুন',      color: 'bg-red-200 text-red-800' },
  update_permission:  { label: 'অনুমতি আপডেট',          color: 'bg-purple-100 text-purple-800' },
  soft_delete_txn:    { label: 'এন্ট্রি মুছুন',          color: 'bg-orange-100 text-orange-800' },
  restore_txn:        { label: 'এন্ট্রি পুনরুদ্ধার',     color: 'bg-teal-100 text-teal-700' },
  rate_updated:       { label: 'রেট নিশ্চিত',            color: 'bg-indigo-100 text-indigo-700' },
  books_closed:       { label: 'বই বন্ধ',                color: 'bg-yellow-100 text-yellow-800' },
}

function actionBadge(action: string) {
  const a = ACTION_LABELS[action]
  if (a) return <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${a.color}`}>{a.label}</span>
  return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{action}</span>
}

function formatDhaka(iso: string) {
  return new Date(iso).toLocaleString('bn-BD', {
    timeZone: 'Asia/Dhaka',
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

// ─── DiffViewer ───────────────────────────────────────────────────────────────

function DiffViewer({ old_value, new_value }: { old_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null }) {
  const allKeys = Array.from(new Set([
    ...Object.keys(old_value ?? {}),
    ...Object.keys(new_value ?? {}),
  ]))
  if (allKeys.length === 0) return null

  const changed = allKeys.filter(k => {
    const o = JSON.stringify((old_value ?? {})[k] ?? null)
    const n = JSON.stringify((new_value ?? {})[k] ?? null)
    return o !== n
  })

  const displayKeys = changed.length > 0 ? changed : allKeys.slice(0, 6)

  return (
    <div className="mt-2 bg-gray-50 rounded-xl border border-gray-200 overflow-hidden text-xs">
      {displayKeys.map((k, i) => {
        const oval = String((old_value ?? {})[k] ?? '—')
        const nval = String((new_value ?? {})[k] ?? '—')
        const isDiff = oval !== nval
        return (
          <div key={k} className={`px-3 py-2 ${i > 0 ? 'border-t border-gray-100' : ''}`}>
            <span className="font-mono text-gray-500 mr-2">{k}</span>
            {isDiff ? (
              <span>
                <span className="line-through text-red-400 mr-1">{oval.length > 40 ? oval.slice(0, 40) + '…' : oval}</span>
                <span className="text-green-700 font-medium">{nval.length > 40 ? nval.slice(0, 40) + '…' : nval}</span>
              </span>
            ) : (
              <span className="text-gray-600">{nval.length > 60 ? nval.slice(0, 60) + '…' : nval}</span>
            )}
          </div>
        )
      })}
      {changed.length === 0 && allKeys.length > 6 && (
        <div className="px-3 py-1.5 text-gray-400 border-t border-gray-100">+{allKeys.length - 6} আরও ফিল্ড…</div>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

const PAGE_SIZE = 30

export default function AuditLog() {
  const navigate = useNavigate()
  const { profile } = useAuth()

  const [rows, setRows] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(0)

  // filters
  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  // expanded rows
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  // Guard: super_admin only
  if (profile && profile.role !== 'super_admin' && profile.role !== 'admin') {
    navigate('/dashboard', { replace: true })
    return null
  }

  // For admin viewers (not super_admin), super_admin identity must be masked.
  // The RLS policy on profiles will return null for the join; this masks remaining metadata.
  const isSuperAdminViewer = profile?.role === 'super_admin'

  const fetchRows = useCallback(async (resetPage = false) => {
    setLoading(true)
    const offset = resetPage ? 0 : page * PAGE_SIZE

    let q = supabase
      .from('audit_log')
      .select(`
        id, performed_by, action, target_table, target_id,
        old_value, new_value, note, created_at,
        profiles!audit_log_performed_by_fkey (full_name, email)
      `)
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1)

    if (actionFilter) q = q.eq('action', actionFilter)
    if (dateFrom)     q = q.gte('created_at', dateFrom + 'T00:00:00')
    if (dateTo)       q = q.lte('created_at', dateTo + 'T23:59:59')

    const { data, error } = await q
    if (error) { setLoading(false); return }

    const mapped: AuditRow[] = (data ?? []).map((r: Record<string, unknown>) => {
      const p = r.profiles as Record<string, string> | null
      return {
        id:             r.id as string,
        performed_by:   r.performed_by as string | null,
        action:         r.action as string,
        target_table:   r.target_table as string | null,
        target_id:      r.target_id as string | null,
        old_value:      r.old_value as Record<string, unknown> | null,
        new_value:      r.new_value as Record<string, unknown> | null,
        note:           r.note as string | null,
        created_at:     r.created_at as string,
        // If RLS returned null for the profiles join AND this is an admin (not super_admin),
        // it means the action was performed by super_admin — mask identity.
        performer_name: p?.full_name ?? null,
        performer_email: isSuperAdminViewer ? (p?.email ?? null) : null,
      }
    }).filter(r =>
      !search ||
      r.action.includes(search) ||
      // Only super_admin may search by performer identity
      (isSuperAdminViewer && (r.performer_name ?? '').toLowerCase().includes(search.toLowerCase())) ||
      (isSuperAdminViewer && (r.performer_email ?? '').toLowerCase().includes(search.toLowerCase())) ||
      (r.note ?? '').toLowerCase().includes(search.toLowerCase())
    )

    if (resetPage) {
      setRows(mapped)
      setPage(0)
    } else {
      setRows(prev => [...prev, ...mapped])
    }
    setHasMore(mapped.length === PAGE_SIZE)
    setLoading(false)
  }, [page, actionFilter, dateFrom, dateTo, search])

  useEffect(() => { fetchRows(true) }, [actionFilter, dateFrom, dateTo])

  function toggleExpand(id: string) {
    setExpanded(prev => {
      const s = new Set(prev)
      s.has(id) ? s.delete(id) : s.add(id)
      return s
    })
  }

  function loadMore() {
    setPage(p => p + 1)
  }

  useEffect(() => {
    if (page > 0) fetchRows(false)
  }, [page])

  const uniqueActions = Array.from(new Set(Object.keys(ACTION_LABELS)))

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-20">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center active:bg-gray-200"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold text-gray-900">অডিট লগ</h1>
            <p className="text-xs text-gray-400">সকল অ্যাডমিন কার্যকলাপ</p>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-3">
        {/* ── Filters ────────────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
          <input
            type="search"
            placeholder="নাম, ইমেইল, নোট দিয়ে খুঁজুন…"
            value={search}
            onChange={e => { setSearch(e.target.value); fetchRows(true) }}
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={actionFilter}
              onChange={e => setActionFilter(e.target.value)}
              className="col-span-1 border border-gray-200 rounded-xl px-2 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-green-400 bg-white"
            >
              <option value="">সব কাজ</option>
              {uniqueActions.map(a => (
                <option key={a} value={a}>{ACTION_LABELS[a]?.label ?? a}</option>
              ))}
            </select>
            <input
              type="date" value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="border border-gray-200 rounded-xl px-2 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-green-400"
            />
            <input
              type="date" value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="border border-gray-200 rounded-xl px-2 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-green-400"
            />
          </div>
        </div>

        {/* ── Rows ───────────────────────────────────────────── */}
        {loading && rows.length === 0 ? (
          <div className="space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="bg-white rounded-2xl border border-gray-100 p-4 animate-pulse">
                <div className="h-3 bg-gray-100 rounded w-1/3 mb-2" />
                <div className="h-4 bg-gray-100 rounded w-2/3" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 p-8 text-center">
            <p className="text-3xl mb-2">📋</p>
            <p className="text-sm text-gray-500">কোনো লগ পাওয়া যায়নি</p>
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map(row => {
              const isOpen = expanded.has(row.id)
              const hasDiff = !!(row.old_value || row.new_value)
              return (
                <div key={row.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                  <button
                    className="w-full px-4 py-3.5 text-left"
                    onClick={() => hasDiff && toggleExpand(row.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          {actionBadge(row.action)}
                          {row.target_table && (
                            <span className="text-[11px] font-mono text-gray-400">{row.target_table}</span>
                          )}
                        </div>
                        <p className="text-xs text-gray-700 font-medium">
                          {row.performer_name
                            ?? (isSuperAdminViewer ? row.performer_email : null)
                            ?? (row.performer_name === null && !isSuperAdminViewer ? 'কর্তৃপক্ষ' : 'সিস্টেম')}
                        </p>
                        {row.note && (
                          <p className="text-xs text-gray-400 mt-0.5 truncate">{row.note}</p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-shrink-0">
                        <p className="text-[11px] text-gray-400 text-right">{formatDhaka(row.created_at)}</p>
                        {hasDiff && (
                          <span className="text-[11px] text-indigo-500 font-medium">
                            {isOpen ? '▲ বন্ধ করুন' : '▼ বিস্তারিত'}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {isOpen && hasDiff && (
                    <div className="px-4 pb-4">
                      <DiffViewer old_value={row.old_value} new_value={row.new_value} />
                    </div>
                  )}
                </div>
              )
            })}

            {hasMore && (
              <button
                onClick={loadMore}
                disabled={loading}
                className="w-full py-3 bg-white border border-gray-200 rounded-2xl text-sm text-gray-600 font-medium active:bg-gray-50 disabled:opacity-50"
              >
                {loading ? 'লোড হচ্ছে…' : 'আরও দেখুন'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
