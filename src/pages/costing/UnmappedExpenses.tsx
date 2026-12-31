import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import {
  getWeekBounds, getWeeksBack, formatWeekLabel, fmtBDT,
  fetchUnmappedExpenses, type UnmappedExpenseRow,
} from '../../utils/costingUtils'
import { PL_GROUP_BN } from '../../utils/costingUtils'

const SUGGESTED_LABEL: Record<string, { label: string; color: string }> = {
  manufacturing: { label: 'উৎপাদন খরচ', color: 'bg-blue-100 text-blue-800' },
  selling:       { label: 'বিক্রয় খরচ',  color: 'bg-purple-100 text-purple-800' },
  admin:         { label: 'এডমিন খরচ',   color: 'bg-orange-100 text-orange-800' },
  finance:       { label: 'ফিনান্স খরচ', color: 'bg-red-100 text-red-800' },
  unknown:       { label: 'অজানা',        color: 'bg-gray-100 text-gray-700' },
}

export default function UnmappedExpenses() {
  const navigate = useNavigate()

  const availableWeeks = getWeeksBack(13)
  const [selectedWeek, setSelectedWeek] = useState(getWeekBounds())
  const [rows, setRows] = useState<UnmappedExpenseRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchUnmappedExpenses(selectedWeek.weekStart, selectedWeek.weekEnd)
      setRows(data)
    } catch (e: any) {
      setError(e.message ?? 'ডেটা লোড করা যায়নি')
    } finally {
      setLoading(false)
    }
  }, [selectedWeek])

  useEffect(() => { loadData() }, [loadData])

  const totalUnmapped = rows.filter(r => !r.hasClassification).length
  const totalAmount = rows.reduce((s, r) => s + r.amount, 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-orange-900 to-orange-700 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => navigate(-1)} className="text-orange-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold leading-tight">উৎপাদন খরচে যুক্ত হয়নি</h1>
            <p className="text-orange-300 text-xs">Unmapped / Uncategorized Expenses</p>
          </div>
        </div>
        <select
          className="w-full bg-orange-800 text-white text-sm rounded-lg px-3 py-2 border border-orange-600 focus:outline-none"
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

      <div className="px-4 py-4 space-y-3">
        {loading && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">⚠ {error}</div>
        )}

        {!loading && rows.length === 0 && !error && (
          <div className="text-center py-12">
            <p className="text-3xl mb-2">✅</p>
            <p className="text-sm text-gray-600 font-medium">এই সপ্তাহে কোনো অশ্রেণীবদ্ধ খরচ নেই</p>
            <p className="text-xs text-gray-400 mt-1">সব খরচ সঠিকভাবে ম্যাপ করা আছে</p>
          </div>
        )}

        {!loading && rows.length > 0 && (
          <>
            {/* Summary */}
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-4">
              <p className="text-sm font-bold text-orange-900">
                {rows.length}টি খরচ এন্ট্রি উৎপাদন হিসাবে যুক্ত হয়নি
              </p>
              <p className="text-xs text-orange-700 mt-1">মোট পরিমাণ: {fmtBDT(totalAmount)}</p>
              {totalUnmapped > 0 && (
                <p className="text-xs text-red-600 mt-1">
                  {totalUnmapped}টি এন্ট্রির কোনো খরচ শ্রেণী নেই
                </p>
              )}
            </div>

            {/* Expense rows */}
            {rows.map((row, idx) => {
              const suggested = SUGGESTED_LABEL[row.suggestedCategory] ?? SUGGESTED_LABEL.unknown
              const plLabel = PL_GROUP_BN[row.plGroup] ?? row.plGroup
              return (
                <div key={idx} className="bg-white rounded-xl border border-gray-100 p-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-semibold text-sm text-gray-900">{row.expenseName}</span>
                        {!row.hasClassification && (
                          <span className="text-xs bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full">শ্রেণী নেই</span>
                        )}
                        <span className={`text-xs px-1.5 py-0.5 rounded-full ${suggested.color}`}>
                          → {suggested.label}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500">
                        {row.entryDate} · {row.txnNo}
                      </p>
                      {row.partyName !== '—' && (
                        <p className="text-xs text-gray-500">{row.partyName}</p>
                      )}
                      <p className="text-xs text-gray-400 mt-1">
                        P&L গ্রুপ: {plLabel}
                        {row.costingCategory && ` · শ্রেণী: ${row.costingCategory}`}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="font-bold text-gray-900">{fmtBDT(row.amount)}</p>
                    </div>
                  </div>
                </div>
              )
            })}

            {/* Info box */}
            <div className="bg-gray-50 rounded-xl p-4 text-xs text-gray-500 space-y-2">
              <p className="font-semibold text-gray-700">এই খরচগুলো কেন দেখা যাচ্ছে?</p>
              <p>এই খরচ এন্ট্রিগুলো ক্যাশবুকে রেকর্ড করা আছে কিন্তু উৎপাদন খরচ হিসাবে শ্রেণীবদ্ধ করা হয়নি।</p>
              <p>সুপার অ্যাডমিন Expense Master → Costing Classification থেকে এই খরচগুলো সঠিক বিভাগে রাখতে পারবেন।</p>
              <p className="text-orange-600">⚠ এই খরচ বর্তমান উৎপাদন খরচে যোগ হচ্ছে না।</p>
            </div>
          </>
        )}
      </div>
    </MobileLayout>
  )
}
