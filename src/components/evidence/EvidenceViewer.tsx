/**
 * EvidenceViewer — displays evidence links attached to a saved record.
 *
 * v2 changes:
 *  - Loads eagerly (not on expand) so the collapsed badge shows real count.
 *  - Shows image thumbnails for Drive file records (is_image = true).
 *  - Clicking a thumbnail opens SmartImageViewer full-screen.
 *  - Edit/archive restricted to super_admin only (matches RLS in migration 038).
 *  - New Bengali category labels.
 */
import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import {
  loadEvidence, addEvidenceItem, updateEvidenceItem, archiveEvidence,
  urlValidationError, validateDriveUrl, normalizeUrl,
  extractDriveFileId, isDriveFileUrl,
  type EvidenceRecord, type EvidenceModule, type EvidenceCategory,
} from '../../hooks/useEvidence'
import SmartImageViewer, { type ViewerImage } from './SmartImageViewer'

// ── Category maps ─────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<string, string> = {
  document:          'ডকুমেন্ট',
  invoice:           'ক্রয় বিল',
  receipt:           'রসিদ',
  photo:             'ছবি',
  weighing_slip:     'ওজন স্লিপ',
  bank_slip:         'ব্যাংক স্লিপ',
  cheque:            'চেক',
  contract:          'চুক্তি',
  delivery_challan:  'ডেলিভারি চালান',
  maintenance:       'রক্ষণাবেক্ষণ',
  folder:            'ফোল্ডার',
  other:             'অন্যান্য',
  // v2
  scale_copy:        'স্কেল কপি',
  sales_bill:        'বিক্রয় বিল',
  goods_photo:       'মালের ছবি',
  transport_receipt: 'পরিবহন রসিদ',
  payment_receipt:   'পেমেন্ট রসিদ',
}

const CATEGORIES: { value: EvidenceCategory; label: string }[] = [
  { value: 'scale_copy',        label: 'স্কেল কপি' },
  { value: 'invoice',           label: 'ক্রয় বিল' },
  { value: 'sales_bill',        label: 'বিক্রয় বিল' },
  { value: 'delivery_challan',  label: 'চালান' },
  { value: 'goods_photo',       label: 'মালের ছবি' },
  { value: 'payment_receipt',   label: 'পেমেন্ট রসিদ' },
  { value: 'bank_slip',         label: 'ব্যাংক স্লিপ' },
  { value: 'cheque',            label: 'চেক' },
  { value: 'contract',          label: 'চুক্তি' },
  { value: 'transport_receipt', label: 'পরিবহন রসিদ' },
  { value: 'weighing_slip',     label: 'ওজন স্লিপ' },
  { value: 'photo',             label: 'ছবি' },
  { value: 'document',          label: 'ডকুমেন্ট' },
  { value: 'maintenance',       label: 'রক্ষণাবেক্ষণ' },
  { value: 'other',             label: 'অন্যান্য' },
]

interface Props {
  module:    EvidenceModule
  recordId:  string
  txnRef?:   string | null
  compact?:  boolean    // show only badge (for list rows)
  className?: string
}

interface EditState {
  id: string; url: string; title: string; category: EvidenceCategory
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function EvidenceViewer({ module, recordId, txnRef, compact = false, className = '' }: Props) {
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin      = isSuperAdmin || profile?.role === 'admin'

  const [items,    setItems]    = useState<EvidenceRecord[]>([])
  const [loading,  setLoading]  = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [adding,   setAdding]   = useState(false)
  const [addUrl,   setAddUrl]   = useState('')
  const [addTitle, setAddTitle] = useState('')
  const [addCat,   setAddCat]   = useState<EvidenceCategory>('scale_copy')
  const [editing,  setEditing]  = useState<EditState | null>(null)
  const [busy,     setBusy]     = useState(false)
  const [err,      setErr]      = useState<string | null>(null)
  const [viewerIdx, setViewerIdx] = useState<number | null>(null)

  const inputCls = 'w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500'

  // Eager load on mount so badge count is accurate
  const refresh = useCallback(async () => {
    setLoading(true)
    setItems(await loadEvidence(module, recordId))
    setLoading(false)
  }, [module, recordId])

  useEffect(() => { refresh() }, [refresh])

  // Build viewer image list: any Drive file URL that has an extractable file ID.
  // is_image in DB may be stale (set before v2 migration); we re-derive from URL.
  const imageItems: ViewerImage[] = items
    .filter(e => {
      const fid = e.drive_file_id ?? extractDriveFileId(e.document_url)
      return !!fid && isDriveFileUrl(e.document_url)
    })
    .map(e => ({
      fileId:   e.drive_file_id ?? extractDriveFileId(e.document_url),
      url:      e.document_url,
      title:    e.document_title,
      category: e.document_category,
      txnRef:   txnRef,
    }))

  // ── Add new evidence ───────────────────────────────────────────────────────
  async function handleAdd() {
    if (!profile) return
    const urlErr = urlValidationError(addUrl)
    if (urlErr) { setErr(urlErr); return }
    const norm = normalizeUrl(addUrl)
    if (items.some(e => e.normalized_url === norm)) { setErr('এই লিংক ইতিমধ্যে সংযুক্ত আছে'); return }
    setBusy(true); setErr(null)
    const e = await addEvidenceItem(module, recordId, { url: addUrl, title: addTitle, category: addCat }, profile.id)
    setBusy(false)
    if (e) { setErr(e); return }
    setAdding(false); setAddUrl(''); setAddTitle(''); setAddCat('scale_copy')
    refresh()
  }

  // ── Update (super_admin only) ──────────────────────────────────────────────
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

  // ── Archive (super_admin only) ─────────────────────────────────────────────
  async function handleArchive(id: string) {
    if (!profile) return
    if (!confirm('এই ডকুমেন্ট লিংক আর্কাইভ করবেন?')) return
    setBusy(true)
    await archiveEvidence(id, profile.id)
    setBusy(false); refresh()
  }

  // ── Compact badge ──────────────────────────────────────────────────────────
  if (compact) {
    if (loading || items.length === 0) return null
    return (
      <span className="inline-flex items-center gap-1 text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
        📎 {items.length}
      </span>
    )
  }

  // ── Full viewer ────────────────────────────────────────────────────────────
  return (
    <>
      {/* SmartImageViewer portal */}
      {viewerIdx !== null && imageItems.length > 0 && (
        <SmartImageViewer
          images={imageItems}
          initialIndex={viewerIdx}
          onClose={() => setViewerIdx(null)}
        />
      )}

      <div className={`border border-gray-200 rounded-xl overflow-hidden ${className}`}>
        {/* Header toggle */}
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
            {loading ? (
              <span className="text-xs text-gray-400">লোড হচ্ছে…</span>
            ) : items.length > 0 ? (
              <span className="bg-blue-100 text-blue-700 text-xs px-2 py-0.5 rounded-full font-semibold">
                {items.length}টি সংযুক্ত
              </span>
            ) : (
              <span className="text-xs text-gray-400">সংযুক্ত নেই</span>
            )}
            <span className="text-gray-400">{expanded ? '▲' : '▼'}</span>
          </span>
        </button>

        {expanded && (
          <div className="border-t border-gray-100 px-4 pb-4 pt-3 bg-gray-50 space-y-3">

            {err && (
              <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{err}</div>
            )}

            {/* Evidence list */}
            {items.length === 0 ? (
              <p className="text-xs text-gray-400">কোনো ডকুমেন্ট সংযুক্ত নেই।</p>
            ) : (
              <div className="space-y-2">
                {items.map((ev) => {
                  const fileId   = ev.drive_file_id ?? extractDriveFileId(ev.document_url)
                  const isImg    = ev.is_image || (!!fileId && isDriveFileUrl(ev.document_url))
                  // Route thumbnail through Worker proxy (/api/drive-thumb) to avoid
                  // Android triggering Google account selector on direct drive.google.com requests
                  const thumbUrl = fileId
                    ? `/api/drive-thumb?id=${fileId}&sz=w200`
                    : null
                  // find this item's index in the imageItems gallery
                  const galleryIdx = imageItems.findIndex(im => im.url === ev.document_url)

                  return (
                    <div key={ev.id} className="bg-white border border-gray-200 rounded-xl overflow-hidden">

                      {editing?.id === ev.id ? (
                        // ── Edit mode (super_admin only) ──
                        <div className="p-3 space-y-2">
                          <p className="text-xs font-semibold text-orange-700">লিংক সম্পাদনা (পূর্বের লিংক ইতিহাসে সংরক্ষিত হবে)</p>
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
                              className="flex-1 py-1.5 bg-orange-600 text-white text-xs rounded-lg disabled:opacity-50">
                              {busy ? 'সংরক্ষণ...' : 'নতুন লিংক সংরক্ষণ করুন'}
                            </button>
                            <button onClick={() => { setEditing(null); setErr(null) }}
                              className="flex-1 py-1.5 bg-gray-100 text-gray-700 text-xs rounded-lg">
                              বাতিল
                            </button>
                          </div>
                        </div>
                      ) : (
                        // ── View mode ──
                        <div className="flex gap-3 p-3">
                          {/* Thumbnail (images only) */}
                          {isImg && thumbUrl && (
                            <button
                              onClick={() => galleryIdx >= 0 && setViewerIdx(galleryIdx)}
                              className="flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border border-gray-200 bg-gray-100"
                              aria-label="ছবি দেখুন"
                            >
                              <img
                                src={thumbUrl}
                                alt={ev.document_title ?? ''}
                                className="w-full h-full object-cover"
                                onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                              />
                            </button>
                          )}

                          {/* Info + actions */}
                          <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
                            <div>
                              <p className="text-sm font-medium text-gray-800 truncate">
                                {ev.document_title ?? `${CATEGORY_LABELS[ev.document_category] ?? ev.document_category}`}
                              </p>
                              <p className="text-xs text-gray-500">
                                {CATEGORY_LABELS[ev.document_category] ?? ev.document_category}
                                {' · '}{new Date(ev.created_at).toLocaleDateString('bn-BD')}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isImg && galleryIdx >= 0 ? (
                                // In-app image viewer — never navigates externally
                                <button
                                  onClick={() => setViewerIdx(galleryIdx)}
                                  className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 px-2.5 py-1 rounded-lg"
                                >
                                  🖼️ ছবি দেখুন
                                </button>
                              ) : fileId ? (
                                // Drive file but not in gallery yet (e.g. is_image=false in DB) —
                                // still open in-app viewer; never open externally via <a> which
                                // triggers Google account selector on Android
                                <button
                                  onClick={() => {
                                    // Add this item to gallery on-the-fly and open it
                                    const idx = imageItems.length
                                    imageItems.push({
                                      fileId,
                                      url: ev.document_url,
                                      title: ev.document_title,
                                      category: ev.document_category,
                                      txnRef,
                                    })
                                    setViewerIdx(idx)
                                  }}
                                  className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 px-2.5 py-1 rounded-lg"
                                >
                                  🖼️ ছবি দেখুন
                                </button>
                              ) : (
                                // Non-file Drive URL (Docs, Sheets, folder) — external link only option
                                <a href={ev.document_url} target="_blank" rel="noopener noreferrer"
                                  className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 px-2.5 py-1 rounded-lg">
                                  ডকুমেন্ট দেখুন ↗
                                </a>
                              )}

                              {/* Super Admin only: edit + archive */}
                              {isSuperAdmin && (
                                <>
                                  <button
                                    onClick={() => setEditing({
                                      id: ev.id, url: ev.document_url,
                                      title: ev.document_title ?? '',
                                      category: ev.document_category,
                                    })}
                                    className="text-xs text-gray-500 hover:text-orange-600 px-1.5 py-1"
                                    title="লিংক সম্পাদনা করুন"
                                  >✏️</button>
                                  <button
                                    onClick={() => handleArchive(ev.id)}
                                    disabled={busy}
                                    className="text-xs text-red-400 hover:text-red-600 px-1.5 py-1 disabled:opacity-50"
                                    title="প্রমাণপত্র সরান"
                                  >🗄️</button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Add new evidence (admin or above) */}
            {isAdmin && !adding && (
              <button
                type="button"
                onClick={() => { setAdding(true); setErr(null) }}
                className="w-full border border-dashed border-blue-300 rounded-xl py-2 text-sm text-blue-600 hover:bg-blue-50 transition-colors"
              >
                + লিংক যুক্ত করুন
              </button>
            )}

            {adding && (
              <div className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
                <p className="text-xs font-medium text-gray-600">নতুন ডকুমেন্ট লিংক</p>
                <input type="url" value={addUrl} onChange={e => setAddUrl(e.target.value)}
                  placeholder="https://drive.google.com/file/d/..."
                  className={inputCls} />
                {addUrl && urlValidationError(addUrl) && (
                  <p className="text-xs text-red-500">{urlValidationError(addUrl)}</p>
                )}
                <input type="text" value={addTitle} onChange={e => setAddTitle(e.target.value)}
                  placeholder="ডকুমেন্টের নাম (ঐচ্ছিক)"
                  className={inputCls} />
                <select value={addCat} onChange={e => setAddCat(e.target.value as EvidenceCategory)}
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
              * ছবি দেখতে ফাইলটি "যে কেউ লিংক দিয়ে দেখতে পাবে" শেয়ার করুন।
              {!isSuperAdmin && ' লিংক পরিবর্তন করতে সুপার অ্যাডমিনের সঙ্গে যোগাযোগ করুন।'}
            </p>
          </div>
        )}
      </div>
    </>
  )
}
