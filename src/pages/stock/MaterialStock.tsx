import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface StockRow {
  id: string
  name: string
  unit: string
  category: string
  stock_qty: number
  avg_cost: number
  stock_value: number
  is_negative: boolean
}

interface WireRow {
  id: string
  name: string
  size: string | null
  factory_stock: number
  total_stock: number
  avg_cost: number
  stock_value: number
}

function fmt(n: number) { return n.toLocaleString('en-BD', { maximumFractionDigits: 1 }) }
function fmtBDT(n: number) { return '৳' + Math.round(n).toLocaleString() }

export default function MaterialStock() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<StockRow[]>([])
  const [wireRows, setWireRows] = useState<WireRow[]>([])
  const [loading, setLoading] = useState(true)
  const [showZero, setShowZero] = useState(false)

  const fetchStock = useCallback(async () => {
    setLoading(true)
    const [{ data: matData }, { data: wireData }] = await Promise.all([
      supabase
        .from('v_material_stock')
        .select('id,name,unit,category,stock_qty,avg_cost,stock_value,is_negative')
        .eq('status', 'active')
        .order('category')
        .order('name'),
      // black_wire and black_wire_pora are used as raw material in production
      supabase
        .from('v_product_stock')
        .select('id,name,size,factory_stock,total_stock,avg_cost,stock_value')
        .eq('status', 'active')
        .in('type', ['black_wire', 'black_wire_pora'])
        .order('name'),
    ])
    setRows((matData ?? []) as StockRow[])
    setWireRows((wireData ?? []) as WireRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchStock() }, [fetchStock])

  const visibleWireRows = showZero ? wireRows : wireRows.filter(r => r.factory_stock !== 0)
  const visibleRows     = showZero ? rows     : rows.filter(r => r.stock_qty !== 0)
  const totalValue = rows.reduce((s, r) => s + r.stock_value, 0)
                   + wireRows.reduce((s, r) => s + r.stock_value, 0)
  const hasAny = rows.length > 0 || wireRows.length > 0
  const hiddenCount = (wireRows.length - visibleWireRows.length) + (rows.length - visibleRows.length)

  return (
    <MobileLayout>
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/stock/products')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">কাঁচামাল স্টক</h1>
      </div>

      {!loading && hasAny && (
        <div className="bg-blue-50 border-b border-blue-100 px-4 py-2 flex items-center justify-between text-xs">
          <div><span className="text-gray-400">মোট মূল্য: </span><span className="font-bold text-green-700">{fmtBDT(totalValue)}</span></div>
          <button onClick={() => setShowZero(v => !v)}
            className={`px-2.5 py-1 rounded-full font-semibold transition-colors ${showZero ? 'bg-blue-700 text-white' : 'bg-white text-gray-500 border border-gray-200'}`}>
            {showZero ? 'শূন্য লুকান' : `শূন্য দেখান${hiddenCount > 0 ? ` (${hiddenCount})` : ''}`}
          </button>
        </div>
      )}

      <div className="px-4 py-3 space-y-4">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : !hasAny ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏭</p>
            <p className="text-sm">কোনো কাঁচামাল নেই</p>
          </div>
        ) : (
          <>
            {/* ── Wire (raw material for production) ── */}
            {wireRows.length > 0 && (
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2 px-0.5">
                  তার স্টক · কাঁচামাল (উৎপাদনের জন্য)
                </p>
                <div className="space-y-2">
                  {visibleWireRows.map(r => (
                    <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <p className="text-sm font-bold text-gray-800">{r.name}</p>
                          <p className="text-xs text-gray-400">এমএস ওয়্যার{r.size ? ` · ${r.size}` : ''} · KG</p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="bg-gray-50 rounded-xl px-4 py-2 text-center">
                          <p className="text-xs text-gray-400 mb-0.5">ফ্যাক্টরি স্টক</p>
                          <p className="text-lg font-bold text-blue-800">
                            {fmt(r.factory_stock)} KG
                          </p>
                        </div>
                        <div className="text-right text-xs text-gray-500">
                          <p>গড় দর: ৳{(r.avg_cost || 0).toLocaleString('en-BD', { maximumFractionDigits: 1 })}/KG</p>
                          <p className="font-semibold text-gray-700 mt-0.5">{fmtBDT(r.stock_value)}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Other materials (zinc, lead, packaging…) ── */}
            {rows.length > 0 && (
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2 px-0.5">
                  অন্যান্য কাঁচামাল ও প্যাকেজিং
                </p>
                <div className="space-y-2">
                  {visibleRows.map(r => (
                    <div key={r.id} className={`bg-white rounded-2xl shadow-sm p-4 ${r.is_negative ? 'border border-red-200' : ''}`}>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <p className="text-sm font-bold text-gray-800">{r.name}</p>
                          <p className="text-xs text-gray-400">{r.category === 'raw' ? 'কাঁচামাল' : 'প্যাকেজিং'} · {r.unit}</p>
                        </div>
                        {r.is_negative && (
                          <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full flex-shrink-0">ঋণাত্মক</span>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="bg-gray-50 rounded-xl px-4 py-2 text-center">
                          <p className="text-xs text-gray-400 mb-0.5">স্টক</p>
                          <p className={`text-lg font-bold ${r.is_negative ? 'text-red-600' : 'text-blue-800'}`}>
                            {fmt(r.stock_qty)} {r.unit}
                          </p>
                        </div>
                        <div className="text-right text-xs text-gray-500">
                          <p>গড় দর: ৳{(r.avg_cost || 0).toLocaleString('en-BD', { maximumFractionDigits: 1 })}/{r.unit}</p>
                          <p className="font-semibold text-gray-700 mt-0.5">{fmtBDT(r.stock_value)}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </MobileLayout>
  )
}
