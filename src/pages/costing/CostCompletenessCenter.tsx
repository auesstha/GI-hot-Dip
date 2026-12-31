import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel,
  fmtBDT,
  fetchCostCompleteness, type CostCompletenessItem,
} from '../../utils/costingUtils'

const STATUS_CONFIG = {
  ok:        { icon: '✅', label: 'পাওয়া গেছে',  bg: 'bg-green-50',  border: 'border-green-200',  text: 'text-green-800' },
  missing:   { icon: '❌', label: 'তথ্য নেই',     bg: 'bg-red-50',    border: 'border-red-200',    text: 'text-red-800' },
  estimated: { icon: '📊', label: 'আনুমানিক',     bg: 'bg-amber-50',  border: 'border-amber-200',  text: 'text-amber-800' },
  pending:   { icon: '⏳', label: 'অপেক্ষমাণ',    bg: 'bg-blue-50',   border: 'border-blue-200',   text: 'text-blue-800' },
}

const ACTION_MAP: Record<string, { label: string; path: string }> = {
  labour:        { label: 'উপস্থিতি দেখুন',       path: '/entry/attendance' },
  electricity:   { label: 'বিদ্যুৎ এন্ট্রি করুন', path: '/electricity/new-reading' },
  transport:     { label: 'ক্যাশবুক এন্ট্রি',      path: '/entry/cashbook' },
  admin:         { label: 'ক্যাশবুক এন্ট্রি',      path: '/entry/cashbook' },
  maintenance:   { label: 'ক্যাশবুক এন্ট্রি',      path: '/entry/cashbook' },
  acid:          { label: 'এসিড চক্র দেখুন',       path: '/costing/acid-cycles' },
  zinc_missing:  { label: 'উৎপাদন সংশোধন',         path: '/entry/production' },
}

export default function CostCompletenessCenter() {
  const navigate = useNavigate()
  const { state } = useLocation() as any

  const availableWeeks = getWeeksBack(13)
  const initWeek = state?.weekStart
    ? availableWeeks.find(w => w.weekStart === state.weekStart) ?? getWeekBounds()
    : getWeekBounds()
  const [selectedWeek, setSelectedWeek] = useState(initWeek)
  const [items, setItems] = useState<CostCompletenessItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchCostCompleteness(selectedWeek.weekStart, selectedWeek.weekEnd)
      setItems(data)
    } catch (e: any) {
      setError(e.message ?? 'ডেটা লোড করা যায়নি')
    } finally {
      setLoading(false)
    }
  }, [selectedWeek])

  useEffect(() => { loadData() }, [loadData])

  const okCount = items.filter(i => i.status === 'ok').length
  const missingCount = items.filter(i => i.status === 'missing').length
  const estimatedCount = items.filter(i => i.status === 'estimated').length
  const totalCount = items.length
  const completePct = totalCount > 0 ? Math.round((okCount / totalCount) * 100) : 0

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-emerald-900 to-emerald-700 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-emerald-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold leading-tight">উৎপাদন খরচ যাচাই কেন্দ্র</h1>
            <p className="text-emerald-300 text-xs">Cost Completeness Center</p>
          </div>
        </div>
        <select
          className="w-full bg-emerald-800 text-white text-sm rounded-lg px-3 py-2 border border-emerald-600 focus:outline-none"
          value={selectedWeek.weekStart}
          onChange={e => {
            const w = availableWeeks.find(wk => wk.weekStart === e.target.value)
            if (w) setSelectedWeek(w)
          }}
        >
          {availableWeeks.map(w => (
            <option key={w.weekStart} value={w.weekStart}>
              {w.label} ({formatWeekLabel(w.weekStart, w.weekEnd)})
            </option>
          ))}
        </select>
      </div>

      <div className="px-4 py-4 space-y-4">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">⚠ {error}</div>
        )}

        {/* Summary scorecard */}
        {!loading && items.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
            <h2 className="text-sm font-bold text-gray-800 mb-3">সামগ্রিক স্কোর</h2>
            <div className="flex items-center gap-4">
              {/* Circle */}
              <div className="relative w-20 h-20 flex-shrink-0">
                <svg className="w-20 h-20 -rotate-90" viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#e5e7eb" strokeWidth="3" />
                  <circle
                    cx="18" cy="18" r="15.9" fill="none"
                    stroke={completePct >= 80 ? '#16a34a' : completePct >= 50 ? '#d97706' : '#dc2626'}
                    strokeWidth="3"
                    strokeDasharray={`${completePct} ${100 - completePct}`}
                    strokeLinecap="round"
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className={`text-lg font-bold ${
                    completePct >= 80 ? 'text-green-700' : completePct >= 50 ? 'text-amber-700' : 'text-red-700'
                  }`}>{completePct}%</span>
                </div>
              </div>
              <div className="flex-1 space-y-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <span className="w-5">✅</span>
                  <span className="text-gray-600">পাওয়া গেছে</span>
                  <span className="ml-auto font-bold text-green-700">{okCount}</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="w-5">📊</span>
                  <span className="text-gray-600">আনুমানিক</span>
                  <span className="ml-auto font-bold text-amber-700">{estimatedCount}</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="w-5">❌</span>
                  <span className="text-gray-600">তথ্য নেই</span>
                  <span className="ml-auto font-bold text-red-700">{missingCount}</span>
                </div>
              </div>
            </div>
            {missingCount > 0 && (
              <p className="text-xs text-red-600 mt-3 bg-red-50 rounded-lg px-3 py-2">
                ⚠ {missingCount}টি খরচ তথ্য পাওয়া যায়নি। এই সপ্তাহের খরচ হিসাব অসম্পূর্ণ।
              </p>
            )}
          </div>
        )}

        {/* Component list */}
        {!loading && items.map((item, idx) => {
          const cfg = STATUS_CONFIG[item.status] ?? STATUS_CONFIG.missing
          const action = ACTION_MAP[item.component]
          return (
            <div key={idx} className={`rounded-xl border p-4 ${cfg.bg} ${cfg.border}`}>
              <div className="flex items-start gap-3">
                <span className="text-xl mt-0.5">{cfg.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-gray-900">{item.componentBn}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${cfg.text} ${cfg.bg} border ${cfg.border}`}>
                      {cfg.label}
                    </span>
                  </div>
                  <p className="text-xs text-gray-600 mt-1">{item.noteBn}</p>
                  {item.amount > 0 && item.status !== 'missing' && (
                    <p className="text-xs font-semibold text-gray-800 mt-1">
                      {item.component === 'zinc_missing' || item.component === 'production'
                        ? item.amount.toFixed(0) + (item.component === 'production' ? ' KG' : ' টি')
                        : fmtBDT(item.amount)}
                    </p>
                  )}
                  <p className="text-xs text-gray-400 mt-1">উৎস: {item.source}</p>
                </div>
              </div>
              {action && item.status === 'missing' && (
                <button
                  onClick={() => navigate(action.path)}
                  className="mt-3 w-full text-center text-xs font-semibold text-white bg-gray-700 hover:bg-gray-800 rounded-lg py-2 active:opacity-80"
                >
                  {action.label} →
                </button>
              )}
            </div>
          )
        })}

        {!loading && items.length === 0 && !error && (
          <div className="text-center py-12 text-gray-400">
            <p className="text-3xl mb-2">📋</p>
            <p className="text-sm">ডেটা লোড হয়নি</p>
          </div>
        )}

        {/* Help text */}
        {!loading && items.length > 0 && (
          <div className="bg-gray-50 rounded-xl p-4 text-xs text-gray-500 space-y-1">
            <p className="font-semibold text-gray-700 mb-2">কীভাবে পড়বেন:</p>
            <p>✅ <strong>পাওয়া গেছে</strong> — এই সপ্তাহের জন্য তথ্য পাওয়া গেছে</p>
            <p>📊 <strong>আনুমানিক</strong> — সঠিক তথ্য নেই, আনুমানিক মান ব্যবহার হচ্ছে</p>
            <p>❌ <strong>তথ্য নেই</strong> — এই খরচ উৎপাদন হিসাবে যোগ হয়নি</p>
            <p className="pt-1 text-red-500">❌ বিভাগের খরচ শূন্য (০) দেখাবে — এটি নিশ্চিত শূন্য নয়, তথ্য অনুপস্থিত</p>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
