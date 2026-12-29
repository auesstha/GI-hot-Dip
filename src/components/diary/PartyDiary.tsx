/**
 * PartyDiary — universal diary component for any party (customer, supplier,
 * worker, outside labour, driver, bhatti owner) or standalone (global diary).
 *
 * Props:
 *   partyId     — the party UUID (from parties table)
 *   txnRows     — pre-loaded transactions to show in the unified timeline
 *   accentColor — Tailwind color prefix: 'blue'|'orange'|'indigo'|'amber'|'slate'|'rose'
 *   contextLabel— Bengali label shown in the header e.g. "ক্রেতা", "সরবরাহকারী"
 */
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DiaryTxnRow {
  id:          string
  txn_no:      string
  entry_date:  string
  entry_type:  string
  debit:       number
  credit:      number
  description: string | null
}

interface DiaryEntry {
  id:             string
  diary_type:     DiaryType
  content:        string
  amount:         number | null
  resolved:       boolean
  resolved_at:    string | null
  created_at:     string
  created_by:     string
  is_pinned:      boolean
  follow_up_date: string | null
  tags:           string[] | null
  party_name:     string | null
  profiles:       { full_name: string | null; email: string } | null
}

type DiaryType = 'note' | 'complaint' | 'reminder' | 'financial' | 'action' | 'call' | 'visit' | 'instruction'
type DiaryFilter = 'all' | 'financial' | 'note' | 'complaint' | 'action' | 'reminder'

type UnifiedEntry =
  | { kind: 'txn';   date: string; txn:   DiaryTxnRow }
  | { kind: 'diary'; date: string; diary: DiaryEntry  }

// ── Config ────────────────────────────────────────────────────────────────────

export const DIARY_TYPES: { key: DiaryType; label: string; icon: string; bg: string; border: string; text: string; badge: string }[] = [
  { key: 'note',        label: 'নোট',        icon: '📝', bg: 'bg-gray-50',    border: 'border-gray-200',   text: 'text-gray-800',   badge: 'bg-gray-100 text-gray-700' },
  { key: 'action',      label: 'পদক্ষেপ',    icon: '✅', bg: 'bg-teal-50',   border: 'border-teal-200',   text: 'text-teal-800',   badge: 'bg-teal-100 text-teal-700' },
  { key: 'call',        label: 'ফোন কল',     icon: '📞', bg: 'bg-blue-50',   border: 'border-blue-200',   text: 'text-blue-800',   badge: 'bg-blue-100 text-blue-700' },
  { key: 'visit',       label: 'পরিদর্শন',   icon: '🚶', bg: 'bg-purple-50', border: 'border-purple-200', text: 'text-purple-800', badge: 'bg-purple-100 text-purple-700' },
  { key: 'instruction', label: 'নির্দেশনা',  icon: '📋', bg: 'bg-indigo-50', border: 'border-indigo-200', text: 'text-indigo-800', badge: 'bg-indigo-100 text-indigo-700' },
  { key: 'financial',   label: 'আর্থিক',     icon: '💰', bg: 'bg-green-50',  border: 'border-green-200',  text: 'text-green-800',  badge: 'bg-green-100 text-green-700' },
  { key: 'reminder',    label: 'রিমাইন্ডার', icon: '🔔', bg: 'bg-yellow-50', border: 'border-yellow-200', text: 'text-yellow-800', badge: 'bg-yellow-100 text-yellow-700' },
  { key: 'complaint',   label: 'অভিযোগ',     icon: '⚠️', bg: 'bg-red-50',   border: 'border-red-200',    text: 'text-red-800',    badge: 'bg-red-100 text-red-700' },
]
const DIARY_MAP = Object.fromEntries(DIARY_TYPES.map(d => [d.key, d]))

const TXN_BN: Record<string, string> = {
  sale: 'বিক্রয়', customer_collection: 'আদায়', cash_sale_collection: 'নগদ আদায়',
  customer_advance: 'অগ্রিম', sales_discount: 'বিক্রয় ছাড়', sales_return: 'বিক্রয় ফেরত',
  purchase: 'ক্রয়', purchase_payment: 'পেমেন্ট', supplier_advance: 'সাপ্লায়ার অগ্রিম',
  purchase_discount: 'ক্রয় ছাড়', opening_balance: 'প্রারম্ভিক',
  wage_payment: 'মজুরি পরিশোধ', worker_advance: 'শ্রমিক অগ্রিম',
  outside_labour_payment: 'শ্রম পরিশোধ', outside_labour_advance: 'শ্রম অগ্রিম',
}

const FILTERS: { key: DiaryFilter; label: string }[] = [
  { key: 'all',       label: 'সব' },
  { key: 'financial', label: 'আর্থিক' },
  { key: 'action',    label: 'পদক্ষেপ' },
  { key: 'note',      label: 'নোট' },
  { key: 'reminder',  label: 'রিমাইন্ডার' },
  { key: 'complaint', label: 'অভিযোগ' },
]

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
}
function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function groupByDate<T extends { date: string }>(items: T[]): [string, T[]][] {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const d = item.date.slice(0, 10)
    if (!map.has(d)) map.set(d, [])
    map.get(d)!.push(item)
  }
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]))
}

// ── Component ─────────────────────────────────────────────────────────────────

interface Props {
  partyId:      string
  txnRows?:     DiaryTxnRow[]
  accentColor?: string   // e.g. 'blue', 'orange', 'indigo'
  contextLabel?: string  // e.g. 'ক্রেতা', 'সরবরাহকারী', 'শ্রমিক'
  partyName?:   string
}

export default function PartyDiary({
  partyId,
  txnRows = [],
  accentColor = 'blue',
  contextLabel = 'পার্টি',
  partyName,
}: Props) {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [entries,     setEntries]     = useState<DiaryEntry[]>([])
  const [loading,     setLoading]     = useState(true)
  const [filter,      setFilter]      = useState<DiaryFilter>('all')
  const [showAdd,     setShowAdd]     = useState(false)
  const [expandedId,  setExpandedId]  = useState<string | null>(null)

  // Form state
  const [newType,       setNewType]       = useState<DiaryType>('note')
  const [newContent,    setNewContent]    = useState('')
  const [newAmount,     setNewAmount]     = useState('')
  const [newFollowUp,   setNewFollowUp]   = useState('')
  const [newTags,       setNewTags]       = useState('')
  const [saving,        setSaving]        = useState(false)
  const [saveErr,       setSaveErr]       = useState<string | null>(null)

  const loadEntries = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('party_diary')
      .select('id, diary_type, content, amount, resolved, resolved_at, created_at, created_by, is_pinned, follow_up_date, tags, party_name, profiles(full_name, email)')
      .eq('party_id', partyId)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })
    setEntries((data ?? []) as unknown as DiaryEntry[])
    setLoading(false)
  }, [partyId])

  useEffect(() => { loadEntries() }, [loadEntries])

  // ── Unified timeline ───────────────────────────────────────────────────────

  const diaryFiltered = entries.filter(d => {
    if (filter === 'all')       return true
    if (filter === 'financial') return d.diary_type === 'financial'
    if (filter === 'action')    return ['action','call','visit','instruction'].includes(d.diary_type)
    if (filter === 'note')      return d.diary_type === 'note'
    if (filter === 'reminder')  return d.diary_type === 'reminder'
    if (filter === 'complaint') return d.diary_type === 'complaint'
    return true
  })

  const unified: UnifiedEntry[] = [
    ...(filter === 'all' || filter === 'financial'
      ? txnRows.map(t => ({ kind: 'txn' as const, date: t.entry_date, txn: t }))
      : []),
    ...diaryFiltered.map(d => ({ kind: 'diary' as const, date: d.created_at.slice(0, 10), diary: d })),
  ]

  // Pinned entries float to top regardless of date grouping
  const pinned  = unified.filter(e => e.kind === 'diary' && e.diary.is_pinned)
  const rest    = unified.filter(e => !(e.kind === 'diary' && e.diary.is_pinned))
  const grouped = groupByDate(rest)

  // ── Stats ──────────────────────────────────────────────────────────────────
  const openComplaints = entries.filter(d => d.diary_type === 'complaint' && !d.resolved).length
  const pendingReminders = entries.filter(d => d.diary_type === 'reminder' && !d.resolved && d.follow_up_date && d.follow_up_date >= todayDhaka()).length
  const pinnedCount = entries.filter(d => d.is_pinned).length

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function handleSave() {
    if (!newContent.trim() || !profile) return
    setSaving(true); setSaveErr(null)
    const tags = newTags.trim() ? newTags.split(/[,،]+/).map(t => t.trim()).filter(Boolean) : []
    const { error } = await supabase.from('party_diary').insert({
      party_id:       partyId,
      diary_type:     newType,
      content:        newContent.trim(),
      amount:         newAmount ? parseFloat(newAmount) : null,
      follow_up_date: newFollowUp || null,
      tags:           tags.length ? tags : null,
      party_name:     partyName ?? null,
      created_by:     profile.id,
    })
    if (error) { setSaveErr(error.message); setSaving(false); return }
    setNewContent(''); setNewAmount(''); setNewFollowUp(''); setNewTags('')
    setShowAdd(false); setSaving(false)
    loadEntries()
  }

  async function togglePin(entryId: string, current: boolean) {
    await supabase.from('party_diary').update({ is_pinned: !current }).eq('id', entryId)
    loadEntries()
  }

  async function handleResolve(entryId: string) {
    if (!profile) return
    await supabase.from('party_diary').update({
      resolved: true, resolved_at: new Date().toISOString(), resolved_by: profile.id,
    }).eq('id', entryId)
    loadEntries()
  }

  async function handleDelete(entryId: string) {
    if (!confirm('এই এন্ট্রি মুছে ফেলবেন?')) return
    await supabase.from('party_diary').delete().eq('id', entryId)
    loadEntries()
  }

  // ── Accent helpers ─────────────────────────────────────────────────────────
  const ac = accentColor
  const activeBtnCls  = `bg-${ac}-700 text-white shadow-sm`
  const addBtnCls     = `bg-${ac}-700 hover:bg-${ac}-800 text-white`

  // ── Render: Add panel ──────────────────────────────────────────────────────

  const AddPanel = () => (
    <div className="bg-white border-b border-gray-200 px-4 py-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-bold text-gray-800">নতুন {contextLabel} ডায়েরি এন্ট্রি</p>
        <button onClick={() => setShowAdd(false)} className="text-gray-400 active:text-gray-600">
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Type selector — scrollable chips */}
      <div className="flex gap-1.5 mb-3 overflow-x-auto no-scrollbar pb-1">
        {DIARY_TYPES.map(dt => (
          <button key={dt.key} onClick={() => setNewType(dt.key)}
            className={`flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
              newType === dt.key ? `${dt.badge} border-transparent ring-2 ring-offset-1 ring-${ac}-400` : 'bg-white border-gray-200 text-gray-500'
            }`}>
            <span>{dt.icon}</span> {dt.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <textarea
        value={newContent}
        onChange={e => setNewContent(e.target.value)}
        placeholder={
          newType === 'call'        ? 'কার সাথে কথা হলো, কী বলা হলো…' :
          newType === 'visit'       ? 'কোথায় গেলেন, কী দেখলেন…' :
          newType === 'action'      ? 'কী পদক্ষেপ নেওয়া হয়েছে…' :
          newType === 'complaint'   ? 'অভিযোগের বিস্তারিত…' :
          newType === 'instruction' ? 'কী নির্দেশ দেওয়া হয়েছে…' :
          newType === 'financial'   ? 'আর্থিক তথ্য বা মন্তব্য…' :
          newType === 'reminder'    ? 'কী মনে রাখতে হবে…' :
          'নোট লিখুন…'
        }
        rows={3}
        className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400 resize-none mb-2"
      />

      {/* Optional fields row */}
      <div className="grid grid-cols-2 gap-2 mb-2">
        {newType === 'financial' && (
          <input type="number" inputMode="decimal"
            value={newAmount} onChange={e => setNewAmount(e.target.value)}
            placeholder="পরিমাণ (৳)"
            className="border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
          />
        )}
        {(newType === 'reminder' || newType === 'action') && (
          <div className="col-span-2">
            <label className="block text-xs text-gray-500 mb-1">ফলো-আপ তারিখ</label>
            <input type="date" value={newFollowUp} onChange={e => setNewFollowUp(e.target.value)}
              min={todayDhaka()}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
            />
          </div>
        )}
      </div>

      {/* Tags */}
      <input type="text" value={newTags} onChange={e => setNewTags(e.target.value)}
        placeholder="ট্যাগ (কমা দিয়ে আলাদা করুন) — ঐচ্ছিক"
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-blue-400 mb-3 text-gray-600"
      />

      {saveErr && <p className="text-xs text-red-600 mb-2">{saveErr}</p>}

      <div className="flex gap-2">
        <button onClick={() => setShowAdd(false)}
          className="flex-1 h-10 rounded-xl border border-gray-300 text-gray-600 text-sm font-semibold active:bg-gray-50">
          বাতিল
        </button>
        <button onClick={handleSave} disabled={saving || !newContent.trim()}
          className={`flex-1 h-10 rounded-xl text-white text-sm font-semibold disabled:opacity-50 active:opacity-80 ${addBtnCls}`}>
          {saving ? 'সংরক্ষণ…' : 'সংরক্ষণ করুন'}
        </button>
      </div>
    </div>
  )

  // ── Render: Diary card ─────────────────────────────────────────────────────

  const DiaryCard = ({ d }: { d: DiaryEntry }) => {
    const cfg = DIARY_MAP[d.diary_type] ?? DIARY_MAP.note
    const isExpanded = expandedId === d.id
    const canEdit = isAdmin || d.created_by === profile?.id
    const isOverdue = d.follow_up_date && d.follow_up_date < todayDhaka() && !d.resolved

    return (
      <div className={`border rounded-2xl shadow-sm overflow-hidden transition-opacity ${cfg.bg} ${cfg.border} ${d.resolved ? 'opacity-55' : ''} ${d.is_pinned ? 'ring-2 ring-yellow-400 ring-offset-1' : ''}`}>
        {/* Top bar */}
        <div className="flex items-start gap-2 px-4 pt-3 pb-2">
          <span className="text-lg flex-shrink-0 leading-none mt-0.5">{cfg.icon}</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${cfg.badge}`}>{cfg.label}</span>
              {d.is_pinned && <span className="text-[11px] bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full font-semibold">📌 পিন</span>}
              {d.resolved && <span className="text-[11px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-semibold">✓ সমাধান</span>}
              {isOverdue && <span className="text-[11px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-semibold animate-pulse">⏰ অতিরিক্ত</span>}
              <span className={`text-[10px] text-gray-400 ml-auto flex-shrink-0`}>{fmtTime(d.created_at)}</span>
            </div>

            {/* Content — collapsed/expanded */}
            <p className={`text-sm leading-relaxed mt-1.5 ${cfg.text} ${!isExpanded && d.content.length > 120 ? 'line-clamp-3' : ''}`}>
              {d.content}
            </p>
            {d.content.length > 120 && (
              <button onClick={() => setExpandedId(isExpanded ? null : d.id)}
                className="text-xs text-blue-600 font-semibold mt-0.5">
                {isExpanded ? 'কম দেখুন ▲' : 'আরও দেখুন ▼'}
              </button>
            )}

            {/* Amount */}
            {d.amount != null && (
              <div className="mt-1.5 flex items-center gap-1">
                <span className="text-xs font-bold text-gray-700">৳</span>
                <span className="text-sm font-bold text-gray-800">{formatBDT(d.amount)}</span>
              </div>
            )}

            {/* Follow-up date */}
            {d.follow_up_date && (
              <div className={`mt-1.5 flex items-center gap-1 text-xs font-semibold rounded-full px-2 py-0.5 w-fit ${
                isOverdue ? 'bg-red-100 text-red-700' : 'bg-yellow-50 text-yellow-700'
              }`}>
                🗓 {fmtDate(d.follow_up_date)}
              </div>
            )}

            {/* Tags */}
            {d.tags && d.tags.length > 0 && (
              <div className="flex gap-1 flex-wrap mt-1.5">
                {d.tags.map(tag => (
                  <span key={tag} className="text-[10px] bg-white/70 border border-gray-200 text-gray-500 px-2 py-0.5 rounded-full">
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            {/* Author */}
            <p className="text-[10px] text-gray-400 mt-1.5">
              {d.profiles?.full_name ?? d.profiles?.email ?? 'অজানা'}
              {d.resolved_at && ` · সমাধান: ${fmtDate(d.resolved_at)}`}
            </p>
          </div>
        </div>

        {/* Action bar */}
        {canEdit && (
          <div className={`flex items-center gap-1 px-3 pb-2.5 pt-1 border-t border-current border-opacity-10 flex-wrap`}>
            {/* Pin */}
            <button onClick={() => togglePin(d.id, d.is_pinned)}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${d.is_pinned ? 'bg-yellow-100 text-yellow-700' : 'bg-white/60 text-gray-500'} active:opacity-70`}>
              {d.is_pinned ? '📌 আনপিন' : '📌 পিন'}
            </button>

            {/* Resolve */}
            {!d.resolved && ['complaint','reminder','action'].includes(d.diary_type) && (
              <button onClick={() => handleResolve(d.id)}
                className="text-[11px] font-semibold text-green-700 bg-green-100 px-2.5 py-1 rounded-full active:bg-green-200">
                ✓ সমাধান
              </button>
            )}

            {/* Delete */}
            <button onClick={() => handleDelete(d.id)}
              className="text-[11px] font-semibold text-red-600 bg-red-50 px-2.5 py-1 rounded-full active:bg-red-100 ml-auto">
              🗑 মুছুন
            </button>
          </div>
        )}
      </div>
    )
  }

  // ── Render: Txn card ───────────────────────────────────────────────────────

  const TxnCard = ({ t }: { t: DiaryTxnRow }) => {
    const isDebit = t.debit > 0
    return (
      <div className="bg-white border border-gray-100 rounded-2xl px-4 py-3 flex items-center gap-3 shadow-sm">
        <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDebit ? 'bg-blue-100' : 'bg-green-100'}`}>
          <span className="text-base">{isDebit ? '🛒' : '💳'}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-semibold truncate ${isDebit ? 'text-blue-700' : 'text-green-700'}`}>
            {TXN_BN[t.entry_type] ?? t.entry_type}
          </p>
          {t.description && <p className="text-xs text-gray-500 truncate">{t.description}</p>}
          <p className="text-[10px] text-gray-400">{t.txn_no}</p>
        </div>
        {(t.debit > 0 || t.credit > 0) && (
          <p className={`text-sm font-bold flex-shrink-0 ${isDebit ? 'text-blue-700' : 'text-green-700'}`}>
            {formatBDT(isDebit ? t.debit : t.credit)}
          </p>
        )}
      </div>
    )
  }

  // ── Main render ────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Stats strip */}
      <div className="grid grid-cols-4 divide-x divide-gray-100 bg-white border-b border-gray-100 text-center py-2">
        <div>
          <p className="text-base font-bold text-gray-700">{entries.length}</p>
          <p className="text-[10px] text-gray-500">এন্ট্রি</p>
        </div>
        <div>
          <p className={`text-base font-bold ${openComplaints > 0 ? 'text-red-600' : 'text-gray-400'}`}>{openComplaints}</p>
          <p className="text-[10px] text-gray-500">অভিযোগ</p>
        </div>
        <div>
          <p className={`text-base font-bold ${pendingReminders > 0 ? 'text-yellow-600' : 'text-gray-400'}`}>{pendingReminders}</p>
          <p className="text-[10px] text-gray-500">রিমাইন্ডার</p>
        </div>
        <div>
          <p className={`text-base font-bold ${pinnedCount > 0 ? 'text-yellow-600' : 'text-gray-400'}`}>{pinnedCount}</p>
          <p className="text-[10px] text-gray-500">পিন</p>
        </div>
      </div>

      {/* Filter bar + add button */}
      <div className="bg-white border-b border-gray-100 px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {FILTERS.map(f => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              filter === f.key ? activeBtnCls : 'bg-gray-100 text-gray-500 active:bg-gray-200'
            }`}>
            {f.label}
          </button>
        ))}
        <button onClick={() => setShowAdd(v => !v)}
          className={`flex-shrink-0 ml-auto px-3 py-1.5 rounded-full text-xs font-bold ${addBtnCls} flex items-center gap-1`}>
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          নতুন
        </button>
      </div>

      {/* Add panel */}
      {showAdd && <AddPanel />}

      {/* Timeline */}
      <div className="px-3 pt-3 pb-10 space-y-3">
        {loading && (
          <div className="flex justify-center py-12">
            <span className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && unified.length === 0 && (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📒</p>
            <p className="text-sm font-semibold">কোনো ডায়েরি এন্ট্রি নেই</p>
            <p className="text-xs mt-1">উপরের "+ নতুন" বোতামে চাপুন</p>
          </div>
        )}

        {/* Pinned entries at top */}
        {pinned.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-yellow-700 flex items-center gap-1">
              <span>📌</span> পিন করা এন্ট্রি
            </p>
            {pinned.map((e, i) => e.kind === 'diary' && <DiaryCard key={i} d={e.diary} />)}
          </div>
        )}

        {/* Grouped timeline */}
        {grouped.map(([date, entries]) => (
          <div key={date}>
            {/* Date separator */}
            <div className="flex items-center gap-2 my-2">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full flex-shrink-0">
                {fmtDate(date)}
              </span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>
            <div className="space-y-2">
              {entries.map((e, i) =>
                e.kind === 'txn'
                  ? <TxnCard key={`t${i}`} t={e.txn} />
                  : <DiaryCard key={`d${i}`} d={e.diary} />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
