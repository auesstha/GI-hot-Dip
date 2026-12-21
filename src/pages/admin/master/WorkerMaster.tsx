import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../../supabase'
import { useAuth } from '../../../contexts/AuthContext'

interface Party { id: string; name: string }

interface Worker {
  id: string
  party_id: string
  designation: string | null
  pay_type: string
  team: string | null
  section: string | null
  default_duty_minutes: number
  joining_date: string | null
  overtime_rate_multiplier: number | null
  status: string
  party?: Party
}

interface SalaryRow {
  id: string
  worker_id: string
  effective_from: string
  salary: number
  work_days_per_week: number
  paid_days_per_week: number
}

const PAY_LABELS: Record<string, string> = {
  weekly: 'সাপ্তাহিক',
  monthly: 'মাসিক',
}

const BLANK_WORKER = {
  party_id: '', designation: '', pay_type: 'weekly', team: '', status: 'active',
  section: '', default_duty_minutes: 480, joining_date: '', overtime_rate_multiplier: 1.0,
}
// Initial salary form for new worker registration
const BLANK_INIT_SALARY = {
  daily_wage: '',       // user enters this OR weekly_wage
  weekly_wage: '',      // 6-day weekly wage = daily × 6
  effective_from: new Date().toLocaleDateString('en-CA'),
  work_days_per_week: 6,
}

const SECTION_OPTIONS = [
  { value: '', label: '— বিভাগ নির্বাচন —' },
  { value: 'GI_PRODUCTION', label: 'GI উৎপাদন' },
  { value: 'BHATTI', label: 'ভাট্টি' },
  { value: 'ADMIN', label: 'অ্যাডমিন' },
]
const BLANK_SALARY = { effective_from: '', salary: 0, work_days_per_week: 6, paid_days_per_week: 6, overtime_rate_multiplier: 1.0 }

interface Toast { message: string; type: 'success' | 'error' }

// ── Extracted outside component to prevent remount on every render ──
function WorkerFormFields({ form, setForm, parties }: {
  form: typeof BLANK_WORKER; setForm: (f: typeof BLANK_WORKER) => void; parties: Party[]
}) {
  return (
    <div className="space-y-3 mt-3">
      <div>
        <label className="text-xs text-gray-500 font-medium">শ্রমিক (পার্টি) *</label>
        <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
          value={form.party_id} onChange={e => setForm({ ...form, party_id: e.target.value })}>
          <option value="">-- বাছাই করুন --</option>
          {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">পদবি</label>
          <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.designation ?? ''} onChange={e => setForm({ ...form, designation: e.target.value })} placeholder="অপারেটর" />
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">যোগদানের তারিখ</label>
          <input type="date" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={(form as typeof BLANK_WORKER).joining_date ?? ''}
            onChange={e => setForm({ ...form, joining_date: e.target.value } as typeof BLANK_WORKER)} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">বেতনের ধরন</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={form.pay_type} onChange={e => setForm({ ...form, pay_type: e.target.value })}>
            {Object.entries(PAY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">উৎপাদন বিভাগ</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={(form as typeof BLANK_WORKER).section ?? ''}
            onChange={e => setForm({ ...form, section: e.target.value } as typeof BLANK_WORKER)}>
            {SECTION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">ডিফল্ট কর্মঘণ্টা/দিন</label>
          <input type="number" inputMode="decimal" step="0.5" min="1" max="24"
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={(form as typeof BLANK_WORKER).default_duty_minutes / 60}
            onChange={e => setForm({ ...form, default_duty_minutes: Math.round(parseFloat(e.target.value || '8') * 60) } as typeof BLANK_WORKER)}
            placeholder="8" />
          <p className="text-[10px] text-gray-400 mt-0.5">{(form as typeof BLANK_WORKER).default_duty_minutes} মিনিট</p>
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">ওভারটাইম গুণক</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={(form as typeof BLANK_WORKER).overtime_rate_multiplier ?? 1.0}
            onChange={e => setForm({ ...form, overtime_rate_multiplier: parseFloat(e.target.value) } as typeof BLANK_WORKER)}>
            <option value="1.0">১× (ডিফল্ট)</option>
            <option value="1.25">১.২৫×</option>
            <option value="1.5">১.৫×</option>
            <option value="2.0">২× (দ্বিগুণ)</option>
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">টিম</label>
          <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.team ?? ''} onChange={e => setForm({ ...form, team: e.target.value })} placeholder="টিম নাম" />
        </div>
        <div className="flex items-end pb-1">
          <div>
            <label className="text-xs text-gray-500 font-medium block mb-1">স্ট্যাটাস</label>
            <button type="button"
              onClick={() => setForm({ ...form, status: form.status === 'active' ? 'inactive' : 'active' })}
              className={`px-3 py-1.5 rounded-full text-xs font-medium ${form.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
              {form.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Initial salary widget (shown only on new worker form) ────────────────────
function InitialSalaryFields({ form, setForm, defaultDutyMinutes, otMultiplier }: {
  form: typeof BLANK_INIT_SALARY
  setForm: (f: typeof BLANK_INIT_SALARY) => void
  defaultDutyMinutes: number
  otMultiplier?: number
}) {
  const workDays = form.work_days_per_week || 6
  const dailyNum = parseFloat(form.daily_wage)
  const weeklyNum = parseFloat(form.weekly_wage)

  const hasDaily   = !isNaN(dailyNum) && dailyNum > 0
  const hasWeekly  = !isNaN(weeklyNum) && weeklyNum > 0
  const resolvedWeekly = hasDaily ? dailyNum * workDays : (hasWeekly ? weeklyNum : 0)
  const resolvedDaily  = hasWeekly ? weeklyNum / workDays : (hasDaily ? dailyNum : 0)
  const hourlyRate     = resolvedDaily / (defaultDutyMinutes / 60)
  const mult           = otMultiplier ?? 1.0
  const otRate15       = hourlyRate * mult

  return (
    <div className="border-t border-gray-100 mt-3 pt-3">
      <p className="text-xs font-bold text-gray-500 mb-2">প্রারম্ভিক বেতন</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">দৈনিক মজুরি (৳)</label>
          <input type="number" inputMode="decimal"
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 focus:outline-none focus:border-blue-400"
            value={form.daily_wage}
            placeholder="যেমন: 700"
            onChange={e => {
              const v = e.target.value
              const n = parseFloat(v)
              setForm({ ...form, daily_wage: v, weekly_wage: (!isNaN(n) && n > 0) ? (n * workDays).toString() : '' })
            }}
          />
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">সাপ্তাহিক মজুরি (৳) <span className="text-gray-400">({workDays} দিন)</span></label>
          <input type="number" inputMode="decimal"
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 focus:outline-none focus:border-blue-400"
            value={form.weekly_wage}
            placeholder={`যেমন: ${700 * workDays}`}
            onChange={e => {
              const v = e.target.value
              const n = parseFloat(v)
              setForm({ ...form, weekly_wage: v, daily_wage: (!isNaN(n) && n > 0 && workDays > 0) ? (n / workDays).toFixed(2) : '' })
            }}
          />
        </div>
      </div>

      {resolvedWeekly > 0 && (
        <div className="mt-2 bg-blue-50 rounded-xl px-3 py-2 grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[10px] text-gray-500">দৈনিক</p>
            <p className="text-xs font-bold text-blue-800">৳{resolvedDaily.toFixed(0)}</p>
          </div>
          <div>
            <p className="text-[10px] text-gray-500">ঘণ্টায়</p>
            <p className="text-xs font-bold text-blue-800">৳{hourlyRate.toFixed(1)}</p>
          </div>
          <div>
            <p className="text-[10px] text-gray-500">OT ({mult}×)</p>
            <p className="text-xs font-bold text-orange-700">৳{otRate15.toFixed(1)}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 mt-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">কার্যকর তারিখ *</label>
          <input type="date"
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 focus:outline-none focus:border-blue-400"
            value={form.effective_from}
            onChange={e => setForm({ ...form, effective_from: e.target.value })}
          />
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">কাজের দিন/সপ্তাহ</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={form.work_days_per_week}
            onChange={e => {
              const d = Number(e.target.value)
              const daily = parseFloat(form.daily_wage)
              setForm({
                ...form,
                work_days_per_week: d,
                weekly_wage: (!isNaN(daily) && daily > 0) ? (daily * d).toString() : form.weekly_wage,
              })
            }}>
            <option value={5}>৫ দিন</option>
            <option value={6}>৬ দিন</option>
            <option value={7}>৭ দিন</option>
          </select>
        </div>
      </div>
    </div>
  )
}

export default function WorkerMaster() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'
  const isSuperAdmin = profile?.role === 'super_admin'

  const [workers, setWorkers] = useState<Worker[]>([])
  const [parties, setParties] = useState<Party[]>([])
  const [salaries, setSalaries] = useState<Record<string, SalaryRow[]>>({})
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<Toast | null>(null)

  const [showNew, setShowNew] = useState(false)
  const [newForm, setNewForm] = useState({ ...BLANK_WORKER })
  const [initSalary, setInitSalary] = useState({ ...BLANK_INIT_SALARY })
  const [editId, setEditId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({ ...BLANK_WORKER })
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showNewSalary, setShowNewSalary] = useState<string | null>(null)
  const [newSalaryForm, setNewSalaryForm] = useState({ ...BLANK_SALARY })
  const [editSalaryId, setEditSalaryId] = useState<string | null>(null)
  const [editSalaryForm, setEditSalaryForm] = useState({ ...BLANK_SALARY })
  const [saving, setSaving] = useState(false)
  const [savingSalary, setSavingSalary] = useState(false)

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchWorkers = useCallback(async () => {
    setLoading(true)
    const [wRes, pRes] = await Promise.all([
      supabase.from('workers').select('*, party:parties(id,name)').order('status').order('id'),
      supabase.from('parties').select('id, name').eq('type', 'worker').eq('status', 'active').order('name'),
    ])
    setWorkers((wRes.data ?? []) as Worker[])
    setParties((pRes.data ?? []) as Party[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchWorkers() }, [fetchWorkers])

  async function fetchSalaries(workerId: string) {
    const { data } = await supabase.from('salary_history').select('*')
      .eq('worker_id', workerId).order('effective_from', { ascending: false })
    setSalaries(prev => ({ ...prev, [workerId]: (data ?? []) as SalaryRow[] }))
  }

  function handleExpandWorker(id: string) {
    if (expandedId === id) {
      setExpandedId(null); setShowNewSalary(null)
    } else {
      setExpandedId(id); setEditId(null)
      fetchSalaries(id)
    }
  }

  async function handleCreate() {
    if (!newForm.party_id) { showToast('শ্রমিক বাছাই করুন', 'error'); return }
    setSaving(true)
    const { data: workerData, error } = await supabase.from('workers').insert({
      party_id:                 newForm.party_id,
      designation:              newForm.designation?.trim() || null,
      pay_type:                 newForm.pay_type,
      team:                     newForm.team?.trim() || null,
      section:                  (newForm as typeof BLANK_WORKER).section || null,
      default_duty_minutes:     (newForm as typeof BLANK_WORKER).default_duty_minutes || 480,
      joining_date:             (newForm as typeof BLANK_WORKER).joining_date || null,
      overtime_rate_multiplier: (newForm as typeof BLANK_WORKER).overtime_rate_multiplier ?? 1.5,
      status:                   newForm.status,
    }).select('id').single()
    setSaving(false)
    if (error) { showToast(error.message, 'error'); return }

    // Also create initial salary_history if wage was entered
    const weekly = parseFloat(initSalary.weekly_wage)
    const daily  = parseFloat(initSalary.daily_wage)
    const resolvedWeekly = !isNaN(weekly) && weekly > 0 ? weekly
      : (!isNaN(daily) && daily > 0 ? daily * initSalary.work_days_per_week : 0)
    if (resolvedWeekly > 0 && initSalary.effective_from && workerData) {
      await supabase.from('salary_history').insert({
        worker_id:               workerData.id,
        effective_from:          initSalary.effective_from,
        salary:                  resolvedWeekly,
        work_days_per_week:      initSalary.work_days_per_week,
        paid_days_per_week:      initSalary.work_days_per_week,
        overtime_rate_multiplier: (newForm as typeof BLANK_WORKER).overtime_rate_multiplier ?? 1.0,
        revision_type:           'initial',
        created_by:              profile!.id,
      })
    }

    showToast('সফলভাবে যোগ করা হয়েছে', 'success')
    setShowNew(false)
    setNewForm({ ...BLANK_WORKER })
    setInitSalary({ ...BLANK_INIT_SALARY })
    fetchWorkers()
  }

  async function handleUpdate() {
    if (!editId) return
    if (!editForm.party_id) { showToast('শ্রমিক বাছাই করুন', 'error'); return }
    setSaving(true)
    const { error } = await supabase.from('workers').update({
      party_id:                 editForm.party_id,
      designation:              editForm.designation?.trim() || null,
      pay_type:                 editForm.pay_type,
      team:                     editForm.team?.trim() || null,
      section:                  (editForm as typeof BLANK_WORKER).section || null,
      default_duty_minutes:     (editForm as typeof BLANK_WORKER).default_duty_minutes || 480,
      joining_date:             (editForm as typeof BLANK_WORKER).joining_date || null,
      overtime_rate_multiplier: (editForm as typeof BLANK_WORKER).overtime_rate_multiplier ?? 1.5,
      status:                   editForm.status,
    }).eq('id', editId)
    setSaving(false)
    if (error) { showToast('আপডেট ব্যর্থ হয়েছে', 'error'); return }
    showToast('আপডেট হয়েছে', 'success')
    setEditId(null); fetchWorkers()
  }

  async function handleUpdateSalary(workerId: string) {
    if (!editSalaryId) return
    if (!editSalaryForm.effective_from) { showToast('তারিখ আবশ্যক', 'error'); return }
    setSavingSalary(true)
    const { error } = await supabase.from('salary_history').update({
      effective_from: editSalaryForm.effective_from,
      salary: editSalaryForm.salary,
      work_days_per_week: editSalaryForm.work_days_per_week,
      paid_days_per_week: editSalaryForm.paid_days_per_week,
      overtime_rate_multiplier: editSalaryForm.overtime_rate_multiplier,
    }).eq('id', editSalaryId)
    setSavingSalary(false)
    if (error) { showToast('আপডেট ব্যর্থ হয়েছে', 'error'); return }
    showToast('বেতন আপডেট হয়েছে', 'success')
    setEditSalaryId(null); fetchSalaries(workerId)
  }

  async function handleAddSalary(workerId: string) {
    if (!newSalaryForm.effective_from) { showToast('তারিখ আবশ্যক', 'error'); return }
    setSavingSalary(true)
    const { error } = await supabase.from('salary_history').insert({
      worker_id: workerId,
      effective_from: newSalaryForm.effective_from,
      salary: newSalaryForm.salary,
      work_days_per_week: newSalaryForm.work_days_per_week,
      paid_days_per_week: newSalaryForm.paid_days_per_week,
      overtime_rate_multiplier: newSalaryForm.overtime_rate_multiplier,
      created_by: profile!.id,
    })
    setSavingSalary(false)
    if (error) { showToast('সংরক্ষণ ব্যর্থ হয়েছে', 'error'); return }
    showToast('বেতন যোগ করা হয়েছে', 'success')
    setShowNewSalary(null); setNewSalaryForm({ ...BLANK_SALARY }); fetchSalaries(workerId)
  }

  function startEdit(w: Worker) {
    setExpandedId(null); setShowNew(false)
    setEditId(w.id)
    setEditForm({
      party_id:                 w.party_id,
      designation:              w.designation ?? '',
      pay_type:                 w.pay_type,
      team:                     w.team ?? '',
      status:                   w.status,
      section:                  w.section ?? '',
      default_duty_minutes:     w.default_duty_minutes ?? 480,
      joining_date:             w.joining_date ?? '',
      overtime_rate_multiplier: w.overtime_rate_multiplier ?? 1.5,
    } as typeof BLANK_WORKER)
  }

  const sorted = [...workers].sort((a, b) => {
    if (a.status === b.status) return (a.party?.name ?? '').localeCompare(b.party?.name ?? '')
    return a.status === 'active' ? -1 : 1
  })

  return (
    <div className="min-h-screen bg-gray-50">
      {toast && (
        <div className={`fixed top-4 left-4 right-4 z-50 px-4 py-3 rounded-xl text-white text-sm font-medium shadow-lg ${toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'}`}>
          {toast.message}
        </div>
      )}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate('/admin/master')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold">শ্রমিক তালিকা</h1>
      </div>

      <div className="px-4 py-4">
        {isAdmin && (
          <button
            onClick={() => { setShowNew(v => !v); setEditId(null); setExpandedId(null) }}
            className="w-full bg-blue-700 text-white rounded-xl py-3 text-sm font-semibold mb-4 active:opacity-80"
          >
            + নতুন যোগ করুন
          </button>
        )}

        {showNew && (
          <div className="bg-white rounded-2xl shadow-sm p-4 mb-4">
            <p className="text-sm font-bold text-gray-700">নতুন শ্রমিক নিবন্ধন</p>
            <WorkerFormFields form={newForm} setForm={setNewForm} parties={parties} />
            <InitialSalaryFields
              form={initSalary}
              setForm={setInitSalary}
              defaultDutyMinutes={(newForm as typeof BLANK_WORKER).default_duty_minutes || 480}
              otMultiplier={(newForm as typeof BLANK_WORKER).overtime_rate_multiplier ?? 1.0}
            />
            <div className="flex gap-2 mt-4">
              <button onClick={handleCreate} disabled={saving}
                className="flex-1 bg-blue-700 text-white rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60 active:opacity-80">
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
              <button onClick={() => setShowNew(false)}
                className="flex-1 bg-gray-100 text-gray-700 rounded-xl py-2.5 text-sm font-semibold active:opacity-80">
                বাতিল
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="space-y-2">
            {sorted.map(w => (
              <div key={w.id} className={`bg-white rounded-2xl shadow-sm overflow-hidden ${w.status === 'inactive' ? 'opacity-60' : ''}`}>
                <div className="px-4 py-3 flex items-center gap-2">
                  <button onClick={() => handleExpandWorker(w.id)} className="flex-1 flex items-center justify-between text-left active:opacity-70">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-gray-800 truncate">{w.party?.name ?? '—'}</p>
                        {w.status === 'inactive' && (
                          <span className="text-xs bg-gray-200 text-gray-500 px-2 py-0.5 rounded-full shrink-0">নিষ্ক্রিয়</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {PAY_LABELS[w.pay_type] ?? w.pay_type}
                        {w.designation ? ` · ${w.designation}` : ''}
                        {w.section ? ` · ${w.section === 'GI_PRODUCTION' ? 'GI' : w.section === 'BHATTI' ? 'ভাট্টি' : w.section}` : ''}
                        {w.joining_date ? ` · যোগদান: ${new Date(w.joining_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
                      </p>
                    </div>
                    <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 text-gray-300 transition-transform ${expandedId === w.id ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                  {isAdmin && (
                    <button onClick={() => editId === w.id ? setEditId(null) : startEdit(w)}
                      className="ml-2 px-3 py-1.5 bg-gray-100 rounded-lg text-xs font-medium text-gray-600 active:opacity-70">
                      সম্পাদনা
                    </button>
                  )}
                </div>

                {/* Edit form */}
                {editId === w.id && isAdmin && (
                  <div className="px-4 pb-4 border-t border-gray-100">
                    <WorkerFormFields form={editForm} setForm={setEditForm} parties={parties} />
                    <div className="flex gap-2 mt-4">
                      <button onClick={handleUpdate} disabled={saving}
                        className="flex-1 bg-blue-700 text-white rounded-xl py-2.5 text-sm font-semibold disabled:opacity-60 active:opacity-80">
                        {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                      </button>
                      <button onClick={() => setEditId(null)}
                        className="flex-1 bg-gray-100 text-gray-700 rounded-xl py-2.5 text-sm font-semibold active:opacity-80">
                        বাতিল
                      </button>
                    </div>
                  </div>
                )}

                {/* Salary history */}
                {expandedId === w.id && (
                  <div className="border-t border-gray-100 px-4 py-3 bg-gray-50">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">বেতন ইতিহাস</p>
                      {isAdmin && (
                        <button onClick={() => setShowNewSalary(showNewSalary === w.id ? null : w.id)}
                          className="text-xs text-blue-700 font-semibold active:opacity-70">
                          + নতুন বেতন যোগ করুন
                        </button>
                      )}
                    </div>

                    {showNewSalary === w.id && (
                      <div className="bg-white rounded-xl p-3 mb-3 shadow-sm">
                        <div className="space-y-2">
                          <div>
                            <label className="text-xs text-gray-500 font-medium">কার্যকর তারিখ *</label>
                            <input type="date" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                              value={newSalaryForm.effective_from}
                              onChange={e => setNewSalaryForm(f => ({ ...f, effective_from: e.target.value }))} />
                          </div>
                          <div>
                            <label className="text-xs text-gray-500 font-medium">বেতন (৳)</label>
                            <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                              value={newSalaryForm.salary}
                              onChange={e => setNewSalaryForm(f => ({ ...f, salary: Number(e.target.value) }))} />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-xs text-gray-500 font-medium">কাজের দিন/সপ্তাহ</label>
                              <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                                value={newSalaryForm.work_days_per_week}
                                onChange={e => setNewSalaryForm(f => ({ ...f, work_days_per_week: Number(e.target.value) }))} />
                            </div>
                            <div>
                              <label className="text-xs text-gray-500 font-medium">বেতনের দিন/সপ্তাহ</label>
                              <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                                value={newSalaryForm.paid_days_per_week}
                                onChange={e => setNewSalaryForm(f => ({ ...f, paid_days_per_week: Number(e.target.value) }))} />
                            </div>
                          </div>
                          <div>
                            <label className="text-xs text-gray-500 font-medium">ওভারটাইম গুণক</label>
                            <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
                              value={newSalaryForm.overtime_rate_multiplier}
                              onChange={e => setNewSalaryForm(f => ({ ...f, overtime_rate_multiplier: parseFloat(e.target.value) }))}>
                              <option value="1.0">১× (ডিফল্ট)</option>
                              <option value="1.25">১.২৫×</option>
                              <option value="1.5">১.৫×</option>
                              <option value="2.0">২× (দ্বিগুণ)</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex gap-2 mt-3">
                          <button onClick={() => handleAddSalary(w.id)} disabled={savingSalary}
                            className="flex-1 bg-blue-700 text-white rounded-xl py-2 text-sm font-semibold disabled:opacity-60 active:opacity-80">
                            {savingSalary ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                          </button>
                          <button onClick={() => { setShowNewSalary(null); setNewSalaryForm({ ...BLANK_SALARY }) }}
                            className="flex-1 bg-gray-100 text-gray-700 rounded-xl py-2 text-sm font-semibold active:opacity-80">
                            বাতিল
                          </button>
                        </div>
                      </div>
                    )}

                    {(salaries[w.id] ?? []).length === 0 ? (
                      <p className="text-xs text-gray-400 py-2">কোনো বেতন রেকর্ড নেই</p>
                    ) : (
                      <div className="space-y-2">
                        {(salaries[w.id] ?? []).map(s => (
                          <div key={s.id} className="bg-white rounded-xl px-3 py-2 text-sm">
                            {editSalaryId === s.id ? (
                              <div className="space-y-2">
                                <div>
                                  <label className="text-xs text-gray-500 font-medium">কার্যকর তারিখ *</label>
                                  <input type="date" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                                    value={editSalaryForm.effective_from}
                                    onChange={e => setEditSalaryForm(f => ({ ...f, effective_from: e.target.value }))} />
                                </div>
                                <div>
                                  <label className="text-xs text-gray-500 font-medium">বেতন (৳)</label>
                                  <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                                    value={editSalaryForm.salary}
                                    onChange={e => setEditSalaryForm(f => ({ ...f, salary: Number(e.target.value) }))} />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="text-xs text-gray-500 font-medium">কাজের দিন/সপ্তাহ</label>
                                    <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                                      value={editSalaryForm.work_days_per_week}
                                      onChange={e => setEditSalaryForm(f => ({ ...f, work_days_per_week: Number(e.target.value) }))} />
                                  </div>
                                  <div>
                                    <label className="text-xs text-gray-500 font-medium">বেতনের দিন/সপ্তাহ</label>
                                    <input type="number" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
                                      value={editSalaryForm.paid_days_per_week}
                                      onChange={e => setEditSalaryForm(f => ({ ...f, paid_days_per_week: Number(e.target.value) }))} />
                                  </div>
                                </div>
                                <div>
                                  <label className="text-xs text-gray-500 font-medium">ওভারটাইম গুণক</label>
                                  <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
                                    value={editSalaryForm.overtime_rate_multiplier}
                                    onChange={e => setEditSalaryForm(f => ({ ...f, overtime_rate_multiplier: parseFloat(e.target.value) }))}>
                                    <option value="1.0">১× (ডিফল্ট)</option>
                                    <option value="1.25">১.২৫×</option>
                                    <option value="1.5">১.৫×</option>
                                    <option value="2.0">২× (দ্বিগুণ)</option>
                                  </select>
                                </div>
                                <div className="flex gap-2 mt-1">
                                  <button onClick={() => handleUpdateSalary(w.id)} disabled={savingSalary}
                                    className="flex-1 bg-blue-700 text-white rounded-xl py-2 text-sm font-semibold disabled:opacity-60 active:opacity-80">
                                    {savingSalary ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                                  </button>
                                  <button onClick={() => setEditSalaryId(null)}
                                    className="flex-1 bg-gray-100 text-gray-700 rounded-xl py-2 text-sm font-semibold active:opacity-80">
                                    বাতিল
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between">
                                <div>
                                  <p className="font-semibold text-gray-800">৳ {s.salary.toLocaleString('en-IN')} / সপ্তাহ</p>
                                  <p className="text-xs text-gray-500">
                                    দৈনিক: ৳{(s.salary / s.work_days_per_week).toFixed(0)}
                                    {' · '}ঘণ্টায়: ৳{(s.salary / s.work_days_per_week / (w.default_duty_minutes / 60)).toFixed(1)}
                                  </p>
                                  <p className="text-xs text-gray-400">{s.effective_from} থেকে · {s.work_days_per_week} দিন/সপ্তাহ</p>
                                </div>
                                {isSuperAdmin && (
                                  <button onClick={() => { setEditSalaryId(s.id); setEditSalaryForm({ effective_from: s.effective_from, salary: s.salary, work_days_per_week: s.work_days_per_week, paid_days_per_week: s.paid_days_per_week, overtime_rate_multiplier: (s as any).overtime_rate_multiplier ?? 1.0 }) }}
                                    className="ml-2 px-3 py-1 bg-gray-100 rounded-lg text-xs font-medium text-gray-600 active:opacity-70">
                                    সম্পাদনা
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
