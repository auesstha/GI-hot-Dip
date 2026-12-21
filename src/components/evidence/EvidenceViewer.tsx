/**
 * EvidenceViewer — displays evidence links attached to a saved record.
 * Shows compact badge in list views; expands to full detail when clicked.
 * Also supports post-save add/edit for authorized users.
 */
import { useState, useEffect } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import {
  loadEvidence, addEvidenceItem, updateEvidenceItem, archiveEvidence,
  urlValidationError, validateDriveUrl, normalizeUrl,
  type EvidenceRecord, type EvidenceModule, type EvidenceCategory,
} from '../../hooks/useEvidence'

const CATEGORY_LABELS: Record<string, string> = {
  document: 'ডকুমেন্ট', invoice: 'ইনভয়েস', receipt: 'রসিদ',
  photo: 'ছবি', weighing_slip: 'ওজন স্লিপ', bank_slip: 'ব্যাংক স্লিপ',
  cheque: 'চেক', contract: 'চুক্তি', delivery_challan: 'ডেলিভারি চালান',
  maintenance: 'রক্ষণাবেক্ষণ', folder: 'ফোল্ডার', other: 'অন্যান্য',
}

const CATEGORIES: { value: EvidenceCategory; label: string }[] = [
  { value: 'document', label: 'ডকুমেন্ট' },
  { value: 'invoice', label: 'ইনভয়েস' },
  { value: 'receipt', label: 'রসিদ' },
  { value: 'photo', label: 'ছবি' },
  { value: 'weighing_slip', label: 'ওজন স্লিপ' },
  { value: 'bank_slip', label: 'ব্যাংক স্লিপ' },
  { value: 'cheque', label: 'চেক' },
  { value: 'contract', label: 'চুক্তি' },
  { value: 'delivery_challan', label: 'ডেলিভারি চালান' },
  { value: 'maintenance', label: 'রক্ষণাবেক্ষণ' },
  { value: 'folder', label: 'ফোল্ডার' },
  { value: 'other', label: 'অন্যান্য' },
]

interface Props {
  module: EvidenceModule
  recordId: string
  compact?: boolean    // show only badge (for list rows)
  className?: string
}

interface EditState {
  id: string
  url: string
  title: string
  category: EvidenceCategory
}

export default function EvidenceViewer({ module, recordId, compact = false, className = '' }: Props) {
  const { profile } = useAuth()
  const [items, setItems]       = useState<EvidenceRecord[]>([])
  const [loading, setLoading]   = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [adding, setAdding]     = useState(false)
  const [addUrl, setAddUrl]     = useState('')
  const [addTitle, setAddTitle] = useState('')
  const [addCat, setAddCat]     = useState<EvidenceCategory>('document')
  const [editing, setEditing]   = useState<EditState | null>(null)
  const [busy, setBusy]         = useState(false)
  const [err, setErr]           = useState<string | null>(null)

  const canEdit = profile?.role === 'super_admin' || profile?.role === 'admin'
  const inputCls = 'w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500'

  async function refresh() {
    setLoading(true)
    setItems(await loadEvidence(module, recordId))
    setLoading(false)
  }

  useEffect(() => {
    if (expanded || compact) refresh()
  }, [recordId, expanded])

  async function handleAdd() {
    if (!profile) return
    const urlErr = urlValidationError(addUrl)
    if (urlErr) { setErr(urlErr); return }
    // Duplicate check
    const norm = normalizeUrl(addUrl)
    if (items.some(e => e.normalized_url === norm)) {
      setErr('এই লিংক ইতিমধ্যে সংযুক্ত আছে'); return
    }
    setBusy(true); setErr(null)
    const e = await addEvidenceItem(module, recordId, {
      url: addUrl, title: addTitle, category: addCat,
    }, profile.id)
    setBusy(false)
    if (e) { setErr(e); return }
    setAdding(false); setAddUrl(''); setAddTitle(''); setAddCat('document')
    refresh()
  }

  async function handleUpdate() {
    if (!editing || !profile) return
    if (!validateDriveUrl(editing.url)) { setErr('অবৈধ Google Drive লিংক'); return }
    setBusy(true); setErr(null)
    const e = await updateEvidenceItem(editing.id, {
      document_url:      editing.url,
      document_title:    editing.title || null,
      document_category: editing.category,
    }, profile.id)
    setBusy(false)
    if (e) { setErr(e); return }
    setEditing(null); refresh()
  }

  async function handleArchive(id: string) {
    if (!profile) return
    if (!confirm('এই ডকুমেন্ট লিংক আর্কাইভ করবেন?')) return
    setBusy(true)
    await archiveEvidence(id, profile.id)
    setBusy(false); refresh()
  }

  // ── Compact badge (for list rows) ─────────────────────────────────────────
  if (compact) {
    if (loading) return <span className="text-xs text-gray-400">...</span>
    if (items.length === 0) return (
      <span className="text-xs text-gray-400">প্রমাণ নেই</span>
    )
    return (
      <span
        className="inline-flex items-center gap-1 text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full cursor-pointer"
        onClick={() => setExpanded(true)}
      >
        📎 {items.length}
      </span>
    )
  }

  // ── Full viewer ───────────────────────────────────────────────────────────
  return (
    <div className={`border border-gray-200 rounded-xl overflow-hidden ${className}`}>
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
      >
        <span className="flex items-center gap-2">
          <span>📎</span>
          <span>ডকুমেন্ট ও প্রমাণ</span>
        </span>
        <span className="flex items-center gap-2">
          {items.length > 0 && (
            <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full">
              প্রমাণ সংযুক্ত আছে · {items.length}
            </span>
          )}
          {items.length === 0 && !loading && (
            <span className="text-xs text-gray-400">প্রমাণ সংযুক্ত নেই</span>
          )}
          <span className="text-gray-400">{expanded ? '▲' : '▼'}</span>
        </span>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 px-4 pb-4 pt-3 bg-gray-50 space-y-3">

          {/* Error */}
          {err && (
            <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {err}
            </div>
          )}

          {/* Evidence list */}
          {loading ? (
            <p className="text-xs text-gray-400">লোড হচ্ছে...</p>
          ) : items.length === 0 ? (
            <p className="text-xs text-gray-400">কোনো ডকুমেন্ট সংযুক্ত নেই।</p>
          ) : (
            <div className="space-y-2">
              {items.map((ev, idx) => (
                <div key={ev.id} className="bg-white border border-gray-200 rounded-xl p-3">
                  {editing?.id === ev.id ? (
                    // ── Edit mode ──
                    <div className="space-y-2">
                      <input type="url" value={editing.url}
                        onChange={e => setEditing(ed => ed ? { ...ed, url: e.target.value } : ed)}
                        placeholder="https://drive.google.com/..."
                        className={inputCls} />
                      <input type="text" value={editing.title}
                        onChange={e => setEditing(ed => ed ? { ...ed, title: e.target.value } : ed)}
                        placeholder="ডকুমেন্টের নাম"
                        className={inputCls} />
                      <select value={editing.category}
                        onChange={e => setEditing(ed => ed ? { ...ed, category: e.target.value as EvidenceCategory } : ed)}
                        className={inputCls}>
                        {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                      <div className="flex gap-2">
                        <button onClick={handleUpdate} disabled={busy}
                          className="flex-1 py-1.5 bg-blue-600 text-white text-xs rounded-lg disabled:opacity-50">
                          সংরক্ষণ
                        </button>
                        <button onClick={() => { setEditing(null); setErr(null) }}
                          className="flex-1 py-1.5 bg-gray-100 text-gray-700 text-xs rounded-lg">
                          বাতিল
                        </button>
                      </div>
                    </div>
                  ) : (
                    // ── View mode ──
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-800 truncate">
                            {ev.document_title ?? `ডকুমেন্ট ${idx + 1}`}
                          </p>
                          <p className="text-xs text-gray-500 mt-0.5">
                            {CATEGORY_LABELS[ev.document_category] ?? ev.document_category}
                            {' · '}{new Date(ev.created_at).toLocaleDateString('bn-BD')}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={ev.document_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors"
                          >
                            ডকুমেন্ট দেখুন ↗
                          </a>
                          {canEdit && (
                            <>
                              <button
                                onClick={() => setEditing({
                                  id: ev.id, url: ev.document_url,
                                  title: ev.document_title ?? '',
                                  category: ev.document_category,
                                })}
                                className="text-xs text-gray-500 hover:text-blue-600 px-1.5 py-1"
                              >
                                ✏️
                              </button>
                              <button
                                onClick={() => handleArchive(ev.id)}
                                disabled={busy}
                                className="text-xs text-red-400 hover:text-red-600 px-1.5 py-1 disabled:opacity-50"
                              >
                                🗄️
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Add new evidence (post-save) */}
          {canEdit && !adding && (
            <button
              type="button"
              onClick={() => { setAdding(true); setErr(null) }}
              className="w-full border border-dashed border-blue-300 rounded-xl py-2 text-sm text-blue-600 hover:bg-blue-50 transition-colors"
            >
              লিংক যুক্ত / সম্পাদনা করুন
            </button>
          )}

          {adding && (
            <div className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
              <p className="text-xs font-medium text-gray-600">নতুন ডকুমেন্ট লিংক</p>
              <input type="url" value={addUrl}
                onChange={e => setAddUrl(e.target.value)}
                placeholder="https://drive.google.com/..."
                className={inputCls} />
              {addUrl && urlValidationError(addUrl) && (
                <p className="text-xs text-red-500">{urlValidationError(addUrl)}</p>
              )}
              <input type="text" value={addTitle}
                onChange={e => setAddTitle(e.target.value)}
                placeholder="ডকুমেন্টের নাম (ঐচ্ছিক)"
                className={inputCls} />
              <select value={addCat}
                onChange={e => setAddCat(e.target.value as EvidenceCategory)}
                className={inputCls}>
                {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <div className="flex gap-2">
                <button onClick={handleAdd} disabled={busy || !addUrl}
                  className="flex-1 py-1.5 bg-blue-600 text-white text-xs rounded-lg disabled:opacity-50">
                  {busy ? 'সংরক্ষণ...' : 'সংরক্ষণ করুন'}
                </button>
                <button onClick={() => { setAdding(false); setAddUrl(''); setAddTitle(''); setErr(null) }}
                  className="flex-1 py-1.5 bg-gray-100 text-gray-700 text-xs rounded-lg">
                  বাতিল
                </button>
              </div>
            </div>
          )}

          <p className="text-xs text-gray-400">
            * ডকুমেন্ট খুলতে Google Drive অ্যাক্সেস প্রয়োজন।
            কোম্পানির Shared Drive ব্যবহার করুন।
          </p>
        </div>
      )}
    </div>
  )
}
