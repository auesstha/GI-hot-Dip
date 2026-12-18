import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface ProdRow {
  log_id: string
  entry_date: string
  batch_no: string | null
  section: string | null
  source: string
  product_name: string
  product_type: string
  source_product_name: string | null
  output_kg: number
  zinc_kg: number
  bw_used_kg: number
  bundle_count: number
  scrap_kg: number
}

function fmt(n: number) { return n.toLocaleString('en-IN', { maximumFractionDigits: 1 }) }
function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })
}

export default function ProductionLog() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<ProdRow[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo,   setDateTo]   = useState('')

  const fetchRows = useCallback(async () => {
    setLoading(true)
    let q = supabase
      .from('v_production_daily')
      .select('log_id,entry_date,batch_no,section,source,product_name,product_type,source_product_name,output_kg,zinc_kg,bw_used_kg,bundle_count,scrap_kg')
      .order('entry_date', { ascending: false })
      .order('log_id',     { ascending: false })
      .limit(200)
    if (dateFrom) q = q.gte('entry_date', dateFrom)
    if (dateTo)   q = q.lte('entry_date', dateTo)
    const { data } = await q
    setRows((data ?? []) as ProdRow[])
    setLoading(false)
  }, [dateFrom, dateTo])

  useEffect(() => { fetchRows() }, [fetchRows])

  const totalOutput = rows.reduce((s, r) => s + (r.output_kg ?? 0), 0)
  const totalBW     = rows.reduce((s, r) => s + (r.bw_used_kg ?? 0), 0)
  const totalZinc   = rows.reduce((s, r) => s + (r.zinc_kg ?? 0), 0)
  const netChange   = totalOutput - totalBW
  const changePct   = totalBW > 0 ? (netChange / totalBW) * 100 : 0

  return (
    <MobileLayout>
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10 shadow-sm">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">উৎপাদন লগ</h1>
        <button onClick={() => navigate('/entry/production')}
          className="bg-white text-blue-800 text-sm font-semibold px-3 py-1.5 rounded-lg active:opacity-80">
          + নতুন
        </button>
      </div>

      {/* Date filter */}
      <div className="bg-white border-b border-gray-200 px-4 py-2 flex gap-2 items-center">
        <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
          className="flex-1 border border-gray-200 rounded-xl px-2 py-1.5 text-xs focus:outline-none" />
        <span className="text-gray-400">—</span>
        <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
          className="flex-1 border border-gray-200 rounded-xl px-2 py-1.5 text-xs focus:outline-none" />
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-blue-50 border-b border-blue-100 px-4 py-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <div><span className="text-gray-400">মোট উৎপাদন: </span><span className="font-bold text-blue-800">{fmt(totalOutput)} KG</span></div>
          <div><span className="text-gray-400">BW ব্যবহার: </span><span className="font-bold text-gray-700">{fmt(totalBW)} KG</span></div>
          <div><span className="text-gray-400">জিঙ্ক ব্যবহার: </span><span className="font-bold text-orange-700">{fmt(totalZinc)} KG</span></div>
          <div>
            <span className="text-gray-400">নেট পরিবর্তন: </span>
            <span className={`font-bold ${netChange >= 0 ? 'text-green-700' : 'text-red-700'}`}>
              {netChange >= 0 ? '+' : ''}{fmt(netChange)} KG ({netChange >= 0 ? '+' : ''}{changePct.toFixed(2)}%)
            </span>
          </div>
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
            <button onClick={() => navigate('/entry/production')}
              className="mt-4 text-xs text-blue-700 border border-blue-200 px-4 py-2 rounded-xl active:bg-blue-50">
              + নতুন উৎপাদন এন্ট্রি
            </button>
          </div>
        ) : rows.map(r => {
          const netChg = r.output_kg - r.bw_used_kg
          const isGain = netChg >= 0
          const pct    = r.bw_used_kg > 0 ? (netChg / r.bw_used_kg) * 100 : 0
          return (
            <div key={r.log_id} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-800 truncate">{r.product_name}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    {r.batch_no && (
                      <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full font-mono">
                        {r.batch_no}
                      </span>
                    )}
                    {r.source === 'legacy' && (
                      <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">পুরানো</span>
                    )}
                    {r.section && r.section !== 'gi' && (
                      <span className="text-[10px] text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded-full">ভাট্টি</span>
                    )}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-bold text-blue-800">{fmt(r.output_kg)} KG</p>
                  <p className="text-xs text-gray-400">{fmtDate(r.entry_date)}</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="bg-gray-50 rounded-xl p-2 text-center">
                  <p className="text-gray-400">BW/Input</p>
                  <p className="font-semibold text-gray-700">{fmt(r.bw_used_kg)} KG</p>
                </div>
                {r.zinc_kg > 0 && (
                  <div className="bg-orange-50 rounded-xl p-2 text-center">
                    <p className="text-gray-400">জিঙ্ক</p>
                    <p className="font-semibold text-orange-700">{fmt(r.zinc_kg)} KG</p>
                  </div>
                )}
                {r.bw_used_kg > 0 && (
                  <div className={`rounded-xl p-2 text-center ${isGain ? 'bg-green-50' : 'bg-red-50'}`}>
                    <p className="text-gray-400">পরিবর্তন</p>
                    <p className={`font-semibold ${isGain ? 'text-green-700' : 'text-red-700'}`}>
                      {isGain ? '+' : ''}{pct.toFixed(1)}%
                    </p>
                  </div>
                )}
                {r.bundle_count > 0 && (
                  <div className="bg-blue-50 rounded-xl p-2 text-center">
                    <p className="text-gray-400">বান্ডেল</p>
                    <p className="font-semibold text-blue-700">{r.bundle_count}</p>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </MobileLayout>
  )
}
