import { supabase } from '../supabase'

// ── Types ────────────────────────────────────────────────────────────────────

export type EvidenceModule =
  | 'cashbook' | 'production' | 'attendance'
  | 'outside_labour' | 'trip' | 'bhatti' | 'payroll' | 'loan' | 'asset'

export type EvidenceCategory =
  | 'document' | 'invoice' | 'receipt' | 'photo' | 'weighing_slip'
  | 'bank_slip' | 'cheque' | 'contract' | 'delivery_challan'
  | 'maintenance' | 'folder' | 'other'
  // v2 categories
  | 'scale_copy' | 'sales_bill' | 'goods_photo' | 'transport_receipt' | 'payment_receipt'

export type EvidenceStatus =
  | 'active' | 'pending_review' | 'reviewed' | 'requires_correction' | 'archived'

export interface EvidenceRecord {
  id: string
  parent_module: EvidenceModule
  parent_record_id: string
  document_title: string | null
  document_category: EvidenceCategory
  document_url: string
  normalized_url: string
  status: EvidenceStatus
  archive_reason: string | null
  archived_by: string | null
  archived_at: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
  // v2
  drive_file_id: string | null
  is_image: boolean
}

// ── URL validation & normalization ────────────────────────────────────────────

const ALLOWED_HOSTS = [
  'drive.google.com',
  'docs.google.com',
  'sheets.google.com',
  'slides.google.com',
  'forms.google.com',
  'photos.google.com',
  'mail.google.com',
]

// ── Drive file ID extraction & image helpers ──────────────────────────────────

/**
 * Extract Google Drive file ID from a sharing URL.
 * Supports:
 *   drive.google.com/file/d/{ID}/view
 *   drive.google.com/open?id={ID}
 *   drive.google.com/thumbnail?id={ID}
 *   docs.google.com/document/d/{ID}/...
 */
export function extractDriveFileId(url: string): string | null {
  if (!url) return null
  try {
    const u = new URL(url.trim())
    // /file/d/{ID} or /document/d/{ID} etc.
    const pathMatch = u.pathname.match(/\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{15,})/)
    if (pathMatch) return pathMatch[1]
    // ?id={ID}
    const idParam = u.searchParams.get('id')
    if (idParam && /^[a-zA-Z0-9_-]{15,}$/.test(idParam)) return idParam
    return null
  } catch {
    return null
  }
}

/**
 * Returns true if the Drive URL points to a raw file (not a Doc/Sheet/Slide).
 * Raw Drive files can be images. Docs/Sheets/Slides cannot.
 */
export function isDriveFileUrl(url: string): boolean {
  try {
    const u = new URL(url.trim())
    return u.hostname === 'drive.google.com' && (
      /\/file\/d\//.test(u.pathname) ||
      u.pathname === '/open' ||
      u.pathname.startsWith('/thumbnail')
    )
  } catch { return false }
}

/**
 * Thumbnail URL through the Worker proxy (requires auth header from caller).
 * Falls back to direct Drive thumbnail for simple <img> usage.
 */
export function getDriveThumbnailUrl(fileId: string, mode: 'proxy' | 'direct' = 'direct'): string {
  if (mode === 'proxy') return `/api/drive-image?id=${fileId}&size=thumb`
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w400`
}

/** Full-size URL through the Worker proxy. */
export function getDriveFullUrl(fileId: string): string {
  return `/api/drive-image?id=${fileId}&size=full`
}

/** Returns true for valid HTTPS Google Drive/Docs/Sheets/etc. links */
export function validateDriveUrl(url: string): boolean {
  if (!url || !url.trim()) return false
  try {
    const u = new URL(url.trim())
    if (u.protocol !== 'https:') return false
    return ALLOWED_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h))
  } catch {
    return false
  }
}

/** Remove sharing noise params for duplicate detection */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url.trim())
    // Strip common noise params
    for (const p of ['usp', 'authuser', 'pli', 'resourcekey']) u.searchParams.delete(p)
    u.hash = ''
    return u.toString().replace(/\/+$/, '')
  } catch {
    return url.trim()
  }
}

export function urlValidationError(url: string): string | null {
  if (!url.trim()) return null // empty is OK (optional)
  if (!url.startsWith('https://')) return 'শুধুমাত্র https:// লিংক গ্রহণযোগ্য'
  if (!validateDriveUrl(url)) return 'শুধুমাত্র Google Drive / Docs / Sheets / Slides লিংক গ্রহণযোগ্য'
  return null
}

// ── CRUD ──────────────────────────────────────────────────────────────────────

export interface SaveEvidenceItem {
  url: string
  title?: string
  category?: EvidenceCategory
}

/** Bulk-save evidence for a newly created record. Fire-and-forget friendly. */
export async function saveEvidence(
  module: EvidenceModule,
  recordId: string,
  items: SaveEvidenceItem[],
  createdBy: string,
): Promise<void> {
  const valid = items.filter(e => validateDriveUrl(e.url))
  if (valid.length === 0) return

  const rows = valid.map(e => {
    const fileId = extractDriveFileId(e.url)
    return {
      parent_module:    module,
      parent_record_id: recordId,
      document_title:   e.title?.trim() || null,
      document_category: e.category ?? 'document',
      document_url:     e.url.trim(),
      normalized_url:   normalizeUrl(e.url),
      drive_file_id:    fileId,
      is_image:         !!fileId && isDriveFileUrl(e.url),
      created_by:       createdBy,
      status:           'active' as EvidenceStatus,
    }
  })

  const { error } = await supabase.from('transaction_evidence').insert(rows)
  if (error) console.error('[evidence] save failed', error)
}

/** Load all active evidence for a record */
export async function loadEvidence(
  module: EvidenceModule,
  recordId: string,
): Promise<EvidenceRecord[]> {
  const { data, error } = await supabase
    .from('transaction_evidence')
    .select('*')
    .eq('parent_module', module)
    .eq('parent_record_id', recordId)
    .neq('status', 'archived')
    .order('created_at', { ascending: true })
  if (error) { console.error('[evidence] load failed', error); return [] }
  return (data ?? []) as EvidenceRecord[]
}

/** Update a single evidence record (title / url / category) */
export async function updateEvidenceItem(
  id: string,
  patch: Partial<Pick<EvidenceRecord, 'document_title' | 'document_url' | 'document_category'>>,
  updatedBy: string,
): Promise<string | null> {
  const update: Record<string, unknown> = { ...patch, updated_by: updatedBy }
  if (patch.document_url) {
    if (!validateDriveUrl(patch.document_url)) return 'অবৈধ Google Drive লিংক'
    update.normalized_url = normalizeUrl(patch.document_url)
  }
  const { error } = await supabase.from('transaction_evidence').update(update).eq('id', id)
  return error ? error.message : null
}

/** Archive (soft-delete) an evidence record */
export async function archiveEvidence(
  id: string,
  archivedBy: string,
  reason?: string,
): Promise<string | null> {
  const { error } = await supabase.from('transaction_evidence').update({
    status:       'archived',
    archive_reason: reason ?? null,
    archived_by:  archivedBy,
    archived_at:  new Date().toISOString(),
    updated_by:   archivedBy,
  }).eq('id', id)
  return error ? error.message : null
}

/** Add a single evidence record to an already-saved transaction */
export async function addEvidenceItem(
  module: EvidenceModule,
  recordId: string,
  item: SaveEvidenceItem,
  createdBy: string,
): Promise<string | null> {
  if (!validateDriveUrl(item.url)) return 'অবৈধ Google Drive লিংক'
  const fileId = extractDriveFileId(item.url)
  const { error } = await supabase.from('transaction_evidence').insert({
    parent_module:    module,
    parent_record_id: recordId,
    document_title:   item.title?.trim() || null,
    document_category: item.category ?? 'document',
    document_url:     item.url.trim(),
    normalized_url:   normalizeUrl(item.url),
    drive_file_id:    fileId,
    is_image:         !!fileId && isDriveFileUrl(item.url),
    created_by:       createdBy,
    status:           'active',
  })
  return error ? error.message : null
}
