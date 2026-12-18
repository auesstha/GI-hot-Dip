import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'

// ── date helpers ─────────────────────────────────────────────
function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function fmt(d: string): string {
  const days = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র', 'শনি']
  const dt = new Date(d + 'T00:00:00')
  const bn = new Date(d).toLocaleDateString('bn-BD', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  })
  return `${days[dt.getDay()]} · ${bn}`
}
function isFriday(d: string): boolean {
  return new Date(d + 'T00:00:00').getDay() === 5
}
function addDays(d: string, n: number): string {
  const dt = new Date(d + 'T00:00:00')
  dt.setDate(dt.getDate() + n)
  return dt.toLocaleDateString('en-CA')
}
function minutesToHours(min: number): string {
  if (!min) return '০'
  const h = Math.floor(min / 60)
  const m = min % 60
  return m === 0 ? `${h}` : `${h}:${String(m).padStart(2, '0')}`
}
function parseOTInput(s: string): number {
  if (!s.trim()) return 0
  if (s.includes(':')) {
    const [h, m] = s.split(':').map(Number)
    return Math.round((h || 0) * 60 + (m || 0))
  }
  const dec = parseFloat(s)
  if (isNaN(dec) || dec < 0) return 0
  return Math.round(dec * 60)
}
// For partial-hours override (less than default duty)
function parseHoursOverride(s: string): number | null {
  if (!s.trim()) return null
  if (s.includes(':')) {
    const [h, m] = s.split(':').map(Number)
    return Math.round((h || 0) * 60 + (m || 0))
  }
  const dec = parseFloat(s)
  if (isNaN(dec)) return null
  return Math.round(dec * 60)
}

// ── types ─────────────────────────────────────────────────────
interface WorkerRow {
  id:                   string
  party_id:             string
  party_name:           string
  section:              string | null
  default_duty_minutes: number
}
interface AttRow {
  is_present:         boolean
  partial_override:   string   // override regular hours if < default (empty = use default)
  ot_input:           string   // overtime hours (empty = 0)
  note:               string
  saved:              boolean
  saving:             boolean
  error:              string | null
}

const DEFAULT_ATT: AttRow = {
  is_present: false, partial_override: '', ot_input: '', note: '',
  saved: false, saving: false, error: null,
}

const SECTION_LABELS: Record<string, string> = {
  GI_PRODUCTION: 'GI',
  BHATTI: 'ভাট্টি',
  ADMIN: 'অ্যাডমিন',
}

export default function DailyAttendance() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { profile } = useAuth()
  const online = useOnline()

  const [date,    setDate]    = useState(params.get('date') ?? todayDhaka())
  const [section, setSection] = useState<'ALL' | 'GI_PRODUCTION' | 'BHATTI'>('ALL')
  const [workers, setWorkers] = useState<WorkerRow[]>([])
  const [attMap,  setAttMap]  = useState<Record<string, AttRow>>({})
  const [loading, setLoading] = useState(true)
  const [batchSaving, setBatchSaving] = useState(false)
  const [batchResult, setBatchResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [closedUpTo,  setClosedUpTo]  = useState<string | null>(null)

  // ── Load workers ────────────────────────────────────────────
  useEffect(() => {
    supabase.from('books_closed').select('closed_up_to')
      .order('closed_up_to', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => { if (data) setClosedUpTo((data as any).closed_up_to) })

    async function loadWorkers() {
      const { data: wData } = await supabase
        .from('workers')
        .select('id, party_id, section, default_duty_minutes')
        .eq('status', 'active')
        .eq('pay_type', 'weekly')
        .order('id')

      const { data: pData } = await supabase
        .from('parties').select('id, name').eq('type', 'worker')

      const partyMap: Record<string, string> = {}
      for (const p of (pData ?? [])) partyMap[p.id] = p.name

      const rows: WorkerRow[] = (wData ?? []).map(w => ({
        id:                   w.id,
        party_id:             w.party_id,
        party_name:           partyMap[w.party_id] ?? '—',
        section:              w.section,
        default_duty_minutes: w.default_duty_minutes ?? 480,
      }))
      rows.sort((a, b) => {
        const sa = a.section ?? 'Z'; const sb = b.section ?? 'Z'
        if (sa !== sb) return sa.localeCompare(sb)
        return a.party_name.localeCompare(b.party_name, 'bn')
      })
      setWorkers(rows)
    }
    loadWorkers()
  }, [])

  // ── Load existing attendance ─────────────────────────────────
  const loadAtt = useCallback(async (d: string) => {
    setLoading(true)
    const { data } = await supabase
      .from('daily_attendance')
      .select('worker_id, is_present, hours_worked_minutes, overtime_minutes, note')
      .eq('attendance_date', d)

    const map: Record<string, AttRow> = {}
    for (const a of (data ?? [])) {
      const defMins = workers.find(w => w.id === a.worker_id)?.default_duty_minutes ?? 480
      const regMins = (a.hours_worked_minutes as number | null) ?? null
      // If hours_worked_minutes differs from default, it was a partial override
      const partialStr = (regMins !== null && regMins !== defMins)
        ? minutesToHours(regMins)
        : ''
      map[a.worker_id as string] = {
        is_present:       Boolean(a.is_present),
        partial_override: partialStr,
        ot_input:         (a.overtime_minutes as number) > 0
                            ? minutesToHours(a.overtime_minutes as number)
                            : '',
        note:             (a.note as string) ?? '',
        saved:            true,
        saving:           false,
        error:            null,
      }
    }
    setAttMap(map)
    setLoading(false)
  }, [workers])

  useEffect(() => { if (workers.length > 0) loadAtt(date) }, [date, workers, loadAtt])

  // ── Helpers ──────────────────────────────────────────────────
  function getRow(id: string): AttRow {
    return attMap[id] ?? DEFAULT_ATT
  }
  function patch(id: string, p: Partial<AttRow>) {
    setAttMap(prev => ({ ...prev, [id]: { ...(prev[id] ?? DEFAULT_ATT), ...p, error: null } }))
  }

  const isLocked  = !!(closedUpTo && date <= closedUpTo)
  const isFuture  = date > todayDhaka()
  const readOnly  = isLocked || isFuture
  const isHoliday = isFriday(date)

  // ── Save single row ──────────────────────────────────────────
  async function saveRow(workerId: string, overrides?: Partial<AttRow>) {
    if (!online || readOnly) return
    let row: AttRow = DEFAULT_ATT
    setAttMap(prev => {
      row = { ...(prev[workerId] ?? DEFAULT_ATT), ...overrides }
      return { ...prev, [workerId]: { ...row, saving: true, error: null } }
    })
    const worker  = workers.find(w => w.id === workerId)
    const defMins = worker?.default_duty_minutes ?? 480

    const regMins = row.is_present
      ? (parseHoursOverride(row.partial_override) ?? defMins)
      : null
    const otMins  = row.is_present ? parseOTInput(row.ot_input) : 0

    try {
      const { error } = await supabase.from('daily_attendance').upsert({
        attendance_date:      date,
        worker_id:            workerId,
        is_present:           row.is_present,
        hours_worked_minutes: regMins,
        overtime_minutes:     otMins,
        note:                 row.note || null,
        created_by:           profile!.id,
        updated_by:           profile!.id,
      }, { onConflict: 'worker_id,attendance_date' })
      if (error) throw error
      patch(workerId, { saved: true, saving: false })
    } catch (e) {
      patch(workerId, { saving: false, error: e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ' })
    }
  }

  // ── Batch save ───────────────────────────────────────────────
  async function saveAll() {
    if (!online || readOnly) return
    setBatchSaving(true); setBatchResult(null)

    const records = filteredWorkers.map(w => {
      const row     = getRow(w.id)
      const regMins = row.is_present ? (parseHoursOverride(row.partial_override) ?? w.default_duty_minutes) : null
      const otMins  = row.is_present ? parseOTInput(row.ot_input) : 0
      return {
        attendance_date:      date,
        worker_id:            w.id,
        is_present:           row.is_present,
        hours_worked_minutes: regMins,
        overtime_minutes:     otMins,
        note:                 row.note || null,
        created_by:           profile!.id,
        updated_by:           profile!.id,
      }
    })

    const { error } = await supabase.from('daily_attendance')
      .upsert(records, { onConflict: 'worker_id,attendance_date' })

    setBatchSaving(false)
    if (error) {
      setBatchResult({ ok: false, msg: `ত্রুটি: ${error.message}` })
    } else {
      setBatchResult({ ok: true, msg: `${filteredWorkers.length} জনের হাজিরা সংরক্ষিত ✓` })
      setAttMap(prev => {
        const next = { ...prev }
        for (const w of filteredWorkers) next[w.id] = { ...getRow(w.id), saved: true, error: null }
        return next
      })
      setTimeout(() => setBatchResult(null), 3500)
    }
  }

  function markAll(present: boolean) {
    setAttMap(prev => {
      const next = { ...prev }
      for (const w of filteredWorkers) next[w.id] = { ...(prev[w.id] ?? DEFAULT_ATT), is_present: present }
      return next
    })
  }

  const filteredWorkers = workers.filter(w => section === 'ALL' || w.section === section)
  const presentCount    = filteredWorkers.filter(w => getRow(w.id).is_present).length
  const totalOTMins     = filteredWorkers.reduce((s, w) => {
    const r = getRow(w.id)
    return s + (r.is_present ? parseOTInput(r.ot_input) : 0)
  }, 0)

  return (
    <div className="min-h-screen bg-gray-50 pb-28">

      {/* ── Header ── */}
      <div className="bg-blue-800 text-white px-4 py-3 flex items-center gap-3 sticky top-0 z-20">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-sm font-bold">দৈনিক হাজিরা</h1>
          <p className="text-[11px] text-blue-200 truncate">{fmt(date)}</p>
        </div>
        <div className="text-right flex-shrink-0">
          <span className="text-sm font-black">{presentCount}</span>
          <span className="text-blue-200 text-xs">/{filteredWorkers.length}</span>
          <p className="text-[10px] text-blue-300">উপস্থিত</p>
        </div>
      </div>

      {/* ── Date nav + filters ── */}
      <div className="bg-white border-b border-gray-200 px-3 py-2 space-y-2">

        {/* Date picker row */}
        <div className="flex items-center gap-1.5">
          <button onClick={() => setDate(d => addDays(d, -1))}
            className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600 active:bg-gray-200">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <input type="date" value={date} max={todayDhaka()}
            onChange={e => setDate(e.target.value)}
            className="flex-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-400"
          />
          <button
            onClick={() => setDate(d => { const n = addDays(d, 1); return n <= todayDhaka() ? n : d })}
            className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600 active:bg-gray-200">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <button onClick={() => setDate(todayDhaka())}
            className="px-2.5 py-1.5 bg-green-100 text-green-700 text-xs font-medium rounded-lg">
            আজ
          </button>
        </div>

        {/* Section filter + mark-all */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['ALL', 'GI_PRODUCTION', 'BHATTI'] as const).map(s => (
            <button key={s} onClick={() => setSection(s)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                section === s ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-600'
              }`}>
              {s === 'ALL' ? 'সব' : SECTION_LABELS[s] ?? s}
            </button>
          ))}
          {!readOnly && (
            <>
              <button onClick={() => markAll(true)}
                className="ml-auto px-2.5 py-1 bg-green-100 text-green-700 text-xs font-semibold rounded-full">
                সবাই উপস্থিত
              </button>
              <button onClick={() => markAll(false)}
                className="px-2.5 py-1 bg-red-50 text-red-600 text-xs font-semibold rounded-full">
                সবাই অনুপস্থিত
              </button>
            </>
          )}
        </div>

        {/* Notices */}
        {isHoliday && (
          <p className="text-xs text-amber-600 bg-amber-50 rounded-lg px-3 py-1.5">
            🕌 শুক্রবার — সাপ্তাহিক ছুটির দিন
          </p>
        )}
        {isLocked && (
          <p className="text-xs text-orange-600 bg-orange-50 rounded-lg px-3 py-1.5">
            🔒 বই বন্ধ ({closedUpTo}) — সম্পাদনা করা যাবে না
          </p>
        )}
        {isFuture && (
          <p className="text-xs text-gray-500 bg-gray-100 rounded-lg px-3 py-1.5">
            ভবিষ্যৎ তারিখে হাজিরা দেওয়া যাবে না
          </p>
        )}

        {/* Summary strip */}
        {!loading && filteredWorkers.length > 0 && (
          <div className="flex gap-3 text-xs text-gray-500 px-1">
            <span>মোট: <b className="text-gray-700">{filteredWorkers.length}</b></span>
            <span>উপস্থিত: <b className="text-green-700">{presentCount}</b></span>
            <span>অনুপস্থিত: <b className="text-red-600">{filteredWorkers.length - presentCount}</b></span>
            {totalOTMins > 0 && (
              <span>ওভারটাইম: <b className="text-orange-600">{minutesToHours(totalOTMins)}h</b></span>
            )}
          </div>
        )}
      </div>

      {/* ── Column headers ── */}
      {!loading && filteredWorkers.length > 0 && (
        <div className="bg-gray-50 border-b border-gray-200 px-4 py-1.5 grid grid-cols-[1.5rem_1fr_3rem_3.5rem_3.5rem_3rem] gap-1.5 items-center">
          <span />
          <span className="text-[10px] font-semibold text-gray-500">নাম / বিভাগ</span>
          <span className="text-[10px] font-semibold text-gray-500 text-center">নিয়মিত</span>
          <span className="text-[10px] font-semibold text-gray-500 text-center">ওভারটাইম</span>
          <span className="text-[10px] font-semibold text-gray-500 text-center">মোট</span>
          <span />
        </div>
      )}

      {/* ── Worker list ── */}
      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredWorkers.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <p className="text-4xl mb-3">👷</p>
          <p className="text-sm">কোনো সাপ্তাহিক শ্রমিক নেই</p>
        </div>
      ) : (
        <div className="bg-white divide-y divide-gray-100">
          {filteredWorkers.map((w, idx) => {
            const row      = getRow(w.id)
            const defMins  = w.default_duty_minutes
            const regMins  = row.is_present
              ? (parseHoursOverride(row.partial_override) ?? defMins)
              : 0
            const otMins   = row.is_present ? parseOTInput(row.ot_input) : 0
            const totalMin = regMins + otMins

            const isPartial = row.is_present && parseHoursOverride(row.partial_override) !== null
              && (parseHoursOverride(row.partial_override) ?? defMins) < defMins

            function toggle() {
              if (readOnly) return
              const next = !row.is_present
              saveRow(w.id, { is_present: next, partial_override: '', ot_input: '' })
            }

            return (
              <div key={w.id}
                className={`px-3 py-2 grid grid-cols-[1.5rem_1fr_3rem_3.5rem_3.5rem_3rem] gap-1.5 items-center transition-colors ${
                  row.is_present ? 'bg-white' : 'bg-gray-50/50'
                }`}
              >
                {/* Checkbox */}
                <button
                  type="button"
                  onClick={toggle}
                  disabled={readOnly}
                  className={`w-6 h-6 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all ${
                    row.is_present
                      ? 'border-green-500 bg-green-500'
                      : 'border-gray-300 bg-white'
                  } ${readOnly ? 'opacity-40 cursor-default' : 'active:scale-90'}`}
                >
                  {row.is_present && (
                    <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </button>

                {/* Name + dept */}
                <div onClick={toggle} className={readOnly ? '' : 'cursor-pointer'}>
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-[10px] text-gray-400">{idx + 1}.</span>
                    <span className={`text-sm font-semibold leading-tight ${row.is_present ? 'text-gray-800' : 'text-gray-400'}`}>
                      {w.party_name}
                    </span>
                    {w.section && (
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                        w.section === 'GI_PRODUCTION'
                          ? 'bg-blue-100 text-blue-700'
                          : w.section === 'BHATTI'
                          ? 'bg-orange-100 text-orange-700'
                          : 'bg-gray-100 text-gray-500'
                      }`}>
                        {SECTION_LABELS[w.section] ?? w.section}
                      </span>
                    )}
                  </div>
                  {row.error && <p className="text-[10px] text-red-500">{row.error}</p>}
                </div>

                {/* Regular hours column — shows default or partial override */}
                <div className="text-center" onClick={e => e.stopPropagation()}>
                  {row.is_present ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.partial_override}
                      placeholder={`${defMins / 60}`}
                      disabled={readOnly}
                      onChange={e => patch(w.id, { partial_override: e.target.value })}
                      onBlur={() => !readOnly && saveRow(w.id)}
                      className={`w-full text-center border rounded-lg px-1 py-1 text-xs focus:outline-none focus:border-blue-400 ${
                        isPartial ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-gray-200'
                      }`}
                      title="নিয়মিত কর্মঘণ্টা (আংশিক দিন হলে পরিবর্তন করুন)"
                    />
                  ) : (
                    <span className="text-[11px] text-gray-300">—</span>
                  )}
                </div>

                {/* Overtime column */}
                <div className="text-center" onClick={e => e.stopPropagation()}>
                  {row.is_present ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.ot_input}
                      placeholder="০"
                      disabled={readOnly}
                      onChange={e => patch(w.id, { ot_input: e.target.value })}
                      onBlur={() => !readOnly && parseOTInput(row.ot_input) > 0 && saveRow(w.id)}
                      className={`w-full text-center border rounded-lg px-1 py-1 text-xs focus:outline-none focus:border-orange-400 ${
                        otMins > 0 ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-gray-200'
                      }`}
                      title="অতিরিক্ত ওভারটাইম ঘণ্টা"
                    />
                  ) : (
                    <span className="text-[11px] text-gray-300">—</span>
                  )}
                </div>

                {/* Total hours */}
                <div className="text-center">
                  {row.is_present ? (
                    <span className={`text-xs font-bold ${
                      otMins > 0 ? 'text-orange-600' : 'text-gray-700'
                    }`}>
                      {minutesToHours(totalMin)}h
                    </span>
                  ) : (
                    <span className="text-[11px] text-gray-300">—</span>
                  )}
                </div>

                {/* Save indicator */}
                <div className="flex items-center justify-center">
                  {row.saving ? (
                    <span className="w-3.5 h-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                  ) : row.is_present && row.saved ? (
                    <span className="text-green-500 text-xs">✓</span>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ── Bottom action bar ── */}
      {!readOnly && !loading && filteredWorkers.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3 z-20">
          {batchResult && (
            <p className={`text-xs text-center mb-2 font-medium ${
              batchResult.ok ? 'text-green-700' : 'text-red-600'
            }`}>{batchResult.msg}</p>
          )}
          {!online && (
            <p className="text-xs text-red-600 text-center mb-2">ইন্টারনেট নেই</p>
          )}
          <div className="flex gap-2">
            <button
              onClick={saveAll}
              disabled={batchSaving || !online}
              className="flex-1 h-11 bg-blue-700 text-white text-sm font-semibold rounded-xl disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {batchSaving
                ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                : `সব সংরক্ষণ (${filteredWorkers.length} জন)`}
            </button>
            <button
              onClick={() => navigate('/payroll/wage-bill')}
              className="h-11 px-4 bg-gray-100 text-gray-700 text-sm font-semibold rounded-xl active:opacity-80"
            >
              মজুরি বিল
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
