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

const BLANK_WORKER = { party_id: '', designation: '', pay_type: 'weekly', team: '', status: 'active', section: '', default_duty_minutes: 480 }

const SECTION_OPTIONS = [
  { value: '', label: '— বিভাগ নির্বাচন —' },
  { value: 'GI_PRODUCTION', label: 'GI উৎপাদন' },
  { value: 'BHATTI', label: 'ভাট্টি' },
  { value: 'ADMIN', label: 'অ্যাডমিন' },
]
const BLANK_SALARY = { effective_from: '', salary: 0, work_days_per_week: 6, paid_days_per_week: 6 }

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
      <div>
        <label className="text-xs text-gray-500 font-medium">পদবি</label>
        <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
          value={form.designation ?? ''} onChange={e => setForm({ ...form, designation: e.target.value })} placeholder="যেমন: অপারেটর" />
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
          <label className="text-xs text-gray-500 font-medium">টিম</label>
          <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={form.team ?? ''} onChange={e => setForm({ ...form, team: e.target.value })} placeholder="টিম নাম" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-xs text-gray-500 font-medium">উৎপাদন বিভাগ</label>
          <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1 bg-white"
            value={(form as typeof BLANK_WORKER).section ?? ''}
            onChange={e => setForm({ ...form, section: e.target.value } as typeof BLANK_WORKER)}>
            {SECTION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500 font-medium">ডিফল্ট কর্মঘণ্টা</label>
          <input type="number" inputMode="decimal" step="0.5" min="1" max="24"
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm mt-1"
            value={(form as typeof BLANK_WORKER).default_duty_minutes / 60}
            onChange={e => setForm({ ...form, default_duty_minutes: Math.round(parseFloat(e.target.value || '8') * 60) } as typeof BLANK_WORKER)}
            placeholder="8" />
          <p className="text-[10px] text-gray-400 mt-0.5">{(form as typeof BLANK_WORKER).default_duty_minutes} মিনিট</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <label className="text-xs text-gray-500 font-medium">স্ট্যাটাস</label>
        <button type="button"
          onClick={() => setForm({ ...form, status: form.status === 'active' ? 'inactive' : 'active' })}
          className={`px-3 py-1 rounded-full text-xs font-medium ${form.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
          {form.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
        </button>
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
    const { error } = await supabase.from('workers').insert({
      party_id: newForm.party_id,
      designation: newForm.designation?.trim() || null,
      pay_type: newForm.pay_type,
      team: newForm.team?.trim() || null,
      section: (newForm as typeof BLANK_WORKER).section || null,
      default_duty_minutes: (newForm as typeof BLANK_WORKER).default_duty_minutes || 480,
      status: newForm.status,
    })
    setSaving(false)
    if (error) { showToast('সংরক্ষণ ব্যর্থ হয়েছে', 'error'); return }
    showToast('সফলভাবে যোগ করা হয়েছে', 'success')
    setShowNew(false); setNewForm({ ...BLANK_WORKER }); fetchWorkers()
  }

  async function handleUpdate() {
    if (!editId) return
    if (!editForm.party_id) { showToast('শ্রমিক বাছাই করুন', 'error'); return }
    setSaving(true)
    const { error } = await supabase.from('workers').update({
      party_id: editForm.party_id,
      designation: editForm.designation?.trim() || null,
      pay_type: editForm.pay_type,
      team: editForm.team?.trim() || null,
      section: (editForm as typeof BLANK_WORKER).section || null,
      default_duty_minutes: (editForm as typeof BLANK_WORKER).default_duty_minutes || 480,
      status: editForm.status,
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
      party_id: w.party_id, designation: w.designation ?? '',
      pay_type: w.pay_type, team: w.team ?? '', status: w.status,
      section: w.section ?? '', default_duty_minutes: w.default_duty_minutes ?? 480,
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
            <p className="text-sm font-bold text-gray-700">নতুন শ্রমিক</p>
            <WorkerFormFields form={newForm} setForm={setNewForm} parties={parties} />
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
                        {w.team ? ` · ${w.team}` : ''}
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
                                  <p className="font-semibold text-gray-800">৳ {s.salary.toLocaleString('en-IN')}</p>
                                  <p className="text-xs text-gray-400">{s.effective_from} থেকে · {s.work_days_per_week} দিন/সপ্তাহ</p>
                                </div>
                                {isSuperAdmin && (
                                  <button onClick={() => { setEditSalaryId(s.id); setEditSalaryForm({ effective_from: s.effective_from, salary: s.salary, work_days_per_week: s.work_days_per_week, paid_days_per_week: s.paid_days_per_week }) }}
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
