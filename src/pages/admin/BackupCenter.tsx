/**
 * BackupCenter — AMA Metal ERP Backup & Recovery Center
 *
 * Super Admin only. Displays automated daily backup status, manual trigger,
 * backup history, coverage manifest, and all existing manual export tools.
 *
 * Route: /admin/backup-center
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../supabase'
import {
  exportFullBackup, exportToExcel, exportToCSV, exportImportTemplate,
  type SheetRow, type BackupSheetDef,
} from '../../utils/exportUtils'
import { exportWorkingAccounts, type WorkingAccountsOptions } from '../../utils/workingAccountsExport'

// ── Types ─────────────────────────────────────────────────────────────────────

interface BackupLogRow {
  id:                    string
  started_at:            string
  completed_at:          string | null
  status:                'running' | 'complete' | 'incomplete' | 'failed' | 'verified'
  trigger_type:          string
  archive_filename:      string | null
  archive_size_bytes:    number | null
  record_counts:         Record<string, number> | null
  storage_objects_count: number
  total_records?:        number
  error_message:         string | null
  missing_components:    { component: string }[]
  destinations:          { type: string; label: string; url?: string; status: string }[]
  app_version:           string | null
  git_commit:            string | null
  notes:                 string | null
  protected:             boolean
}

type Status = 'idle' | 'loading' | 'done' | 'error'

// ── Raw table definitions (for manual export) ─────────────────────────────────

const RAW_TABLES = [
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
] as const

const VIEWS = [
  { key: 'v_cashbook',       label: 'ক্যাশবুক (গণনা করা)',   view: 'v_cashbook',         sheetName: 'Cashbook' },
  { key: 'v_cash_pos',       label: 'নগদ ও ব্যাংক অবস্থান',  view: 'v_cash_position',    sheetName: 'CashPosition' },
  { key: 'v_product_stock',  label: 'পণ্য স্টক',             view: 'v_product_stock',    sheetName: 'ProductStock' },
  { key: 'v_material_stock', label: 'কাঁচামাল স্টক',          view: 'v_material_stock',   sheetName: 'MaterialStock' },
  { key: 'v_supp_ledger',    label: 'সরবরাহকারী লেজার',       view: 'v_supplier_ledger',  sheetName: 'SupplierLedger' },
  { key: 'v_cust_ledger',    label: 'ক্রেতা লেজার',           view: 'v_customer_ledger',  sheetName: 'CustomerLedger' },
  { key: 'v_weekly_payroll', label: 'সাপ্তাহিক মজুরি',       view: 'v_weekly_payroll',   sheetName: 'WeeklyPayroll' },
  { key: 'v_prod_daily',     label: 'দৈনিক উৎপাদন',          view: 'v_production_daily', sheetName: 'ProductionDaily' },
  { key: 'v_pending_rates',  label: 'পেন্ডিং রেট',           view: 'v_pending_rates',    sheetName: 'PendingRates' },
] as const

const DATE_RANGES = [
  { key: 'all',    label: 'সম্পূর্ণ ইতিহাস' },
  { key: 'today',  label: 'আজ' },
  { key: 'week',   label: 'চলতি সপ্তাহ' },
  { key: 'month',  label: 'চলতি মাস' },
  { key: 'custom', label: 'নির্ধারিত তারিখ' },
]

function getDateRange(key: string): WorkingAccountsOptions {
  const now = new Date()
  if (key === 'today') {
    const d = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
    return { dateFrom: d, dateTo: d }
  }
  if (key === 'week') {
    const d = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
    const dow = d.getDay()
    const satOffset = dow === 6 ? 0 : -(dow + 1)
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
  return {}
}

// ── Helper: status badge ───────────────────────────────────────────────────────

function StatusBadge({ status }: { status: BackupLogRow['status'] }) {
  const cfg: Record<string, { bg: string; text: string; label: string }> = {
    running:    { bg: 'bg-blue-100',   text: 'text-blue-700',  label: 'চলছে…' },
    complete:   { bg: 'bg-green-100',  text: 'text-green-700', label: '✓ সম্পন্ন' },
    incomplete: { bg: 'bg-yellow-100', text: 'text-yellow-700',label: '⚠ আংশিক' },
    failed:     { bg: 'bg-red-100',    text: 'text-red-700',   label: '✗ ব্যর্থ' },
    verified:   { bg: 'bg-purple-100', text: 'text-purple-700',label: '✓ যাচাই হয়েছে' },
  }
  const c = cfg[status] ?? cfg.failed
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${c.bg} ${c.text}`}>
      {status === 'running' && <span className="w-2 h-2 border border-current border-t-transparent rounded-full animate-spin mr-1" />}
      {c.label}
    </span>
  )
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return '—'
  if (bytes < 1024)        return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatDhakaTime(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit' })
}

// ── Tab types ─────────────────────────────────────────────────────────────────

type Tab = 'status' | 'history' | 'manual' | 'working'

// ══════════════════════════════════════════════════════════════════════════════

export default function BackupCenter() {
  const navigate   = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [tab, setTab] = useState<Tab>('status')

  // ── Automated backup state ──────────────────────────────────────────────────
  const [latestBackup,    setLatestBackup]    = useState<BackupLogRow | null>(null)
  const [backupHistory,   setBackupHistory]   = useState<BackupLogRow[]>([])
  const [loadingStatus,   setLoadingStatus]   = useState(true)
  const [triggerStatus,   setTriggerStatus]   = useState<Status>('idle')
  const [triggerMsg,      setTriggerMsg]      = useState('')
  const [selectedHistory, setSelectedHistory] = useState<BackupLogRow | null>(null)

  // ── Manual export state ─────────────────────────────────────────────────────
  const [fullStatus,     setFullStatus]     = useState<Status>('idle')
  const [templateStatus, setTemplateStatus] = useState<Status>('idle')
  const [rowStatus,      setRowStatus]      = useState<Record<string, Status>>({})
  const [exportLog,      setExportLog]      = useState<string[]>([])
  const [totalRecords,   setTotalRecords]   = useState<number | null>(null)
  const [lastManualBackup, setLastManualBackup] = useState<Date | null>(null)

  // ── Working accounts state ──────────────────────────────────────────────────
  const [waStatus,   setWaStatus]   = useState<Status>('idle')
  const [waLog,      setWaLog]      = useState<string[]>([])
  const [waRange,    setWaRange]    = useState('all')
  const [waDateFrom, setWaDateFrom] = useState('')
  const [waDateTo,   setWaDateTo]   = useState('')

  // ── Load backup status ──────────────────────────────────────────────────────

  const loadBackupStatus = useCallback(async () => {
    if (!isSuperAdmin) return
    setLoadingStatus(true)
    try {
      const { data } = await supabase
        .from('backup_log')
        .select('*')
        .order('started_at', { ascending: false })
        .limit(30)

      if (data) {
        setLatestBackup(data[0] ?? null)
        setBackupHistory(data)
      }
    } catch { /* table might not exist yet */ }
    finally { setLoadingStatus(false) }
  }, [isSuperAdmin])

  useEffect(() => { loadBackupStatus() }, [loadBackupStatus])

  // Poll while a backup is running
  useEffect(() => {
    if (latestBackup?.status !== 'running') return
    const interval = setInterval(loadBackupStatus, 10_000) // every 10 s
    return () => clearInterval(interval)
  }, [latestBackup?.status, loadBackupStatus])

  // ── Trigger manual backup ───────────────────────────────────────────────────

  async function handleTriggerBackup() {
    setTriggerStatus('loading')
    setTriggerMsg('GitHub Actions-এ ব্যাকআপ শুরু হচ্ছে…')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) throw new Error('Not authenticated')

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
      const response = await fetch(`${supabaseUrl}/functions/v1/backup-trigger`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type':  'application/json',
        },
        body: JSON.stringify({ trigger_type: 'manual', notes: 'UI-triggered by Super Admin' }),
      })

      const result = await response.json()
      if (!response.ok || !result.success) {
        throw new Error(result.error || result.message || 'Trigger failed')
      }

      setTriggerStatus('done')
      setTriggerMsg(`✓ ব্যাকআপ শুরু হয়েছে — ${result.message}`)
      setTimeout(() => { setTriggerStatus('idle'); setTriggerMsg('') }, 8000)
      await loadBackupStatus()
    } catch (e) {
      setTriggerStatus('error')
      setTriggerMsg(`✗ ব্যর্থ: ${(e as Error).message}`)
      setTimeout(() => { setTriggerStatus('idle'); setTriggerMsg('') }, 8000)
    }
  }

  // ── Manual export helpers ───────────────────────────────────────────────────

  function addLog(msg: string) { setExportLog(prev => [msg, ...prev.slice(0, 29)]) }
  function addWaLog(msg: string) { setWaLog(prev => [msg, ...prev.slice(0, 49)]) }

  async function fetchTable(def: { table: string; label: string; filter?: { column: string; value: unknown } }): Promise<SheetRow[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = supabase.from(def.table).select('*')
    if (def.filter) q = q.eq(def.filter.column, def.filter.value)
    const { data, error } = await q
    if (error) throw new Error(`${def.label}: ${error.message}`)
    return (data ?? []) as SheetRow[]
  }

  async function fetchView(def: { view: string; label: string }): Promise<SheetRow[]> {
    const { data, error } = await supabase.from(def.view).select('*')
    if (error) { addLog(`⚠ ${def.label}: ${error.message}`); return [] }
    return (data ?? []) as SheetRow[]
  }

  async function handleFullBackup() {
    setFullStatus('loading'); setExportLog([]); setTotalRecords(null)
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
      for (const def of VIEWS) {
        const data = await fetchView(def)
        if (data.length > 0) viewSheets.push({ name: def.sheetName, label: def.label, data })
      }
      setTotalRecords(total)
      const generatedAt = new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })
      exportFullBackup(rawSheets, viewSheets, { generatedAt, totalRecords: total, version: '2.0.0' })
      setLastManualBackup(new Date())
      setFullStatus('done')
      addLog(`✅ সম্পন্ন — ${total} রেকর্ড`)
      setTimeout(() => setFullStatus('idle'), 5000)
    } catch (e) {
      addLog(`❌ ব্যর্থ: ${(e as Error).message}`)
      setFullStatus('error')
      setTimeout(() => setFullStatus('idle'), 5000)
    }
  }

  async function handleRowExport(def: typeof RAW_TABLES[number], format: 'excel' | 'csv') {
    const k = def.key + format
    setRowStatus(s => ({ ...s, [k]: 'loading' }))
    try {
      const data = await fetchTable(def)
      const dateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
      if (format === 'excel') exportToExcel(data, `ama_${def.key}_${dateStr}`, def.sheetName)
      else exportToCSV(data, `ama_${def.key}_${dateStr}`)
      setRowStatus(s => ({ ...s, [k]: 'done' }))
      setTimeout(() => setRowStatus(s => ({ ...s, [k]: 'idle' })), 2500)
    } catch {
      setRowStatus(s => ({ ...s, [k]: 'error' }))
      setTimeout(() => setRowStatus(s => ({ ...s, [k]: 'idle' })), 3000)
    }
  }

  async function handleWorkingAccounts() {
    setWaStatus('loading'); setWaLog([])
    try {
      const opts = waRange === 'custom'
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

  function spinIcon(st: Status) {
    if (st === 'loading') return <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin inline-block mr-1" />
    if (st === 'done')    return <span className="mr-1">✓</span>
    if (st === 'error')   return <span className="mr-1">✗</span>
    return null
  }

  // ── Next scheduled time ─────────────────────────────────────────────────────

  function nextScheduledDhaka() {
    const now = new Date()
    // 18:00 UTC = midnight Dhaka = next scheduled run
    const next = new Date(now)
    next.setUTCHours(18, 0, 0, 0)
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1)
    return next.toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka',
      month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!isSuperAdmin) {
    return (
      <MobileLayout>
        <div className="flex flex-col items-center justify-center h-64 gap-4 px-6">
          <span className="text-5xl">🔒</span>
          <p className="text-center font-bold text-gray-700">শুধুমাত্র সুপার অ্যাডমিন এই পৃষ্ঠা ব্যবহার করতে পারবেন</p>
          <button onClick={() => navigate(-1)} className="text-blue-600 text-sm">← ফিরে যান</button>
        </div>
      </MobileLayout>
    )
  }

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white px-4 py-4">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="p-1 active:opacity-70">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-bold">ব্যাকআপ ও পুনরুদ্ধার কেন্দ্র</h1>
            <p className="text-xs text-blue-200">স্বয়ংক্রিয় দৈনিক ব্যাকআপ · দুর্যোগ পুনরুদ্ধার · ডেটা সুরক্ষা</p>
          </div>
          <span className="text-2xl">🛡️</span>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 bg-white/10 rounded-xl p-1">
          {([
            ['status',  '📊 অবস্থা'],
            ['history', '📋 ইতিহাস'],
            ['manual',  '📦 Raw Export'],
            ['working', '📒 হিসাব'],
          ] as [Tab, string][]).map(([t, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 text-[11px] font-semibold py-1.5 rounded-lg transition-colors ${
                tab === t ? 'bg-white text-blue-900' : 'text-blue-100 active:bg-white/20'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-4 space-y-4 pb-20">

        {/* ════ TAB: STATUS ════════════════════════════════════════════════════ */}
        {tab === 'status' && (
          <>
            {/* Automated backup status card */}
            <div className="bg-gradient-to-br from-indigo-700 to-blue-900 rounded-2xl p-5 text-white shadow-lg">
              <div className="flex items-center gap-3 mb-4">
                <span className="text-3xl">⚙️</span>
                <div>
                  <p className="font-bold">স্বয়ংক্রিয় দৈনিক ব্যাকআপ</p>
                  <p className="text-xs text-blue-200">GitHub Actions · প্রতিদিন রাত ১২:০০ (ঢাকা সময়)</p>
                </div>
              </div>

              {loadingStatus ? (
                <div className="flex items-center gap-2 text-blue-200 text-sm">
                  <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  লোড হচ্ছে…
                </div>
              ) : latestBackup ? (
                <div className="space-y-3">
                  <div className="bg-white/10 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-blue-200">সর্বশেষ ব্যাকআপ</span>
                      <StatusBadge status={latestBackup.status} />
                    </div>
                    <p className="text-sm font-bold">{formatDhakaTime(latestBackup.started_at)}</p>
                    {latestBackup.archive_filename && (
                      <p className="text-[10px] text-blue-200 font-mono break-all">{latestBackup.archive_filename}</p>
                    )}
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      <div className="bg-white/10 rounded-lg p-2 text-center">
                        <p className="text-[10px] text-blue-300">আর্কাইভ সাইজ</p>
                        <p className="text-xs font-bold">{formatBytes(latestBackup.archive_size_bytes)}</p>
                      </div>
                      <div className="bg-white/10 rounded-lg p-2 text-center">
                        <p className="text-[10px] text-blue-300">স্টোরেজ ফাইল</p>
                        <p className="text-xs font-bold">{latestBackup.storage_objects_count ?? '—'}</p>
                      </div>
                      <div className="bg-white/10 rounded-lg p-2 text-center">
                        <p className="text-[10px] text-blue-300">ট্রিগার</p>
                        <p className="text-xs font-bold">{latestBackup.trigger_type}</p>
                      </div>
                    </div>
                    {latestBackup.error_message && (
                      <div className="bg-red-500/20 rounded-lg p-2">
                        <p className="text-[10px] text-red-200">✗ {latestBackup.error_message}</p>
                      </div>
                    )}
                  </div>

                  {/* Destinations */}
                  {latestBackup.destinations?.length > 0 && (
                    <div className="bg-white/10 rounded-xl p-3">
                      <p className="text-[10px] text-blue-300 font-semibold mb-2">ব্যাকআপ গন্তব্য</p>
                      {latestBackup.destinations.map((d, i) => (
                        <div key={i} className="flex items-center justify-between py-1">
                          <span className="text-xs">{d.label}</span>
                          <span className={`text-[10px] font-bold ${
                            d.status === 'uploaded' || d.status === 'pending' ? 'text-green-300' :
                            d.status === 'failed' ? 'text-red-300' : 'text-blue-300'
                          }`}>
                            {d.status === 'uploaded' ? '✓' : d.status === 'failed' ? '✗' : '○'} {d.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white/10 rounded-xl p-4 text-center">
                  <p className="text-sm text-blue-200">এখনো কোনো স্বয়ংক্রিয় ব্যাকআপ নেই</p>
                  <p className="text-xs text-blue-300 mt-1">GitHub Actions সেটআপ করুন অথবা নিচে ম্যানুয়াল ব্যাকআপ নিন</p>
                </div>
              )}

              {/* Next scheduled */}
              <div className="mt-3 flex items-center justify-between bg-white/10 rounded-xl px-3 py-2">
                <p className="text-xs text-blue-200">পরবর্তী স্বয়ংক্রিয় ব্যাকআপ</p>
                <p className="text-xs font-bold">{nextScheduledDhaka()}</p>
              </div>
            </div>

            {/* Manual trigger */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <p className="text-sm font-bold text-gray-800 mb-1">এখনই ফুল ব্যাকআপ নিন</p>
              <p className="text-xs text-gray-500 mb-3">GitHub Actions-এ সম্পূর্ণ ব্যাকআপ ওয়ার্কফ্লো শুরু করবে</p>
              <button
                onClick={handleTriggerBackup}
                disabled={triggerStatus === 'loading'}
                className="w-full bg-indigo-600 text-white text-sm font-bold py-3 rounded-xl active:opacity-80 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {triggerStatus === 'loading' && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                {triggerStatus === 'done'    ? '✓ ব্যাকআপ শুরু হয়েছে'
                : triggerStatus === 'error'  ? '✗ ত্রুটি'
                : '🚀 এখনই ব্যাকআপ শুরু করুন'}
              </button>
              {triggerMsg && (
                <p className={`text-xs mt-2 ${triggerStatus === 'error' ? 'text-red-600' : 'text-green-600'}`}>
                  {triggerMsg}
                </p>
              )}
            </div>

            {/* Setup instructions if no automated backup */}
            {!latestBackup && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                <p className="text-xs font-bold text-amber-800 mb-2">🔧 GitHub Actions সেটআপ প্রয়োজন</p>
                <div className="space-y-1">
                  {[
                    'GitHub → Settings → Secrets and variables → Actions-এ যান',
                    'SUPABASE_DB_URL যোগ করুন (Project Settings → Database → Connection string)',
                    'SUPABASE_URL এবং SUPABASE_SERVICE_KEY যোগ করুন',
                    'BACKUP_ENCRYPTION_KEY যোগ করুন (শক্তিশালী পাসফ্রেজ)',
                    'GDRIVE_CREDENTIALS এবং GDRIVE_BACKUP_FOLDER_ID যোগ করুন (ঐচ্ছিক)',
                    'GitHub PAT-এ workflow scope দিন এবং GITHUB_TOKEN সেট করুন',
                  ].map((step, i) => (
                    <p key={i} className="text-xs text-amber-700">{i + 1}. {step}</p>
                  ))}
                </div>
                <p className="text-[10px] text-amber-600 mt-2">
                  বিস্তারিত: docs/BACKUP_AND_RECOVERY.md দেখুন
                </p>
              </div>
            )}

            {/* Coverage info */}
            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4">
              <p className="text-xs font-bold text-blue-800 mb-2">📋 ব্যাকআপ কভারেজ</p>
              {[
                ['ডেটাবেস', 'সম্পূর্ণ schema + data SQL dump (pg_dump)', '✓'],
                ['স্টোরেজ ফাইল', 'সকল bucket-এর ফাইল (ছবি, রসিদ)', '✓'],
                ['এনক্রিপশন', 'AES-256 (7-zip) দিয়ে সুরক্ষিত', '✓'],
                ['গন্তব্য', 'GitHub Artifacts + Google Drive', '✓'],
                ['সংরক্ষণ', '৩০ দিন (GitHub) · দীর্ঘমেয়াদী (Drive)', '✓'],
                ['PITR', 'Supabase Free-তে নেই — ৩০+ মিনিট কৌশল', '⚠'],
                ['Auth ব্যবহারকারী', 'profiles টেবিলে সংরক্ষিত', '✓'],
              ].map(([item, detail, status]) => (
                <div key={item} className="flex items-start gap-2 py-1">
                  <span className={`text-sm flex-shrink-0 ${status === '✓' ? 'text-green-600' : 'text-amber-500'}`}>{status}</span>
                  <div>
                    <p className="text-xs font-semibold text-gray-700">{item}</p>
                    <p className="text-[10px] text-gray-500">{detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* ════ TAB: HISTORY ═══════════════════════════════════════════════════ */}
        {tab === 'history' && (
          <>
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-gray-700">ব্যাকআপের ইতিহাস (সর্বশেষ ৩০টি)</p>
              <button onClick={loadBackupStatus} className="text-xs text-blue-600 active:opacity-70">
                রিফ্রেশ
              </button>
            </div>

            {loadingStatus ? (
              <div className="text-center py-8 text-gray-400">
                <span className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin inline-block" />
              </div>
            ) : backupHistory.length === 0 ? (
              <div className="text-center py-12 text-gray-400">
                <p className="text-3xl mb-2">📭</p>
                <p className="text-sm">এখনো কোনো ব্যাকআপ নেই</p>
              </div>
            ) : (
              <div className="space-y-2">
                {backupHistory.map(row => (
                  <button
                    key={row.id}
                    onClick={() => setSelectedHistory(selectedHistory?.id === row.id ? null : row)}
                    className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left active:bg-gray-50"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-gray-700">{formatDhakaTime(row.started_at)}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{row.trigger_type} · {row.app_version ?? '—'}</p>
                        {row.archive_filename && (
                          <p className="text-[9px] text-gray-300 mt-0.5 font-mono truncate">{row.archive_filename}</p>
                        )}
                      </div>
                      <StatusBadge status={row.status} />
                    </div>

                    {selectedHistory?.id === row.id && (
                      <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-gray-50 rounded-lg p-2">
                            <p className="text-[10px] text-gray-400">আর্কাইভ সাইজ</p>
                            <p className="text-xs font-bold">{formatBytes(row.archive_size_bytes)}</p>
                          </div>
                          <div className="bg-gray-50 rounded-lg p-2">
                            <p className="text-[10px] text-gray-400">স্টোরেজ ফাইল</p>
                            <p className="text-xs font-bold">{row.storage_objects_count ?? '—'}</p>
                          </div>
                        </div>
                        {row.error_message && (
                          <div className="bg-red-50 rounded-lg p-2">
                            <p className="text-[10px] text-red-700">✗ {row.error_message}</p>
                          </div>
                        )}
                        {row.notes && (
                          <p className="text-[10px] text-gray-500 italic">{row.notes}</p>
                        )}
                        {row.git_commit && (
                          <p className="text-[9px] text-gray-300 font-mono">git: {row.git_commit.slice(0, 8)}</p>
                        )}
                        {/* Record counts */}
                        {row.record_counts && (
                          <div className="bg-gray-50 rounded-lg p-2 max-h-24 overflow-y-auto">
                            <p className="text-[10px] font-semibold text-gray-500 mb-1">রেকর্ড সংখ্যা:</p>
                            {Object.entries(row.record_counts).map(([tbl, cnt]) => (
                              <div key={tbl} className="flex justify-between">
                                <span className="text-[9px] text-gray-400 font-mono">{tbl}</span>
                                <span className="text-[9px] font-bold text-gray-600">{cnt.toLocaleString()}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* ════ TAB: MANUAL EXPORT ════════════════════════════════════════════ */}
        {tab === 'manual' && (
          <>
            {/* Full backup card */}
            <div className="bg-gradient-to-br from-blue-700 to-blue-900 rounded-2xl p-5 text-white shadow-lg">
              <div className="flex items-start gap-3 mb-4">
                <span className="text-3xl">📦</span>
                <div>
                  <p className="text-base font-bold">Raw ডেটা / সিস্টেম ব্যাকআপ</p>
                  <p className="text-xs text-blue-200 mt-0.5">কাঁচা ডেটা + গণনা করা ভিউ — Excel ফরম্যাট</p>
                  {totalRecords !== null && <p className="text-xs text-blue-300 mt-0.5">মোট রেকর্ড: {totalRecords.toLocaleString()}</p>}
                  {lastManualBackup && (
                    <p className="text-[10px] text-blue-300 mt-0.5">
                      শেষ: {lastManualBackup.toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={handleFullBackup}
                disabled={fullStatus === 'loading'}
                className="w-full bg-white text-blue-800 text-sm font-bold py-3 rounded-xl active:opacity-80 disabled:opacity-50 flex items-center justify-center"
              >
                {spinIcon(fullStatus)}
                {fullStatus === 'loading' ? 'প্রক্রিয়া চলছে…'
                  : fullStatus === 'done'  ? '✓ ডাউনলোড সম্পন্ন'
                  : fullStatus === 'error' ? '✗ ত্রুটি — আবার চেষ্টা করুন'
                  : '📥 সম্পূর্ণ ব্যাকআপ ডাউনলোড'}
              </button>
            </div>

            {/* Template + Import row */}
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => {
                  setTemplateStatus('loading')
                  try { exportImportTemplate(); setTemplateStatus('done'); setTimeout(() => setTemplateStatus('idle'), 2500) }
                  catch { setTemplateStatus('error') }
                }}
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
            {exportLog.length > 0 && (
              <div className="bg-gray-900 rounded-2xl p-4">
                <p className="text-xs text-gray-400 font-semibold mb-2 uppercase tracking-wide">প্রক্রিয়া লগ</p>
                <div className="space-y-0.5 max-h-44 overflow-y-auto">
                  {exportLog.map((line, i) => (
                    <p key={i} className="text-[11px] text-green-300 font-mono">{line}</p>
                  ))}
                </div>
              </div>
            )}

            {/* Individual tables */}
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">পৃথক টেবিল এক্সপোর্ট</p>
            <div className="space-y-2.5">
              {RAW_TABLES.map(def => {
                const exSt  = (rowStatus[def.key + 'excel'] ?? 'idle') as Status
                const csvSt = (rowStatus[def.key + 'csv']   ?? 'idle') as Status
                return (
                  <div key={def.key} className="bg-white rounded-2xl shadow-sm border border-gray-100 px-4 py-3 flex items-center gap-3">
                    <p className="flex-1 text-sm font-semibold text-gray-700 truncate">{def.label}</p>
                    <div className="flex gap-2 flex-shrink-0">
                      <button
                        onClick={() => handleRowExport(def, 'excel')}
                        disabled={exSt === 'loading'}
                        className={`border text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center ${
                          exSt === 'done' ? 'border-green-500 bg-green-50 text-green-700'
                          : exSt === 'error' ? 'border-red-400 text-red-600'
                          : 'border-green-400 text-green-700 active:bg-green-50'} disabled:opacity-50`}
                      >
                        {spinIcon(exSt)}{exSt === 'done' ? '✓' : '📊'}
                      </button>
                      <button
                        onClick={() => handleRowExport(def, 'csv')}
                        disabled={csvSt === 'loading'}
                        className={`border text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center ${
                          csvSt === 'done' ? 'border-green-500 bg-green-50 text-green-700'
                          : csvSt === 'error' ? 'border-red-400 text-red-600'
                          : 'border-gray-300 text-gray-600 active:bg-gray-50'} disabled:opacity-50`}
                      >
                        {spinIcon(csvSt)}{csvSt === 'done' ? '✓' : '📄'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}

        {/* ════ TAB: WORKING ACCOUNTS ═════════════════════════════════════════ */}
        {tab === 'working' && (
          <div className="bg-gradient-to-br from-green-700 to-green-900 rounded-2xl p-5 text-white shadow-lg">
            <div className="flex items-start gap-3 mb-4">
              <span className="text-3xl">📒</span>
              <div>
                <p className="text-base font-bold">সম্পূর্ণ ব্যবহারযোগ্য হিসাব ব্যাকআপ</p>
                <p className="text-xs text-green-200 mt-0.5">মানব-পাঠযোগ্য · সূত্র-ভিত্তিক · অফলাইন-কার্যকর Excel</p>
                <p className="text-[10px] text-green-300 mt-1">UUID-এর বদলে নাম · চলমান ব্যালেন্স সূত্র · ২০টি হিসাব শিট</p>
              </div>
            </div>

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

            {waLog.length > 0 && (
              <div className="mt-3 bg-black/30 rounded-xl p-3 max-h-36 overflow-y-auto">
                {waLog.map((line, i) => (
                  <p key={i} className="text-[10px] text-green-200 font-mono leading-relaxed">{line}</p>
                ))}
              </div>
            )}

            <div className="mt-3 bg-white/10 rounded-xl p-3 space-y-1">
              <p className="text-[10px] text-green-200 font-semibold">এই ব্যাকআপে থাকবে:</p>
              {[
                'নগদ বই + ব্যাংক বই (চলমান ব্যালেন্স সূত্র সহ)',
                'ক্রয় ও বিক্রয় রেজিস্টার — সরবরাহকারী/ক্রেতার নাম সহ',
                'সরবরাহকারী ও ক্রেতা লেজার',
                'পণ্য ও কাঁচামাল মজুদ',
                'উৎপাদন লগ, ভাট্টি, সাপ্তাহিক মজুরি',
                'পরিবহন, বাইরের শ্রমিক, খরচ, ঋণ, সম্পদ',
              ].map((t, i) => <p key={i} className="text-[10px] text-green-100">✓ {t}</p>)}
            </div>
          </div>
        )}

      </div>
    </MobileLayout>
  )
}
