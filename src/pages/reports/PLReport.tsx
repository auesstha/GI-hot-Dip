import { useState } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'
import { exportToExcel } from '../../utils/exportUtils'

interface PLRow {
  gross_sales: number
  sales_discount: number
  sales_returns: number
  other_income: number
  purchase_discount_income: number
  net_income: number
  material_issue_cost: number
  bw_production_cost: number
  lead_production_cost: number
  bhatti_loss_cost: number
  direct_material_cost: number
  worker_bill_cost: number
  staff_bill_cost: number
  outside_labour_cost: number
  bhatti_bill_cost: number
  total_production_cost: number
  opex_repairs: number
  opex_utilities: number
  opex_food: number
  opex_local_transport: number
  opex_truck: number
  opex_wages_expense: number
  opex_office_other: number
  total_opex: number
  finance_cost: number
  gross_profit: number
  net_profit: number
  total_sales_kg: number
}

function todayStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function firstOfMonthStr() {
  const s = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
  return s.slice(0, 7) + '-01'
}

function AmountRow({ label, value, bold, indent }: { label: string; value: number; bold?: boolean; indent?: boolean }) {
  const isNeg = value < 0
  return (
    <div className={`flex justify-between items-center py-1.5 ${indent ? 'pl-4' : ''} ${bold ? 'border-t border-gray-200 mt-1 pt-2' : ''}`}>
      <span className={`text-sm ${bold ? 'font-bold text-gray-900' : 'text-gray-600'}`}>{label}</span>
      <span className={`text-sm ${bold ? 'font-bold' : ''} ${isNeg ? 'text-red-600' : 'text-gray-800'}`}>
        {formatBDT(value)}
      </span>
    </div>
  )
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="bg-gray-100 px-4 py-2 mt-3 -mx-4">
      <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">{title}</p>
    </div>
  )
}

export default function PLReport() {
  const navigate = useNavigate()
  const [startDate, setStartDate] = useState(firstOfMonthStr())
  const [endDate, setEndDate] = useState(todayStr())
  const [data, setData] = useState<PLRow | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function fetchPL() {
    setLoading(true)
    setError(null)
    setData(null)
    const { data: result, error: err } = await supabase.rpc('fn_pl_summary', {
      p_start: startDate,
      p_end: endDate,
    })
    if (err) {
      setError(err.message)
    } else {
      const row = Array.isArray(result) ? result[0] : result
      setData(row ?? null)
    }
    setLoading(false)
  }

  const grossProfit = data?.gross_profit ?? 0
  const isNetPos = data ? data.net_profit >= 0 : true

  function handleExport() {
    if (!data) return
    const rows = [
      { বিভাগ: 'আয়', বিবরণ: 'মোট বিক্রয়', পরিমাণ: data.gross_sales },
      { বিভাগ: 'আয়', বিবরণ: '(-) বিক্রয় ছাড়', পরিমাণ: -data.sales_discount },
      { বিভাগ: 'আয়', বিবরণ: '(-) বিক্রয় ফেরত', পরিমাণ: -data.sales_returns },
      { বিভাগ: 'আয়', বিবরণ: '(+) অন্যান্য আয়', পরিমাণ: data.other_income + data.purchase_discount_income },
      { বিভাগ: 'আয়', বিবরণ: 'নিট আয়', পরিমাণ: data.net_income },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'কাঁচা তার (BW)', পরিমাণ: data.bw_production_cost },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'সীসা/দস্তা', পরিমাণ: data.lead_production_cost },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'কাঁচামাল ইস্যু', পরিমাণ: data.material_issue_cost + data.direct_material_cost },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'শ্রমিক বিল', পরিমাণ: data.worker_bill_cost + data.staff_bill_cost },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'বাইরের শ্রম', পরিমাণ: data.outside_labour_cost },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'ভাটি বিল', পরিমাণ: data.bhatti_bill_cost },
      { বিভাগ: 'উৎপাদন খরচ', বিবরণ: 'মোট উৎপাদন খরচ', পরিমাণ: data.total_production_cost },
      { বিভাগ: 'মুনাফা', বিবরণ: 'মোট মুনাফা (Gross Profit)', পরিমাণ: data.gross_profit },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'মেরামত/যন্ত্রাংশ', পরিমাণ: data.opex_repairs },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'বিদ্যুৎ/ভাড়া', পরিমাণ: data.opex_utilities },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'খাবার', পরিমাণ: data.opex_food },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'স্থানীয় পরিবহন', পরিমাণ: data.opex_local_transport },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'ট্রাক', পরিমাণ: data.opex_truck },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'বেতন ব্যয়', পরিমাণ: data.opex_wages_expense },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'অফিস/অন্যান্য', পরিমাণ: data.opex_office_other },
      { বিভাগ: 'পরিচালনা ব্যয়', বিবরণ: 'মোট পরিচালনা ব্যয়', পরিমাণ: data.total_opex },
      { বিভাগ: 'অর্থায়ন', বিবরণ: 'অর্থায়ন খরচ', পরিমাণ: data.finance_cost },
      { বিভাগ: 'নিট মুনাফা', বিবরণ: 'নিট মুনাফা (Net Profit)', পরিমাণ: data.net_profit },
      { বিভাগ: 'অন্যান্য', বিবরণ: 'মোট বিক্রয় (KG)', পরিমাণ: data.total_sales_kg },
    ]
    exportToExcel(rows, `PL_${startDate}_${endDate}`, 'লাভ-ক্ষতি')
  }

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate(-1)} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-lg font-bold flex-1">লাভ-ক্ষতি রিপোর্ট</h1>
        {data && (
          <button onClick={handleExport} className="text-xs bg-white/20 px-3 py-1.5 rounded-full active:bg-white/30">
            ⬇ Excel
          </button>
        )}
      </div>

      {/* Date range picker */}
      <div className="bg-white border-b border-gray-200 px-4 py-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-gray-500 block mb-1">শুরুর তারিখ</label>
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">শেষ তারিখ</label>
            <input
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-400"
            />
          </div>
        </div>
        <button
          onClick={fetchPL}
          disabled={loading}
          className="w-full bg-blue-700 text-white py-2.5 rounded-xl font-semibold text-sm active:bg-blue-800 disabled:opacity-60"
        >
          {loading ? 'লোড হচ্ছে...' : 'হিসাব করুন'}
        </button>
      </div>

      {loading && (
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto mt-16" />
      )}

      {error && (
        <div className="mx-4 mt-4 bg-red-50 border border-red-200 rounded-xl p-4">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {data && !loading && (
        <div className="px-4 py-3">

          {/* Income section */}
          <SectionHeader title="আয় (Income)" />
          <AmountRow label="মোট বিক্রয়" value={data.gross_sales} indent />
          <AmountRow label="(-) বিক্রয় ছাড়" value={-data.sales_discount} indent />
          <AmountRow label="(-) বিক্রয় ফেরত" value={-data.sales_returns} indent />
          <AmountRow label="(+) অন্যান্য আয়" value={data.other_income + data.purchase_discount_income} indent />
          <AmountRow label="নিট আয়" value={data.net_income} bold />

          {/* Production cost */}
          <SectionHeader title="উৎপাদন খরচ (Production Cost)" />
          <AmountRow label="কাঁচা তার (BW)" value={data.bw_production_cost} indent />
          <AmountRow label="সীসা/দস্তা" value={data.lead_production_cost} indent />
          <AmountRow label="কাঁচামাল ইস্যু" value={data.material_issue_cost + data.direct_material_cost} indent />
          <AmountRow label="শ্রমিক বিল" value={data.worker_bill_cost + data.staff_bill_cost} indent />
          <AmountRow label="বাইরের শ্রম" value={data.outside_labour_cost} indent />
          <AmountRow label="ভাটি বিল" value={data.bhatti_bill_cost} indent />
          <AmountRow label="মোট উৎপাদন খরচ" value={data.total_production_cost} bold />

          {/* Gross profit */}
          <div className={`flex justify-between items-center py-3 mt-2 px-4 -mx-4 ${grossProfit >= 0 ? 'bg-green-50' : 'bg-red-50'}`}>
            <span className="text-sm font-bold text-gray-900">মোট মুনাফা (Gross Profit)</span>
            <span className={`text-sm font-bold ${grossProfit >= 0 ? 'text-green-700' : 'text-red-600'}`}>
              {formatBDT(grossProfit)}
            </span>
          </div>

          {/* OpEx */}
          <SectionHeader title="পরিচালনা ব্যয় (OpEx)" />
          <AmountRow label="মেরামত/যন্ত্রাংশ" value={data.opex_repairs} indent />
          <AmountRow label="বিদ্যুৎ/ভাড়া" value={data.opex_utilities} indent />
          <AmountRow label="খাবার" value={data.opex_food} indent />
          <AmountRow label="স্থানীয় পরিবহন" value={data.opex_local_transport} indent />
          <AmountRow label="ট্রাক" value={data.opex_truck} indent />
          <AmountRow label="বেতন ব্যয়" value={data.opex_wages_expense} indent />
          <AmountRow label="অফিস/অন্যান্য" value={data.opex_office_other} indent />
          <AmountRow label="মোট পরিচালনা ব্যয়" value={data.total_opex} bold />

          {/* Finance */}
          <SectionHeader title="অর্থায়ন খরচ (Finance)" />
          <AmountRow label="অর্থায়ন খরচ" value={data.finance_cost} indent />

          {/* Net profit */}
          <div className={`flex justify-between items-center py-4 mt-3 px-4 -mx-4 ${isNetPos ? 'bg-green-100' : 'bg-red-100'} rounded-b-2xl`}>
            <span className="text-base font-bold text-gray-900">নিট মুনাফা (Net Profit)</span>
            <span className={`text-base font-bold ${isNetPos ? 'text-green-700' : 'text-red-600'}`}>
              {formatBDT(data.net_profit)}
            </span>
          </div>

          {/* Total sales KG */}
          <div className="bg-white rounded-2xl shadow-sm p-4 mt-3 flex justify-between items-center">
            <span className="text-sm text-gray-600">মোট বিক্রয় (KG)</span>
            <span className="text-sm font-bold text-gray-800">
              {data.total_sales_kg.toLocaleString('en-IN', { maximumFractionDigits: 2 })} KG
            </span>
          </div>

          <div className="h-6" />
        </div>
      )}

      {!data && !loading && !error && (
        <div className="text-center py-16 text-gray-400">
          <p className="text-4xl mb-3">📊</p>
          <p className="text-sm">তারিখ বেছে নিন এবং হিসাব করুন</p>
        </div>
      )}
    </MobileLayout>
  )
}
