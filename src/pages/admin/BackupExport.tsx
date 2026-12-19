import { useState } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../supabase'
import {
  exportFullBackup, exportToExcel, exportToCSV, exportImportTemplate,
  type SheetRow, type BackupSheetDef,
} from '../../utils/exportUtils'
import { exportWorkingAccounts, type WorkingAccountsOptions } from '../../utils/workingAccountsExport'

// ── Sheet definitions ─────────────────────────────────────────────────────────

interface RawTableDef {
  key: string; label: string; table: string
  filter?: { column: string; value: unknown }
  sheetName: string
}

const RAW_TABLES: RawTableDef[] = [
  { key: 'transactions',         label: 'ক্যাশবুক (লেনদেন)',  table: 'transactions',         filter: { column: 'is_deleted', value: false }, sheetName: 'Raw_Cashbook' },
  { key: 'production_log',       label: 'উৎপাদন লগ',          table: 'production_log',        sheetName: 'Raw_Production' },
  { key: 'bhatti_log',           label: 'ভাট্টি লগ',           table: 'bhatti_log',            sheetName: 'Raw_Bhatti' },
  { key: 'parties',              label: 'পক্ষসমূহ (পার্টি)',    table: 'parties',               sheetName: 'Raw_Parties' },
  { key: 'products',             label: 'পণ্য',                table: 'products',              sheetName: 'Raw_Products' },
  { key: 'materials',            label: 'কাঁচামাল',            table: 'materials',             sheetName: 'Raw_Materials' },
  { key: 'workers',              label: 'শ্রমিক',              table: 'workers',               sheetName: 'Raw_Workers' },
  { key: 'salary_history',       label: 'বেতন ইতিহাস',         table: 'salary_history',        sheetName: 'Raw_Salary' },
  { key: 'attendance_weekly',    label: 'হাজিরা (সাপ্তাহিক)',  table: 'attendance_weekly',     sheetName: 'Raw_Attendance' },
  { key: 'outside_labour_bills', label: 'বাইরের শ্রম বিল',     table: 'outside_labour_bills',  sheetName: 'Raw_Labour' },
  { key: 'trips',                label: 'ট্রিপ',               table: 'trips',                 sheetName: 'Raw_Trips' },
  { key: 'loans',                label: 'ঋণ',                  table: 'loans',                 sheetName: 'Raw_Loans' },
  { key: 'assets',               label: 'সম্পদ',               table: 'assets',                sheetName: 'Raw_Assets' },
  { key: 'expense_items',        label: 'ব্যয়ের আইটেম',        table: 'expense_items',         sheetName: 'Raw_Expenses' },
  { key: 'payment_accounts',     label: 'পেমেন্ট অ্যাকাউন্ট',  table: 'payment_accounts',      sheetName: 'Raw_Accounts' },
  { key: 'cost_centers',         label: 'কস্ট সেন্টার',         table: 'cost_centers',          sheetName: 'Raw_CostCenters' },
  { key: 'audit_log',            label: 'অডিট লগ',             table: 'audit_log',             sheetName: 'Raw_AuditLog' },
]

interface ViewDef { key: string; label: string; view: string; sheetName: string }

const VIEWS: ViewDef[] = [
  { key: 'v_cashbook',       label: 'ক্যাশবুক (গণনা করা)',   view: 'v_cashbook',         sheetName: 'Cashbook' },
  { key: 'v_cash_pos',       label: 'নগদ ও ব্যাংক অবস্থান',  view: 'v_cash_position',    sheetName: 'CashPosition' },
  { key: 'v_product_stock',  label: 'পণ্য স্টক',             view: 'v_product_stock',    sheetName: 'ProductStock' },
  { key: 'v_material_stock', label: 'কাঁচামাল স্টক',          view: 'v_material_stock',   sheetName: 'MaterialStock' },
  { key: 'v_supp_ledger',    label: 'সরবরাহকারী লেজার',       view: 'v_supplier_ledger',  sheetName: 'SupplierLedger' },
  { key: 'v_cust_ledger',    label: 'ক্রেতা লেজার',           view: 'v_customer_ledger',  sheetName: 'CustomerLedger' },
  { key: 'v_weekly_payroll', label: 'সাপ্তাহিক মজুরি',       view: 'v_weekly_payroll',   sheetName: 'WeeklyPayroll' },
  { key: 'v_prod_daily',     label: 'দৈনিক উৎপাদন',          view: 'v_production_daily', sheetName: 'ProductionDaily' },
  { key: 'v_pending_rates',  label: 'পেন্ডিং রেট',           view: 'v_pending_rates',    sheetName: 'PendingRates' },
  { key: 'v_supp_summary',   label: 'সরবরাহকারী সারসংক্ষেপ', view: 'v_supplier_summary', sheetName: 'SupplierSummary' },
  { key: 'v_cust_summary',   label: 'ক্রেতা সারসংক্ষেপ',     view: 'v_customer_summary', sheetName: 'CustomerSummary' },
]

type Status = 'idle' | 'loading' | 'done' | 'error'

const DATE_RANGES = [
  { key: 'all',      label: 'সম্পূর্ণ ইতিহাস' },
  { key: 'today',    label: 'আজ' },
  { key: 'week',     label: 'চলতি সপ্তাহ' },
  { key: 'month',    label: 'চলতি মাস' },
  { key: 'custom',   label: 'নির্ধারিত তারিখ' },
]

function getDateRange(key: string): WorkingAccountsOptions {
  const now = new Date()
  const dhakaDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
  if (key === 'today') return { dateFrom: dhakaDate, dateTo: dhakaDate }
  if (key === 'week') {
    // Saturday–Friday week
    const d = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
    const dow = d.getDay() // 0=Sun
    const satOffset = dow === 6 ? 0 : -(dow + 1) // days back to Saturday
    const sat = new Date(d); sat.setDate(d.getDate() + satOffset)
    const fri = new Date(sat); fri.setDate(sat.getDate() + 6)
    return { dateFrom: sat.toLocaleDateString('en-CA'), dateTo: fri.toLocaleDateString('en-CA') }
  }
  if (key === 'month') {
    const d = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
    const first = new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA')
    const last  = new Date(d.getFullYear(), d.getMonth() + 1, 0).toLocaleDateString('en-CA')
    return { dateFrom: first, dateTo: last }
  }
  return {}  // 'all'
}

export default function BackupExport() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [fullStatus,     setFullStatus]     = useState<Status>('idle')
  const [templateStatus, setTemplateStatus] = useState<Status>('idle')
  const [rowStatus,      setRowStatus]      = useState<Record<string, Status>>({})
  const [lastBackup,     setLastBackup]     = useState<Date | null>(null)
  const [totalRecords,   setTotalRecords]   = useState<number | null>(null)
  const [log,            setLog]            = useState<string[]>([])
  const [viewErrors,     setViewErrors]     = useState<string[]>([])

  // Working accounts state
  const [waStatus,     setWaStatus]     = useState<Status>('idle')
  const [waLog,        setWaLog]        = useState<string[]>([])
  const [waRange,      setWaRange]      = useState<string>('all')
  const [waDateFrom,   setWaDateFrom]   = useState<string>('')
  const [waDateTo,     setWaDateTo]     = useState<string>('')

  function addLog(msg: string) { setLog(prev => [msg, ...prev.slice(0, 29)]) }
  function addWaLog(msg: string) { setWaLog(prev => [msg, ...prev.slice(0, 49)]) }

  async function handleWorkingAccounts() {
    setWaStatus('loading'); setWaLog([])
    try {
      const opts: WorkingAccountsOptions = waRange === 'custom'
        ? { dateFrom: waDateFrom || undefined, dateTo: waDateTo || undefined }
        : getDateRange(waRange)
      await exportWorkingAccounts(opts, addWaLog)
      setWaStatus('done')
      setTimeout(() => setWaStatus('idle'), 5000)
    } catch (e) {
      addWaLog(`❌ ব্যর্থ: ${(e as Error).message}`)
      setWaStatus('error')
      setTimeout(() => setWaStatus('idle'), 5000)
    }
  }

  async function fetchTable(def: RawTableDef): Promise<SheetRow[]> {
    let q = supabase.from(def.table).select('*')
    if (def.filter) q = q.eq(def.filter.column, def.filter.value)
    const { data, error } = await q
    if (error) throw new Error(`${def.label}: ${error.message}`)
    return (data ?? []) as SheetRow[]
  }

  async function fetchView(def: ViewDef): Promise<SheetRow[]> {
    const { data, error } = await supabase.from(def.view).select('*')
    if (error) { addLog(`⚠ ${def.label}: ${error.message}`); return [] }
    return (data ?? []) as SheetRow[]
  }

  async function handleFullBackup() {
    setFullStatus('loading'); setLog([]); setViewErrors([])
    try {
      addLog('🔄 ব্যাকআপ শুরু হচ্ছে…')
      const rawSheets: BackupSheetDef[] = []
      let total = 0
      for (const def of RAW_TABLES) {
        addLog(`📋 ${def.label}…`)
        try {
          const data = await fetchTable(def)
          total += data.length
          rawSheets.push({ name: def.sheetName, label: def.label, data })
          addLog(`✓ ${def.label}: ${data.length}`)
        } catch (e) { addLog(`✗ ${def.label}: ${(e as Error).message}`) }
      }
      const viewSheets: BackupSheetDef[] = []
      const errs: string[] = []
      for (const def of VIEWS) {
        addLog(`📊 ${def.label}…`)
        const data = await fetchView(def)
        if (data.length > 0) { viewSheets.push({ name: def.sheetName, label: def.label, data }); addLog(`✓ ${def.label}: ${data.length}`) }
        else errs.push(def.label)
      }
      setViewErrors(errs)
      setTotalRecords(total)
      const generatedAt = new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })
      exportFullBackup(rawSheets, viewSheets, { generatedAt, totalRecords: total, version: 'v1.9.0' })
      setLastBackup(new Date())
      setFullStatus('done')
      addLog(`✅ সম্পন্ন — ${total} রেকর্ড`)
      setTimeout(() => setFullStatus('idle'), 5000)
    } catch (e) {
      addLog(`❌ ব্যর্থ: ${(e as Error).message}`)
      setFullStatus('error')
      setTimeout(() => setFullStatus('idle'), 5000)
    }
  }

  async function handleRowExport(def: RawTableDef, format: 'excel' | 'csv') {
    const k = def.key + format
    setRowStatus(s => ({ ...s, [k]: 'loading' }))
    try {
      const data = await fetchTable(def)
      const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
      if (format === 'excel') exportToExcel(data, `ama_${def.key}_${dateStr}`, def.sheetName)
      else exportToCSV(data, `ama_${def.key}_${dateStr}`)
      setRowStatus(s => ({ ...s, [k]: 'done' }))
      setTimeout(() => setRowStatus(s => ({ ...s, [k]: 'idle' })), 2500)
    } catch { setRowStatus(s => ({ ...s, [k]: 'error' })); setTimeout(() => setRowStatus(s => ({ ...s, [k]: 'idle' })), 3000) }
  }

  function statusIcon(st: Status) {
    if (st === 'loading') return <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin inline-block mr-1" />
    if (st === 'done') return <span className="mr-1">✓</span>
    if (st === 'error') return <span className="mr-1">✗</span>
    return null
  }

  return (
    <MobileLayout>
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-1 active:opacity-70">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-base font-bold">ব্যাকআপ ও এক্সপোর্ট</h1>
          <p className="text-xs text-blue-200">ডেটা সুরক্ষা ও পুনরুদ্ধার কেন্দ্র</p>
        </div>
        {lastBackup && (
          <p className="text-[10px] text-blue-200 text-right leading-tight">
            শেষ ব্যাকআপ<br />
            {lastBackup.toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })}
          </p>
        )}
      </div>

      <div className="px-4 py-4 space-y-5">

        {/* ── Working Accounts Excel ── */}
        {isSuperAdmin ? (
          <div className="bg-gradient-to-br from-green-700 to-green-900 rounded-2xl p-5 text-white shadow-lg">
            <div className="flex items-start gap-3 mb-4">
              <span className="text-3xl">📒</span>
              <div>
                <p className="text-base font-bold">সম্পূর্ণ ব্যবহারযোগ্য হিসাব ব্যাকআপ</p>
                <p className="text-xs text-green-200 mt-0.5">মানব-পাঠযোগ্য · সূত্র-ভিত্তিক · অফলাইন-কার্যকর Excel</p>
                <p className="text-[10px] text-green-300 mt-1">UUID-এর বদলে নাম · চলমান ব্যালেন্স সূত্র · ২০টি হিসাব শিট</p>
              </div>
            </div>

            {/* Date range picker */}
            <div className="bg-white/10 rounded-xl p-3 mb-4 space-y-2">
              <p className="text-xs font-semibold text-green-100 mb-2">সময়কাল নির্বাচন করুন</p>
              <div className="grid grid-cols-3 gap-1.5">
                {DATE_RANGES.map(r => (
                  <button
                    key={r.key}
                    onClick={() => setWaRange(r.key)}
                    className={`text-[11px] font-semibold py-1.5 rounded-lg transition-colors ${waRange === r.key ? 'bg-white text-green-800' : 'bg-white/20 text-green-100 active:bg-white/30'}`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              {waRange === 'custom' && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div>
                    <label className="text-[10px] text-green-200 block mb-1">শুরুর তারিখ</label>
                    <input type="date" value={waDateFrom} onChange={e => setWaDateFrom(e.target.value)}
                      className="w-full text-xs bg-white/20 text-white rounded-lg px-2 py-1.5 border border-white/30 focus:outline-none" />
                  </div>
                  <div>
                    <label className="text-[10px] text-green-200 block mb-1">শেষের তারিখ</label>
                    <input type="date" value={waDateTo} onChange={e => setWaDateTo(e.target.value)}
                      className="w-full text-xs bg-white/20 text-white rounded-lg px-2 py-1.5 border border-white/30 focus:outline-none" />
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={handleWorkingAccounts}
              disabled={waStatus === 'loading'}
              className="w-full bg-white text-green-800 text-sm font-bold py-3 rounded-xl active:opacity-80 disabled:opacity-50 flex items-center justify-center"
            >
              {waStatus === 'loading' && <span className="w-4 h-4 border-2 border-green-700 border-t-transparent rounded-full animate-spin mr-2" />}
              {waStatus === 'loading' ? 'তৈরি হচ্ছে…'
                : waStatus === 'done'  ? '✓ ডাউনলোড সম্পন্ন'
                : waStatus === 'error' ? '✗ ত্রুটি — আবার চেষ্টা করুন'
                : '📥 ব্যবহারযোগ্য হিসাব ব্যাকআপ ডাউনলোড'}
            </button>

            {/* Working accounts progress log */}
            {waLog.length > 0 && (
              <div className="mt-3 bg-black/30 rounded-xl p-3 max-h-36 overflow-y-auto">
                {waLog.map((line, i) => (
                  <p key={i} className="text-[10px] text-green-200 font-mono leading-relaxed">{line}</p>
                ))}
              </div>
            )}

            <div className="mt-3 bg-white/10 rounded-xl p-3 space-y-1">
              <p className="text-[10px] text-green-200 font-semibold">এই ব্যাকআপে থাকবে:</p>
              {['নগদ বই + ব্যাংক বই (চলমান ব্যালেন্স সূত্র সহ)',
                'ক্রয় ও বিক্রয় রেজিস্টার — সরবরাহকারী/ক্রেতার নাম সহ',
                'সরবরাহকারী ও ক্রেতা লেজার',
                'পণ্য ও কাঁচামাল মজুদ',
                'উৎপাদন লগ, ভাট্টি, সাপ্তাহিক মজুরি',
                'পরিবহন, বাইরের শ্রমিক, খরচ, ঋণ, সম্পদ',
                'আমদানির জন্য মেটাডেটা শিট',
              ].map((t, i) => <p key={i} className="text-[10px] text-green-100">✓ {t}</p>)}
            </div>
          </div>
        ) : (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-4 flex items-center gap-3">
            <span className="text-2xl">🔒</span>
            <div>
              <p className="text-sm font-bold text-green-800">ব্যবহারযোগ্য হিসাব ব্যাকআপ</p>
              <p className="text-xs text-green-600 mt-0.5">শুধুমাত্র সুপার অ্যাডমিন ব্যবহার করতে পারবেন</p>
            </div>
          </div>
        )}

        {/* Full backup card */}
        <div className="bg-gradient-to-br from-blue-700 to-blue-900 rounded-2xl p-5 text-white shadow-lg">
          <div className="flex items-start gap-3 mb-4">
            <span className="text-3xl">📦</span>
            <div>
              <p className="text-base font-bold">Raw ডেটা / সিস্টেম ব্যাকআপ</p>
              <p className="text-xs text-blue-200 mt-0.5">কাঁচা ডেটা + গণনা করা ভিউ + পুনরুদ্ধারযোগ্য ফরম্যাট</p>
              {totalRecords !== null && <p className="text-xs text-blue-300 mt-0.5">মোট রেকর্ড: {totalRecords.toLocaleString()}</p>}
            </div>
          </div>
          {viewErrors.length > 0 && (
            <div className="bg-yellow-500/20 rounded-xl px-3 py-2 mb-3">
              <p className="text-xs text-yellow-100">⚠ নিচের views লোড হয়নি (SQL grants দরকার): {viewErrors.join(', ')}</p>
            </div>
          )}
          <button
            onClick={handleFullBackup}
            disabled={fullStatus === 'loading'}
            className="w-full bg-white text-blue-800 text-sm font-bold py-3 rounded-xl active:opacity-80 disabled:opacity-50 flex items-center justify-center"
          >
            {statusIcon(fullStatus)}
            {fullStatus === 'loading' ? 'প্রক্রিয়া চলছে…'
              : fullStatus === 'done'  ? 'ডাউনলোড সম্পন্ন'
              : fullStatus === 'error' ? 'ত্রুটি — আবার চেষ্টা করুন'
              : '📥 সম্পূর্ণ ব্যাকআপ ডাউনলোড'}
          </button>
        </div>

        {/* Template + Import row */}
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => { setTemplateStatus('loading'); try { exportImportTemplate(); setTemplateStatus('done'); setTimeout(() => setTemplateStatus('idle'), 2500) } catch { setTemplateStatus('error') } }}
            disabled={templateStatus === 'loading'}
            className="bg-white border border-indigo-200 rounded-2xl p-4 text-left shadow-sm active:bg-indigo-50 disabled:opacity-50"
          >
            <p className="text-lg mb-1">📋</p>
            <p className="text-xs font-bold text-indigo-700">{templateStatus === 'done' ? '✓ ডাউনলোড হয়েছে' : 'আমদানি টেমপ্লেট'}</p>
            <p className="text-[10px] text-gray-400 mt-0.5">খালি Excel ফর্ম</p>
          </button>
          <button
            onClick={() => navigate('/admin/import')}
            className="bg-white border border-green-200 rounded-2xl p-4 text-left shadow-sm active:bg-green-50"
          >
            <p className="text-lg mb-1">📤</p>
            <p className="text-xs font-bold text-green-700">ডেটা আমদানি</p>
            <p className="text-[10px] text-gray-400 mt-0.5">Excel / CSV আপলোড</p>
          </button>
        </div>

        {/* Activity log */}
        {log.length > 0 && (
          <div className="bg-gray-900 rounded-2xl p-4">
            <p className="text-xs text-gray-400 font-semibold mb-2 uppercase tracking-wide">প্রক্রিয়া লগ</p>
            <div className="space-y-0.5 max-h-44 overflow-y-auto">
              {log.map((line, i) => (
                <p key={i} className="text-[11px] text-green-300 font-mono">{line}</p>
              ))}
            </div>
          </div>
        )}

        {/* Individual tables */}
        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest px-0.5">পৃথক টেবিল এক্সপোর্ট</p>
        <div className="space-y-2.5">
          {RAW_TABLES.map(def => {
            const exSt = (rowStatus[def.key + 'excel'] ?? 'idle') as Status
            const csvSt = (rowStatus[def.key + 'csv'] ?? 'idle') as Status
            return (
              <div key={def.key} className="bg-white rounded-2xl shadow-sm border border-gray-100 px-4 py-3 flex items-center gap-3">
                <p className="flex-1 text-sm font-semibold text-gray-700 truncate">{def.label}</p>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleRowExport(def, 'excel')}
                    disabled={exSt === 'loading'}
                    className={`border text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center ${exSt === 'done' ? 'border-green-500 bg-green-50 text-green-700' : exSt === 'error' ? 'border-red-400 text-red-600' : 'border-green-400 text-green-700 active:bg-green-50'} disabled:opacity-50`}
                  >
                    {statusIcon(exSt)}{exSt === 'done' ? '✓' : '📊'}
                  </button>
                  <button
                    onClick={() => handleRowExport(def, 'csv')}
                    disabled={csvSt === 'loading'}
                    className={`border text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center ${csvSt === 'done' ? 'border-green-500 bg-green-50 text-green-700' : csvSt === 'error' ? 'border-red-400 text-red-600' : 'border-gray-300 text-gray-600 active:bg-gray-50'} disabled:opacity-50`}
                  >
                    {statusIcon(csvSt)}{csvSt === 'done' ? '✓' : '📄'}
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {/* Limitations */}
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-1">
          <p className="text-xs font-bold text-amber-800 mb-2">ℹ বর্তমান সীমাবদ্ধতা</p>
          {[
            'স্বয়ংক্রিয় শিডিউলড ব্যাকআপ: Supabase Edge Function প্রয়োজন',
            'ডেটাবেস-স্তরের ব্যাকআপ: Supabase Dashboard → Settings → Database Backups',
            'সংযুক্ত ফাইল/ছবি: Supabase Storage থেকে আলাদা ডাউনলোড করুন',
            'ZIP ব্যাকআপ: এখনো বাস্তবায়িত হয়নি',
          ].map((t, i) => <p key={i} className="text-xs text-amber-700">• {t}</p>)}
        </div>

      </div>
    </MobileLayout>
  )
}
