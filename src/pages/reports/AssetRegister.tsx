import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface AssetRow {
  id: string
  reference_id: string
  name: string
  category: string | null
  qty: number
  location: string | null
  status: string
  purchase_date: string | null
  purchase_cost: number
  sale_amount: number
  notes: string | null
}

const STATUS_LABEL: Record<string, string> = {
  in_use: 'ব্যবহারে',
  stored: 'সংরক্ষিত',
  for_sale: 'বিক্রয়ের জন্য',
  sold: 'বিক্রিত',
  scrapped: 'বাতিল',
}

const STATUS_COLOR: Record<string, string> = {
  in_use: 'bg-green-100 text-green-700',
  stored: 'bg-blue-100 text-blue-700',
  for_sale: 'bg-yellow-100 text-yellow-700',
  sold: 'bg-gray-100 text-gray-500',
  scrapped: 'bg-red-100 text-red-700',
}

const ALL_FILTER = '__all__'

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function AssetRegister() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<AssetRow[]>([])
  const [loading, setLoading] = useState(true)
  const [activeFilter, setActiveFilter] = useState<string>(ALL_FILTER)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('assets')
      .select('*')
      .order('purchase_date', { ascending: false })
      .order('name', { ascending: true })

    setRows((data ?? []).map((r: any) => ({
      id: r.id,
      reference_id: r.reference_id,
      name: r.name,
      category: r.category,
      qty: Number(r.qty ?? 1),
      location: r.location,
      status: r.status,
      purchase_date: r.purchase_date,
      purchase_cost: Number(r.purchase_cost ?? 0),
      sale_amount: Number(r.sale_amount ?? 0),
      notes: r.notes,
    })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // Unique categories
  const categories = Array.from(new Set(rows.map(r => r.category ?? 'অন্যান্য')))
    .sort((a, b) => a.localeCompare(b))

  const filtered = activeFilter === ALL_FILTER
    ? rows
    : rows.filter(r => (r.category ?? 'অন্যান্য') === activeFilter)

  const totalPurchaseCost = filtered.reduce((s, r) => s + r.purchase_cost, 0)
  const totalSaleAmount = filtered
    .filter(r => r.status === 'sold')
    .reduce((s, r) => s + r.sale_amount, 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-slate-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-slate-300 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">সম্পদ রেজিস্টার</h1>
      </div>

      {/* Category filter tabs */}
      {!loading && categories.length > 1 && (
        <div className="bg-white border-b border-gray-200 px-4 py-2 flex gap-2 overflow-x-auto scrollbar-hide">
          <button
            onClick={() => setActiveFilter(ALL_FILTER)}
            className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
              activeFilter === ALL_FILTER
                ? 'bg-slate-700 text-white'
                : 'bg-gray-100 text-gray-600'
            }`}
          >
            সব
          </button>
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setActiveFilter(cat)}
              className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
                activeFilter === cat
                  ? 'bg-slate-700 text-white'
                  : 'bg-gray-100 text-gray-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Summary */}
      {!loading && filtered.length > 0 && (
        <div className="bg-slate-50 border-b border-slate-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">ক্রয় মূল্য: </span>
            <span className="font-bold text-slate-700">{formatBDT(totalPurchaseCost)}</span>
          </div>
          {totalSaleAmount > 0 && (
            <div>
              <span className="text-gray-400">বিক্রয় মূল্য: </span>
              <span className="font-bold text-green-700">{formatBDT(totalSaleAmount)}</span>
            </div>
          )}
          <div>
            <span className="text-gray-400">মোট: </span>
            <span className="font-bold text-gray-600">{filtered.length}টি</span>
          </div>
        </div>
      )}

      {/* List */}
      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-slate-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏗️</p>
            <p className="text-sm">কোনো সম্পদ নেই</p>
          </div>
        ) : (
          <>
            {filtered.map(r => (
              <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-gray-800">{r.name}</p>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${STATUS_COLOR[r.status] ?? 'bg-gray-100 text-gray-500'}`}>
                        {STATUS_LABEL[r.status] ?? r.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs text-gray-500">
                      {r.category && <span>বিভাগ: {r.category}</span>}
                      {r.qty > 1 && <span>পরিমাণ: {r.qty}</span>}
                      {r.location && <span>স্থান: {r.location}</span>}
                      {r.purchase_date && <span>{formatDate(r.purchase_date)}</span>}
                    </div>
                    {r.notes && (
                      <p className="text-xs text-gray-400 mt-1 truncate">{r.notes}</p>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-sm font-bold text-gray-800">{formatBDT(r.purchase_cost)}</p>
                    {r.status === 'sold' && r.sale_amount > 0 && (
                      <p className="text-xs text-green-600 mt-0.5">বিক্রয়: {formatBDT(r.sale_amount)}</p>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {/* Summary footer */}
            <div className="bg-slate-100 rounded-2xl p-4 mt-2">
              <div className="flex justify-between items-center text-sm">
                <span className="font-semibold text-gray-700">মোট ক্রয় মূল্য</span>
                <span className="font-bold text-slate-800">{formatBDT(totalPurchaseCost)}</span>
              </div>
              {totalSaleAmount > 0 && (
                <div className="flex justify-between items-center text-sm mt-1">
                  <span className="font-semibold text-gray-700">মোট বিক্রয় মূল্য</span>
                  <span className="font-bold text-green-700">{formatBDT(totalSaleAmount)}</span>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </MobileLayout>
  )
}
