import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel,
  fetchCostDoctorAlerts, type CostAlert,
} from '../../utils/costingUtils'

const SEVERITY_CONFIG = {
  critical: { color: 'bg-red-50 border-red-300', badgeColor: 'bg-red-600 text-white', icon: '🚨', label: 'জরুরি' },
  warning:  { color: 'bg-amber-50 border-amber-200', badgeColor: 'bg-amber-500 text-white', icon: '⚠️', label: 'সতর্কতা' },
  info:     { color: 'bg-blue-50 border-blue-200', badgeColor: 'bg-blue-500 text-white', icon: 'ℹ️', label: 'তথ্য' },
}

export default function CostDoctor() {
  const navigate = useNavigate()
  const { state } = useLocation() as any

  const availableWeeks = getWeeksBack(13)
  const initWeek = state?.weekStart
    ? availableWeeks.find(w => w.weekStart === state.weekStart) ?? getWeekBounds()
    : getWeekBounds()
  const [selectedWeek, setSelectedWeek] = useState(initWeek)

  const [alerts, setAlerts] = useState<CostAlert[]>([])
  const [loading, setLoading] = useState(false)
  const [filterSeverity, setFilterSeverity] = useState<'all' | 'critical' | 'warning' | 'info'>('all')

  const loadAlerts = useCallback(async () => {
    setLoading(true)
    try {
      const data = await fetchCostDoctorAlerts(selectedWeek.weekStart, selectedWeek.weekEnd)
      setAlerts(data)
    } finally {
      setLoading(false)
    }
  }, [selectedWeek])

  useEffect(() => { loadAlerts() }, [loadAlerts])

  const filtered = alerts.filter(a => filterSeverity === 'all' || a.severity === filterSeverity)

  const counts = {
    critical: alerts.filter(a => a.severity === 'critical').length,
    warning: alerts.filter(a => a.severity === 'warning').length,
    info: alerts.filter(a => a.severity === 'info').length,
  }

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-red-900 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-red-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">AI খরচ ডাক্তার</h1>
            <p className="text-red-300 text-xs">খরচ হিসাবের সমস্যা চিহ্নিতকরণ</p>
          </div>
        </div>

        <select
          className="w-full bg-red-800 text-white text-sm rounded-lg px-3 py-2 border border-red-600 focus:outline-none mb-3"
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

        {/* Summary */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2 text-center">
            {(['critical', 'warning', 'info'] as const).map(sev => (
              <button
                key={sev}
                onClick={() => setFilterSeverity(filterSeverity === sev ? 'all' : sev)}
                className={`rounded-xl py-2 transition-colors ${
                  filterSeverity === sev ? 'ring-2 ring-white' : ''
                } ${
                  sev === 'critical' ? 'bg-red-700' :
                  sev === 'warning' ? 'bg-amber-600' : 'bg-blue-700'
                }`}
              >
                <p className="text-xl font-black">{counts[sev]}</p>
                <p className="text-xs opacity-80">
                  {sev === 'critical' ? 'জরুরি' : sev === 'warning' ? 'সতর্কতা' : 'তথ্য'}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="px-4 py-4 space-y-3">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-red-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-6 text-center">
            <p className="text-4xl mb-2">✅</p>
            <p className="font-bold text-green-800">
              {filterSeverity === 'all' ? 'কোনো সমস্যা পাওয়া যায়নি' : `এই ধরনের কোনো সমস্যা নেই`}
            </p>
            <p className="text-xs text-green-600 mt-1">
              {formatWeekLabel(selectedWeek.weekStart, selectedWeek.weekEnd)} সপ্তাহের জন্য
            </p>
          </div>
        )}

        {/* Filter chip when active */}
        {filterSeverity !== 'all' && (
          <button
            onClick={() => setFilterSeverity('all')}
            className="flex items-center gap-2 text-sm text-gray-600"
          >
            <span className="text-xs bg-gray-200 px-2 py-0.5 rounded-full">
              {filterSeverity === 'critical' ? '🚨 জরুরি' : filterSeverity === 'warning' ? '⚠️ সতর্কতা' : 'ℹ️ তথ্য'}
            </span>
            <span className="text-xs text-blue-600 underline">সব দেখুন</span>
          </button>
        )}

        {!loading && filtered.map((alert, idx) => {
          const cfg = SEVERITY_CONFIG[alert.severity]
          return (
            <div key={idx} className={`rounded-2xl border p-4 ${cfg.color}`}>
              <div className="flex items-start gap-3">
                <span className="text-2xl flex-shrink-0">{cfg.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${cfg.badgeColor}`}>
                      {cfg.label}
                    </span>
                    <span className="text-xs text-gray-500 bg-white/60 px-2 py-0.5 rounded-full">
                      {alert.category}
                    </span>
                  </div>
                  <h3 className="font-bold text-gray-900 text-sm">{alert.titleBn}</h3>
                  {alert.affectedItem && (
                    <p className="text-xs text-gray-600 mt-0.5">
                      <span className="font-medium">প্রভাবিত:</span> {alert.affectedItem}
                    </p>
                  )}
                  <p className="text-xs text-gray-700 mt-1 leading-relaxed">{alert.detailBn}</p>
                  {alert.recommended && (
                    <div className="mt-2 bg-white/60 rounded-lg px-3 py-2">
                      <p className="text-xs font-medium text-gray-700">💡 পরামর্শ:</p>
                      <p className="text-xs text-gray-600 mt-0.5">{alert.recommended}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })}

        {/* What the doctor checks */}
        {!loading && (
          <div className="bg-gray-50 rounded-2xl border border-gray-100 p-4">
            <h2 className="text-sm font-bold text-gray-700 mb-3">🔍 ডাক্তার কী পরীক্ষা করে</h2>
            <div className="space-y-1.5 text-xs text-gray-600">
              {[
                'সাইজ-ভিত্তিক ব্ল্যাক ওয়্যার ক্রয়দর আছে কিনা',
                'জিংক ক্রয়দর পাওয়া যাচ্ছে কিনা',
                'সাপ্তাহিক হাজিরা এন্ট্রি আছে কিনা',
                'অনুমোদিত জিংক স্ট্যান্ডার্ড নির্ধারিত কিনা',
                'এই সপ্তাহে উৎপাদন হয়েছে কিনা',
                'পুরোনো ক্রয়দর ব্যবহৃত হচ্ছে কিনা',
                'জিংক খরচ স্ট্যান্ডার্ড থেকে বেশি কিনা',
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-2">
                  <span className="text-green-500 flex-shrink-0">✓</span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-3">
              * AI ডাক্তার শুধু সমস্যা চিহ্নিত করে, স্বয়ংক্রিয়ভাবে কোনো হিসাব পরিবর্তন করে না।
            </p>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
