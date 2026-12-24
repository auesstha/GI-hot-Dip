/**
 * DocumentCenter — ডকুমেন্ট ও প্রমাণ কেন্দ্র
 * Centralized view of all Google Drive evidence links across all business modules.
 * Admin / super_admin access only.
 */
import { useState, useEffect } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { archiveEvidence, type EvidenceRecord } from '../../hooks/useEvidence'

interface EvidenceWithProfile extends EvidenceRecord {
  creator_name?: string
}

const MODULE_LABELS: Record<string, string> = {
  cashbook: 'ক্যাশবুক', production: 'উৎপাদন', attendance: 'হাজিরা',
  outside_labour: 'বাইরের শ্রম', trip: 'ট্রিপ', bhatti: 'ভাট্টি',
  payroll: 'বেতন', loan: 'ঋণ', asset: 'সম্পদ',
}

const CATEGORY_LABELS: Record<string, string> = {
  document: 'ডকুমেন্ট', invoice: 'ইনভয়েস', receipt: 'রসিদ',
  photo: 'ছবি', weighing_slip: 'ওজন স্লিপ', bank_slip: 'ব্যাংক স্লিপ',
  cheque: 'চেক', contract: 'চুক্তি', delivery_challan: 'ডেলিভারি চালান',
  maintenance: 'রক্ষণাবেক্ষণ', folder: 'ফোল্ডার', other: 'অন্যান্য',
}

const STATUS_LABELS: Record<string, string> = {
  active: 'সক্রিয়', pending_review: 'পর্যালোচনা বাকি',
  reviewed: 'পর্যালোচিত', requires_correction: 'সংশোধন প্রয়োজন', archived: 'আর্কাইভ',
}

const STATUS_COLORS: Record<string, string> = {
  active: 'bg-green-100 text-green-700',
  pending_review: 'bg-yellow-100 text-yellow-700',
  reviewed: 'bg-blue-100 text-blue-700',
  requires_correction: 'bg-orange-100 text-orange-700',
  archived: 'bg-gray-100 text-gray-500',
}

interface DriveStatus {
  proxy_active: boolean
  api_key_set: boolean
  mode: string
  setup_guide?: Record<string, string> | null
}

export default function DocumentCenter() {
  const { profile } = useAuth()
  const [items, setItems]           = useState<EvidenceWithProfile[]>([])
  const [loading, setLoading]       = useState(false)
  const [filterModule, setFilterModule] = useState<string>('')
  const [filterStatus, setFilterStatus] = useState<string>('active')
  const [filterCat, setFilterCat]   = useState<string>('')
  const [search, setSearch]         = useState('')
  const [dateFrom, setDateFrom]     = useState('')
  const [dateTo, setDateTo]         = useState('')
  const [page, setPage]             = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [archiving, setArchiving]   = useState<string | null>(null)
  const [driveStatus, setDriveStatus] = useState<DriveStatus | null>(null)
  const [driveChecking, setDriveChecking] = useState(false)
  const PAGE_SIZE = 50

  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin      = profile?.role === 'admin' || isSuperAdmin

  async function checkDriveStatus() {
    setDriveChecking(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const headers: HeadersInit = session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` } : {}
      const resp = await fetch('/api/drive-status', { headers })
      if (resp.ok) setDriveStatus(await resp.json() as DriveStatus)
    } catch { /* no worker deployed yet */ }
    setDriveChecking(false)
  }

  async function fetchData() {
    setLoading(true)
    try {
      let q = supabase
        .from('transaction_evidence')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)

      if (filterModule) q = q.eq('parent_module', filterModule)
      if (filterStatus) q = q.eq('status', filterStatus)
      if (filterCat)    q = q.eq('document_category', filterCat)
      if (dateFrom)     q = q.gte('created_at', dateFrom)
      if (dateTo)       q = q.lte('created_at', dateTo + 'T23:59:59')
      if (search.trim()) {
        q = q.or(`document_title.ilike.%${search}%,document_url.ilike.%${search}%`)
      }

      const { data, count, error } = await q
      if (error) throw error
      setItems((data ?? []) as EvidenceWithProfile[])
      setTotalCount(count ?? 0)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [filterModule, filterStatus, filterCat, dateFrom, dateTo, search, page])

  async function handleArchive(id: string) {
    if (!profile) return
    const reason = prompt('আর্কাইভের কারণ লিখুন (ঐচ্ছিক):') ?? ''
    setArchiving(id)
    await archiveEvidence(id, profile.id, reason || undefined)
    setArchiving(null)
    fetchData()
  }

  if (!isAdmin) {
    return (
      <div className="p-6 text-center text-gray-500 text-sm">
        এই পেজ দেখার অনুমতি নেই।
      </div>
    )
  }

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
          <span>📎</span> ডকুমেন্ট ও প্রমাণ কেন্দ্র
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          সকল ব্যবসায়িক রেকর্ডের সংযুক্ত Google Drive লিংক
        </p>
      </div>

      {/* Drive Integration Status (super_admin only) */}
      {isSuperAdmin && (
        <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                🔗 Google Drive ইন্টিগ্রেশন
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                ইমেজ প্রক্সি ও ফাইল অ্যাক্সেস কনফিগারেশন
              </p>
            </div>
            <button
              onClick={checkDriveStatus}
              disabled={driveChecking}
              className="text-xs bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1.5 rounded-xl hover:bg-blue-100 disabled:opacity-50"
            >
              {driveChecking ? 'চেক করছে…' : 'সংযোগ পরীক্ষা করুন'}
            </button>
          </div>

          {driveStatus ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <StatusBadge label="প্রক্সি সক্রিয়"       ok={driveStatus.proxy_active} />
                <StatusBadge label="API কী কনফিগার"       ok={driveStatus.api_key_set} />
              </div>
              <div className={`text-xs px-3 py-2 rounded-xl ${driveStatus.api_key_set ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                মোড: <strong>{driveStatus.api_key_set ? 'Google Drive API v3 (প্রাইভেট ফাইল সাপোর্টেড)' : 'পাবলিক থাম্বনেইল মোড (শুধু শেয়ার করা ফাইল)'}</strong>
              </div>
              {!driveStatus.api_key_set && driveStatus.setup_guide && (
                <details className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-xl p-3">
                  <summary className="cursor-pointer font-semibold text-orange-700">প্রাইভেট ফাইল দেখতে সেটআপ নির্দেশিকা ▼</summary>
                  <ol className="list-decimal list-inside mt-2 space-y-1">
                    {Object.values(driveStatus.setup_guide).map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                  <p className="mt-2 text-orange-600 font-semibold">
                    বর্তমানে: "যে কেউ লিংক দিয়ে দেখতে পাবে" শেয়ার করা ফাইল দেখা যাবে।
                  </p>
                </details>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-400">
              "সংযোগ পরীক্ষা করুন" ক্লিক করুন। Worker ডিপ্লয় না হলে স্ট্যাটাস পাওয়া যাবে না।
            </p>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-gray-200 rounded-2xl p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="col-span-2 md:col-span-4">
          <input
            type="text"
            placeholder="🔍 ডকুমেন্ট নাম বা লিংক খুঁজুন..."
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(0) }}
            className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        <select value={filterModule} onChange={e => { setFilterModule(e.target.value); setPage(0) }}
          className="border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
          <option value="">সব মডিউল</option>
          {Object.entries(MODULE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(0) }}
          className="border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
          <option value="">সব স্ট্যাটাস</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select value={filterCat} onChange={e => { setFilterCat(e.target.value); setPage(0) }}
          className="border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
          <option value="">সব ক্যাটাগরি</option>
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <div className="flex gap-2">
          <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(0) }}
            className="flex-1 border border-gray-300 rounded-xl px-2 py-2 text-sm focus:outline-none focus:border-blue-500" />
          <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setPage(0) }}
            className="flex-1 border border-gray-300 rounded-xl px-2 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
      </div>

      {/* Count */}
      <div className="flex items-center justify-between text-sm text-gray-500">
        <span>{totalCount} টি রেকর্ড পাওয়া গেছে</span>
        {totalCount > PAGE_SIZE && (
          <div className="flex gap-2">
            <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
              className="px-3 py-1 border rounded-lg text-xs disabled:opacity-40">← আগে</button>
            <span className="px-2 py-1 text-xs">{page + 1} / {Math.ceil(totalCount / PAGE_SIZE)}</span>
            <button onClick={() => setPage(p => p + 1)} disabled={(page + 1) * PAGE_SIZE >= totalCount}
              className="px-3 py-1 border rounded-lg text-xs disabled:opacity-40">পরে →</button>
          </div>
        )}
      </div>

      {/* Table */}
      {loading ? (
        <div className="text-center text-sm text-gray-400 py-8">লোড হচ্ছে...</div>
      ) : items.length === 0 ? (
        <div className="text-center text-sm text-gray-400 py-8 bg-white border border-gray-200 rounded-2xl">
          কোনো ডকুমেন্ট পাওয়া যায়নি।
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500">ডকুমেন্ট</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500">মডিউল</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500">ক্যাটাগরি</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500">স্ট্যাটাস</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500">তারিখ</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {items.map(ev => (
                  <tr key={ev.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3">
                      <div className="max-w-xs">
                        <p className="font-medium text-gray-800 truncate">
                          {ev.document_title ?? 'ডকুমেন্ট'}
                        </p>
                        <p className="text-xs text-gray-400 truncate mt-0.5">
                          {ev.document_url}
                        </p>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
                        {MODULE_LABELS[ev.parent_module] ?? ev.parent_module}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {CATEGORY_LABELS[ev.document_category] ?? ev.document_category}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_COLORS[ev.status] ?? 'bg-gray-100 text-gray-600'}`}>
                        {STATUS_LABELS[ev.status] ?? ev.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                      {new Date(ev.created_at).toLocaleDateString('bn-BD')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <a
                          href={ev.document_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-600 hover:text-blue-800"
                        >
                          দেখুন ↗
                        </a>
                        {isSuperAdmin && ev.status !== 'archived' && (
                          <button
                            onClick={() => handleArchive(ev.id)}
                            disabled={archiving === ev.id}
                            className="text-xs text-red-400 hover:text-red-600 disabled:opacity-50"
                          >
                            আর্কাইভ
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Notice */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700">
        📌 ইমেজ দেখতে ফাইলটি "যে কেউ লিংক দিয়ে দেখতে পাবে" শেয়ার করুন।
        ERP ব্যাকআপে শুধু লিংক সংরক্ষিত হয় — আসল ফাইল নয়।
        প্রাইভেট ফাইলের জন্য সুপার অ্যাডমিন GOOGLE_API_KEY কনফিগার করুন।
      </div>
    </div>
  )
}

// ── Helper ─────────────────────────────────────────────────────────────────────

function StatusBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className={`flex items-center gap-1.5 text-xs px-3 py-2 rounded-xl ${ok ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
      <span>{ok ? '✅' : '⬜'}</span>
      <span>{label}</span>
    </div>
  )
}
