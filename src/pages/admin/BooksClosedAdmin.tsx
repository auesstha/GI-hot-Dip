import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'

interface BooksClosed {
  id: string
  closed_up_to: string
  set_by: string
  set_at: string
  setter_name?: string
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

interface Toast { message: string; type: 'success' | 'error' }

export default function BooksClosedAdmin() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [history, setHistory] = useState<BooksClosed[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [newDate, setNewDate] = useState('')
  const [toast, setToast] = useState<Toast | null>(null)

  function showToast(message: string, type: Toast['type']) {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  const fetchHistory = useCallback(async () => {
    setLoading(true)
    const { data: bcData } = await supabase
      .from('books_closed')
      .select('*')
      .order('set_at', { ascending: false })

    if (!bcData || bcData.length === 0) {
      setHistory([])
      setLoading(false)
      return
    }

    // Fetch profile names for set_by
    const userIds = [...new Set(bcData.map((r: any) => r.set_by).filter(Boolean))]
    const { data: profileData } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', userIds)

    const nameMap: Record<string, string> = {}
    for (const p of (profileData ?? [])) {
      nameMap[p.id] = p.full_name ?? p.email ?? p.id
    }

    setHistory(bcData.map((r: any) => ({
      id: r.id,
      closed_up_to: r.closed_up_to,
      set_by: r.set_by,
      set_at: r.set_at,
      setter_name: nameMap[r.set_by] ?? r.set_by,
    })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchHistory() }, [fetchHistory])

  async function handleSubmit() {
    if (!newDate) {
      showToast('তারিখ দিন', 'error')
      return
    }
    if (!profile?.id) {
      showToast('লগইন করুন', 'error')
      return
    }

    // Check new date is not before current closed date
    if (history.length > 0 && newDate <= history[0].closed_up_to) {
      showToast(`নতুন তারিখ অবশ্যই ${formatDate(history[0].closed_up_to)} এর পরে হতে হবে`, 'error')
      return
    }

    setSubmitting(true)
    const { error } = await supabase.from('books_closed').insert({
      closed_up_to: newDate,
      set_by: profile.id,
    })

    if (error) {
      showToast(error.message, 'error')
    } else {
      showToast('বই বন্ধের তারিখ সেট হয়েছে', 'success')
      setNewDate('')
      await fetchHistory()
    }
    setSubmitting(false)
  }

  const current = history[0] ?? null

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-900 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">বই বন্ধ ব্যবস্থাপনা</h1>
      </div>

      {/* Toast */}
      {toast && (
        <div className={`mx-4 mt-3 px-4 py-3 rounded-xl text-sm font-medium ${toast.type === 'success' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
          {toast.message}
        </div>
      )}

      <div className="px-4 py-4 space-y-4">
        {/* Current status */}
        <div className={`rounded-2xl p-4 ${current ? 'bg-orange-50 border border-orange-200' : 'bg-gray-50 border border-gray-200'}`}>
          <p className="text-xs text-gray-500 mb-1">বর্তমান বই বন্ধের তারিখ</p>
          {loading ? (
            <div className="w-6 h-6 border-4 border-orange-400 border-t-transparent rounded-full animate-spin" />
          ) : current ? (
            <>
              <p className="text-xl font-bold text-orange-800">{formatDate(current.closed_up_to)}</p>
              <p className="text-xs text-gray-400 mt-1">
                সেট করেছেন: {current.setter_name} · {formatDateTime(current.set_at)}
              </p>
              <p className="text-xs text-orange-600 mt-2">
                এই তারিখ পর্যন্ত এন্ট্রি আর পরিবর্তন করা যাবে না
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-500">এখনো কোনো তারিখ সেট করা হয়নি</p>
          )}
        </div>

        {/* Set new date */}
        <div className="bg-white rounded-2xl shadow-sm p-4 space-y-3">
          <p className="text-sm font-bold text-gray-800">নতুন তারিখ সেট করুন</p>
          <div>
            <label className="text-xs text-gray-500 block mb-1">বই বন্ধের তারিখ</label>
            <input
              type="date"
              value={newDate}
              onChange={e => setNewDate(e.target.value)}
              max={new Date().toISOString().slice(0, 10)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
            />
          </div>
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2">
            <p className="text-xs text-yellow-800">
              সতর্কতা: একবার তারিখ সেট করলে সেই তারিখের আগের এন্ট্রি আর সম্পাদনা করা যাবে না।
            </p>
          </div>
          <button
            onClick={handleSubmit}
            disabled={submitting || !newDate}
            className="w-full bg-blue-900 text-white py-2.5 rounded-xl font-semibold text-sm active:bg-blue-950 disabled:opacity-60"
          >
            {submitting ? 'সংরক্ষণ হচ্ছে...' : 'নিশ্চিত করুন'}
          </button>
        </div>

        {/* History */}
        {history.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <p className="text-sm font-bold text-gray-800">ইতিহাস</p>
            </div>
            <div className="divide-y divide-gray-100">
              {history.map((h, i) => (
                <div key={h.id} className="px-4 py-3 flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold ${i === 0 ? 'text-orange-700' : 'text-gray-700'}`}>
                      {formatDate(h.closed_up_to)}
                      {i === 0 && <span className="ml-2 text-[10px] bg-orange-100 text-orange-600 px-2 py-0.5 rounded-full">বর্তমান</span>}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">{h.setter_name}</p>
                  </div>
                  <p className="text-xs text-gray-400 text-right flex-shrink-0">{formatDateTime(h.set_at)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
