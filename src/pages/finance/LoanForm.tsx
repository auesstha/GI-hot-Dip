import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

const LOAN_TYPES = [
  { value: 'received',         label: 'ঋণ গ্রহণ' },
  { value: 'given',            label: 'ঋণ প্রদান' },
  { value: 'samity',           label: 'সমিতি' },
  { value: 'investor',         label: 'বিনিয়োগকারী' },
  { value: 'security_deposit', label: 'জামানত' },
]

const FREQ_OPTIONS = [
  { value: 'monthly',   label: 'মাসিক' },
  { value: 'weekly',    label: 'সাপ্তাহিক' },
  { value: 'quarterly', label: 'ত্রৈমাসিক' },
  { value: 'one_time',  label: 'এককালীন' },
]

export default function LoanForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [lenders, setLenders] = useState<{ id: string; name: string }[]>([])
  const [form, setForm] = useState({
    party_id: '',
    loan_type: 'received',
    principal: 0,
    opening_outstanding: 0,
    interest_rate: 0,
    start_date: new Date().toLocaleDateString('en-CA'),
    disbursement_date: '',
    duration_months: 12,
    installment_frequency: 'monthly',
    total_installments: 12,
    installment_amount: 0,
    first_installment_date: '',
    processing_fees: 0,
    notes: '',
    reference_id: '',
    lender_name_override: '',
  })
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    supabase.from('parties').select('id,name').eq('type', 'lender').eq('status', 'active').order('name')
      .then(({ data }) => setLenders(data ?? []))
  }, [])

  function set(field: keyof typeof form, val: string | number) {
    setForm(f => ({ ...f, [field]: val }))
  }

  async function handleSave() {
    if (!isSuperAdmin) return
    if (!form.party_id) { showToast('পক্ষ নির্বাচন করুন', false); return }
    if (form.principal <= 0) { showToast('মূল ঋণ পরিমাণ দিন', false); return }
    if (!form.reference_id.trim()) { showToast('রেফারেন্স আইডি দিন', false); return }

    setSaving(true)
    const user = (await supabase.auth.getUser()).data.user

    // 1. Create loan record
    const { data: loanData, error: loanErr } = await supabase.from('loans').insert({
      reference_id: form.reference_id.trim(),
      loan_type: form.loan_type,
      party_id: form.party_id,
      principal: form.principal,
      opening_outstanding: form.opening_outstanding || null,
      interest_rate: form.interest_rate,
      start_date: form.start_date || null,
      disbursement_date: form.disbursement_date || null,
      duration_months: form.duration_months || null,
      installment_frequency: form.installment_frequency,
      total_installments: form.total_installments || null,
      installment_amount: form.installment_amount || null,
      first_installment_date: form.first_installment_date || null,
      processing_fees: form.processing_fees || 0,
      notes: form.notes.trim() || null,
      status: 'active',
      created_by: user?.id,
    }).select('id').single()

    setSaving(false)
    if (loanErr) { showToast('সমস্যা: ' + loanErr.message, false); return }
    showToast('ঋণ তৈরি হয়েছে ✓', true)
    setTimeout(() => navigate(`/finance/loan/${loanData.id}`), 1000)
  }

  if (!isSuperAdmin) return (
    <MobileLayout>
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-sm text-gray-500">শুধুমাত্র সুপার অ্যাডমিন এই পৃষ্ঠা দেখতে পারবেন</p>
      </div>
    </MobileLayout>
  )

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {toast && <div className={`fixed top-4 inset-x-4 z-50 py-3 px-4 rounded-2xl text-white text-sm font-semibold text-center shadow-xl ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>{toast.msg}</div>}

        <div className="bg-gradient-to-r from-rose-700 to-rose-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/finance/loans')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <h1 className="text-base font-bold">নতুন ঋণ</h1>
          </div>
        </div>

        <div className="px-4 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-semibold text-gray-600">ঋণের ধরন *</label>
              <select value={form.loan_type} onChange={e => set('loan_type', e.target.value)}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400">
                {LOAN_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>

            <div className="col-span-2">
              <label className="text-xs font-semibold text-gray-600">পক্ষ *</label>
              <select value={form.party_id} onChange={e => set('party_id', e.target.value)}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400">
                <option value="">— নির্বাচন করুন —</option>
                {lenders.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>

            <div className="col-span-2">
              <label className="text-xs font-semibold text-gray-600">রেফারেন্স আইডি *</label>
              <input type="text" value={form.reference_id} onChange={e => set('reference_id', e.target.value)}
                placeholder="যেমন: LN-2024-001"
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">মূল ঋণ (৳) *</label>
              <input type="number" value={form.principal} onChange={e => set('principal', Number(e.target.value))}
                min={0} step={1000}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">প্রারম্ভিক বকেয়া</label>
              <input type="number" value={form.opening_outstanding} onChange={e => set('opening_outstanding', Number(e.target.value))}
                min={0} step={1000}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">সুদ হার (%)</label>
              <input type="number" value={form.interest_rate} onChange={e => set('interest_rate', Number(e.target.value))}
                min={0} step={0.5}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">প্রক্রিয়া ফি (৳)</label>
              <input type="number" value={form.processing_fees} onChange={e => set('processing_fees', Number(e.target.value))}
                min={0}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">শুরুর তারিখ</label>
              <input type="date" value={form.start_date} onChange={e => set('start_date', e.target.value)}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">বিতরণ তারিখ</label>
              <input type="date" value={form.disbursement_date} onChange={e => set('disbursement_date', e.target.value)}
                className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
            </div>
          </div>

          <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-3">
            <p className="text-xs font-bold text-gray-600">কিস্তির তথ্য</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-600">কিস্তির ধরন</label>
                <select value={form.installment_frequency} onChange={e => set('installment_frequency', e.target.value)}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400">
                  {FREQ_OPTIONS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">মেয়াদ (মাস)</label>
                <input type="number" value={form.duration_months} onChange={e => set('duration_months', Number(e.target.value))}
                  min={1}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">মোট কিস্তি</label>
                <input type="number" value={form.total_installments} onChange={e => set('total_installments', Number(e.target.value))}
                  min={0}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">প্রতি কিস্তি (৳)</label>
                <input type="number" value={form.installment_amount} onChange={e => set('installment_amount', Number(e.target.value))}
                  min={0} step={500}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-semibold text-gray-600">প্রথম কিস্তির তারিখ</label>
                <input type="date" value={form.first_installment_date} onChange={e => set('first_installment_date', e.target.value)}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400" />
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-600">নোট</label>
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={3}
              placeholder="অতিরিক্ত তথ্য…"
              className="mt-1 w-full bg-white border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400 resize-none" />
          </div>

          <button onClick={handleSave} disabled={saving}
            className="w-full bg-rose-700 text-white text-sm font-bold py-3 rounded-2xl disabled:opacity-50">
            {saving ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
          </button>
        </div>
      </div>
    </MobileLayout>
  )
}
