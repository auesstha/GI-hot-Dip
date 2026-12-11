import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface StockRow {
  id: string
  code: string
  name: string
  type: string
  size: string | null
  factory_stock: number
  at_bhatti: number
  total_stock: number
  avg_cost: number
  stock_value: number
}

const TYPE_LABEL: Record<string, string> = {
  black_wire: 'ব্ল্যাক ওয়্যার',
  black_wire_pora: 'ব্ল্যাক ওয়্যার (পোড়া)',
  gi_wire: 'জিআই ওয়্যার',
  jhar_wire: 'ঝার ওয়্যার',
  scrap: 'স্ক্র্যাপ',
}

function fmt(n: number) { return n.toLocaleString('en-BD', { maximumFractionDigits: 1 }) }
function fmtBDT(n: number) { return '৳' + Math.round(n).toLocaleString() }

export default function ProductStock() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<StockRow[]>([])
  const [loading, setLoading] = useState(true)
  const [filterType, setFilterType] = useState<string>('all')

  const fetchStock = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_product_stock')
      .select('id,code,name,type,size,factory_stock,at_bhatti,total_stock,avg_cost,stock_value')
      .eq('status', 'active')
      .order('type')
      .order('name')
    setRows((data ?? []) as StockRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchStock() }, [fetchStock])

  const types = ['all', ...Array.from(new Set(rows.map(r => r.type)))]
  const filtered = filterType === 'all' ? rows : rows.filter(r => r.type === filterType)
  const totalValue = filtered.reduce((s, r) => s + r.stock_value, 0)
  const totalFactory = filtered.reduce((s, r) => s + r.factory_stock, 0)
  const totalBhatti = filtered.reduce((s, r) => s + r.at_bhatti, 0)

  return (
    <MobileLayout>
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">পণ্য স্টক</h1>
        <button onClick={() => navigate('/stock/materials')}
          className="text-xs text-blue-200 border border-blue-500 px-2 py-1 rounded-lg">
          কাঁচামাল
        </button>
      </div>

      {/* Type filter */}
      <div className="bg-white border-b border-gray-200 px-4 py-2">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {types.map(t => (
            <button key={t} onClick={() => setFilterType(t)}
              className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full font-medium ${
                filterType === t ? 'bg-blue-700 text-white' : 'bg-gray-100 text-gray-600'
              }`}>
              {t === 'all' ? 'সব' : TYPE_LABEL[t] ?? t}
            </button>
          ))}
        </div>
      </div>

      {/* Summary */}
      {!loading && filtered.length > 0 && (
        <div className="grid grid-cols-3 bg-blue-50 border-b border-blue-100 px-4 py-2 text-xs gap-2">
          <div><p className="text-gray-400">ফ্যাক্টরি</p><p className="font-bold text-blue-800">{fmt(totalFactory)} KG</p></div>
          <div><p className="text-gray-400">ভাট্টি</p><p className="font-bold text-orange-700">{fmt(totalBhatti)} KG</p></div>
          <div><p className="text-gray-400">মূল্য</p><p className="font-bold text-green-700">{fmtBDT(totalValue)}</p></div>
        </div>
      )}

      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📦</p>
            <p className="text-sm">কোনো পণ্য নেই</p>
          </div>
        ) : filtered.map(r => (
          <div key={r.id} className={`bg-white rounded-2xl shadow-sm p-4 ${r.factory_stock < 0 ? 'border border-red-200' : ''}`}>
            <div className="flex items-start justify-between gap-2 mb-2">
              <div>
                <p className="text-sm font-bold text-gray-800">{r.name}</p>
                <p className="text-xs text-gray-400">{r.code}{r.size ? ` · ${r.size}` : ''} · {TYPE_LABEL[r.type] ?? r.type}</p>
              </div>
              {r.factory_stock < 0 && (
                <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full flex-shrink-0">ঋণাত্মক</span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="bg-gray-50 rounded-xl p-2 text-center">
                <p className="text-gray-400 mb-0.5">ফ্যাক্টরি</p>
                <p className={`font-bold ${r.factory_stock < 0 ? 'text-red-600' : 'text-blue-800'}`}>{fmt(r.factory_stock)} KG</p>
              </div>
              <div className="bg-orange-50 rounded-xl p-2 text-center">
                <p className="text-gray-400 mb-0.5">ভাট্টি</p>
                <p className="font-bold text-orange-700">{fmt(r.at_bhatti)} KG</p>
              </div>
              <div className="bg-green-50 rounded-xl p-2 text-center">
                <p className="text-gray-400 mb-0.5">মোট</p>
                <p className="font-bold text-green-700">{fmt(r.total_stock)} KG</p>
              </div>
            </div>
            <div className="flex justify-between mt-2 text-xs text-gray-500">
              <span>গড় দর: ৳{(r.avg_cost || 0).toLocaleString('en-BD', { maximumFractionDigits: 1 })}/KG</span>
              <span className="font-semibold text-gray-700">{fmtBDT(r.stock_value)}</span>
            </div>
          </div>
        ))}
      </div>
    </MobileLayout>
  )
}
