import { useState } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { supabase } from '../../supabase'
import { exportToExcel, exportToCSV, exportToExcelMultiSheet } from '../../utils/exportUtils'

interface TableConfig {
  key: string
  label: string        // Bengali label
  table: string        // Supabase table/view name
  filter?: { column: string; value: unknown }
  sheetName: string   // short Excel sheet name
}

const TABLES: TableConfig[] = [
  { key: 'transactions',          label: 'ক্যাশবুক (লেনদেন)',  table: 'transactions',          filter: { column: 'is_deleted', value: false }, sheetName: 'Cashbook' },
  { key: 'production_log',        label: 'উৎপাদন লগ',          table: 'production_log',        sheetName: 'Production' },
  { key: 'parties',               label: 'পক্ষসমূহ (পার্টি)',   table: 'parties',               sheetName: 'Parties' },
  { key: 'products',              label: 'পণ্য',               table: 'products',              sheetName: 'Products' },
  { key: 'materials',             label: 'কাঁচামাল',           table: 'materials',             sheetName: 'Materials' },
  { key: 'workers',               label: 'শ্রমিক',             table: 'workers',               sheetName: 'Workers' },
  { key: 'salary_history',        label: 'বেতন ইতিহাস',        table: 'salary_history',        sheetName: 'Salary' },
  { key: 'bhatti_log',            label: 'ভাট্টি লগ',          table: 'bhatti_log',            sheetName: 'Bhatti' },
  { key: 'outside_labour_bills',  label: 'বাইরের শ্রম বিল',    table: 'outside_labour_bills',  sheetName: 'LabourBills' },
  { key: 'trips',                 label: 'ট্রিপ',              table: 'trips',                 sheetName: 'Trips' },
  { key: 'loans',                 label: 'ঋণ',                 table: 'loans',                 sheetName: 'Loans' },
  { key: 'assets',                label: 'সম্পদ',              table: 'assets',                sheetName: 'Assets' },
]

type ExportStatus = 'idle' | 'loading' | 'done' | 'error'

export default function BackupExport() {
  const navigate = useNavigate()
  const [counts, setCounts] = useState<Record<string, number | null>>({})
  const [status, setStatus] = useState<Record<string, ExportStatus>>({})
  const [fullBackupStatus, setFullBackupStatus] = useState<ExportStatus>('idle')

  async function fetchData(cfg: TableConfig): Promise<Record<string, unknown>[]> {
    let query = supabase.from(cfg.table).select('*')
    if (cfg.filter) {
      query = query.eq(cfg.filter.column, cfg.filter.value)
    }
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return (data ?? []) as Record<string, unknown>[]
  }

  async function getCount(cfg: TableConfig): Promise<number> {
    let query = supabase.from(cfg.table).select('*', { count: 'exact', head: true })
    if (cfg.filter) query = query.eq(cfg.filter.column, cfg.filter.value)
    const { count } = await query
    return count ?? 0
  }

  async function handleExport(cfg: TableConfig, format: 'excel' | 'csv') {
    setStatus(s => ({ ...s, [cfg.key + format]: 'loading' }))
    try {
      const data = await fetchData(cfg)
      const dateStr = new Date().toISOString().slice(0, 10)
      const filename = `ama_${cfg.key}_${dateStr}`
      if (format === 'excel') {
        exportToExcel(data, filename, cfg.sheetName)
      } else {
        exportToCSV(data, filename)
      }
      // update count badge
      setCounts(c => ({ ...c, [cfg.key]: data.length }))
      setStatus(s => ({ ...s, [cfg.key + format]: 'done' }))
      setTimeout(() => setStatus(s => ({ ...s, [cfg.key + format]: 'idle' })), 2000)
    } catch {
      setStatus(s => ({ ...s, [cfg.key + format]: 'error' }))
      setTimeout(() => setStatus(s => ({ ...s, [cfg.key + format]: 'idle' })), 3000)
    }
  }

  async function handleLoadCount(cfg: TableConfig) {
    const n = await getCount(cfg)
    setCounts(c => ({ ...c, [cfg.key]: n }))
  }

  async function handleFullBackup() {
    setFullBackupStatus('loading')
    try {
      const sheets: { name: string; data: Record<string, unknown>[] }[] = []
      for (const cfg of TABLES) {
        const data = await fetchData(cfg)
        sheets.push({ name: cfg.sheetName, data })
      }
      const dateStr = new Date().toISOString().slice(0, 10)
      exportToExcelMultiSheet(sheets, `ama_full_backup_${dateStr}`)
      setFullBackupStatus('done')
      setTimeout(() => setFullBackupStatus('idle'), 3000)
    } catch {
      setFullBackupStatus('error')
      setTimeout(() => setFullBackupStatus('idle'), 3000)
    }
  }

  function btnClass(st: ExportStatus, base: string) {
    if (st === 'loading') return `${base} opacity-50 cursor-not-allowed`
    if (st === 'done') return `${base} bg-green-600 border-green-600`
    if (st === 'error') return `${base} bg-red-600 border-red-600`
    return base
  }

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
          <h1 className="text-base font-bold">ব্যাকআপ ও এক্সপোর্ট</h1>
          <p className="text-xs text-blue-200">ডেটা ডাউনলোড করুন</p>
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* Full backup */}
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
          <p className="text-sm font-bold text-blue-900 mb-1">সম্পূর্ণ ব্যাকআপ</p>
          <p className="text-xs text-blue-600 mb-3">সব টেবিল একটি Excel ফাইলে ডাউনলোড করুন</p>
          <button
            onClick={handleFullBackup}
            disabled={fullBackupStatus === 'loading'}
            className="w-full bg-blue-700 text-white text-sm font-semibold py-2.5 rounded-xl active:opacity-80 disabled:opacity-50"
          >
            {fullBackupStatus === 'loading' ? '⏳ প্রক্রিয়া চলছে…'
              : fullBackupStatus === 'done' ? '✓ ডাউনলোড সম্পন্ন'
              : fullBackupStatus === 'error' ? '✗ ত্রুটি হয়েছে'
              : '📥 সম্পূর্ণ ব্যাকআপ ডাউনলোড'}
          </button>
        </div>

        {/* Individual tables */}
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide px-1">পৃথক টেবিল</p>

        {TABLES.map(cfg => {
          const excelSt: ExportStatus = (status[cfg.key + 'excel'] as ExportStatus) ?? 'idle'
          const csvSt: ExportStatus = (status[cfg.key + 'csv'] as ExportStatus) ?? 'idle'
          const count = counts[cfg.key]

          return (
            <div key={cfg.key} className="bg-white rounded-2xl shadow-sm p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold text-gray-800">{cfg.label}</p>
                <button
                  onClick={() => handleLoadCount(cfg)}
                  className="text-xs text-blue-600 active:underline"
                >
                  {count === null ? 'সংখ্যা দেখুন' : (
                    <span className="bg-blue-100 text-blue-700 font-bold px-2 py-0.5 rounded-full">
                      {count} সারি
                    </span>
                  )}
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => handleExport(cfg, 'excel')}
                  disabled={excelSt === 'loading'}
                  className={btnClass(excelSt, 'flex-1 border border-green-600 text-green-700 text-xs font-semibold py-2 rounded-xl active:bg-green-50 disabled:opacity-50')}
                >
                  {excelSt === 'loading' ? '⏳' : excelSt === 'done' ? '✓ Excel' : excelSt === 'error' ? '✗ ত্রুটি' : '📊 Excel ডাউনলোড'}
                </button>
                <button
                  onClick={() => handleExport(cfg, 'csv')}
                  disabled={csvSt === 'loading'}
                  className={btnClass(csvSt, 'flex-1 border border-gray-400 text-gray-600 text-xs font-semibold py-2 rounded-xl active:bg-gray-50 disabled:opacity-50')}
                >
                  {csvSt === 'loading' ? '⏳' : csvSt === 'done' ? '✓ CSV' : csvSt === 'error' ? '✗ ত্রুটি' : '📄 CSV ডাউনলোড'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </MobileLayout>
  )
}
