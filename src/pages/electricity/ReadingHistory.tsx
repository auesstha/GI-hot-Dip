import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface Reading {
  id: string
  reading_date: string
  reading_time: string | null
  reg_1_8_0: number
  reg_1_8_1: number
  reg_1_8_2: number
  consumption_since_prev_total: number | null
  consumption_since_prev_t1: number | null
  consumption_since_prev_t2: number | null
  reading_type: string
  verified: boolean
  is_baseline: boolean
  note: string | null
}

const PAGE_SIZE = 25

const READING_TYPE_LABELS: Record<string, string> = {
  routine: 'রুটিন',
  month_start: 'মাস শুরু',
  month_end: 'মাস শেষ',
  bill_reading: 'বিল রিডিং',
  correction: 'সংশোধন',
}

const READING_TYPE_COLORS: Record<string, string> = {
  routine: 'bg-gray-100 text-gray-700',
  month_start: 'bg-green-100 text-green-700',
  month_end: 'bg-blue-100 text-blue-700',
  bill_reading: 'bg-purple-100 text-purple-700',
  correction: 'bg-orange-100 text-orange-700',
}

function formatDate(dateStr: string) {
  if (!dateStr) return '—'
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}

function getMonthOptions() {
  const months: { value: string; label: string }[] = []
  const now = new Date()
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const value = d.toLocaleDateString('en-CA', {}).substring(0, 7)
    const label = d.toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
    months.push({ value, label })
  }
  return months
}

export default function ReadingHistory() {
  const navigate = useNavigate()
  const [meterId, setMeterId] = useState<string | null>(null)
  const [readings, setReadings] = useState<Reading[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [filterMonth, setFilterMonth] = useState('')
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [totalCount, setTotalCount] = useState(0)

  const monthOptions = getMonthOptions()

  useEffect(() => {
    fetchMeter()
  }, [])

  async function fetchMeter() {
    const { data, error: err } = await supabase
      .from('electricity_meters')
      .select('id')
      .eq('serial_no', '00014339')
      .eq('status', 'active')
      .single()

    if (err || !data) {
      setError('মিটার পাওয়া যায়নি')
      setLoading(false)
      return
    }
    setMeterId(data.id)
  }

  const fetchReadings = useCallback(
    async (mId: string, month: string, pageNum: number, append: boolean) => {
      if (!append) setLoading(true)
      else setLoadingMore(true)
      setError('')

      try {
        let query = supabase
          .from('electricity_readings')
          .select(
            'id, reading_date, reading_time, reg_1_8_0, reg_1_8_1, reg_1_8_2, consumption_since_prev_total, consumption_since_prev_t1, consumption_since_prev_t2, reading_type, verified, is_baseline, note',
            { count: 'exact' }
          )
          .eq('meter_id', mId)
          .order('reading_date', { ascending: false })
          .order('reading_time', { ascending: false })
          .range(pageNum * PAGE_SIZE, (pageNum + 1) * PAGE_SIZE - 1)

        if (month) {
          query = query.gte('reading_date', month + '-01').lte('reading_date', month + '-31')
        }

        const { data, error: fetchErr, count } = await query

        if (fetchErr) throw fetchErr

        setTotalCount(count ?? 0)
        setHasMore((count ?? 0) > (pageNum + 1) * PAGE_SIZE)

        if (append) {
          setReadings((prev) => [...prev, ...(data || [])])
        } else {
          setReadings(data || [])
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'ডেটা লোড করতে সমস্যা হয়েছে')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    []
  )

  useEffect(() => {
    if (meterId) {
      setPage(0)
      fetchReadings(meterId, filterMonth, 0, false)
    }
  }, [meterId, filterMonth, fetchReadings])

  function loadMore() {
    if (!meterId) return
    const nextPage = page + 1
    setPage(nextPage)
    fetchReadings(meterId, filterMonth, nextPage, true)
  }

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/electricity')}
            className="text-gray-500 hover:text-gray-700 p-1"
          >
            ←
          </button>
          <div className="flex-1">
            <h1 className="text-xl font-bold text-gray-900">রিডিং তালিকা</h1>
            <p className="text-xs text-gray-500">Reading History</p>
          </div>
          <button
            onClick={() => navigate('/electricity/new-reading')}
            className="bg-blue-600 text-white text-xs font-medium px-3 py-2 rounded-lg"
          >
            + নতুন
          </button>
        </div>
      </div>

      <div className="p-4 space-y-4 pb-24">
        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{error}</div>
        )}

        {/* Filter */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-3">
          <div className="flex items-center gap-3">
            <label className="text-sm text-gray-600 whitespace-nowrap">মাস:</label>
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">সব মাস</option>
              {monthOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Count */}
        {!loading && (
          <p className="text-xs text-gray-500 px-1">
            মোট {totalCount} টি রিডিং
          </p>
        )}

        {/* Readings List */}
        {loading ? (
          <div className="text-center py-8 text-gray-500">লোড হচ্ছে...</div>
        ) : readings.length === 0 ? (
          <div className="text-center py-8 text-gray-400">
            <p className="text-lg">কোনো রিডিং নেই</p>
            <p className="text-sm mt-1">নতুন রিডিং যোগ করুন</p>
          </div>
        ) : (
          <div className="space-y-3">
            {readings.map((r) => (
              <div
                key={r.id}
                className={`rounded-xl shadow-sm border p-4 ${
                  r.is_baseline
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-white border-gray-100'
                }`}
              >
                {/* Row header */}
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-gray-800 text-sm">
                        {formatDate(r.reading_date)}
                      </span>
                      {r.reading_time && (
                        <span className="text-xs text-gray-500">{r.reading_time.substring(0, 5)}</span>
                      )}
                      {r.is_baseline && (
                        <span className="text-xs bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full font-medium">
                          বেসলাইন
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                        READING_TYPE_COLORS[r.reading_type] || 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {READING_TYPE_LABELS[r.reading_type] || r.reading_type}
                    </span>
                    {r.verified && (
                      <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">
                        ✓ যাচাই
                      </span>
                    )}
                  </div>
                </div>

                {/* Reading values */}
                <div className="grid grid-cols-3 gap-2 mb-2">
                  <div className="bg-gray-50 rounded-lg p-2 text-center">
                    <p className="text-xs text-gray-500">১.৮.০</p>
                    <p className="font-bold text-gray-800 text-sm">{r.reg_1_8_0.toFixed(1)}</p>
                  </div>
                  <div className="bg-blue-50 rounded-lg p-2 text-center">
                    <p className="text-xs text-blue-500">১.৮.১ T1</p>
                    <p className="font-bold text-blue-700 text-sm">{r.reg_1_8_1.toFixed(1)}</p>
                  </div>
                  <div className="bg-indigo-50 rounded-lg p-2 text-center">
                    <p className="text-xs text-indigo-500">১.৮.২ T2</p>
                    <p className="font-bold text-indigo-700 text-sm">{r.reg_1_8_2.toFixed(1)}</p>
                  </div>
                </div>

                {/* Consumption */}
                {r.consumption_since_prev_total !== null && (
                  <div className="bg-green-50 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-green-700">ব্যবহার</span>
                    <span className="text-xs font-semibold text-green-800">
                      {r.consumption_since_prev_total.toFixed(1)} kWh
                      {r.consumption_since_prev_t1 !== null && r.consumption_since_prev_t2 !== null && (
                        <span className="font-normal text-green-600 ml-1">
                          (T1: {r.consumption_since_prev_t1.toFixed(1)}, T2: {r.consumption_since_prev_t2.toFixed(1)})
                        </span>
                      )}
                    </span>
                  </div>
                )}

                {r.note && (
                  <p className="text-xs text-gray-500 mt-2 italic">"{r.note}"</p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Load More */}
        {hasMore && !loading && (
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="w-full py-3 rounded-xl border border-gray-300 text-gray-600 font-medium text-sm disabled:opacity-50"
          >
            {loadingMore ? 'লোড হচ্ছে...' : 'আরও দেখুন'}
          </button>
        )}
      </div>
    </div>
    </MobileLayout>
  )
}
