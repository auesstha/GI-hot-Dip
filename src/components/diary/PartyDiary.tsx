import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { formatBDT } from '../../utils/formatBDT'

// ── Types ─────────────────────────────────────────────────────────────────────

interface DiaryEntry {
  id: string
  diary_type: 'note' | 'complaint' | 'reminder' | 'financial'
  content: string
  amount: number | null
  resolved: boolean
  resolved_at: string | null
  created_at: string
  created_by: string
  profiles: { full_name: string | null; email: string } | null
}

interface TxnEntry {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  debit: number
  credit: number
  description: string | null
}

type UnifiedEntry =
  | { kind: 'txn';   date: string; txn:   TxnEntry   }
  | { kind: 'diary'; date: string; diary: DiaryEntry }

type DiaryFilter = 'all' | 'financial' | 'note' | 'complaint'

// ── Config ────────────────────────────────────────────────────────────────────

const DIARY_TYPE_CONFIG = {
  note:       { label: 'নোট',      icon: '📝', bg: 'bg-gray-50',   border: 'border-gray-200',   text: 'text-gray-700',   badge: 'bg-gray-100 text-gray-600' },
  complaint:  { label: 'অভিযোগ',   icon: '⚠️', bg: 'bg-red-50',   border: 'border-red-200',    text: 'text-red-700',    badge: 'bg-red-100 text-red-700' },
  reminder:   { label: 'রিমাইন্ডার', icon: '🔔', bg: 'bg-yellow-50', border: 'border-yellow-200', text: 'text-yellow-700', badge: 'bg-yellow-100 text-yellow-700' },
  financial:  { label: 'আর্থিক',   icon: '💰', bg: 'bg-green-50', border: 'border-green-200',  text: 'text-green-700',  badge: 'bg-green-100 text-green-700' },
}

const TXN_TYPE_BN: Record<string, string> = {
  sale:                'বিক্রয়',
  customer_collection: 'আদায়',
  cash_sale_collection:'নগদ আদায়',
  customer_advance:    'অগ্রিম',
  sales_discount:      'বিক্রয় ছাড়',
  sales_return:        'বিক্রয় ফেরত',
  purchase:            'ক্রয়',
  purchase_payment:    'পেমেন্ট',
  supplier_advance:    'অগ্রিম',
  purchase_discount:   'ক্রয় ছাড়',
  opening_balance:     'প্রারম্ভিক',
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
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
  partyId:  string
  txnRows:  TxnEntry[]
}

export default function PartyDiary({ partyId, txnRows }: Props) {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [diaryEntries, setDiaryEntries] = useState<DiaryEntry[]>([])
  const [loading,      setLoading]      = useState(true)
  const [filter,       setFilter]       = useState<DiaryFilter>('all')

  // Add new entry state
  const [showAdd,      setShowAdd]      = useState(false)
  const [newType,      setNewType]      = useState<DiaryEntry['diary_type']>('note')
  const [newContent,   setNewContent]   = useState('')
  const [newAmount,    setNewAmount]    = useState('')
  const [saving,       setSaving]       = useState(false)
  const [saveError,    setSaveError]    = useState<string | null>(null)

  const loadDiary = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('party_diary')
      .select('id, diary_type, content, amount, resolved, resolved_at, created_at, created_by, profiles(full_name, email)')
      .eq('party_id', partyId)
      .order('created_at', { ascending: false })
    setDiaryEntries((data ?? []) as unknown as DiaryEntry[])
    setLoading(false)
  }, [partyId])

  useEffect(() => { loadDiary() }, [loadDiary])

  // ── Build unified timeline ────────────────────────────────────────────────

  const unified: UnifiedEntry[] = [
    ...txnRows.map(t => ({ kind: 'txn' as const, date: t.entry_date, txn: t })),
    ...diaryEntries.map(d => ({ kind: 'diary' as const, date: d.created_at.slice(0, 10), diary: d })),
  ]

  const filtered = unified.filter(e => {
    if (filter === 'all') return true
    if (filter === 'financial') {
      if (e.kind === 'txn') return true
      return e.diary.diary_type === 'financial'
    }
    if (filter === 'note')      return e.kind === 'diary' && (e.diary.diary_type === 'note' || e.diary.diary_type === 'reminder')
    if (filter === 'complaint') return e.kind === 'diary' && e.diary.diary_type === 'complaint'
    return true
  })

  const grouped = groupByDate(filtered)

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function handleSave() {
    if (!newContent.trim() || !profile) return
    setSaving(true); setSaveError(null)
    const { error } = await supabase.from('party_diary').insert({
      party_id:   partyId,
      diary_type: newType,
      content:    newContent.trim(),
      amount:     newAmount ? parseFloat(newAmount) : null,
      created_by: profile.id,
    })
    if (error) { setSaveError(error.message); setSaving(false); return }
    setNewContent(''); setNewAmount(''); setShowAdd(false)
    setSaving(false)
    loadDiary()
  }

  async function handleResolve(entryId: string) {
    if (!profile) return
    await supabase.from('party_diary').update({
      resolved:    true,
      resolved_at: new Date().toISOString(),
      resolved_by: profile.id,
    }).eq('id', entryId)
    loadDiary()
  }

  async function handleDelete(entryId: string) {
    if (!confirm('এই এন্ট্রি মুছে ফেলবেন?')) return
    await supabase.from('party_diary').delete().eq('id', entryId)
    loadDiary()
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const totalTxn   = txnRows.length
  const totalDiary = diaryEntries.length
  const openComplaints = diaryEntries.filter(d => d.diary_type === 'complaint' && !d.resolved).length

  return (
    <div>
      {/* Stats strip */}
      <div className="grid grid-cols-3 divide-x divide-gray-100 bg-white border-b border-gray-100 text-center py-2">
        <div>
          <p className="text-lg font-bold text-blue-700">{totalTxn}</p>
          <p className="text-[10px] text-gray-500">লেনদেন</p>
        </div>
        <div>
          <p className="text-lg font-bold text-gray-700">{totalDiary}</p>
          <p className="text-[10px] text-gray-500">ডায়েরি</p>
        </div>
        <div>
          <p className={`text-lg font-bold ${openComplaints > 0 ? 'text-red-600' : 'text-gray-400'}`}>{openComplaints}</p>
          <p className="text-[10px] text-gray-500">খোলা অভিযোগ</p>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
        {([
          ['all',       'সব'],
          ['financial', 'আর্থিক'],
          ['note',      'নোট'],
          ['complaint', 'অভিযোগ'],
        ] as [DiaryFilter, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
              filter === k ? 'bg-blue-700 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'
            }`}>
            {l}
          </button>
        ))}
        <button onClick={() => setShowAdd(true)}
          className="flex-shrink-0 ml-auto px-3 py-1.5 rounded-full text-xs font-semibold bg-green-700 text-white active:bg-green-800">
          + নতুন এন্ট্রি
        </button>
      </div>

      {/* Add new entry panel */}
      {showAdd && (
        <div className="bg-white border-b border-gray-200 px-4 py-4 shadow-sm">
          <p className="text-sm font-bold text-gray-800 mb-3">নতুন ডায়েরি এন্ট্রি</p>

          {/* Type selector */}
          <div className="flex gap-2 mb-3 overflow-x-auto no-scrollbar">
            {(Object.entries(DIARY_TYPE_CONFIG) as [DiaryEntry['diary_type'], typeof DIARY_TYPE_CONFIG.note][]).map(([k, v]) => (
              <button key={k} onClick={() => setNewType(k)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                  newType === k ? `${v.badge} border-transparent` : 'bg-white border-gray-200 text-gray-500'
                }`}>
                {v.icon} {v.label}
              </button>
            ))}
          </div>

          <textarea
            value={newContent}
            onChange={e => setNewContent(e.target.value)}
            placeholder="বিস্তারিত লিখুন…"
            rows={3}
            className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400 resize-none mb-2"
          />

          {newType === 'financial' && (
            <input
              type="number" inputMode="decimal"
              value={newAmount}
              onChange={e => setNewAmount(e.target.value)}
              placeholder="পরিমাণ (৳) — ঐচ্ছিক"
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400 mb-2"
            />
          )}

          {saveError && <p className="text-xs text-red-600 mb-2">{saveError}</p>}

          <div className="flex gap-2">
            <button onClick={() => { setShowAdd(false); setSaveError(null) }}
              className="flex-1 h-10 rounded-xl border border-gray-300 text-gray-600 text-sm font-semibold active:bg-gray-50">
              বাতিল
            </button>
            <button onClick={handleSave} disabled={saving || !newContent.trim()}
              className="flex-1 h-10 rounded-xl bg-blue-700 text-white text-sm font-semibold disabled:opacity-50 active:bg-blue-800">
              {saving ? 'সংরক্ষণ…' : 'সংরক্ষণ করুন'}
            </button>
          </div>
        </div>
      )}

      {/* Timeline */}
      <div className="px-3 pt-3 pb-10 space-y-4">
        {loading && (
          <div className="flex justify-center py-10">
            <span className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="text-center py-14 text-gray-400">
            <p className="text-3xl mb-2">📒</p>
            <p className="text-sm">কোনো এন্ট্রি নেই</p>
          </div>
        )}

        {grouped.map(([date, entries]) => (
          <div key={date}>
            {/* Date separator */}
            <div className="flex items-center gap-2 mb-2">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="text-xs font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full flex-shrink-0">
                {fmtDate(date)}
              </span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>

            <div className="space-y-2">
              {entries.map((entry, idx) => {
                if (entry.kind === 'txn') {
                  const t = entry.txn
                  const isDebit  = t.debit  > 0
                  return (
                    <div key={`txn-${t.id}-${idx}`}
                      className="bg-white border border-gray-100 rounded-2xl px-4 py-3 flex items-center gap-3 shadow-sm">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${isDebit ? 'bg-blue-100' : 'bg-green-100'}`}>
                        <span className="text-base">{isDebit ? '🛒' : '💳'}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-semibold ${isDebit ? 'text-blue-700' : 'text-green-700'}`}>
                          {TXN_TYPE_BN[t.entry_type] ?? t.entry_type}
                        </p>
                        {t.description && <p className="text-xs text-gray-500 truncate">{t.description}</p>}
                        <p className="text-xs text-gray-400">{t.txn_no}</p>
                      </div>
                      {(t.debit > 0 || t.credit > 0) && (
                        <p className={`text-sm font-bold flex-shrink-0 ${isDebit ? 'text-blue-700' : 'text-green-700'}`}>
                          {formatBDT(isDebit ? t.debit : t.credit)}
                        </p>
                      )}
                    </div>
                  )
                }

                // Diary entry
                const d = entry.diary
                const cfg = DIARY_TYPE_CONFIG[d.diary_type]
                return (
                  <div key={`diary-${d.id}`}
                    className={`border rounded-2xl px-4 py-3 shadow-sm ${cfg.bg} ${cfg.border} ${d.resolved ? 'opacity-60' : ''}`}>
                    <div className="flex items-start gap-2">
                      <span className="text-base flex-shrink-0 mt-0.5">{cfg.icon}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${cfg.badge}`}>
                            {cfg.label}
                          </span>
                          {d.resolved && (
                            <span className="text-xs font-semibold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">
                              ✓ সমাধান হয়েছে
                            </span>
                          )}
                          <span className="text-xs text-gray-400 ml-auto">{fmtTime(d.created_at)}</span>
                        </div>
                        <p className={`text-sm leading-relaxed ${cfg.text}`}>{d.content}</p>
                        {d.amount != null && (
                          <p className="text-xs font-semibold text-gray-600 mt-1">পরিমাণ: {formatBDT(d.amount)}</p>
                        )}
                        <p className="text-xs text-gray-400 mt-1">
                          {d.profiles?.full_name ?? d.profiles?.email ?? 'অজানা'}
                        </p>
                      </div>
                    </div>

                    {/* Actions */}
                    {!d.resolved && (
                      <div className="flex gap-2 mt-2 pt-2 border-t border-current border-opacity-10">
                        {d.diary_type === 'complaint' && (
                          <button onClick={() => handleResolve(d.id)}
                            className="text-xs font-semibold text-green-700 bg-green-100 px-3 py-1 rounded-full active:bg-green-200">
                            ✓ সমাধান করুন
                          </button>
                        )}
                        {(isAdmin || d.created_by === profile?.id) && (
                          <button onClick={() => handleDelete(d.id)}
                            className="text-xs font-semibold text-red-600 bg-red-50 px-3 py-1 rounded-full active:bg-red-100 ml-auto">
                            মুছুন
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
