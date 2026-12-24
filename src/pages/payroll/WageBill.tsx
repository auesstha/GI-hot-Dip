import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'
import { exportToExcelMultiSheet } from '../../utils/exportUtils'
import MobileLayout from '../../components/layout/MobileLayout'
import { useAuth } from '../../contexts/AuthContext'

// ── date helpers ────────────────────────────────────────────
function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function addDays(d: string, n: number): string {
  const dt = new Date(d + 'T00:00:00')
  dt.setDate(dt.getDate() + n)
  return dt.toLocaleDateString('en-CA')
}
// Saturday-based week start
function weekStart(d: string): string {
  const dt = new Date(d + 'T00:00:00')
  const dow = dt.getDay() // 0=Sun..6=Sat
  const diff = (dow + 1) % 7
  dt.setDate(dt.getDate() - diff)
  return dt.toLocaleDateString('en-CA')
}
function weekEnd(start: string): string { return addDays(start, 6) }

function fmtDate(d: string) {
  return new Date(d + 'T00:00:00').toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}
function fmtWeek(ws: string) {
  return `${fmtDate(ws)} – ${fmtDate(addDays(ws, 6))}`
}
function minToHour(m: number) {
  if (!m) return '০'
  const h = Math.floor(m / 60); const mn = m % 60
  return mn ? `${h}:${String(mn).padStart(2, '0')}` : `${h}`
}

// ── types ────────────────────────────────────────────────────
interface WageBillRow {
  worker_id: string
  worker_name: string
  section: string
  week_start: string
  week_end: string
  default_duty_minutes: number
  full_attendance_wage: number
  daily_rate: number
  sat_minutes: number; sun_minutes: number; mon_minutes: number
  tue_minutes: number; wed_minutes: number; thu_minutes: number; fri_minutes: number
  total_days: number
  total_minutes: number
  regular_minutes: number
  overtime_minutes: number
  attendance_equiv: number
  regular_wage: number
  overtime_wage: number
  bonus: number
  gross_wage: number
  advance_deduction: number
  other_deductions: number
  net_payable: number
  total_paid: number
  outstanding: number
  advance_balance_total: number
  payment_status: string
}

interface Summary {
  worker_count: number
  total_working_days: number
  total_worked_minutes: number
  total_regular_minutes: number
  total_overtime_minutes: number
  total_regular_wages: number
  total_overtime_wages: number
  total_bonus: number
  total_gross_wages: number
  total_advance_deductions: number
  total_net_payable: number
  total_paid: number
  total_outstanding: number
  gi_gross: number
  bhatti_gross: number
}

type DateMode = 'today' | 'yesterday' | 'current_week' | 'prev_week' | 'current_month' | 'prev_month' | 'custom'
type Section  = 'ALL' | 'GI_PRODUCTION' | 'BHATTI'

const SECTION_LABELS: Record<string, string> = {
  GI_PRODUCTION: 'GI উৎপাদন',
  BHATTI: 'ভাট্টি',
  ADMIN: 'অ্যাডমিন',
}
const DAY_LABELS = ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র']
const DAY_KEYS: (keyof WageBillRow)[] = [
  'sat_minutes','sun_minutes','mon_minutes','tue_minutes','wed_minutes','thu_minutes','fri_minutes'
]

function emptySummary(): Summary {
  return {
    worker_count: 0, total_working_days: 0, total_worked_minutes: 0,
    total_regular_minutes: 0, total_overtime_minutes: 0,
    total_regular_wages: 0, total_overtime_wages: 0, total_bonus: 0,
    total_gross_wages: 0, total_advance_deductions: 0,
    total_net_payable: 0, total_paid: 0, total_outstanding: 0,
    gi_gross: 0, bhatti_gross: 0,
  }
}

interface PayAccount { id: string; name: string; type: string }
interface BulkPayWorker {
  worker_id: string
  party_id: string
  worker_name: string
  week_start: string
  week_end: string
  outstanding: number
  advance_balance: number
  advance_deduction: number  // editable per worker
  selected: boolean
}

export default function WageBill() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  // ── date range state ──────────────────────────────────────
  const today = todayDhaka()
  const [mode, setMode] = useState<DateMode>('current_week')
  const [rangeStart, setRangeStart] = useState(weekStart(today))
  const [rangeEnd,   setRangeEnd]   = useState(weekEnd(weekStart(today)))
  const [customStart, setCustomStart] = useState(rangeStart)
  const [customEnd,   setCustomEnd]   = useState(rangeEnd)
  const [, setCurWeekStart] = useState(weekStart(today))

  // ── filter state ──────────────────────────────────────────
  const [section, setSection] = useState<Section>('ALL')
  const [rows, setRows] = useState<WageBillRow[]>([])
  const [loading, setLoading] = useState(false)
  const printRef = useRef<HTMLDivElement>(null)

  // ── Bulk pay state ────────────────────────────────────────
  const [showPayModal, setShowPayModal] = useState(false)
  const [payAccounts, setPayAccounts] = useState<PayAccount[]>([])
  const [payAccountId, setPayAccountId] = useState('')
  const [payDate, setPayDate] = useState(today)
  const [bulkWorkers, setBulkWorkers] = useState<BulkPayWorker[]>([])
  const [paying, setPaying] = useState(false)
  const [payToast, setPayToast] = useState<string | null>(null)

  // ── derive range from mode ────────────────────────────────
  function applyMode(m: DateMode) {
    const ws = weekStart(today)
    switch (m) {
      case 'today':         setRangeStart(today); setRangeEnd(today); break
      case 'yesterday':     { const y = addDays(today,-1); setRangeStart(y); setRangeEnd(y); break }
      case 'current_week':  setRangeStart(ws); setRangeEnd(weekEnd(ws)); break
      case 'prev_week':     { const pw = addDays(ws,-7); setRangeStart(pw); setRangeEnd(weekEnd(pw)); break }
      case 'current_month': {
        const [yr,mo] = today.split('-').map(Number)
        setRangeStart(`${yr}-${String(mo).padStart(2,'0')}-01`)
        setRangeEnd(today)
        break
      }
      case 'prev_month': {
        const [yr,mo] = today.split('-').map(Number)
        const pm = mo === 1 ? 12 : mo - 1
        const py = mo === 1 ? yr - 1 : yr
        setRangeStart(`${py}-${String(pm).padStart(2,'0')}-01`)
        const lastDay = new Date(yr, mo - 1, 0).getDate()
        setRangeEnd(`${py}-${String(pm).padStart(2,'0')}-${lastDay}`)
        break
      }
      case 'custom':
        setRangeStart(customStart); setRangeEnd(customEnd); break
    }
    setMode(m)
    setCurWeekStart(ws)
  }

  // ── Load data ────────────────────────────────────────────
  const load = useCallback(async (start: string, end: string, sec: Section) => {
    setLoading(true)
    // For weekly mode, fetch by week boundaries
    // For custom range, fetch all weeks that overlap the range
    const ws = weekStart(start)
    const we = weekEnd(weekStart(end))

    const { data } = await supabase
      .from('v_weekly_wage_bill')
      .select('*')
      .gte('week_start', ws)
      .lte('week_end', we)
      .order('section', { ascending: true })
      .order('worker_name', { ascending: true })

    let filtered = (data ?? []) as WageBillRow[]
    if (sec !== 'ALL') {
      filtered = filtered.filter(r => r.section === sec)
    }
    setRows(filtered.map(r => ({
      ...r,
      full_attendance_wage: Number(r.full_attendance_wage ?? 0),
      daily_rate: Number(r.daily_rate ?? 0),
      sat_minutes: Number(r.sat_minutes ?? 0),
      sun_minutes: Number(r.sun_minutes ?? 0),
      mon_minutes: Number(r.mon_minutes ?? 0),
      tue_minutes: Number(r.tue_minutes ?? 0),
      wed_minutes: Number(r.wed_minutes ?? 0),
      thu_minutes: Number(r.thu_minutes ?? 0),
      fri_minutes: Number(r.fri_minutes ?? 0),
      total_days: Number(r.total_days ?? 0),
      total_minutes: Number(r.total_minutes ?? 0),
      regular_minutes: Number(r.regular_minutes ?? 0),
      overtime_minutes: Number(r.overtime_minutes ?? 0),
      attendance_equiv: Number(r.attendance_equiv ?? 0),
      regular_wage: Number(r.regular_wage ?? 0),
      overtime_wage: Number(r.overtime_wage ?? 0),
      bonus: Number(r.bonus ?? 0),
      gross_wage: Number(r.gross_wage ?? 0),
      advance_deduction: Number(r.advance_deduction ?? 0),
      other_deductions: Number(r.other_deductions ?? 0),
      net_payable: Number(r.net_payable ?? 0),
      total_paid: Number(r.total_paid ?? 0),
      outstanding: Number(r.outstanding ?? 0),
      advance_balance_total: Number(r.advance_balance_total ?? 0),
    })))
    setLoading(false)
  }, [])

  useEffect(() => {
    load(rangeStart, rangeEnd, section)
  }, [rangeStart, rangeEnd, section, load])

  // ── Computed summary ──────────────────────────────────────
  const summary = rows.reduce<Summary>((s, r) => ({
    worker_count: s.worker_count + 1,
    total_working_days: s.total_working_days + r.total_days,
    total_worked_minutes: s.total_worked_minutes + r.total_minutes,
    total_regular_minutes: s.total_regular_minutes + r.regular_minutes,
    total_overtime_minutes: s.total_overtime_minutes + r.overtime_minutes,
    total_regular_wages: s.total_regular_wages + r.regular_wage,
    total_overtime_wages: s.total_overtime_wages + r.overtime_wage,
    total_bonus: s.total_bonus + r.bonus,
    total_gross_wages: s.total_gross_wages + r.gross_wage,
    total_advance_deductions: s.total_advance_deductions + r.advance_deduction,
    total_net_payable: s.total_net_payable + r.net_payable,
    total_paid: s.total_paid + r.total_paid,
    total_outstanding: s.total_outstanding + r.outstanding,
    gi_gross: s.gi_gross + (r.section === 'GI_PRODUCTION' ? r.gross_wage : 0),
    bhatti_gross: s.bhatti_gross + (r.section === 'BHATTI' ? r.gross_wage : 0),
  }), emptySummary())

  // ── Week navigation (weekly mode only) ───────────────────
  function prevWeek() {
    const nws = addDays(rangeStart, -7)
    setRangeStart(nws); setRangeEnd(weekEnd(nws))
  }
  function nextWeek() {
    const nws = addDays(rangeStart, 7)
    if (nws <= today) { setRangeStart(nws); setRangeEnd(weekEnd(nws)) }
  }
  const isWeekMode = mode === 'current_week' || mode === 'prev_week'

  // ── Export Excel ──────────────────────────────────────────
  function exportExcel() {
    const main = rows.map((r, i) => ({
      'ক্রমিক': i + 1,
      'শ্রমিক নাম': r.worker_name,
      'বিভাগ': SECTION_LABELS[r.section] ?? r.section,
      'সপ্তাহ': fmtWeek(r.week_start),
      'ডিফল্ট ঘণ্টা': r.default_duty_minutes / 60,
      'পূর্ণ হাজিরা মজুরি': r.full_attendance_wage,
      'শনি (মিনিট)': r.sat_minutes,
      'রবি (মিনিট)': r.sun_minutes,
      'সোম (মিনিট)': r.mon_minutes,
      'মঙ্গল (মিনিট)': r.tue_minutes,
      'বুধ (মিনিট)': r.wed_minutes,
      'বৃহ (মিনিট)': r.thu_minutes,
      'শুক্র (মিনিট)': r.fri_minutes,
      'মোট দিন': r.total_days,
      'মোট ঘণ্টা': (r.total_minutes / 60).toFixed(2),
      'নিয়মিত ঘণ্টা': (r.regular_minutes / 60).toFixed(2),
      'ওভারটাইম ঘণ্টা': (r.overtime_minutes / 60).toFixed(2),
      'হাজিরা সমতুল্য': r.attendance_equiv.toFixed(4),
      'নিয়মিত মজুরি': r.regular_wage,
      'ওভারটাইম মজুরি': r.overtime_wage,
      'বোনাস': r.bonus,
      'মোট অর্জিত মজুরি': r.gross_wage,
      'অগ্রিম কর্তন': r.advance_deduction,
      'অন্য কর্তন': r.other_deductions,
      'নেট প্রদেয়': r.net_payable,
      'পরিশোধিত': r.total_paid,
      'বকেয়া': r.outstanding,
      'সঞ্চিত অগ্রিম ব্যালেন্স': r.advance_balance_total,
      'পরিশোধ অবস্থা': r.payment_status,
    }))

    const summarySheet = [
      { 'বিবরণ': 'মোট শ্রমিক',          'পরিমাণ': summary.worker_count },
      { 'বিবরণ': 'মোট কর্মদিন',         'পরিমাণ': summary.total_working_days },
      { 'বিবরণ': 'মোট কর্মঘণ্টা',       'পরিমাণ': (summary.total_worked_minutes/60).toFixed(2) },
      { 'বিবরণ': 'মোট নিয়মিত ঘণ্টা',  'পরিমাণ': (summary.total_regular_minutes/60).toFixed(2) },
      { 'বিবরণ': 'মোট ওভারটাইম ঘণ্টা', 'পরিমাণ': (summary.total_overtime_minutes/60).toFixed(2) },
      { 'বিবরণ': 'মোট নিয়মিত মজুরি',  'পরিমাণ': summary.total_regular_wages },
      { 'বিবরণ': 'মোট ওভারটাইম মজুরি', 'পরিমাণ': summary.total_overtime_wages },
      { 'বিবরণ': 'মোট বোনাস',           'পরিমাণ': summary.total_bonus },
      { 'বিবরণ': 'মোট অর্জিত মজুরি',   'পরিমাণ': summary.total_gross_wages },
      { 'বিবরণ': 'মোট অগ্রিম কর্তন',   'পরিমাণ': summary.total_advance_deductions },
      { 'বিবরণ': 'মোট নেট প্রদেয়',     'পরিমাণ': summary.total_net_payable },
      { 'বিবরণ': 'পরিশোধিত',            'পরিমাণ': summary.total_paid },
      { 'বিবরণ': 'অপরিশোধিত',           'পরিমাণ': summary.total_outstanding },
      { 'বিবরণ': 'GI শ্রমিক খরচ',       'পরিমাণ': summary.gi_gross },
      { 'বিবরণ': 'ভাট্টি শ্রমিক খরচ',   'পরিমাণ': summary.bhatti_gross },
    ]

    exportToExcelMultiSheet([
      { name: 'মজুরি বিল', data: main },
      { name: 'সারসংক্ষেপ', data: summarySheet },
    ], `মজুরি-বিল-${rangeStart}`)
  }

  // ── Print ─────────────────────────────────────────────────
  function handlePrint() {
    window.print()
  }

  // ── Bulk pay ──────────────────────────────────────────────
  async function openPayModal() {
    // Fetch payment accounts
    const { data: accs } = await supabase
      .from('payment_accounts')
      .select('id, name, type')
      .eq('status', 'active')
      .order('name')
    setPayAccounts((accs ?? []) as PayAccount[])
    setPayAccountId((accs?.[0]?.id) ?? '')
    setPayDate(today)

    // Build unpaid workers list — fetch party_id from workers table
    const unpaid = rows.filter(r => r.outstanding > 0.01)
    if (unpaid.length === 0) return

    const workerIds = [...new Set(unpaid.map(r => r.worker_id))]
    const { data: wData } = await supabase
      .from('workers')
      .select('id, party_id')
      .in('id', workerIds)
    const partyMap = Object.fromEntries((wData ?? []).map((w: any) => [w.id, w.party_id]))

    setBulkWorkers(unpaid.map(r => ({
      worker_id: r.worker_id,
      party_id: partyMap[r.worker_id] ?? '',
      worker_name: r.worker_name,
      week_start: r.week_start,
      week_end: r.week_end,
      outstanding: r.outstanding,
      advance_balance: r.advance_balance_total,
      advance_deduction: 0,
      selected: true,
    })))
    setShowPayModal(true)
  }

  async function confirmBulkPay() {
    if (!payAccountId) return
    const toPay = bulkWorkers.filter(w => w.selected && w.party_id)
    if (toPay.length === 0) return
    setPaying(true)

    // Build both wage_payment and worker_advance_adjustment inserts
    const inserts: object[] = []
    for (const w of toPay) {
      const deduction  = Math.min(Math.round(w.advance_deduction * 100) / 100, w.advance_balance, w.outstanding)
      const cashAmount = Math.round((w.outstanding - deduction) * 100) / 100
      const ref        = `${w.week_start}/${w.week_end}`
      const descSuffix = `${w.worker_name} (${fmtDate(w.week_start)} – ${fmtDate(w.week_end)})`

      // Advance recovery (non-cash) — no payment_account_id
      if (deduction > 0) {
        inserts.push({
          entry_date:  payDate,
          entry_type:  'worker_advance_adjustment',
          party_id:    w.party_id,
          amount_input: deduction,
          reference:   ref,
          description: `অগ্রিম কর্তন — ${descSuffix}`,
          created_by:  profile!.id,
          status:      'posted',
        })
      }

      // Cash wage payment
      if (cashAmount > 0) {
        inserts.push({
          entry_date:          payDate,
          entry_type:          'wage_payment',
          party_id:            w.party_id,
          amount_input:        cashAmount,
          payment_account_id:  payAccountId,
          reference:           ref,
          description:         `সাপ্তাহিক মজুরি — ${descSuffix}`,
          created_by:          profile!.id,
          status:              'posted',
        })
      }
    }

    const { error } = await supabase.from('transactions').insert(inserts)
    setPaying(false)
    if (error) {
      setPayToast('পরিশোধ ব্যর্থ হয়েছে: ' + error.message)
      setTimeout(() => setPayToast(null), 4000)
      return
    }
    setShowPayModal(false)
    setPayToast(`${toPay.length} জন শ্রমিককে সফলভাবে পরিশোধ করা হয়েছে`)
    setTimeout(() => setPayToast(null), 4000)
    load(rangeStart, rangeEnd, section)
  }

  const bulkTotalAdvance = bulkWorkers.filter(w => w.selected).reduce((s, w) =>
    s + Math.min(w.advance_deduction, w.advance_balance, w.outstanding), 0)
  const bulkTotal = bulkWorkers.filter(w => w.selected).reduce((s, w) =>
    s + Math.max(0, w.outstanding - Math.min(w.advance_deduction, w.advance_balance, w.outstanding)), 0)
  const unpaidCount = rows.filter(r => r.outstanding > 0.01).length

  // ── Render ────────────────────────────────────────────────
  const sections = section === 'ALL'
    ? ['GI_PRODUCTION', 'BHATTI', 'ADMIN', 'অজানা']
    : [section]

  return (
    <MobileLayout>
      <div ref={printRef}>
        {/* ── Header ── */}
        <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10 print:static print:bg-white print:text-black">
          <button onClick={() => navigate(-1)} className="text-white/70 active:text-white print:hidden">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-bold print:text-xl">সাপ্তাহিক মজুরি বিল</h1>
            <p className="text-xs text-blue-200 print:text-gray-600">{fmtWeek(rangeStart)}</p>
          </div>
        </div>

        {/* ── Date mode selector ── */}
        <div className="bg-white border-b border-gray-200 px-3 py-2 print:hidden">
          <div className="flex flex-wrap gap-1.5 mb-2">
            {([
              ['today','আজকে'], ['yesterday','গতকাল'],
              ['current_week','চলতি সপ্তাহ'], ['prev_week','আগের সপ্তাহ'],
              ['current_month','চলতি মাস'], ['prev_month','আগের মাস'],
              ['custom','কাস্টম'],
            ] as [DateMode, string][]).map(([m, l]) => (
              <button key={m}
                onClick={() => applyMode(m)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  mode === m ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-600'
                }`}
              >{l}</button>
            ))}
          </div>

          {mode === 'custom' && (
            <div className="mb-2 space-y-1.5">
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="text-[10px] text-gray-400 mb-0.5 block">শুরু (শনিবার)</label>
                  <input type="date" value={customStart}
                    onChange={e => {
                      const val = e.target.value
                      if (!val) return
                      const dow = new Date(val + 'T00:00:00').getDay() // 0=Sun..6=Sat
                      if (dow === 6) { setCustomStart(val) }
                    }}
                    className={`w-full border rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-blue-400 ${
                      customStart && new Date(customStart + 'T00:00:00').getDay() !== 6
                        ? 'border-red-400 bg-red-50'
                        : 'border-gray-200'
                    }`}
                  />
                  {customStart && new Date(customStart + 'T00:00:00').getDay() !== 6 && (
                    <p className="text-[10px] text-red-500 mt-0.5">শনিবার বেছে নিন</p>
                  )}
                </div>
                <span className="self-center text-gray-400 text-xs mt-4">–</span>
                <div className="flex-1">
                  <label className="text-[10px] text-gray-400 mb-0.5 block">শেষ (শুক্রবার)</label>
                  <input type="date" value={customEnd}
                    onChange={e => {
                      const val = e.target.value
                      if (!val) return
                      const dow = new Date(val + 'T00:00:00').getDay()
                      if (dow === 5) { setCustomEnd(val) }
                    }}
                    className={`w-full border rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-blue-400 ${
                      customEnd && new Date(customEnd + 'T00:00:00').getDay() !== 5
                        ? 'border-red-400 bg-red-50'
                        : 'border-gray-200'
                    }`}
                  />
                  {customEnd && new Date(customEnd + 'T00:00:00').getDay() !== 5 && (
                    <p className="text-[10px] text-red-500 mt-0.5">শুক্রবার বেছে নিন</p>
                  )}
                </div>
              </div>
              <button
                onClick={() => {
                  const startOk = customStart && new Date(customStart + 'T00:00:00').getDay() === 6
                  const endOk   = customEnd   && new Date(customEnd   + 'T00:00:00').getDay() === 5
                  if (startOk && endOk) { setRangeStart(customStart); setRangeEnd(customEnd) }
                }}
                disabled={
                  !customStart || !customEnd ||
                  new Date(customStart + 'T00:00:00').getDay() !== 6 ||
                  new Date(customEnd   + 'T00:00:00').getDay() !== 5
                }
                className="w-full py-1.5 bg-blue-700 text-white text-xs rounded-lg disabled:opacity-40"
              >দেখুন</button>
            </div>
          )}

          {/* Week nav + Section filter */}
          <div className="flex items-center gap-2">
            {isWeekMode && (
              <>
                <button onClick={prevWeek}
                  className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center active:bg-gray-200">
                  <svg className="w-4 h-4 text-gray-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <button onClick={nextWeek}
                  disabled={addDays(rangeStart,7) > today}
                  className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center active:bg-gray-200 disabled:opacity-30">
                  <svg className="w-4 h-4 text-gray-600" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </>
            )}
            <div className="flex gap-1 ml-auto">
              {(['ALL','GI_PRODUCTION','BHATTI'] as Section[]).map(s => (
                <button key={s}
                  onClick={() => setSection(s)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                    section === s ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {s === 'ALL' ? 'সব' : SECTION_LABELS[s] ?? s}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── Summary cards ── */}
        <div className="bg-blue-50 border-b border-blue-100 px-3 py-3 print:bg-white">
          <div className="grid grid-cols-2 gap-2 mb-2">
            <SumCard label="মোট অর্জিত মজুরি" value={formatBDT(summary.total_gross_wages)} color="blue" />
            <SumCard label="নেট প্রদেয়" value={formatBDT(summary.total_net_payable)} color="green" />
            <SumCard label="পরিশোধিত" value={formatBDT(summary.total_paid)} color="teal" />
            <SumCard label="অপরিশোধিত" value={formatBDT(summary.total_outstanding)} color="red" />
            {rows.reduce((s,r)=>s+r.advance_balance_total,0) > 0.01 && (
              <SumCard label="মোট অগ্রিম বাকি" value={formatBDT(rows.reduce((s,r)=>s+r.advance_balance_total,0))} color="orange" />
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <MiniStat label="শ্রমিক" value={`${summary.worker_count} জন`} />
            <MiniStat label="কর্মদিন" value={`${summary.total_working_days.toFixed(1)}`} />
            <MiniStat label="কর্মঘণ্টা" value={minToHour(summary.total_worked_minutes)} />
            <MiniStat label="নিয়মিত ঘণ্টা" value={minToHour(summary.total_regular_minutes)} />
            <MiniStat label="ওভারটাইম ঘণ্টা" value={minToHour(summary.total_overtime_minutes)} />
            <MiniStat label="অগ্রিম কর্তন" value={formatBDT(summary.total_advance_deductions)} />
          </div>
          {section === 'ALL' && (summary.gi_gross > 0 || summary.bhatti_gross > 0) && (
            <div className="flex gap-2 mt-2">
              <div className="flex-1 bg-white rounded-xl p-2 text-xs">
                <p className="text-gray-500">GI শ্রমিক খরচ</p>
                <p className="font-bold text-gray-800">{formatBDT(summary.gi_gross)}</p>
              </div>
              <div className="flex-1 bg-white rounded-xl p-2 text-xs">
                <p className="text-gray-500">ভাট্টি শ্রমিক খরচ</p>
                <p className="font-bold text-gray-800">{formatBDT(summary.bhatti_gross)}</p>
              </div>
            </div>
          )}
        </div>

        {/* ── Action buttons ── */}
        <div className="bg-white border-b border-gray-200 px-3 py-2 flex gap-2 print:hidden flex-wrap">
          <button onClick={() => navigate(`/entry/daily-attendance`)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white text-xs font-medium rounded-lg active:opacity-80">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            হাজিরা
          </button>
          {isAdmin && unpaidCount > 0 && (
            <button onClick={openPayModal}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 text-white text-xs font-semibold rounded-lg active:opacity-80">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a5 5 0 00-10 0v2M5 9h14l1 11H4L5 9z" />
              </svg>
              সবার বকেয়া পরিশোধ ({unpaidCount} জন)
            </button>
          )}
          <button onClick={exportExcel}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg active:opacity-80">
            Excel
          </button>
          <button onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-700 text-white text-xs font-medium rounded-lg active:opacity-80">
            প্রিন্ট
          </button>
        </div>

        {/* ── Worker table ── */}
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">এই সময়কালে কোনো হাজিরা ডেটা নেই</p>
            <button
              onClick={() => navigate('/entry/daily-attendance')}
              className="mt-4 px-4 py-2 bg-blue-700 text-white text-xs rounded-xl"
            >
              হাজিরা দিন
            </button>
          </div>
        ) : (
          <div className="pb-6">
            {/* Print header */}
            <div className="hidden print:block px-4 py-4 border-b">
              <h2 className="text-xl font-bold text-center">AMA METAL — সাপ্তাহিক মজুরি বিল</h2>
              <p className="text-center text-sm text-gray-600">{fmtWeek(rangeStart)}</p>
              <p className="text-center text-xs text-gray-500">
                {section === 'ALL' ? 'সব বিভাগ' : SECTION_LABELS[section]}
              </p>
            </div>

            {sections.map(sec => {
              const secRows = rows.filter(r => r.section === sec || (sec === 'অজানা' && !r.section))
              if (secRows.length === 0) return null
              const secGross = secRows.reduce((s, r) => s + r.gross_wage, 0)
              const secNet   = secRows.reduce((s, r) => s + r.net_payable, 0)
              const secPaid  = secRows.reduce((s, r) => s + r.total_paid, 0)
              const secOuts  = secRows.reduce((s, r) => s + r.outstanding, 0)

              return (
                <div key={sec} className="mt-3">
                  {/* Section header */}
                  <div className="px-4 py-2 bg-gray-100 flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-700 uppercase tracking-wide">
                      {SECTION_LABELS[sec] ?? sec}
                    </span>
                    <span className="text-xs text-gray-500">
                      {secRows.length} জন · {formatBDT(secGross)}
                    </span>
                  </div>

                  {/* Horizontal scroll table */}
                  <div className="overflow-x-auto">
                    <table className="text-[11px] min-w-[900px] w-full print:text-[9px] print:min-w-0">
                      <thead className="bg-blue-800 text-white">
                        <tr>
                          <th className="px-2 py-2 text-left sticky left-0 bg-blue-800 z-10">#</th>
                          <th className="px-2 py-2 text-left sticky left-7 bg-blue-800 z-10 min-w-[120px]">নাম ↗</th>
                          <th className="px-2 py-2 text-center">ডিফল্ট ঘণ্টা</th>
                          <th className="px-2 py-2 text-right">পূর্ণ মজুরি</th>
                          {DAY_LABELS.map(d => (
                            <th key={d} className="px-2 py-2 text-center">{d}</th>
                          ))}
                          <th className="px-2 py-2 text-center">দিন</th>
                          <th className="px-2 py-2 text-center">ঘণ্টা</th>
                          <th className="px-2 py-2 text-center">নিয়মিত ঘণ্টা</th>
                          <th className="px-2 py-2 text-center">OT ঘণ্টা</th>
                          <th className="px-2 py-2 text-center">সমতুল্য</th>
                          <th className="px-2 py-2 text-right">নিয়মিত মজুরি</th>
                          <th className="px-2 py-2 text-right">OT মজুরি</th>
                          <th className="px-2 py-2 text-right">বোনাস</th>
                          <th className="px-2 py-2 text-right font-bold">মোট মজুরি</th>
                          <th className="px-2 py-2 text-right">অগ্রিম বাকি</th>
                          <th className="px-2 py-2 text-right">অগ্রিম কর্তন</th>
                          <th className="px-2 py-2 text-right">নেট প্রদেয়</th>
                          <th className="px-2 py-2 text-right">পরিশোধিত</th>
                          <th className="px-2 py-2 text-right">বকেয়া</th>
                          <th className="px-2 py-2 text-center">অবস্থা</th>
                          <th className="px-2 py-2 text-center print:w-24">স্বাক্ষর</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {secRows.map((r, i) => (
                          <tr key={`${r.worker_id}-${r.week_start}`}
                            className="hover:bg-blue-50 even:bg-gray-50/50">
                            <td className="px-2 py-2 text-gray-400 sticky left-0 bg-inherit z-10">{i + 1}</td>
                            <td className="px-2 py-2 sticky left-7 bg-inherit z-10">
                              <button
                                onClick={() => navigate(`/ledger/workers/${r.worker_id}`)}
                                className="font-semibold text-blue-700 hover:underline text-left"
                              >
                                {r.worker_name}
                              </button>
                              {rows.filter(x => x.worker_id === r.worker_id).length > 1 && (
                                <div className="text-[9px] text-blue-500">{fmtDate(r.week_start)}</div>
                              )}
                            </td>
                            <td className="px-2 py-2 text-center text-gray-600">{r.default_duty_minutes / 60}h</td>
                            <td className="px-2 py-2 text-right text-gray-600">{formatBDT(r.full_attendance_wage)}</td>
                            {DAY_KEYS.map((dk, di) => (
                              <td key={di} className={`px-2 py-2 text-center ${
                                (r[dk] as number) > 0 ? 'text-green-700 font-medium' : 'text-gray-300'
                              }`}>
                                {(r[dk] as number) > 0 ? minToHour(r[dk] as number) : '—'}
                              </td>
                            ))}
                            <td className="px-2 py-2 text-center font-medium">{r.total_days.toFixed(1)}</td>
                            <td className="px-2 py-2 text-center">{minToHour(r.total_minutes)}</td>
                            <td className="px-2 py-2 text-center">{minToHour(r.regular_minutes)}</td>
                            <td className={`px-2 py-2 text-center ${r.overtime_minutes > 0 ? 'text-orange-600 font-medium' : 'text-gray-300'}`}>
                              {r.overtime_minutes > 0 ? minToHour(r.overtime_minutes) : '—'}
                            </td>
                            <td className="px-2 py-2 text-center">{r.attendance_equiv.toFixed(2)}</td>
                            <td className="px-2 py-2 text-right">{formatBDT(r.regular_wage)}</td>
                            <td className={`px-2 py-2 text-right ${r.overtime_wage > 0 ? 'text-orange-600' : 'text-gray-300'}`}>
                              {r.overtime_wage > 0 ? formatBDT(r.overtime_wage) : '—'}
                            </td>
                            <td className={`px-2 py-2 text-right ${r.bonus > 0 ? 'text-blue-700' : 'text-gray-300'}`}>
                              {r.bonus > 0 ? formatBDT(r.bonus) : '—'}
                            </td>
                            <td className="px-2 py-2 text-right font-bold text-blue-800">{formatBDT(r.gross_wage)}</td>
                            <td className={`px-2 py-2 text-right font-semibold ${r.advance_balance_total > 0.01 ? 'text-orange-600' : 'text-gray-300'}`}>
                              {r.advance_balance_total > 0.01 ? formatBDT(r.advance_balance_total) : '—'}
                            </td>
                            <td className={`px-2 py-2 text-right ${r.advance_deduction > 0 ? 'text-red-600' : 'text-gray-300'}`}>
                              {r.advance_deduction > 0 ? formatBDT(r.advance_deduction) : '—'}
                            </td>
                            <td className="px-2 py-2 text-right font-semibold text-gray-800">{formatBDT(r.net_payable)}</td>
                            <td className={`px-2 py-2 text-right ${r.total_paid > 0 ? 'text-green-700' : 'text-gray-300'}`}>
                              {r.total_paid > 0 ? formatBDT(r.total_paid) : '—'}
                            </td>
                            <td className={`px-2 py-2 text-right font-semibold ${r.outstanding > 0.01 ? 'text-red-600' : r.outstanding < -0.01 ? 'text-green-700' : 'text-gray-400'}`}>
                              {Math.abs(r.outstanding) > 0.01 ? formatBDT(Math.abs(r.outstanding)) : '০'}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <span className={`inline-block px-1.5 py-0.5 rounded-full text-[9px] font-medium ${
                                (r.payment_status === 'paid'   || r.payment_status === 'সম্পূর্ণ পরিশোধ') ? 'bg-green-100 text-green-700' :
                                (r.payment_status === 'partial'|| r.payment_status === 'আংশিক পরিশোধ')   ? 'bg-yellow-100 text-yellow-700' :
                                (r.payment_status === 'unpaid' || r.payment_status === 'অপরিশোধিত')       ? 'bg-red-100 text-red-600' :
                                'bg-gray-100 text-gray-500'
                              }`}>
                                {r.payment_status === 'paid'    ? 'সম্পূর্ণ পরিশোধ' :
                                 r.payment_status === 'partial' ? 'আংশিক পরিশোধ' :
                                 r.payment_status === 'unpaid'  ? 'অপরিশোধিত' :
                                 r.payment_status}
                              </span>
                            </td>
                            <td className="px-2 py-2 print:border-b print:border-gray-400 print:min-h-6"></td>
                          </tr>
                        ))}
                        {/* Section subtotal */}
                        <tr className="bg-blue-50 font-bold text-xs">
                          <td colSpan={13} className="px-3 py-2 text-right text-gray-600">
                            উপমোট ({secRows.length} জন)
                          </td>
                          <td className="px-2 py-2 text-right text-blue-800">{formatBDT(secGross)}</td>
                          <td className="px-2 py-2 text-right text-orange-600">
                            {secRows.reduce((s,r)=>s+r.advance_balance_total,0) > 0
                              ? formatBDT(secRows.reduce((s,r)=>s+r.advance_balance_total,0)) : '—'}
                          </td>
                          <td className="px-2 py-2 text-right text-red-600">
                            {secRows.reduce((s,r)=>s+r.advance_deduction,0) > 0
                              ? formatBDT(secRows.reduce((s,r)=>s+r.advance_deduction,0)) : '—'}
                          </td>
                          <td className="px-2 py-2 text-right">{formatBDT(secNet)}</td>
                          <td className="px-2 py-2 text-right text-green-700">{formatBDT(secPaid)}</td>
                          <td className="px-2 py-2 text-right text-red-700">{formatBDT(secOuts)}</td>
                          <td colSpan={2}></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}

            {/* Grand total */}
            <div className="mx-3 mt-3 bg-blue-800 text-white rounded-2xl p-4 text-sm print:rounded-none">
              <p className="text-xs text-blue-200 mb-2 uppercase tracking-wide">গ্র্যান্ড টোটাল</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                <GrandRow label="মোট অর্জিত মজুরি" value={formatBDT(summary.total_gross_wages)} bold />
                <GrandRow label="মোট নেট প্রদেয়" value={formatBDT(summary.total_net_payable)} bold />
                <GrandRow label="পরিশোধিত" value={formatBDT(summary.total_paid)} />
                <GrandRow label="অপরিশোধিত" value={formatBDT(summary.total_outstanding)} />
                <GrandRow label="নিয়মিত মজুরি" value={formatBDT(summary.total_regular_wages)} />
                <GrandRow label="ওভারটাইম মজুরি" value={formatBDT(summary.total_overtime_wages)} />
              </div>
            </div>

            {/* Print footer */}
            <div className="hidden print:flex justify-between px-4 mt-8 text-xs text-gray-600">
              <div className="text-center border-t border-gray-400 pt-1 w-32">প্রস্তুতকারী</div>
              <div className="text-center border-t border-gray-400 pt-1 w-32">যাচাইকারী</div>
              <div className="text-center border-t border-gray-400 pt-1 w-32">অনুমোদনকারী</div>
            </div>
          </div>
        )}
      </div>

      {/* ── Bulk Pay Modal ── */}
      {showPayModal && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 print:hidden">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90vh] flex flex-col">
            {/* Modal header */}
            <div className="flex items-center justify-between px-4 py-4 border-b border-gray-100">
              <div>
                <p className="font-bold text-gray-800">সাপ্তাহিক মজুরি পরিশোধ</p>
                <p className="text-xs text-gray-500 mt-0.5">{fmtWeek(rangeStart)}</p>
              </div>
              <button onClick={() => setShowPayModal(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-gray-100 text-gray-500 active:bg-gray-200">
                ✕
              </button>
            </div>

            {/* Account + date */}
            <div className="px-4 py-3 border-b border-gray-100 space-y-2">
              <div>
                <label className="text-xs text-gray-500 font-medium">পেমেন্ট অ্যাকাউন্ট</label>
                <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
                  value={payAccountId}
                  onChange={e => setPayAccountId(e.target.value)}>
                  {payAccounts.map(a => (
                    <option key={a.id} value={a.id}>{a.name} ({a.type === 'cash' ? 'নগদ' : 'ব্যাংক'})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 font-medium">তারিখ</label>
                <input type="date" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                  value={payDate}
                  onChange={e => setPayDate(e.target.value)} />
              </div>
            </div>

            {/* Worker list */}
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <p className="text-[10px] text-gray-400 uppercase tracking-wide mb-2">শ্রমিক তালিকা — আনচেক করলে বাদ যাবে</p>
              <div className="space-y-2">
                {bulkWorkers.map((w, i) => {
                  const cappedDed = Math.min(w.advance_deduction, w.advance_balance, w.outstanding)
                  const netCash   = Math.max(0, w.outstanding - cappedDed)
                  return (
                    <div key={`${w.worker_id}-${w.week_start}`}
                      className={`rounded-xl border p-3 ${w.selected ? 'border-blue-200 bg-blue-50/40' : 'border-gray-100 bg-gray-50 opacity-60'}`}>
                      {/* Top row: checkbox + name + outstanding */}
                      <label className="flex items-center gap-2 cursor-pointer mb-2">
                        <input type="checkbox" className="w-4 h-4 accent-blue-700 flex-shrink-0"
                          checked={w.selected}
                          onChange={e => {
                            const updated = [...bulkWorkers]
                            updated[i] = { ...w, selected: e.target.checked }
                            setBulkWorkers(updated)
                          }} />
                        <span className="flex-1 text-sm font-semibold text-gray-800 truncate">{w.worker_name}</span>
                        <span className="text-xs text-gray-500">বকেয়া: <span className="font-bold text-red-600">{formatBDT(w.outstanding)}</span></span>
                      </label>

                      {/* Advance row (only if there's an outstanding advance) */}
                      {w.advance_balance > 0.01 && w.selected && (
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11px] text-orange-700 flex-shrink-0">
                            অগ্রিম বাকি: <span className="font-semibold">{formatBDT(w.advance_balance)}</span>
                          </span>
                          <span className="text-[11px] text-gray-400 flex-shrink-0">— কর্তন:</span>
                          <input
                            type="number"
                            min={0}
                            max={Math.min(w.advance_balance, w.outstanding)}
                            step={1}
                            value={w.advance_deduction || ''}
                            placeholder="০"
                            onClick={e => e.stopPropagation()}
                            onChange={e => {
                              const val = Math.max(0, Math.min(parseFloat(e.target.value) || 0, w.advance_balance, w.outstanding))
                              const updated = [...bulkWorkers]
                              updated[i] = { ...w, advance_deduction: val }
                              setBulkWorkers(updated)
                            }}
                            className="w-20 border border-orange-300 rounded-lg px-2 py-1 text-xs text-right bg-white focus:outline-none focus:border-orange-500"
                          />
                          {cappedDed > 0 && (
                            <span className="text-[11px] text-green-700 flex-shrink-0 ml-auto">
                              নেট নগদ: <span className="font-semibold">{formatBDT(netCash)}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 py-4 border-t border-gray-100 bg-gray-50 rounded-b-2xl flex-shrink-0">
              <div className="space-y-1 mb-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-600">মোট বকেয়া ({bulkWorkers.filter(w => w.selected).length} জন)</span>
                  <span className="font-semibold text-gray-800">{formatBDT(bulkWorkers.filter(w=>w.selected).reduce((s,w)=>s+w.outstanding,0))}</span>
                </div>
                {bulkTotalAdvance > 0.01 && (
                  <div className="flex justify-between text-orange-700">
                    <span>মোট অগ্রিম কর্তন</span>
                    <span className="font-semibold">− {formatBDT(bulkTotalAdvance)}</span>
                  </div>
                )}
                <div className="flex justify-between text-blue-800 font-bold pt-1 border-t border-gray-200">
                  <span>মোট নগদ প্রদেয়</span>
                  <span className="text-base">{formatBDT(bulkTotal)}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setShowPayModal(false)}
                  className="flex-1 py-2.5 bg-gray-100 text-gray-700 rounded-xl text-sm font-semibold active:opacity-80">
                  বাতিল
                </button>
                <button onClick={confirmBulkPay}
                  disabled={paying || bulkWorkers.filter(w => w.selected).length === 0 || !payAccountId}
                  className="flex-1 py-2.5 bg-blue-700 text-white rounded-xl text-sm font-bold disabled:opacity-50 active:opacity-80">
                  {paying ? 'পরিশোধ হচ্ছে...' : 'নিশ্চিত করুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Toast ── */}
      {payToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white text-xs px-4 py-2.5 rounded-xl shadow-lg print:hidden">
          {payToast}
        </div>
      )}
    </MobileLayout>
  )
}

// ── Sub-components ────────────────────────────────────────────
function SumCard({ label, value, color }: { label: string; value: string; color: string }) {
  const colors: Record<string, string> = {
    blue: 'bg-blue-100 text-blue-800',
    green: 'bg-green-100 text-green-800',
    teal: 'bg-teal-100 text-teal-800',
    red: 'bg-red-100 text-red-700',
    orange: 'bg-orange-100 text-orange-800',
  }
  return (
    <div className={`rounded-xl p-3 ${colors[color] ?? 'bg-gray-100 text-gray-700'}`}>
      <p className="text-[10px] opacity-70 mb-0.5">{label}</p>
      <p className="text-sm font-bold">{value}</p>
    </div>
  )
}
function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white rounded-lg p-2">
      <p className="text-[9px] text-gray-400">{label}</p>
      <p className="text-xs font-semibold text-gray-700">{value}</p>
    </div>
  )
}
function GrandRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <>
      <span className={`text-blue-200 ${bold ? 'font-semibold' : ''}`}>{label}</span>
      <span className={`text-right ${bold ? 'font-bold' : ''}`}>{value}</span>
    </>
  )
}
