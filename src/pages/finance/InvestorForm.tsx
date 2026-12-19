import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

interface InvestorData {
  investor_id?: string
  party_id: string
  investor_code: string
  default_rate_per_lakh: number
  investment_start_date: string
  opening_capital: number
  status: string
}

export default function InvestorForm() {
  const { id } = useParams<{ id: string }>()
  const isEdit = id && id !== 'new'
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [parties, setParties] = useState<{ id: string; name: string }[]>([])
  const [form, setForm] = useState<Omit<InvestorData, 'investor_id'>>({
    party_id: '',
    investor_code: '',
    default_rate_per_lakh: 700,
    investment_start_date: new Date().toLocaleDateString('en-CA'),
    opening_capital: 0,
    status: 'active',
  })
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  useEffect(() => {
    supabase.from('parties').select('id,name').in('type', ['investor']).eq('status', 'active').order('name')
      .then(({ data }) => setParties(data ?? []))
  }, [])

  useEffect(() => {
    if (!isEdit) return
    supabase.from('investors').select('*').eq('id', id).single().then(({ data }) => {
      if (data) {
        setForm({
          party_id: data.party_id,
          investor_code: data.investor_code,
          default_rate_per_lakh: data.default_rate_per_lakh,
          investment_start_date: data.investment_start_date ?? new Date().toLocaleDateString('en-CA'),
          opening_capital: data.opening_capital ?? 0,
          status: data.status,
        })
      }
    })
  }, [id, isEdit])

  function set(field: keyof typeof form, val: string | number) {
    setForm(f => ({ ...f, [field]: val }))
  }

  async function handleSave() {
    if (!isSuperAdmin) return
    if (!form.party_id) { showToast('পক্ষ নির্বাচন করুন', false); return }
    if (!form.investor_code.trim()) { showToast('বিনিয়োগকারী কোড দিন', false); return }
    setSaving(true)
    const user = (await supabase.auth.getUser()).data.user
    if (isEdit) {
      const { error: err } = await supabase.from('investors').update({
        default_rate_per_lakh: form.default_rate_per_lakh,
        status: form.status,
        updated_by: user?.id,
        updated_at: new Date().toISOString(),
      }).eq('id', id)
      setSaving(false)
      if (err) { showToast('সমস্যা: ' + err.message, false); return }
      showToast('আপডেট হয়েছে ✓', true)
      setTimeout(() => navigate(`/finance/investor/${id}`), 1000)
    } else {
      const { data, error: err } = await supabase.from('investors').insert({
        party_id: form.party_id,
        investor_code: form.investor_code.trim().toUpperCase(),
        default_rate_per_lakh: form.default_rate_per_lakh,
        investment_start_date: form.investment_start_date,
        opening_capital: form.opening_capital,
        status: form.status,
        created_by: user?.id,
      }).select('id').single()
      setSaving(false)
      if (err) { showToast('সমস্যা: ' + err.message, false); return }
      showToast('বিনিয়োগকারী তৈরি হয়েছে ✓', true)
      setTimeout(() => navigate(`/finance/investor/${data.id}`), 1000)
    }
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

        <div className="bg-gradient-to-r from-violet-700 to-violet-500 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <h1 className="text-base font-bold">{isEdit ? 'বিনিয়োগকারী সম্পাদনা' : 'নতুন বিনিয়োগকারী'}</h1>
          </div>
        </div>

        <div className="px-4 py-4 space-y-4">
          {!isEdit && (
            <>
              <div>
                <label className="text-xs font-semibold text-gray-600">পক্ষ *</label>
                <select value={form.party_id} onChange={e => set('party_id', e.target.value)}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400">
                  <option value="">— নির্বাচন করুন —</option>
                  {parties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">বিনিয়োগকারী কোড *</label>
                <input type="text" value={form.investor_code} onChange={e => set('investor_code', e.target.value)}
                  placeholder="যেমন: INV-001"
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">বিনিয়োগ শুরুর তারিখ</label>
                <input type="date" value={form.investment_start_date} onChange={e => set('investment_start_date', e.target.value)}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">প্রারম্ভিক মূলধন (৳)</label>
                <input type="number" value={form.opening_capital} onChange={e => set('opening_capital', Number(e.target.value))}
                  min={0} step={1000}
                  className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
              </div>
            </>
          )}

          <div>
            <label className="text-xs font-semibold text-gray-600">ডিফল্ট রেট (প্রতি লাখে ৳/সপ্তাহ)</label>
            <input type="number" value={form.default_rate_per_lakh} onChange={e => set('default_rate_per_lakh', Number(e.target.value))}
              min={0} step={50}
              className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
            <p className="text-[10px] text-gray-400 mt-1">
              সাপ্তাহিক রিটার্ন = মূলধন ÷ ১,০০,০০০ × রেট
            </p>
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-600">অবস্থা</label>
            <select value={form.status} onChange={e => set('status', e.target.value)}
              className="mt-1 w-full h-11 bg-white border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400">
              <option value="active">সক্রিয়</option>
              <option value="inactive">নিষ্ক্রিয়</option>
            </select>
          </div>

          <button onClick={handleSave} disabled={saving}
            className="w-full bg-violet-700 text-white text-sm font-bold py-3 rounded-2xl disabled:opacity-50">
            {saving ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
          </button>
        </div>
      </div>
    </MobileLayout>
  )
}
