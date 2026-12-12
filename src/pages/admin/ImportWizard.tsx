import { useState } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { supabase } from '../../supabase'

// Importable tables with their required / optional columns
interface ColDef {
  key: string
  label: string
  required: boolean
}

interface TableDef {
  key: string
  label: string
  columns: ColDef[]
}

const IMPORT_TABLES: TableDef[] = [
  {
    key: 'transactions',
    label: 'ক্যাশবুক (লেনদেন)',
    columns: [
      { key: 'entry_date', label: 'তারিখ', required: true },
      { key: 'entry_type', label: 'এন্ট্রি টাইপ', required: true },
      { key: 'amount_input', label: 'পরিমাণ', required: false },
      { key: 'qty_in_kg', label: 'পরিমাণ (KG in)', required: false },
      { key: 'qty_out_kg', label: 'পরিমাণ (KG out)', required: false },
      { key: 'rate', label: 'রেট', required: false },
      { key: 'description', label: 'বিবরণ', required: false },
      { key: 'reference', label: 'রেফারেন্স', required: false },
    ],
  },
  {
    key: 'parties',
    label: 'পক্ষসমূহ (পার্টি)',
    columns: [
      { key: 'name', label: 'নাম', required: true },
      { key: 'type', label: 'ধরন', required: true },
      { key: 'phone', label: 'ফোন', required: false },
      { key: 'address', label: 'ঠিকানা', required: false },
      { key: 'opening_due', label: 'প্রারম্ভিক দেনা', required: false },
    ],
  },
  {
    key: 'products',
    label: 'পণ্য',
    columns: [
      { key: 'code', label: 'কোড', required: true },
      { key: 'name', label: 'নাম', required: true },
      { key: 'type', label: 'ধরন', required: true },
      { key: 'size', label: 'সাইজ', required: false },
      { key: 'opening_qty', label: 'প্রারম্ভিক পরিমাণ', required: false },
      { key: 'opening_rate', label: 'প্রারম্ভিক রেট', required: false },
    ],
  },
  {
    key: 'materials',
    label: 'কাঁচামাল',
    columns: [
      { key: 'name', label: 'নাম', required: true },
      { key: 'unit', label: 'একক', required: false },
      { key: 'category', label: 'ক্যাটাগরি', required: false },
      { key: 'opening_qty', label: 'প্রারম্ভিক পরিমাণ', required: false },
      { key: 'opening_rate', label: 'প্রারম্ভিক রেট', required: false },
    ],
  },
]

type Step = 1 | 2 | 3

function parseCSV(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = text.trim().split(/\r?\n/)
  if (lines.length < 2) return { headers: [], rows: [] }

  const parseRow = (line: string): string[] => {
    const result: string[] = []
    let inQuote = false
    let current = ''
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') { current += '"'; i++ }
        else inQuote = !inQuote
      } else if (ch === ',' && !inQuote) {
        result.push(current); current = ''
      } else {
        current += ch
      }
    }
    result.push(current)
    return result
  }

  const headers = parseRow(lines[0])
  const rows = lines.slice(1).map(line => {
    const vals = parseRow(line)
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => { obj[h] = vals[i] ?? '' })
    return obj
  })
  return { headers, rows }
}

export default function ImportWizard() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>(1)
  const [selectedTableKey, setSelectedTableKey] = useState<string>('')
  const [csvText, setCsvText] = useState('')
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [mapping, setMapping] = useState<Record<string, string>>({}) // csvHeader → dbColumn
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<{ success: number; errors: string[] } | null>(null)

  const selectedTable = IMPORT_TABLES.find(t => t.key === selectedTableKey)

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => setCsvText((ev.target?.result as string) ?? '')
    reader.readAsText(file, 'UTF-8')
  }

  function handleParseCSV() {
    const parsed = parseCSV(csvText)
    setHeaders(parsed.headers)
    setRows(parsed.rows)
    // Auto-map exact matches
    const autoMap: Record<string, string> = {}
    if (selectedTable) {
      parsed.headers.forEach(h => {
        const col = selectedTable.columns.find(c =>
          c.key.toLowerCase() === h.toLowerCase() || c.label === h
        )
        if (col) autoMap[h] = col.key
      })
    }
    setMapping(autoMap)
    setStep(2)
  }

  function getValidationErrors(): string[] {
    if (!selectedTable) return []
    const errors: string[] = []
    const mappedDbCols = new Set(Object.values(mapping).filter(Boolean))
    selectedTable.columns
      .filter(c => c.required)
      .forEach(c => {
        if (!mappedDbCols.has(c.key)) {
          errors.push(`বাধ্যতামূলক ক্ষেত্র "${c.label}" ম্যাপ করা হয়নি`)
        }
      })
    return errors
  }

  async function handleImport() {
    if (!selectedTable) return
    const errors = getValidationErrors()
    if (errors.length) return

    setImporting(true)
    setResult(null)

    const records = rows.map(row => {
      const rec: Record<string, unknown> = {}
      headers.forEach(h => {
        const dbCol = mapping[h]
        if (dbCol) rec[dbCol] = row[h] || null
      })
      return rec
    })

    // Insert in chunks of 100
    let successCount = 0
    const insertErrors: string[] = []
    for (let i = 0; i < records.length; i += 100) {
      const chunk = records.slice(i, i + 100)
      const { error } = await supabase.from(selectedTable.key).insert(chunk)
      if (error) {
        insertErrors.push(`সারি ${i + 1}-${i + chunk.length}: ${error.message}`)
      } else {
        successCount += chunk.length
      }
    }

    setResult({ success: successCount, errors: insertErrors })
    setImporting(false)
    setStep(3)
  }

  function handleReset() {
    setStep(1)
    setSelectedTableKey('')
    setCsvText('')
    setHeaders([])
    setRows([])
    setMapping({})
    setResult(null)
  }

  const validationErrors = step >= 2 ? getValidationErrors() : []

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-1 active:opacity-70">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div>
          <h1 className="text-base font-bold">CSV আমদানি</h1>
          <p className="text-xs text-blue-200">ধাপ {step}/৩</p>
        </div>
      </div>

      {/* Step indicator */}
      <div className="flex px-4 pt-4 gap-2">
        {([1, 2, 3] as Step[]).map(s => (
          <div key={s} className={`flex-1 h-1.5 rounded-full ${step >= s ? 'bg-blue-600' : 'bg-gray-200'}`} />
        ))}
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* ── STEP 1 ── */}
        {step === 1 && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-gray-700">ধাপ ১: টেবিল নির্বাচন করুন</p>
            <div className="space-y-2">
              {IMPORT_TABLES.map(t => (
                <button
                  key={t.key}
                  onClick={() => setSelectedTableKey(t.key)}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition-colors ${
                    selectedTableKey === t.key
                      ? 'border-blue-600 bg-blue-50'
                      : 'border-gray-200 bg-white'
                  }`}
                >
                  <p className="text-sm font-semibold text-gray-800">{t.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    বাধ্যতামূলক: {t.columns.filter(c => c.required).map(c => c.label).join(', ')}
                  </p>
                </button>
              ))}
            </div>

            {selectedTable && (
              <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
                <p className="text-xs font-semibold text-gray-500 uppercase">CSV আপলোড বা পেস্ট করুন</p>
                <input
                  type="file"
                  accept=".csv"
                  onChange={handleFileUpload}
                  className="w-full text-sm text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:text-xs file:font-semibold"
                />
                <p className="text-xs text-gray-400 text-center">— অথবা —</p>
                <textarea
                  value={csvText}
                  onChange={e => setCsvText(e.target.value)}
                  placeholder="এখানে CSV টেক্সট পেস্ট করুন…"
                  rows={6}
                  className="w-full border border-gray-200 rounded-xl p-3 text-xs font-mono text-gray-700 resize-none focus:outline-none focus:border-blue-400"
                />
                <button
                  onClick={handleParseCSV}
                  disabled={!csvText.trim()}
                  className="w-full bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80 disabled:opacity-40"
                >
                  পরবর্তী →
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── STEP 2 ── */}
        {step === 2 && selectedTable && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-gray-700">ধাপ ২: কলাম ম্যাপিং</p>
            <div className="bg-blue-50 rounded-xl p-3">
              <p className="text-xs text-blue-700">
                মোট <strong>{rows.length}</strong> সারি পাওয়া গেছে। প্রথম ৫টি প্রিভিউ:
              </p>
            </div>

            {/* Preview table */}
            <div className="bg-white rounded-xl overflow-x-auto shadow-sm">
              <table className="text-xs w-full">
                <thead className="bg-gray-50">
                  <tr>
                    {headers.map(h => (
                      <th key={h} className="px-2 py-2 text-left font-semibold text-gray-600 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 5).map((row, i) => (
                    <tr key={i} className="border-t border-gray-100">
                      {headers.map(h => (
                        <td key={h} className="px-2 py-1.5 text-gray-700 whitespace-nowrap max-w-[120px] truncate">{row[h]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mapping */}
            <p className="text-xs font-semibold text-gray-500 uppercase">কলাম ম্যাপিং</p>
            {headers.map(h => (
              <div key={h} className="bg-white rounded-xl shadow-sm p-3 flex items-center gap-3">
                <p className="flex-1 text-sm font-medium text-gray-700 truncate">{h}</p>
                <span className="text-gray-400">→</span>
                <select
                  value={mapping[h] ?? ''}
                  onChange={e => setMapping(m => ({ ...m, [h]: e.target.value }))}
                  className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-700 bg-white focus:outline-none focus:border-blue-400"
                >
                  <option value="">— বাদ দিন —</option>
                  {selectedTable.columns.map(c => (
                    <option key={c.key} value={c.key}>
                      {c.label}{c.required ? ' *' : ''}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            {validationErrors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-1">
                {validationErrors.map((e, i) => (
                  <p key={i} className="text-xs text-red-600">⚠ {e}</p>
                ))}
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => setStep(1)}
                className="flex-1 border border-gray-300 text-gray-600 text-sm font-semibold py-2.5 rounded-xl active:bg-gray-50"
              >
                ← পূর্ববর্তী
              </button>
              <button
                onClick={() => setStep(3)}
                disabled={validationErrors.length > 0}
                className="flex-1 bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80 disabled:opacity-40"
              >
                পরবর্তী →
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 3 ── */}
        {step === 3 && selectedTable && !result && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-gray-700">ধাপ ৩: নিশ্চিত করুন</p>
            <div className="bg-white rounded-2xl shadow-sm p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">টেবিল</span>
                <span className="font-semibold text-gray-800">{selectedTable.label}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">মোট সারি</span>
                <span className="font-semibold text-gray-800">{rows.length}টি</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">ম্যাপড কলাম</span>
                <span className="font-semibold text-gray-800">
                  {Object.values(mapping).filter(Boolean).length}টি
                </span>
              </div>
            </div>

            {validationErrors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                {validationErrors.map((e, i) => (
                  <p key={i} className="text-xs text-red-600">⚠ {e}</p>
                ))}
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => setStep(2)}
                className="flex-1 border border-gray-300 text-gray-600 text-sm font-semibold py-2.5 rounded-xl active:bg-gray-50"
              >
                ← পূর্ববর্তী
              </button>
              <button
                onClick={handleImport}
                disabled={importing || validationErrors.length > 0}
                className="flex-1 bg-green-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80 disabled:opacity-40"
              >
                {importing ? '⏳ আমদানি হচ্ছে…' : '✓ আমদানি করুন'}
              </button>
            </div>
          </div>
        )}

        {/* ── RESULT ── */}
        {step === 3 && result && (
          <div className="space-y-4">
            <div className={`rounded-2xl p-5 text-center ${result.errors.length === 0 ? 'bg-green-50 border border-green-200' : 'bg-yellow-50 border border-yellow-200'}`}>
              <p className="text-3xl mb-2">{result.errors.length === 0 ? '✅' : '⚠️'}</p>
              <p className="text-sm font-bold text-gray-800">
                {result.success}টি সারি সফলভাবে আমদানি হয়েছে
              </p>
              {result.errors.length > 0 && (
                <p className="text-xs text-yellow-700 mt-1">
                  {result.errors.length}টি ব্যাচে ত্রুটি হয়েছে
                </p>
              )}
            </div>

            {result.errors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-1">
                {result.errors.map((e, i) => (
                  <p key={i} className="text-xs text-red-600">{e}</p>
                ))}
              </div>
            )}

            <button
              onClick={handleReset}
              className="w-full bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80"
            >
              নতুন আমদানি
            </button>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
