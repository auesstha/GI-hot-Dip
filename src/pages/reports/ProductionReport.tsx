import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface ProductionRow {
  month: string
  product_id: string
  product_code: string
  product_name: string
  total_output_kg: number
  total_bw_used_kg: number
  total_lead_kg: number
  total_cost: number
}

function currentMonthStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function fmt(n: number, dec = 0) {
  return n.toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

export default function ProductionReport() {
  const navigate = useNavigate()
  const [month, setMonth] = useState(currentMonthStr())
  const [rows, setRows] = useState<ProductionRow[]>([])
  const [loading, setLoading] = useState(false)

  const fetchData = useCallback(async (m: string) => {
    setLoading(true)
    // month input gives "YYYY-MM"; need first day of that month
    const monthStart = `${m}-01`
    const { data } = await supabase
      .from('v_production_monthly')
      .select('*')
      .gte('month', monthStart)
      .lt('month', (() => {
        const [y, mo] = m.split('-').map(Number)
        const next = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`
        return next
      })())
    setRows((data ?? []).map((r: any) => ({
      month: r.month,
      product_id: r.product_id,
      product_code: r.product_code ?? '',
      product_name: r.product_name ?? '',
      total_output_kg: Number(r.total_output_kg ?? 0),
      total_bw_used_kg: Number(r.total_bw_used_kg ?? 0),
      total_lead_kg: Number(r.total_lead_kg ?? 0),
      total_cost: Number(r.total_cost ?? 0),
    })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData(month) }, [fetchData, month])

  const totals = rows.reduce(
    (acc, r) => ({
      output: acc.output + r.total_output_kg,
      bw: acc.bw + r.total_bw_used_kg,
      lead: acc.lead + r.total_lead_kg,
      cost: acc.cost + r.total_cost,
    }),
    { output: 0, bw: 0, lead: 0, cost: 0 }
  )

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-indigo-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-indigo-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">উৎপাদন রিপোর্ট</h1>
      </div>

      {/* Month picker */}
      <div className="bg-white border-b border-gray-200 px-4 py-3">
        <label className="text-xs text-gray-500 block mb-1">মাস বেছে নিন</label>
        <input
          type="month"
          value={month}
          onChange={e => setMonth(e.target.value)}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-400"
        />
      </div>

      {loading ? (
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
      ) : rows.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <p className="text-4xl mb-3">🏭</p>
          <p className="text-sm">এই মাসে কোনো উৎপাদন নেই</p>
        </div>
      ) : (
        <div className="px-4 py-3 space-y-3">
          {/* Summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="bg-indigo-50 rounded-2xl p-3">
              <p className="text-xs text-indigo-500">মোট উৎপাদন</p>
              <p className="text-base font-bold text-indigo-800">{fmt(totals.output, 1)} KG</p>
            </div>
            <div className="bg-blue-50 rounded-2xl p-3">
              <p className="text-xs text-blue-500">BW ব্যবহার</p>
              <p className="text-base font-bold text-blue-800">{fmt(totals.bw, 1)} KG</p>
            </div>
            <div className="bg-yellow-50 rounded-2xl p-3">
              <p className="text-xs text-yellow-600">সীসা/দস্তা</p>
              <p className="text-base font-bold text-yellow-800">{fmt(totals.lead, 1)} KG</p>
            </div>
            <div className="bg-green-50 rounded-2xl p-3">
              <p className="text-xs text-green-600">মোট খরচ</p>
              <p className="text-base font-bold text-green-800">{formatBDT(totals.cost)}</p>
            </div>
          </div>

          {/* Per-product table */}
          <div className="bg-white rounded-2xl shadow-sm overflow-x-auto">
            <table className="w-full text-xs min-w-[420px]">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">পণ্য</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">উৎপাদন (KG)</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">BW (KG)</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">দক্ষতা</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-gray-600 whitespace-nowrap">খরচ/KG</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map(r => {
                  const eff = r.total_bw_used_kg > 0 ? (r.total_output_kg / r.total_bw_used_kg) * 100 : 0
                  const costPerKg = r.total_output_kg > 0 ? r.total_cost / r.total_output_kg : 0
                  return (
                    <tr key={r.product_id} className="hover:bg-gray-50">
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-gray-800 whitespace-nowrap">{r.product_name}</p>
                        <p className="text-gray-400 text-[10px]">{r.product_code}</p>
                      </td>
                      <td className="text-right px-4 py-2.5 text-gray-700 whitespace-nowrap">{fmt(r.total_output_kg, 1)}</td>
                      <td className="text-right px-4 py-2.5 text-gray-700 whitespace-nowrap">{fmt(r.total_bw_used_kg, 1)}</td>
                      <td className={`text-right px-4 py-2.5 font-semibold whitespace-nowrap ${eff >= 95 ? 'text-green-700' : eff >= 90 ? 'text-yellow-700' : 'text-red-600'}`}>
                        {fmt(eff, 1)}%
                      </td>
                      <td className="text-right px-4 py-2.5 text-gray-700 whitespace-nowrap">{formatBDT(costPerKg)}</td>
                    </tr>
                  )
                })}
                {/* Totals row */}
                <tr className="bg-indigo-50 font-bold">
                  <td className="px-4 py-2.5 text-gray-800">মোট</td>
                  <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">{fmt(totals.output, 1)}</td>
                  <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">{fmt(totals.bw, 1)}</td>
                  <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">
                    {totals.bw > 0 ? fmt((totals.output / totals.bw) * 100, 1) : '—'}%
                  </td>
                  <td className="text-right px-4 py-2.5 text-indigo-800 whitespace-nowrap">
                    {totals.output > 0 ? formatBDT(totals.cost / totals.output) : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Total cost */}
          <div className="bg-white rounded-2xl shadow-sm p-4 flex justify-between items-center">
            <span className="text-sm font-semibold text-gray-700">মোট উৎপাদন খরচ</span>
            <span className="text-sm font-bold text-green-700">{formatBDT(totals.cost)}</span>
          </div>

          <div className="h-4" />
        </div>
      )}
    </MobileLayout>
  )
}
