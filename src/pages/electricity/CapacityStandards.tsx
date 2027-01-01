import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

interface CapacityStd {
  id: string
  wire_size: string
  std_output_kg: number
  std_hours: number
  power_factor: number
  effective_from: string
  effective_to: string | null
  status: 'draft' | 'approved'
  notes: string | null
  created_at: string
}

const EMPTY_FORM = {
  wire_size: '',
  std_output_kg: '',
  std_hours: '12',
  power_factor: '1.0',
  effective_from: new Date().toLocaleDateString('en-CA'),
  notes: '',
}

export default function CapacityStandards() {
  const navigate = useNavigate()
  const { profile } = useAuth() as any
  const isSuperAdmin = profile?.role === 'super_admin'

  const [rows, setRows] = useState<CapacityStd[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ ...EMPTY_FORM })
  const [saving, setSaving] = useState(false)

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const { data, error: e } = await supabase
      .from('electricity_capacity_standards')
      .select('*')
      .order('wire_size')
      .order('effective_from', { ascending: false })
    if (e) setError(e.message)
    else setRows(data ?? [])
    setLoading(false)
  }

  // Latest approved standard per wire size
  const latestApproved: Record<string, CapacityStd> = {}
  rows.forEach(r => {
    if (r.status === 'approved' && !latestApproved[r.wire_size]) {
      latestApproved[r.wire_size] = r
    }
  })
  const sizes = Object.keys(latestApproved).sort()

  function kgPerHour(std: CapacityStd) {
    return std.std_hours > 0 ? (std.std_output_kg / std.std_hours).toFixed(1) : '—'
  }

  async function handleSave() {
    if (!form.wire_size.trim()) { setError('Wire size প্রয়োজন (যেমন: 8, 10, 12)'); return }
    if (!form.std_output_kg || Number(form.std_output_kg) <= 0) { setError('উৎপাদন ক্ষমতা (KG) প্রয়োজন'); return }
    if (!form.std_hours || Number(form.std_hours) <= 0) { setError('সময় (ঘণ্টা) প্রয়োজন'); return }
    setSaving(true)
    setError('')

    // Supersede current approved standard for this wire_size
    const current = latestApproved[form.wire_size.trim()]
    if (current) {
      await supabase.from('electricity_capacity_standards')
        .update({ status: 'draft', effective_to: form.effective_from })
        .eq('id', current.id)
    }

    const { error: e } = await supabase.from('electricity_capacity_standards').insert({
      wire_size: form.wire_size.trim(),
      std_output_kg: Number(form.std_output_kg),
      std_hours: Number(form.std_hours),
      power_factor: Number(form.power_factor) || 1.0,
      effective_from: form.effective_from,
      status: 'approved',
      notes: form.notes.trim() || null,
    })
    if (e) { setError(e.message); setSaving(false); return }
    setSuccess(`সাইজ ${form.wire_size} এর মানদণ্ড সংরক্ষিত হয়েছে`)
    setForm({ ...EMPTY_FORM })
    setShowForm(false)
    setSaving(false)
    await load()
    setTimeout(() => setSuccess(''), 3000)
  }

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/electricity')}
            className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center">
            <svg className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-bold text-gray-900">উৎপাদন ক্ষমতার মানদণ্ড</h1>
            <p className="text-xs text-gray-400">বিদ্যুৎ বরাদ্দে ব্যবহৃত সাইজ-ভিত্তিক মেশিন ক্ষমতা</p>
          </div>
          {isSuperAdmin && (
            <button
              onClick={() => { setShowForm(true); setError('') }}
              className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-lg font-medium">
              + নতুন
            </button>
          )}
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {error && <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{error}</div>}
        {success && <div className="bg-green-50 text-green-700 p-3 rounded-lg text-sm">✓ {success}</div>}

        {/* Explanation card */}
        <div className="bg-blue-50 rounded-xl p-4 text-sm text-blue-800 border border-blue-100">
          <p className="font-semibold mb-1">⚡ এই মানদণ্ড কীভাবে ব্যবহার হয়</p>
          <p className="text-xs text-blue-700 leading-relaxed">
            প্রতিটি সাইজের জন্য মেশিন চলার সময় হিসাব করা হয়:
            <span className="font-mono block mt-1 bg-blue-100 rounded px-2 py-1">
              মেশিন ঘণ্টা = উৎপাদিত KG × মানক ঘণ্টা ÷ মানক KG
            </span>
            তারপর মোট সাপ্তাহিক বিদ্যুৎ খরচ এই অনুপাতে ভাগ করা হয়। মানদণ্ড না থাকলে সেই সাইজ শূন্য পাবে।
          </p>
        </div>

        {/* Current standards */}
        {loading ? (
          <div className="text-center py-8 text-gray-400 text-sm">লোড হচ্ছে...</div>
        ) : sizes.length === 0 ? (
          <div className="text-center py-8 text-gray-400 text-sm">কোনো মানদণ্ড নেই</div>
        ) : (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wide">সক্রিয় মানদণ্ড</h2>
            {sizes.map(sz => {
              const std = latestApproved[sz]
              return (
                <div key={sz} className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-black text-indigo-900">{sz}নং</span>
                      <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">অনুমোদিত</span>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold text-indigo-700">{kgPerHour(std)}</p>
                      <p className="text-xs text-gray-400">KG / ঘণ্টা</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="bg-gray-50 rounded-lg p-2">
                      <p className="text-gray-400 mb-0.5">মানক KG</p>
                      <p className="font-bold text-gray-800">{std.std_output_kg.toLocaleString()}</p>
                    </div>
                    <div className="bg-gray-50 rounded-lg p-2">
                      <p className="text-gray-400 mb-0.5">মানক সময়</p>
                      <p className="font-bold text-gray-800">{std.std_hours} ঘণ্টা</p>
                    </div>
                    <div className="bg-gray-50 rounded-lg p-2">
                      <p className="text-gray-400 mb-0.5">পাওয়ার ফ্যাক্টর</p>
                      <p className="font-bold text-gray-800">{std.power_factor}</p>
                    </div>
                  </div>
                  {std.notes && (
                    <p className="text-xs text-gray-400 mt-2">{std.notes}</p>
                  )}
                  <p className="text-xs text-gray-300 mt-1">কার্যকর: {std.effective_from}</p>

                  {/* Example calculation */}
                  <div className="mt-3 bg-indigo-50 rounded-lg p-2 text-xs text-indigo-700">
                    উদাহরণ: ১০০০ KG উৎপাদন → মেশিন সময় = ১০০০ × {std.std_hours} ÷ {std.std_output_kg.toLocaleString()} = <strong>{(1000 * std.std_hours / std.std_output_kg).toFixed(2)} ঘণ্টা</strong>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* History — drafts and superseded */}
        {rows.filter(r => r.status !== 'approved' || !latestApproved[r.wire_size] || latestApproved[r.wire_size].id !== r.id).length > 0 && (
          <details className="bg-gray-50 rounded-xl p-3">
            <summary className="text-xs font-semibold text-gray-500 cursor-pointer">পুরনো মানদণ্ড ইতিহাস</summary>
            <div className="mt-3 space-y-2">
              {rows
                .filter(r => r.status !== 'approved' || !latestApproved[r.wire_size] || latestApproved[r.wire_size].id !== r.id)
                .map(r => (
                  <div key={r.id} className="flex items-center justify-between bg-white rounded-lg p-2 text-xs text-gray-500">
                    <span>সাইজ {r.wire_size} — {r.std_output_kg.toLocaleString()} KG / {r.std_hours}h</span>
                    <span className="text-gray-400">{r.effective_from}{r.effective_to ? ` → ${r.effective_to}` : ''}</span>
                  </div>
                ))}
            </div>
          </details>
        )}
      </div>

      {/* Add form modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-bold text-gray-900">নতুন ক্ষমতার মানদণ্ড</h3>
              <button onClick={() => setShowForm(false)} className="text-gray-400 text-2xl leading-none">&times;</button>
            </div>

            {error && <div className="bg-red-50 text-red-700 p-2 rounded-lg text-xs">{error}</div>}

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">Wire Size (সাইজ নম্বর) *</label>
                <input
                  type="text" placeholder="যেমন: 8, 10, 12, 14, 16"
                  value={form.wire_size}
                  onChange={e => setForm(f => ({ ...f, wire_size: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-gray-600 block mb-1">মানক উৎপাদন (KG) *</label>
                  <input
                    type="number" placeholder="যেমন: 6000"
                    value={form.std_output_kg}
                    onChange={e => setForm(f => ({ ...f, std_output_kg: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600 block mb-1">মানক সময় (ঘণ্টা) *</label>
                  <input
                    type="number" placeholder="12"
                    value={form.std_hours}
                    onChange={e => setForm(f => ({ ...f, std_hours: e.target.value }))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">পাওয়ার ফ্যাক্টর
                  <span className="text-gray-400 font-normal ml-1">(মোটর শক্তির আপেক্ষিক হার, সাধারণত 1.0)</span>
                </label>
                <input
                  type="number" step="0.1" placeholder="1.0"
                  value={form.power_factor}
                  onChange={e => setForm(f => ({ ...f, power_factor: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">কার্যকর তারিখ থেকে *</label>
                <input
                  type="date"
                  value={form.effective_from}
                  onChange={e => setForm(f => ({ ...f, effective_from: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">নোট</label>
                <input
                  type="text" placeholder="ঐচ্ছিক বিবরণ"
                  value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-400"
                />
              </div>

              {/* Live preview */}
              {form.std_output_kg && form.std_hours && Number(form.std_output_kg) > 0 && (
                <div className="bg-indigo-50 rounded-xl p-3 text-xs text-indigo-700">
                  <p className="font-semibold mb-1">পূর্বরূপ</p>
                  <p>KG / ঘণ্টা: <strong>{(Number(form.std_output_kg) / Number(form.std_hours)).toFixed(1)}</strong></p>
                  <p>১০০০ KG উৎপাদনে মেশিন সময়: <strong>{(1000 * Number(form.std_hours) / Number(form.std_output_kg)).toFixed(2)} ঘণ্টা</strong></p>
                </div>
              )}
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowForm(false)}
                className="flex-1 py-3 rounded-xl border border-gray-200 text-gray-600 text-sm font-medium">
                বাতিল
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex-1 py-3 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">
                {saving ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
