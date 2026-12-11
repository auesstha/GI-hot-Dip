import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface ProdRow {
  id: string
  entry_date: string
  product_name: string
  product_code: string
  source_name: string | null
  output_kg: number
  lead_kg: number
  bw_used_kg: number
  total_production_cost: number
  created_by_name: string | null
}

function fmt(n: number) { return n.toLocaleString('en-BD', { maximumFractionDigits: 1 }) }
function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}

export default function ProductionLog() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<ProdRow[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const fetchRows = useCallback(async () => {
    setLoading(true)
    let q = supabase
      .from('v_production_daily')
      .select('id,entry_date,product_name,product_code,source_name,output_kg,lead_kg,bw_used_kg,total_production_cost,created_by_name')
      .order('entry_date', { ascending: false })
      .limit(150)
    if (dateFrom) q = q.gte('entry_date', dateFrom)
    if (dateTo)   q = q.lte('entry_date', dateTo)
    const { data } = await q
    setRows((data ?? []) as ProdRow[])
    setLoading(false)
  }, [dateFrom, dateTo])

  useEffect(() => { fetchRows() }, [fetchRows])

  const totalOutput = rows.reduce((s, r) => s + r.output_kg, 0)
  const totalBW = rows.reduce((s, r) => s + r.bw_used_kg, 0)

  return (
    <MobileLayout>
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">উৎপাদন লগ</h1>
        <button onClick={() => navigate('/entry/production')}
          className="bg-white text-blue-800 text-sm font-semibold px-3 py-1.5 rounded-lg active:opacity-80">
          + নতুন
        </button>
      </div>

      {/* Date filter */}
      <div className="bg-white border-b border-gray-200 px-4 py-2 flex gap-2">
        <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
          className="flex-1 border border-gray-200 rounded-xl px-2 py-1.5 text-xs focus:outline-none" />
        <span className="text-gray-400 self-center">—</span>
        <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
          className="flex-1 border border-gray-200 rounded-xl px-2 py-1.5 text-xs focus:outline-none" />
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-blue-50 border-b border-blue-100 px-4 py-2 flex gap-6 text-xs">
          <div><span className="text-gray-400">উৎপাদন: </span><span className="font-bold text-blue-800">{fmt(totalOutput)} KG</span></div>
          <div><span className="text-gray-400">BW ব্যবহার: </span><span className="font-bold text-gray-700">{fmt(totalBW)} KG</span></div>
        </div>
      )}

      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🏭</p>
            <p className="text-sm">কোনো উৎপাদন রেকর্ড নেই</p>
          </div>
        ) : rows.map(r => (
          <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div>
                <p className="text-sm font-bold text-gray-800">{r.product_name} <span className="text-xs font-normal text-gray-400">({r.product_code})</span></p>
                {r.source_name && <p className="text-xs text-gray-500">BW: {r.source_name}</p>}
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm font-bold text-blue-800">{fmt(r.output_kg)} KG</p>
                <p className="text-xs text-gray-400">{fmtDate(r.entry_date)}</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="bg-gray-50 rounded-xl p-2 text-center">
                <p className="text-gray-400">BW</p>
                <p className="font-semibold text-gray-700">{fmt(r.bw_used_kg)} KG</p>
              </div>
              {r.lead_kg > 0 && (
                <div className="bg-orange-50 rounded-xl p-2 text-center">
                  <p className="text-gray-400">শিশা</p>
                  <p className="font-semibold text-orange-700">{fmt(r.lead_kg)} KG</p>
                </div>
              )}
              {r.total_production_cost > 0 && (
                <div className="bg-green-50 rounded-xl p-2 text-center">
                  <p className="text-gray-400">খরচ</p>
                  <p className="font-semibold text-green-700">৳{Math.round(r.total_production_cost).toLocaleString()}</p>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </MobileLayout>
  )
}
