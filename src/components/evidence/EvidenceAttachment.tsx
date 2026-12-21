/**
 * EvidenceAttachment — reusable checkbox-based Google Drive link section
 *
 * Usage: add to any entry form before the submit footer.
 * - Hidden behind an optional checkbox (default unchecked, form stays compact)
 * - Supports multiple links with optional titles and categories
 * - Validates only Google Drive / Docs / Sheets / Slides HTTPS links
 * - Parent form manages state via items/onChange props
 */
import { type EvidenceCategory, urlValidationError } from '../../hooks/useEvidence'

export interface EvidenceItem {
  _key: string
  url: string
  title: string
  category: EvidenceCategory
}

function newItem(): EvidenceItem {
  return { _key: crypto.randomUUID(), url: '', title: '', category: 'document' }
}

interface Props {
  items: EvidenceItem[]
  onChange: (items: EvidenceItem[]) => void
}

const CATEGORIES: { value: EvidenceCategory; label: string }[] = [
  { value: 'document',         label: 'ডকুমেন্ট' },
  { value: 'invoice',          label: 'ইনভয়েস' },
  { value: 'receipt',          label: 'রসিদ' },
  { value: 'photo',            label: 'ছবি' },
  { value: 'weighing_slip',    label: 'ওজন স্লিপ' },
  { value: 'bank_slip',        label: 'ব্যাংক স্লিপ' },
  { value: 'cheque',           label: 'চেক' },
  { value: 'contract',         label: 'চুক্তি' },
  { value: 'delivery_challan', label: 'ডেলিভারি চালান' },
  { value: 'maintenance',      label: 'রক্ষণাবেক্ষণ' },
  { value: 'folder',           label: 'ফোল্ডার' },
  { value: 'other',            label: 'অন্যান্য' },
]

export default function EvidenceAttachment({ items, onChange }: Props) {
  const isOpen = items.length > 0

  function open() {
    if (items.length === 0) onChange([newItem()])
  }

  function close() {
    onChange([])
  }

  function add() {
    onChange([...items, newItem()])
  }

  function remove(key: string) {
    const next = items.filter(e => e._key !== key)
    onChange(next.length === 0 ? [] : next)
  }

  function update(key: string, field: keyof Omit<EvidenceItem, '_key'>, value: string) {
    onChange(items.map(e => e._key === key ? { ...e, [field]: value } : e))
  }

  const inputCls = 'w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500'

  return (
    <div className="border border-dashed border-gray-300 rounded-xl overflow-hidden">
      {/* ── Checkbox toggle ── */}
      <label className="flex items-center gap-2.5 px-4 py-3 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={isOpen}
          onChange={e => e.target.checked ? open() : close()}
          className="w-4 h-4 rounded accent-blue-600"
        />
        <span className="text-sm text-gray-600 flex items-center gap-1.5">
          <span>📎</span>
          <span>ড্রাইভ লিংক সংযুক্ত করুন</span>
        </span>
        {isOpen && (
          <span className="ml-auto text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
            {items.length}টি লিংক
          </span>
        )}
      </label>

      {/* ── Expanded link section ── */}
      {isOpen && (
        <div className="border-t border-dashed border-gray-200 px-4 pb-4 pt-3 space-y-3 bg-gray-50">
          <p className="text-xs text-gray-500">
            শুধুমাত্র Google Drive, Docs, Sheets, Slides লিংক গ্রহণযোগ্য।
            লিংক খুলতে আলাদা Google Drive অ্যাক্সেস প্রয়োজন।
          </p>

          {items.map((item, idx) => {
            const urlErr = item.url ? urlValidationError(item.url) : null
            const defaultTitle = `ডকুমেন্ট ${idx + 1}`

            return (
              <div key={item._key} className="bg-white border border-gray-200 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-gray-500">{defaultTitle}</span>
                  <button
                    type="button"
                    onClick={() => remove(item._key)}
                    className="text-xs text-red-500 hover:text-red-700"
                  >
                    লিংক সরান ✕
                  </button>
                </div>

                {/* URL */}
                <div>
                  <input
                    type="url"
                    inputMode="url"
                    placeholder="https://drive.google.com/..."
                    value={item.url}
                    onChange={e => update(item._key, 'url', e.target.value)}
                    className={`${inputCls} ${urlErr ? 'border-red-400' : ''}`}
                  />
                  {urlErr && (
                    <p className="text-xs text-red-500 mt-0.5">{urlErr}</p>
                  )}
                </div>

                {/* Title */}
                <input
                  type="text"
                  placeholder="ডকুমেন্টের নাম (ঐচ্ছিক)"
                  value={item.title}
                  onChange={e => update(item._key, 'title', e.target.value)}
                  className={inputCls}
                />

                {/* Category */}
                <select
                  value={item.category}
                  onChange={e => update(item._key, 'category', e.target.value as EvidenceCategory)}
                  className={inputCls}
                >
                  {CATEGORIES.map(c => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>
            )
          })}

          <button
            type="button"
            onClick={add}
            className="w-full border border-dashed border-blue-300 rounded-xl py-2 text-sm text-blue-600 hover:bg-blue-50 transition-colors"
          >
            + আরও লিংক যোগ করুন
          </button>
        </div>
      )}
    </div>
  )
}
