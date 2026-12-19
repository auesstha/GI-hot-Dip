import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

interface ClosureRow {
  id: string
  week_start: string
  week_end: string
  reason: string | null
  created_by: string | null
  created_at: string
}

function dhakaWeekStart(): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  const dow = d.getDay()
  const offset = dow === 6 ? 0 : -(dow + 1)
  d.setDate(d.getDate() + offset)
  return d.toLocaleDateString('en-CA')
}

function weekLabel(wk: string) {
  const s = new Date(wk)
  const e = new Date(wk); e.setDate(e.getDate() + 6)
  return s.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' }) + ' – ' +
         e.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}

export default function FactoryClosure() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'

  const [rows, setRows] = useState<ClosureRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [weekStart, setWeekStart] = useState(() => dhakaWeekStart())
  const [reason, setReason] = useState('')

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: err } = await supabase
      .from('factory_closure_log')
      .select('*')
      .order('week_start', { ascending: false })
    if (err) { setError(err.message); setLoading(false); return }
    setRows((data ?? []) as ClosureRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // Ensure week_start is always a Saturday
  function handleWeekChange(val: string) {
    const d = new Date(val)
    if (d.getDay() !== 6) {
      // find nearest previous Saturday
      const diff = (d.getDay() + 1) % 7
      d.setDate(d.getDate() - diff)
    }
    setWeekStart(d.toLocaleDateString('en-CA'))
  }

  async function handleSave() {
    if (!isSuperAdmin) return
    const d = new Date(weekStart)
    if (d.getDay() !== 6) { showToast('সপ্তাহ শনিবার থেকে শুরু হতে হবে', false); return }
    const weekEnd = new Date(weekStart); weekEnd.setDate(weekEnd.getDate() + 6)
    setSaving(true)
    const { error: err } = await supabase.from('factory_closure_log').insert({
      week_start: weekStart,
      week_end: weekEnd.toLocaleDateString('en-CA'),
      reason: reason.trim() || null,
    })
    setSaving(false)
    if (err) { showToast('সংরক্ষণে সমস্যা: ' + err.message, false); return }
    showToast('কারখানা বন্ধ নিবন্ধিত ✓', true)
    setShowForm(false)
    setReason('')
    setWeekStart(dhakaWeekStart())
    fetchData()
  }

  async function handleDelete(id: string) {
    if (!isSuperAdmin) return
    if (!window.confirm('এই রেকর্ডটি মুছবেন?')) return
    const { error: err } = await supabase.from('factory_closure_log').delete().eq('id', id)
    if (err) { showToast('মুছতে সমস্যা: ' + err.message, false); return }
    showToast('মুছে ফেলা হয়েছে', true)
    fetchData()
  }

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        {toast && <div className={`fixed top-4 inset-x-4 z-50 py-3 px-4 rounded-2xl text-white text-sm font-semibold text-center shadow-xl ${toast.ok ? 'bg-green-600' : 'bg-red-600'}`}>{toast.msg}</div>}

        <div className="bg-gradient-to-r from-orange-600 to-orange-400 text-white px-4 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/finance')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <h1 className="text-base font-bold flex-1">কারখানা বন্ধ নিবন্ধন</h1>
            {isSuperAdmin && (
              <button onClick={() => setShowForm(v => !v)}
                className="bg-white text-orange-700 text-xs font-bold px-3 py-1.5 rounded-full active:opacity-80">
                {showForm ? 'বাতিল' : '+ নতুন'}
              </button>
            )}
          </div>
        </div>

        {/* Add form */}
        {showForm && isSuperAdmin && (
          <div className="bg-white border-b border-gray-100 px-4 py-4 space-y-3">
            <p className="text-sm font-bold text-gray-700">নতুন বন্ধ সপ্তাহ নিবন্ধন</p>
            <div>
              <label className="text-xs text-gray-500 font-semibold">সপ্তাহ শুরু (শনিবার)</label>
              <input type="date" value={weekStart} onChange={e => handleWeekChange(e.target.value)}
                className="mt-1 w-full h-10 bg-gray-50 border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
              <p className="text-[10px] text-gray-400 mt-1">{weekLabel(weekStart)}</p>
            </div>
            <div>
              <label className="text-xs text-gray-500 font-semibold">কারণ (ঐচ্ছিক)</label>
              <input type="text" value={reason} onChange={e => setReason(e.target.value)}
                placeholder="যেমন: ঈদ ছুটি, সরকারি ছুটি…"
                className="mt-1 w-full h-10 bg-gray-50 border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" />
            </div>
            <button onClick={handleSave} disabled={saving}
              className="w-full bg-orange-600 text-white text-sm font-bold py-2.5 rounded-xl disabled:opacity-50">
              {saving ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
            </button>
          </div>
        )}

        <div className="px-4 py-3 space-y-2">
          <p className="text-xs text-gray-400 font-semibold">এই সপ্তাহগুলোতে কোনো বিল তৈরি হবে না</p>
          {loading ? (
            <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" /></div>
          ) : error ? (
            <p className="text-sm text-red-500 text-center py-8">{error}</p>
          ) : rows.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">🔒</p>
              <p className="text-sm">কোনো বন্ধ সপ্তাহ নেই</p>
            </div>
          ) : rows.map(r => (
            <div key={r.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-gray-800">{weekLabel(r.week_start)}</p>
                {r.reason && <p className="text-xs text-gray-500 mt-0.5">{r.reason}</p>}
                <p className="text-[10px] text-gray-400 mt-0.5">{new Date(r.created_at).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </div>
              {isSuperAdmin && (
                <button onClick={() => handleDelete(r.id)}
                  className="w-8 h-8 bg-red-50 text-red-500 rounded-full flex items-center justify-center active:bg-red-100 flex-shrink-0">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </MobileLayout>
  )
}
