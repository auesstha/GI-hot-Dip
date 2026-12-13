import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'

interface IntegrityRow {
  check_type: string
  txn_no: string
  detail: string
  ref: string
}

const CHECK_LABELS: Record<string, { label: string; desc: string; color: string; emoji: string }> = {
  purchase_no_rate:       { label: 'ক্রয় — রেট নেই',         desc: 'নিশ্চিত স্ট্যাটাসে রেট ফাঁকা',           color: 'bg-orange-50 border-orange-200 text-orange-800', emoji: '🔢' },
  sale_no_rate:           { label: 'বিক্রয় — রেট নেই',       desc: 'নিশ্চিত স্ট্যাটাসে রেট ফাঁকা',           color: 'bg-orange-50 border-orange-200 text-orange-800', emoji: '🔢' },
  negative_product_stock: { label: 'ঋণাত্মক পণ্য স্টক',      desc: 'স্টক শূন্যের নিচে গেছে',                  color: 'bg-red-50 border-red-200 text-red-800',          emoji: '📦' },
  negative_material_stock:{ label: 'ঋণাত্মক কাঁচামাল স্টক', desc: 'স্টক শূন্যের নিচে গেছে',                  color: 'bg-red-50 border-red-200 text-red-800',          emoji: '🧪' },
  missing_entry_type:     { label: 'এন্ট্রি টাইপ নেই',        desc: 'এন্ট্রির ধরন খালি',                       color: 'bg-yellow-50 border-yellow-200 text-yellow-800', emoji: '❓' },
}

function groupBy<T>(arr: T[], key: (item: T) => string): Record<string, T[]> {
  return arr.reduce((acc, item) => {
    const k = key(item)
    ;(acc[k] = acc[k] ?? []).push(item)
    return acc
  }, {} as Record<string, T[]>)
}

export default function IntegrityCheck() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<IntegrityRow[]>([])
  const [loading, setLoading] = useState(true)
  const [lastChecked, setLastChecked] = useState<Date | null>(null)

  async function fetchData() {
    setLoading(true)
    const { data } = await supabase.from('v_integrity_checks').select('*')
    setRows((data ?? []) as IntegrityRow[])
    setLastChecked(new Date())
    setLoading(false)
  }

  useEffect(() => { fetchData() }, [])

  const grouped = groupBy(rows, r => r.check_type)
  const checkTypes = Object.keys(grouped)

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-20">
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-xl bg-gray-100 flex items-center justify-center active:bg-gray-200"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold text-gray-900">ইন্টিগ্রিটি চেক</h1>
            <p className="text-xs text-gray-400">
              {lastChecked
                ? `শেষ চেক: ${lastChecked.toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })}`
                : 'ডেটা যাচাই করা হচ্ছে…'}
            </p>
          </div>
          <button
            onClick={fetchData}
            disabled={loading}
            className="w-9 h-9 rounded-xl bg-green-50 border border-green-200 flex items-center justify-center active:bg-green-100 disabled:opacity-40"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 text-green-700 ${loading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">

        {/* ── Summary card ──────────────────────────────────── */}
        <div className={`rounded-2xl border p-4 flex items-center gap-4 ${
          loading ? 'bg-gray-50 border-gray-200'
          : rows.length === 0 ? 'bg-green-50 border-green-200'
          : 'bg-red-50 border-red-200'
        }`}>
          <div className="text-3xl">
            {loading ? '⏳' : rows.length === 0 ? '✅' : '⚠️'}
          </div>
          <div>
            {loading ? (
              <p className="text-sm font-semibold text-gray-600">যাচাই করা হচ্ছে…</p>
            ) : rows.length === 0 ? (
              <>
                <p className="text-sm font-bold text-green-800">সব ঠিকঠাক!</p>
                <p className="text-xs text-green-600">কোনো ডেটা সমস্যা পাওয়া যায়নি</p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-red-800">{rows.length}টি সমস্যা পাওয়া গেছে</p>
                <p className="text-xs text-red-600">{checkTypes.length}টি ভিন্ন ধরনের সমস্যা</p>
              </>
            )}
          </div>
        </div>

        {/* ── Issue groups ──────────────────────────────────── */}
        {!loading && checkTypes.length > 0 && checkTypes.map(type => {
          const items = grouped[type]
          const meta = CHECK_LABELS[type] ?? {
            label: type, desc: '', color: 'bg-gray-50 border-gray-200 text-gray-800', emoji: '❗'
          }
          return (
            <div key={type} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              {/* Group header */}
              <div className={`px-4 py-3 border-b border-gray-100 flex items-center gap-3`}>
                <span className="text-xl">{meta.emoji}</span>
                <div className="flex-1">
                  <p className="text-sm font-bold text-gray-900">{meta.label}</p>
                  <p className="text-xs text-gray-400">{meta.desc}</p>
                </div>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${meta.color}`}>
                  {items.length}টি
                </span>
              </div>

              {/* Rows */}
              {items.map((row, i) => (
                <div
                  key={i}
                  className={`px-4 py-3 ${i < items.length - 1 ? 'border-b border-gray-50' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-mono text-gray-700 font-medium">{row.txn_no}</p>
                      {row.detail && row.detail !== row.txn_no && (
                        <p className="text-xs text-gray-400 mt-0.5">{row.detail}</p>
                      )}
                    </div>
                    {row.ref && (
                      <p className="text-[11px] font-mono text-gray-300 flex-shrink-0 max-w-[120px] truncate">{row.ref}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        })}

        {/* ── Empty loading skeletons ────────────────────────── */}
        {loading && (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-2xl border border-gray-100 p-4 animate-pulse">
                <div className="h-4 bg-gray-100 rounded w-1/3 mb-2" />
                <div className="h-3 bg-gray-100 rounded w-2/3" />
              </div>
            ))}
          </div>
        )}

        {/* ── Help note ─────────────────────────────────────── */}
        {!loading && (
          <div className="bg-blue-50 rounded-2xl border border-blue-100 px-4 py-3">
            <p className="text-xs text-blue-700 font-semibold mb-1">এই চেক কী দেখায়?</p>
            <ul className="text-xs text-blue-600 space-y-1 list-disc list-inside">
              <li>ক্রয় বা বিক্রয় এন্ট্রিতে রেট ফাঁকা (নিশ্চিত স্ট্যাটাসে)</li>
              <li>পণ্য বা কাঁচামাল স্টক ঋণাত্মক</li>
              <li>এন্ট্রি টাইপ ছাড়া লেনদেন</li>
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
