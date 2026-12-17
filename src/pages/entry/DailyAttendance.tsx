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
function addDays(d: string, n: number): string {
  const dt = new Date(d + 'T00:00:00')
  dt.setDate(dt.getDate() + n)
  return dt.toLocaleDateString('en-CA')
}
function minutesToDisplay(min: number | null): string {
  if (!min) return ''
  const h = Math.floor(min / 60)
  const m = min % 60
  return m === 0 ? `${h}` : `${h}:${String(m).padStart(2, '0')}`
}
function parseHoursInput(s: string): number | null {
  if (!s.trim()) return null
  if (s.includes(':')) {
    const [h, m] = s.split(':').map(Number)
    return (h || 0) * 60 + (m || 0)
  }
  const dec = parseFloat(s)
  if (isNaN(dec)) return null
  return Math.round(dec * 60)
}

// ── types ─────────────────────────────────────────────────────
interface WorkerRow {
  id: string
  party_id: string
  party_name: string
  section: string | null
  default_duty_minutes: number
}
interface AttRow {
  is_present: boolean
  hours_input: string          // display string for hours input
  note: string
  saved: boolean               // has a DB record for this date
  saving: boolean
  error: string | null
}

const SECTION_LABELS: Record<string, string> = {
  GI_PRODUCTION: 'GI উৎপাদন',
  BHATTI: 'ভাট্টি',
  ADMIN: 'অ্যাডমিন',
}

export default function DailyAttendance() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { profile } = useAuth()
  const online = useOnline()

  const [date, setDate] = useState(params.get('date') ?? todayDhaka())
  const [section, setSection] = useState<'ALL' | 'GI_PRODUCTION' | 'BHATTI'>('ALL')
  const [workers, setWorkers] = useState<WorkerRow[]>([])
  const [attMap, setAttMap] = useState<Record<string, AttRow>>({})
  const [loading, setLoading] = useState(true)
  const [batchSaving, setBatchSaving] = useState(false)
  const [batchResult, setBatchResult] = useState<string | null>(null)
  const [closedUpTo, setClosedUpTo] = useState<string | null>(null)

  // ── Load workers ────────────────────────────────────────────
  useEffect(() => {
    supabase
      .from('books_closed')
      .select('closed_up_to')
      .order('closed_up_to', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setClosedUpTo((data as { closed_up_to: string }).closed_up_to)
      })

    async function loadWorkers() {
      const { data: wData } = await supabase
        .from('workers')
        .select('id, party_id, section, default_duty_minutes')
        .eq('status', 'active')
        .eq('pay_type', 'weekly')
        .order('id')

      const { data: pData } = await supabase
        .from('parties')
        .select('id, name')
        .eq('type', 'worker')

      const partyMap: Record<string, string> = {}
      for (const p of (pData ?? [])) partyMap[p.id] = p.name

      const rows: WorkerRow[] = (wData ?? []).map(w => ({
        id: w.id,
        party_id: w.party_id,
        party_name: partyMap[w.party_id] ?? '—',
        section: w.section,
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

  // ── Load existing attendance for selected date ───────────────
  const loadAttendance = useCallback(async (d: string) => {
    setLoading(true)
    const { data } = await supabase
      .from('daily_attendance')
      .select('worker_id, is_present, hours_worked_minutes, note')
      .eq('attendance_date', d)

    const map: Record<string, AttRow> = {}
    for (const a of (data ?? [])) {
      map[a.worker_id as string] = {
        is_present: Boolean(a.is_present),
        hours_input: minutesToDisplay((a.hours_worked_minutes as number) ?? null),
        note: (a.note as string) ?? '',
        saved: true,
        saving: false,
        error: null,
      }
    }
    setAttMap(map)
    setLoading(false)
  }, [])

  useEffect(() => {
    loadAttendance(date)
  }, [date, loadAttendance])

  // ── Helpers ──────────────────────────────────────────────────
  function getRow(workerId: string): AttRow {
    return attMap[workerId] ?? {
      is_present: false, hours_input: '', note: '', saved: false, saving: false, error: null,
    }
  }

  const DEFAULT_ROW: AttRow = { is_present: false, hours_input: '', note: '', saved: false, saving: false, error: null }

  function updateRow(workerId: string, patch: Partial<AttRow>) {
    setAttMap(prev => ({
      ...prev,
      [workerId]: { ...(prev[workerId] ?? DEFAULT_ROW), ...patch, error: null },
    }))
  }

  const isLocked = !!(closedUpTo && date <= closedUpTo)
  const isFuture = date > todayDhaka()
  const readOnly = isLocked || isFuture

  // ── Save single row ──────────────────────────────────────────
  async function saveRow(workerId: string, overrides?: Partial<AttRow>) {
    if (!online || readOnly) return
    // Merge overrides + saving flag in ONE setAttMap call to avoid stale closure overwrite
    let row: AttRow = DEFAULT_ROW
    setAttMap(prev => {
      row = { ...(prev[workerId] ?? DEFAULT_ROW), ...overrides }
      return {
        ...prev,
        [workerId]: { ...row, saving: true, error: null },
      }
    })
    try {
      const mins = parseHoursInput(row.hours_input)
      const { error } = await supabase.from('daily_attendance').upsert({
        attendance_date: date,
        worker_id: workerId,
        is_present: row.is_present,
        hours_worked_minutes: row.is_present ? mins : null,
        note: row.note || null,
        created_by: profile!.id,
        updated_by: profile!.id,
      }, { onConflict: 'worker_id,attendance_date' })
      if (error) throw error
      updateRow(workerId, { saved: true, saving: false })
    } catch (e: unknown) {
      updateRow(workerId, {
        saving: false,
        error: e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ',
      })
    }
  }

  // ── Batch save all ───────────────────────────────────────────
  async function saveAll() {
    if (!online || readOnly) return
    setBatchSaving(true)
    setBatchResult(null)
    const toSave = filteredWorkers.map(w => {
      const row = getRow(w.id)
      const mins = parseHoursInput(row.hours_input)
      return {
        attendance_date: date,
        worker_id: w.id,
        is_present: row.is_present,
        hours_worked_minutes: row.is_present ? mins : null,
        note: row.note || null,
        created_by: profile!.id,
        updated_by: profile!.id,
      }
    })
    const { error } = await supabase.from('daily_attendance')
      .upsert(toSave, { onConflict: 'worker_id,attendance_date' })
    setBatchSaving(false)
    if (error) {
      setBatchResult(`ত্রুটি: ${error.message}`)
    } else {
      setBatchResult('সংরক্ষিত হয়েছে ✓')
      setAttMap(prev => {
        const next = { ...prev }
        for (const w of filteredWorkers) {
          next[w.id] = { ...getRow(w.id), saved: true, error: null }
        }
        return next
      })
      setTimeout(() => setBatchResult(null), 3000)
    }
  }

  // ── Mark all present / absent ────────────────────────────────
  function markAll(present: boolean) {
    setAttMap(prev => {
      const next = { ...prev }
      for (const w of filteredWorkers) {
        next[w.id] = { ...getRow(w.id), is_present: present }
      }
      return next
    })
  }

  const filteredWorkers = workers.filter(w =>
    section === 'ALL' || w.section === section
  )

  const presentCount = filteredWorkers.filter(w => getRow(w.id).is_present).length

  const inputCls = 'border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:border-blue-400 bg-white'

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-20">
        <button onClick={() => navigate(-1)} className="text-white/70 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold">দৈনিক হাজিরা</h1>
          <p className="text-xs text-blue-200 truncate">{fmt(date)}</p>
        </div>
        <span className="text-xs bg-blue-700 rounded-full px-2 py-0.5">
          {presentCount}/{filteredWorkers.length} জন
        </span>
      </div>

      {/* Date nav + filter */}
      <div className="bg-white border-b border-gray-200 px-3 py-2 space-y-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setDate(d => addDays(d, -1))}
            className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600 active:bg-gray-200"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <input
            type="date"
            value={date}
            max={todayDhaka()}
            onChange={e => setDate(e.target.value)}
            className="flex-1 border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-400"
          />
          <button
            onClick={() => setDate(d => { const n = addDays(d, 1); return n <= todayDhaka() ? n : d })}
            className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center text-gray-600 active:bg-gray-200"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        {/* Section filter + Today shortcut */}
        <div className="flex gap-1.5 flex-wrap">
          {(['ALL', 'GI_PRODUCTION', 'BHATTI'] as const).map(s => (
            <button key={s}
              onClick={() => setSection(s)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                section === s ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {s === 'ALL' ? 'সব বিভাগ' : SECTION_LABELS[s] ?? s}
            </button>
          ))}
          <button
            onClick={() => setDate(todayDhaka())}
            className="ml-auto px-2.5 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700"
          >
            আজকে
          </button>
        </div>

        {/* Lock / future notice */}
        {isLocked && (
          <p className="text-xs text-orange-600 bg-orange-50 rounded-lg px-3 py-1.5">
            বই বন্ধ ({closedUpTo} পর্যন্ত) — এই তারিখ সম্পাদনা করা যাবে না।
          </p>
        )}
        {isFuture && (
          <p className="text-xs text-gray-500 bg-gray-100 rounded-lg px-3 py-1.5">
            ভবিষ্যৎ তারিখে হাজিরা দেওয়া যাবে না।
          </p>
        )}

        {/* Quick mark-all buttons */}
        {!readOnly && (
          <div className="flex gap-2">
            <button
              onClick={() => markAll(true)}
              className="flex-1 py-1.5 bg-green-50 text-green-700 text-xs font-semibold rounded-lg active:bg-green-100"
            >
              সবাই উপস্থিত
            </button>
            <button
              onClick={() => markAll(false)}
              className="flex-1 py-1.5 bg-red-50 text-red-600 text-xs font-semibold rounded-lg active:bg-red-100"
            >
              সবাই অনুপস্থিত
            </button>
          </div>
        )}
      </div>

      {/* Worker list */}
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
        <div className="divide-y divide-gray-100">
          {filteredWorkers.map((w, idx) => {
            const row = getRow(w.id)
            function togglePresence() {
                if (readOnly) return
                saveRow(w.id, { is_present: !row.is_present })
              }
              return (
              <div key={w.id}
                className={`bg-white px-4 py-3 ${row.is_present ? '' : 'opacity-70'}`}
              >
                <div className="flex items-start gap-3">
                  {/* Present checkbox — tapping the whole left area toggles */}
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); togglePresence() }}
                    disabled={readOnly}
                    className={`flex-shrink-0 mt-0.5 w-8 h-8 rounded-lg border-2 flex items-center justify-center transition-all active:scale-95 ${
                      row.is_present
                        ? 'border-green-500 bg-green-500'
                        : 'border-gray-300 bg-white'
                    } ${readOnly ? 'opacity-50 cursor-default' : 'cursor-pointer'}`}
                  >
                    {row.is_present && (
                      <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>

                  {/* Worker info — tapping name area also toggles */}
                  <div className="flex-1 min-w-0" onClick={togglePresence} style={{ cursor: readOnly ? 'default' : 'pointer' }}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs text-gray-400 mr-1">{idx + 1}.</span>
                        <span className="text-sm font-semibold text-gray-800">{w.party_name}</span>
                        {w.section && (
                          <span className="ml-1.5 text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded-full">
                            {SECTION_LABELS[w.section] ?? w.section}
                          </span>
                        )}
                      </div>
                      {row.saving && (
                        <span className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                      )}
                      {row.saved && !row.saving && (
                        <span className="text-green-500 text-xs flex-shrink-0">✓</span>
                      )}
                    </div>

                    {/* Hours input — only if present */}
                    {row.is_present && (
                      <div className="mt-2 flex items-center gap-2" onClick={e => e.stopPropagation()}>
                        <label className="text-xs text-gray-500 flex-shrink-0">
                          কর্মঘণ্টা
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder={`${w.default_duty_minutes / 60} (ডিফল্ট)`}
                          value={row.hours_input}
                          disabled={readOnly}
                          onChange={e => updateRow(w.id, { hours_input: e.target.value })}
                          onBlur={() => !readOnly && saveRow(w.id)}
                          className={`w-28 ${inputCls}`}
                        />
                        <span className="text-[10px] text-gray-400">ঘণ্টা (যেমন: 9 বা 9:30)</span>
                      </div>
                    )}

                    {/* Note */}
                    <div className="mt-1.5" onClick={e => e.stopPropagation()}>
                      <input
                        type="text"
                        placeholder="নোট (ঐচ্ছিক)"
                        value={row.note}
                        disabled={readOnly}
                        onChange={e => updateRow(w.id, { note: e.target.value })}
                        onBlur={() => !readOnly && row.note !== '' && saveRow(w.id)}
                        className={`w-full ${inputCls} text-gray-500`}
                      />
                    </div>

                    {row.error && (
                      <p className="text-xs text-red-600 mt-1">{row.error}</p>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Batch save footer */}
      {!readOnly && !loading && filteredWorkers.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-4 py-3 z-20">
          {batchResult && (
            <p className={`text-xs text-center mb-2 font-medium ${
              batchResult.startsWith('ত্রুটি') ? 'text-red-600' : 'text-green-700'
            }`}>{batchResult}</p>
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
                : 'সব হাজিরা সংরক্ষণ করুন'}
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
