/**
 * PrintFilterModal — bottom sheet that appears before printing.
 * Lets the user pick a date range and select which entry types to include.
 * On confirm, calls onPrint(filteredRows) so the parent can update
 * PrintStatement before window.print() fires.
 */
import { useState, useEffect } from 'react'

export interface PrintFilterRow {
  id:         string
  entry_date: string
  entry_type: string
  [key: string]: unknown   // allow any extra fields
}

export interface EntryTypeOption {
  key:   string   // entry_type value
  label: string   // Bengali label
}

interface Props {
  open:       boolean
  onClose:    () => void
  onPrint:    (from: string, to: string, selectedTypes: string[]) => void
  allRows:    PrintFilterRow[]
  typeOptions: EntryTypeOption[]
  accentColor?: string  // Tailwind color name: 'blue','orange','indigo',…
  firstDate?: string | null
  lastDate?:  string | null
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

export default function PrintFilterModal({
  open, onClose, onPrint, allRows, typeOptions,
  accentColor = 'blue', firstDate, lastDate,
}: Props) {
  const today = todayDhaka()

  const [fromDate,   setFromDate]   = useState(firstDate ?? today)
  const [toDate,     setToDate]     = useState(lastDate  ?? today)
  const [selTypes,   setSelTypes]   = useState<Set<string>>(new Set(typeOptions.map(t => t.key)))

  // Reset when modal opens
  useEffect(() => {
    if (open) {
      setFromDate(firstDate ?? today)
      setToDate(lastDate   ?? today)
      setSelTypes(new Set(typeOptions.map(t => t.key)))
    }
  }, [open, firstDate, lastDate]) // eslint-disable-line

  if (!open) return null

  // Preview count
  const previewCount = allRows.filter(r =>
    r.entry_date >= fromDate &&
    r.entry_date <= toDate &&
    selTypes.has(r.entry_type)
  ).length

  function toggleType(key: string) {
    setSelTypes(prev => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }
  function selectAll()   { setSelTypes(new Set(typeOptions.map(t => t.key))) }
  function selectNone()  { setSelTypes(new Set()) }

  const ac = accentColor
  const confirmBtnCls = `bg-${ac}-700 text-white active:bg-${ac}-800`

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 z-40"
        onClick={onClose}
      />

      {/* Sheet */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-3xl shadow-2xl lg:left-[240px] xl:left-[260px]">
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 bg-gray-300 rounded-full" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-800">প্রিন্ট ফিল্টার</h2>
            <p className="text-xs text-gray-500 mt-0.5">কোন তথ্য প্রিন্ট হবে তা বেছে নিন</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center active:bg-gray-200">
            <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-5 py-4 space-y-5 max-h-[70vh] overflow-y-auto">

          {/* Date range */}
          <div>
            <p className="text-xs font-bold text-gray-600 mb-2 uppercase tracking-wide">তারিখের সীমা</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">শুরু তারিখ</label>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate}
                  onChange={e => setFromDate(e.target.value)}
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">শেষ তারিখ</label>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate}
                  max={today}
                  onChange={e => setToDate(e.target.value)}
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
                />
              </div>
            </div>

            {/* Quick date presets */}
            <div className="flex gap-2 mt-2 flex-wrap">
              {[
                { label: 'এই সপ্তাহ',  fn: () => {
                  const d = new Date(); const day = d.getDay(); const sat = new Date(d); sat.setDate(d.getDate() - ((day + 1) % 7))
                  const fri = new Date(sat); fri.setDate(sat.getDate() + 6)
                  setFromDate(sat.toLocaleDateString('en-CA')); setToDate(fri.toLocaleDateString('en-CA'))
                }},
                { label: 'এই মাস', fn: () => {
                  const d = new Date()
                  setFromDate(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`)
                  setToDate(today)
                }},
                { label: 'গত ৩০ দিন', fn: () => {
                  const d = new Date(); d.setDate(d.getDate() - 30)
                  setFromDate(d.toLocaleDateString('en-CA')); setToDate(today)
                }},
                { label: 'গত ৩ মাস', fn: () => {
                  const d = new Date(); d.setMonth(d.getMonth() - 3)
                  setFromDate(d.toLocaleDateString('en-CA')); setToDate(today)
                }},
                { label: 'সব', fn: () => {
                  setFromDate(firstDate ?? '2020-01-01'); setToDate(lastDate ?? today)
                }},
              ].map(p => (
                <button key={p.label} onClick={p.fn}
                  className="text-xs bg-gray-100 text-gray-600 px-3 py-1 rounded-full active:bg-gray-200 font-medium">
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Entry type selector */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-bold text-gray-600 uppercase tracking-wide">এন্ট্রি ধরন</p>
              <div className="flex gap-2">
                <button onClick={selectAll}  className="text-xs text-blue-600 font-semibold active:opacity-70">সব</button>
                <span className="text-gray-300">|</span>
                <button onClick={selectNone} className="text-xs text-red-500 font-semibold active:opacity-70">কোনোটি না</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {typeOptions.map(t => {
                const checked = selTypes.has(t.key)
                const count   = allRows.filter(r => r.entry_type === t.key && r.entry_date >= fromDate && r.entry_date <= toDate).length
                return (
                  <button
                    key={t.key}
                    onClick={() => toggleType(t.key)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm text-left transition-all ${
                      checked
                        ? `border-${ac}-300 bg-${ac}-50 text-${ac}-800`
                        : 'border-gray-200 bg-white text-gray-400'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded flex-shrink-0 flex items-center justify-center border-2 ${
                      checked ? `border-${ac}-600 bg-${ac}-600` : 'border-gray-300'
                    }`}>
                      {checked && (
                        <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-xs font-semibold truncate ${checked ? '' : 'text-gray-400'}`}>{t.label}</p>
                      <p className="text-[10px] text-gray-400">{count}টি</p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Preview count */}
          <div className={`rounded-2xl px-4 py-3 ${previewCount > 0 ? `bg-${ac}-50 border border-${ac}-200` : 'bg-gray-50 border border-gray-200'}`}>
            <div className="flex items-center justify-between">
              <div>
                <p className={`text-sm font-bold ${previewCount > 0 ? `text-${ac}-800` : 'text-gray-500'}`}>
                  {previewCount}টি এন্ট্রি প্রিন্ট হবে
                </p>
                <p className="text-xs text-gray-500 mt-0.5">{fromDate} থেকে {toDate} পর্যন্ত</p>
              </div>
              <span className={`text-2xl font-black ${previewCount > 0 ? `text-${ac}-600` : 'text-gray-300'}`}>
                {previewCount}
              </span>
            </div>
          </div>
        </div>

        {/* Action buttons */}
        <div className="px-5 py-4 border-t border-gray-100 flex gap-3">
          <button onClick={onClose}
            className="flex-1 h-12 rounded-xl border-2 border-gray-300 text-gray-700 font-semibold text-sm active:bg-gray-50">
            বাতিল
          </button>
          <button
            onClick={() => { onPrint(fromDate, toDate, [...selTypes]); onClose() }}
            disabled={previewCount === 0 || selTypes.size === 0}
            className={`flex-1 h-12 rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 ${confirmBtnCls}`}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z" />
            </svg>
            প্রিন্ট করুন ({previewCount})
          </button>
        </div>
      </div>
    </>
  )
}
