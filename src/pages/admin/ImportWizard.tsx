import { useState } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { supabase } from '../../supabase'
import { parseUploadedFile, type ParsedSheet } from '../../utils/exportUtils'

// ── Table definitions ─────────────────────────────────────────────────────────

interface ColDef { key: string; label: string; required: boolean; type?: 'date' | 'number' | 'text' | 'enum'; values?: string[] }
interface TableDef { key: string; label: string; columns: ColDef[]; uniqueKey?: string }

const IMPORT_TABLES: TableDef[] = [
  {
    key: 'transactions', label: 'ক্যাশবুক (লেনদেন)', uniqueKey: 'txn_no',
    columns: [
      { key: 'entry_date',         label: 'তারিখ',              required: true,  type: 'date' },
      { key: 'entry_type',         label: 'এন্ট্রি ধরন',         required: true,  type: 'enum', values: ['purchase','sale','customer_collection','purchase_payment','supplier_advance','customer_advance','expense','other_receipt','other_payment','material_issue','loan_received','loan_installment'] },
      { key: 'amount_input',       label: 'পরিমাণ (৳)',          required: false, type: 'number' },
      { key: 'qty_in_kg',          label: 'পরিমাণ ভেতরে (KG)',   required: false, type: 'number' },
      { key: 'qty_out_kg',         label: 'পরিমাণ বাইরে (KG)',   required: false, type: 'number' },
      { key: 'rate',               label: 'রেট',                 required: false, type: 'number' },
      { key: 'discount',           label: 'ছাড়',                 required: false, type: 'number' },
      { key: 'description',        label: 'বিবরণ',               required: false },
      { key: 'reference',          label: 'রেফারেন্স',            required: false },
      { key: 'rate_status',        label: 'রেট স্ট্যাটাস',        required: false, type: 'enum', values: ['confirmed', 'pending'] },
    ],
  },
  {
    key: 'parties', label: 'পক্ষসমূহ (পার্টি)', uniqueKey: 'name',
    columns: [
      { key: 'name',        label: 'নাম',              required: true },
      { key: 'type',        label: 'ধরন',              required: true, type: 'enum', values: ['supplier','customer','worker','outside_labour','bhatti_owner','driver','lender','investor','borrower','internal'] },
      { key: 'phone',       label: 'ফোন',              required: false },
      { key: 'address',     label: 'ঠিকানা',           required: false },
      { key: 'opening_due', label: 'প্রারম্ভিক দেনা (৳)', required: false, type: 'number' },
    ],
  },
  {
    key: 'production_log', label: 'উৎপাদন লগ',
    columns: [
      { key: 'entry_date',       label: 'তারিখ',          required: true, type: 'date' },
      { key: 'output_kg',        label: 'উৎপাদন (KG)',    required: true, type: 'number' },
      { key: 'lead_kg',          label: 'সীসা (KG)',       required: false, type: 'number' },
      { key: 'note',             label: 'নোট',             required: false },
    ],
  },
  {
    key: 'attendance_weekly', label: 'হাজিরা (সাপ্তাহিক)',
    columns: [
      { key: 'week_start',         label: 'সপ্তাহ শুরু',         required: true, type: 'date' },
      { key: 'week_end',           label: 'সপ্তাহ শেষ',          required: true, type: 'date' },
      { key: 'days_worked',        label: 'কাজের দিন',           required: true, type: 'number' },
      { key: 'friday_extra_days',  label: 'শুক্রবার অতিরিক্ত',  required: false, type: 'number' },
      { key: 'bonus',              label: 'বোনাস (৳)',            required: false, type: 'number' },
    ],
  },
]

// ── Validation helpers ────────────────────────────────────────────────────────

function isValidDate(val: string): boolean {
  if (!val) return false
  return /^\d{4}-\d{2}-\d{2}$/.test(val.trim()) && !isNaN(Date.parse(val.trim()))
}

function isValidNumber(val: string): boolean {
  return val === '' || (!isNaN(parseFloat(val)) && isFinite(Number(val)))
}

interface ValidationResult {
  rowErrors: { row: number; field: string; msg: string }[]
  missingRequired: string[]
  invalidDates: number
  invalidNumbers: number
  invalidEnums: number
}

function validateRows(
  rows: Record<string, string>[],
  mapping: Record<string, string>,
  tableDef: TableDef,
): ValidationResult {
  const result: ValidationResult = { rowErrors: [], missingRequired: [], invalidDates: 0, invalidNumbers: 0, invalidEnums: 0 }
  const mappedCols = new Set(Object.values(mapping).filter(Boolean))

  // Check required columns are mapped
  for (const col of tableDef.columns.filter(c => c.required)) {
    if (!mappedCols.has(col.key)) result.missingRequired.push(col.label)
  }

  // Per-row validation
  rows.forEach((row, i) => {
    for (const [csvHeader, dbCol] of Object.entries(mapping)) {
      if (!dbCol) continue
      const colDef = tableDef.columns.find(c => c.key === dbCol)
      if (!colDef) continue
      const val = row[csvHeader] ?? ''

      if (colDef.required && !val.trim()) {
        result.rowErrors.push({ row: i + 2, field: colDef.label, msg: 'বাধ্যতামূলক মান নেই' })
      }
      if (colDef.type === 'date' && val && !isValidDate(val)) {
        result.rowErrors.push({ row: i + 2, field: colDef.label, msg: `তারিখ ফরম্যাট ভুল: "${val}" (YYYY-MM-DD হওয়া উচিত)` })
        result.invalidDates++
      }
      if (colDef.type === 'number' && val && !isValidNumber(val)) {
        result.rowErrors.push({ row: i + 2, field: colDef.label, msg: `সংখ্যা নয়: "${val}"` })
        result.invalidNumbers++
      }
      if (colDef.type === 'enum' && val && colDef.values && !colDef.values.includes(val.trim())) {
        result.rowErrors.push({ row: i + 2, field: colDef.label, msg: `অবৈধ মান: "${val}"` })
        result.invalidEnums++
      }
    }
  })

  return result
}

// ── Component ─────────────────────────────────────────────────────────────────

type Step = 1 | 2 | 3 | 4

export default function ImportWizard() {
  const navigate = useNavigate()

  const [step,              setStep]              = useState<Step>(1)
  const [tableKey,          setTableKey]          = useState('')
  const [parsedSheets,      setParsedSheets]      = useState<ParsedSheet[]>([])
  const [selectedSheet,     setSelectedSheet]     = useState(0)
  const [mapping,           setMapping]           = useState<Record<string, string>>({})
  const [importMode,        setImportMode]        = useState<'skip' | 'fail'>('skip')
  const [validation,        setValidation]        = useState<ValidationResult | null>(null)
  const [dryRunDupes,       setDryRunDupes]       = useState<number>(0)
  const [importing,         setImporting]         = useState(false)
  const [result,            setResult]            = useState<{ success: number; skipped: number; errors: string[] } | null>(null)
  const [fileError,         setFileError]         = useState<string | null>(null)

  const tableDef = IMPORT_TABLES.find(t => t.key === tableKey)
  const sheet    = parsedSheets[selectedSheet]
  const headers  = sheet?.headers ?? []
  const rows     = sheet?.rows    ?? []

  // ── File upload ────────────────────────────────────────────────────────

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setFileError(null)
    try {
      const sheets = await parseUploadedFile(file)
      setParsedSheets(sheets)
      setSelectedSheet(0)
      // Auto-map headers if column names match
      if (sheets[0] && tableDef) {
        const autoMap: Record<string, string> = {}
        sheets[0].headers.forEach(h => {
          const col = tableDef.columns.find(c =>
            c.key.toLowerCase() === h.toLowerCase() ||
            c.label === h ||
            h.toLowerCase().includes(c.key.replace(/_/g, ''))
          )
          if (col) autoMap[h] = col.key
        })
        setMapping(autoMap)
      }
    } catch (e) {
      setFileError(`ফাইল পড়তে ব্যর্থ: ${(e as Error).message}`)
    }
  }

  // ── Dry run ───────────────────────────────────────────────────────────

  async function handleDryRun() {
    if (!tableDef) return
    const v = validateRows(rows, mapping, tableDef)
    setValidation(v)

    // Check duplicates using uniqueKey
    if (tableDef.uniqueKey && rows.length > 0) {
      const uniqueHeader = Object.entries(mapping).find(([, db]) => db === tableDef.uniqueKey)?.[0]
      if (uniqueHeader) {
        const values = rows.map(r => r[uniqueHeader]).filter(Boolean)
        if (values.length > 0) {
          const { data } = await supabase.from(tableDef.key).select(tableDef.uniqueKey).in(tableDef.uniqueKey, values)
          setDryRunDupes((data ?? []).length)
        }
      }
    }
    setStep(3)
  }

  // ── Import ─────────────────────────────────────────────────────────────

  async function handleImport() {
    if (!tableDef) return
    setImporting(true)
    setResult(null)

    let successCount = 0, skippedCount = 0
    const insertErrors: string[] = []

    // Build records
    const records = rows.map(row => {
      const rec: Record<string, unknown> = {}
      for (const [h, dbCol] of Object.entries(mapping)) {
        if (!dbCol) continue
        const val = row[h]
        const colDef = tableDef.columns.find(c => c.key === dbCol)
        if (colDef?.type === 'number') rec[dbCol] = val === '' ? null : Number(val)
        else rec[dbCol] = val || null
      }
      return rec
    })

    // Insert in chunks of 50, skipping or failing on duplicate
    const uniqueHeader = Object.entries(mapping).find(([, db]) => db === tableDef.uniqueKey)?.[0]

    for (let i = 0; i < records.length; i += 50) {
      const chunk = records.slice(i, i + 50)

      if (importMode === 'skip' && tableDef.uniqueKey && uniqueHeader) {
        // Check which exist
        const vals = rows.slice(i, i + 50).map(r => r[uniqueHeader]).filter(Boolean)
        const { data: existing } = await supabase.from(tableDef.key).select(tableDef.uniqueKey).in(tableDef.uniqueKey, vals)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const existSet = new Set((existing ?? []).map((r: any) => r[tableDef.uniqueKey!] as string))
        const newChunk = chunk.filter((_, j) => {
          const val = rows[i + j][uniqueHeader ?? '']
          return !existSet.has(val)
        })
        skippedCount += chunk.length - newChunk.length
        if (newChunk.length === 0) continue
        const { error } = await supabase.from(tableDef.key).insert(newChunk)
        if (error) insertErrors.push(`সারি ${i + 1}–${i + 50}: ${error.message}`)
        else successCount += newChunk.length
      } else {
        const { error } = await supabase.from(tableDef.key).insert(chunk)
        if (error) insertErrors.push(`সারি ${i + 1}–${i + chunk.length}: ${error.message}`)
        else successCount += chunk.length
      }
    }

    setResult({ success: successCount, skipped: skippedCount, errors: insertErrors })
    setImporting(false)
    setStep(4)
  }

  function handleReset() {
    setStep(1); setTableKey(''); setParsedSheets([]); setSelectedSheet(0)
    setMapping({}); setValidation(null); setDryRunDupes(0); setResult(null); setFileError(null)
  }

  const hasBlockingErrors = validation && (
    validation.missingRequired.length > 0 ||
    validation.invalidDates > 0 ||
    validation.invalidNumbers > 0 ||
    validation.invalidEnums > 0
  )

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
          <h1 className="text-base font-bold">ডেটা আমদানি</h1>
          <p className="text-xs text-blue-200">ধাপ {step}/৪</p>
        </div>
      </div>

      {/* Step bar */}
      <div className="flex px-4 pt-4 gap-1.5">
        {([1, 2, 3, 4] as Step[]).map(s => (
          <div key={s} className={`flex-1 h-1.5 rounded-full transition-colors ${step >= s ? 'bg-blue-600' : 'bg-gray-200'}`} />
        ))}
      </div>

      <div className="px-4 py-4 space-y-4">

        {/* ── STEP 1: Table + File ── */}
        {step === 1 && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-gray-700">ধাপ ১: টেবিল ও ফাইল নির্বাচন</p>

            <div className="space-y-2">
              {IMPORT_TABLES.map(t => (
                <button key={t.key} onClick={() => setTableKey(t.key)}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition-colors ${tableKey === t.key ? 'border-blue-600 bg-blue-50' : 'border-gray-200 bg-white'}`}>
                  <p className="text-sm font-semibold text-gray-800">{t.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    বাধ্যতামূলক: {t.columns.filter(c => c.required).map(c => c.label).join(', ')}
                  </p>
                </button>
              ))}
            </div>

            {tableKey && (
              <div className="bg-white rounded-2xl shadow-sm p-4 space-y-4">
                <p className="text-xs font-semibold text-gray-500 uppercase">Excel / CSV আপলোড করুন</p>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={handleFileUpload}
                  className="w-full text-sm text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 file:text-xs file:font-semibold"
                />
                {fileError && <p className="text-xs text-red-600">{fileError}</p>}

                {parsedSheets.length > 1 && (
                  <div>
                    <p className="text-xs text-gray-500 mb-1">শিট নির্বাচন করুন:</p>
                    <div className="flex flex-wrap gap-2">
                      {parsedSheets.map((s, i) => (
                        <button key={i} onClick={() => setSelectedSheet(i)}
                          className={`text-xs px-3 py-1 rounded-lg border ${selectedSheet === i ? 'border-blue-600 bg-blue-50 text-blue-700 font-semibold' : 'border-gray-200 text-gray-600'}`}>
                          {s.sheetName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {rows.length > 0 && (
                  <div className="bg-green-50 rounded-xl px-3 py-2">
                    <p className="text-xs text-green-700 font-semibold">✓ {rows.length} সারি পাওয়া গেছে</p>
                  </div>
                )}

                {/* Import mode */}
                <div>
                  <p className="text-xs font-semibold text-gray-500 mb-2">ডুপ্লিকেট হ্যান্ডলিং</p>
                  <div className="flex gap-2">
                    {[{ v: 'skip', l: 'বিদ্যমান রেকর্ড বাদ দিন' }, { v: 'fail', l: 'ব্যর্থ হলে থামুন' }].map(o => (
                      <label key={o.v} className={`flex-1 flex items-center gap-2 border-2 rounded-xl px-3 py-2 cursor-pointer ${importMode === o.v ? 'border-blue-600 bg-blue-50' : 'border-gray-200'}`}>
                        <input type="radio" name="mode" value={o.v} checked={importMode === o.v} onChange={() => setImportMode(o.v as 'skip' | 'fail')} className="accent-blue-700" />
                        <span className="text-xs font-medium text-gray-700">{o.l}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => setStep(2)}
                  disabled={!rows.length}
                  className="w-full bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80 disabled:opacity-40"
                >
                  পরবর্তী → কলাম ম্যাপিং
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── STEP 2: Column mapping ── */}
        {step === 2 && tableDef && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-gray-700">ধাপ ২: কলাম ম্যাপিং</p>

            <div className="bg-blue-50 rounded-xl px-3 py-2">
              <p className="text-xs text-blue-700">মোট <strong>{rows.length}</strong> সারি · প্রথম ৩টি প্রিভিউ:</p>
            </div>

            {/* Preview */}
            <div className="bg-white rounded-xl overflow-x-auto shadow-sm border border-gray-100">
              <table className="text-xs w-full">
                <thead className="bg-gray-50">
                  <tr>{headers.map(h => <th key={h} className="px-2 py-2 text-left font-semibold text-gray-600 whitespace-nowrap">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.slice(0, 3).map((row, i) => (
                    <tr key={i} className="border-t border-gray-100">
                      {headers.map(h => <td key={h} className="px-2 py-1.5 text-gray-700 whitespace-nowrap max-w-[100px] truncate">{row[h]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mapping selects */}
            <div className="space-y-2">
              {headers.map(h => (
                <div key={h} className="bg-white rounded-xl shadow-sm border border-gray-100 p-3 flex items-center gap-3">
                  <p className="flex-1 text-sm font-medium text-gray-700 truncate">{h}</p>
                  <span className="text-gray-400 text-xs">→</span>
                  <select
                    value={mapping[h] ?? ''}
                    onChange={e => setMapping(m => ({ ...m, [h]: e.target.value }))}
                    className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-700 bg-white focus:outline-none focus:border-blue-400"
                  >
                    <option value="">— বাদ দিন —</option>
                    {tableDef.columns.map(c => (
                      <option key={c.key} value={c.key}>{c.label}{c.required ? ' *' : ''}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="flex gap-3">
              <button onClick={() => setStep(1)} className="flex-1 border border-gray-300 text-gray-600 text-sm font-semibold py-2.5 rounded-xl active:bg-gray-50">← পূর্ববর্তী</button>
              <button onClick={handleDryRun} className="flex-1 bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80">যাচাই করুন →</button>
            </div>
          </div>
        )}

        {/* ── STEP 3: Dry run preview ── */}
        {step === 3 && validation && tableDef && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-gray-700">ধাপ ৩: যাচাই ফলাফল</p>

            {/* Summary cards */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-blue-50 rounded-2xl p-3 text-center">
                <p className="text-2xl font-bold text-blue-700">{rows.length}</p>
                <p className="text-xs text-blue-500">মোট সারি</p>
              </div>
              <div className={`rounded-2xl p-3 text-center ${dryRunDupes > 0 ? 'bg-yellow-50' : 'bg-green-50'}`}>
                <p className={`text-2xl font-bold ${dryRunDupes > 0 ? 'text-yellow-700' : 'text-green-700'}`}>{dryRunDupes}</p>
                <p className={`text-xs ${dryRunDupes > 0 ? 'text-yellow-500' : 'text-green-500'}`}>বিদ্যমান রেকর্ড</p>
              </div>
              <div className={`rounded-2xl p-3 text-center ${validation.rowErrors.length > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
                <p className={`text-2xl font-bold ${validation.rowErrors.length > 0 ? 'text-red-700' : 'text-green-700'}`}>{validation.rowErrors.length}</p>
                <p className={`text-xs ${validation.rowErrors.length > 0 ? 'text-red-500' : 'text-green-500'}`}>যাচাই ত্রুটি</p>
              </div>
              <div className="bg-indigo-50 rounded-2xl p-3 text-center">
                <p className="text-2xl font-bold text-indigo-700">{rows.length - dryRunDupes}</p>
                <p className="text-xs text-indigo-500">নতুন রেকর্ড</p>
              </div>
            </div>

            {/* Missing required */}
            {validation.missingRequired.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                <p className="text-xs font-bold text-red-700 mb-1">❌ বাধ্যতামূলক ক্ষেত্র ম্যাপ করা হয়নি:</p>
                {validation.missingRequired.map((e, i) => <p key={i} className="text-xs text-red-600">• {e}</p>)}
              </div>
            )}

            {/* Row errors (first 10) */}
            {validation.rowErrors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                <p className="text-xs font-bold text-red-700 mb-1">⚠ ডেটা ত্রুটি (প্রথম ১০টি):</p>
                {validation.rowErrors.slice(0, 10).map((e, i) => (
                  <p key={i} className="text-xs text-red-600">• সারি {e.row}, {e.field}: {e.msg}</p>
                ))}
                {validation.rowErrors.length > 10 && (
                  <p className="text-xs text-red-500 mt-1">… আরও {validation.rowErrors.length - 10}টি ত্রুটি</p>
                )}
              </div>
            )}

            {/* Success preview */}
            {!hasBlockingErrors && (
              <div className="bg-green-50 border border-green-200 rounded-xl p-3">
                <p className="text-xs text-green-700 font-semibold">
                  ✓ আমদানির জন্য প্রস্তুত: {rows.length - dryRunDupes} নতুন রেকর্ড
                  {dryRunDupes > 0 && `, ${dryRunDupes}টি বাদ দেওয়া হবে`}
                </p>
              </div>
            )}

            <div className="flex gap-3">
              <button onClick={() => setStep(2)} className="flex-1 border border-gray-300 text-gray-600 text-sm font-semibold py-2.5 rounded-xl active:bg-gray-50">← পূর্ববর্তী</button>
              <button
                onClick={handleImport}
                disabled={!!hasBlockingErrors || importing}
                className="flex-1 bg-green-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80 disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {importing
                  ? <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />আমদানি হচ্ছে…</>
                  : '✓ আমদানি করুন'}
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 4: Result ── */}
        {step === 4 && result && (
          <div className="space-y-4">
            <div className={`rounded-2xl p-5 text-center ${result.errors.length === 0 ? 'bg-green-50 border border-green-200' : 'bg-yellow-50 border border-yellow-200'}`}>
              <p className="text-4xl mb-2">{result.errors.length === 0 ? '✅' : '⚠️'}</p>
              <p className="text-sm font-bold text-gray-800">{result.success}টি রেকর্ড সফলভাবে আমদানি হয়েছে</p>
              {result.skipped > 0 && <p className="text-xs text-gray-500 mt-1">{result.skipped}টি বিদ্যমান রেকর্ড বাদ দেওয়া হয়েছে</p>}
              {result.errors.length > 0 && <p className="text-xs text-yellow-700 mt-1">{result.errors.length}টি ব্যাচে ত্রুটি হয়েছে</p>}
            </div>

            {result.errors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 space-y-1">
                {result.errors.map((e, i) => <p key={i} className="text-xs text-red-600">{e}</p>)}
              </div>
            )}

            <button onClick={handleReset} className="w-full bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80">
              নতুন আমদানি
            </button>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
