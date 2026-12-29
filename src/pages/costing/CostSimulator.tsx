import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'
import { fmtBDT, fmtRate, fmtPct, fmtKg } from '../../utils/costingUtils'

// ── Types ────────────────────────────────────────────────────────────────────
interface SimInputs {
  wireSize: string
  outputKg: number
  bwRate: number
  bwConsumedKg: number
  zincRate: number
  zincKg: number
  leadRate: number
  leadKg: number
  labourCost: number
  electricityCost: number
  rentCost: number
  transportCost: number
  adminCost: number
  otherCost: number
  sellingRate: number
  calcUnit: 1 | 25 | 50
}

const DEFAULT: SimInputs = {
  wireSize: '12',
  outputKg: 1000,
  bwRate: 93.40,
  bwConsumedKg: 960,
  zincRate: 320,
  zincKg: 20,
  leadRate: 0,
  leadKg: 0,
  labourCost: 5000,
  electricityCost: 2500,
  rentCost: 1731,  // 7500/week ÷ 1000 KG × 1000
  transportCost: 500,
  adminCost: 300,
  otherCost: 400,
  sellingRate: 110,
  calcUnit: 1,
}

function InputRow({
  label, value, onChange, min = 0, step = 0.01, prefix = '',
  hint,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min?: number
  step?: number
  prefix?: string
  hint?: string
}) {
  return (
    <div className="flex items-center gap-3 py-2 border-b border-gray-100">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-700">{label}</p>
        {hint && <p className="text-xs text-gray-400">{hint}</p>}
      </div>
      <div className="flex items-center gap-1">
        {prefix && <span className="text-sm text-gray-500">{prefix}</span>}
        <input
          type="number"
          min={min}
          step={step}
          value={value === 0 ? '' : value}
          onChange={e => onChange(Number(e.target.value) || 0)}
          className="w-28 text-right bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-400"
        />
      </div>
    </div>
  )
}

export default function CostSimulator() {
  const navigate = useNavigate()
  const [inputs, setInputs] = useState<SimInputs>(DEFAULT)

  const set = (key: keyof SimInputs) => (val: number) =>
    setInputs(prev => ({ ...prev, [key]: val }))

  const result = useMemo(() => {
    const bwCost = inputs.bwConsumedKg * inputs.bwRate
    const zincCost = inputs.zincKg * inputs.zincRate
    const leadCost = inputs.leadKg * inputs.leadRate
    const directMat = bwCost + zincCost + leadCost
    const labourTotal = inputs.labourCost
    const overhead = inputs.electricityCost + inputs.rentCost + inputs.otherCost
    const manufacturingCost = directMat + labourTotal + overhead
    const fullyLoadedCost = manufacturingCost + inputs.transportCost + inputs.adminCost

    const unit = inputs.calcUnit
    const mfgPerUnit = inputs.outputKg > 0 ? (manufacturingCost / inputs.outputKg) * unit : 0
    const fullPerUnit = inputs.outputKg > 0 ? (fullyLoadedCost / inputs.outputKg) * unit : 0
    const revenuePerUnit = inputs.sellingRate * unit
    const profitMfg = revenuePerUnit - mfgPerUnit
    const profitFull = revenuePerUnit - fullPerUnit
    const marginMfg = revenuePerUnit > 0 ? (profitMfg / revenuePerUnit) * 100 : 0
    const marginFull = revenuePerUnit > 0 ? (profitFull / revenuePerUnit) * 100 : 0
    const breakEvenMfg = inputs.outputKg > 0 ? manufacturingCost / inputs.outputKg : 0
    const breakEvenFull = inputs.outputKg > 0 ? fullyLoadedCost / inputs.outputKg : 0

    return {
      bwCost, zincCost, leadCost, directMat,
      labourTotal, overhead, manufacturingCost, fullyLoadedCost,
      mfgPerUnit, fullPerUnit, revenuePerUnit,
      profitMfg, profitFull, marginMfg, marginFull,
      breakEvenMfg, breakEvenFull,
    }
  }, [inputs])

  const unitLabel = inputs.calcUnit === 1 ? 'প্রতি KG' :
    inputs.calcUnit === 25 ? 'প্রতি বান্ডেল (25 KG)' : 'প্রতি বস্তা (50 KG)'

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-teal-900 text-white px-4 pt-4 pb-6 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-2">
          <button onClick={() => navigate(-1)} className="text-teal-200 active:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">স্মার্ট খরচ সিমুলেটর</h1>
            <p className="text-teal-300 text-xs">অনুমানিক হিসাব — কোনো তথ্য পরিবর্তন হবে না</p>
          </div>
        </div>
        <div className="bg-teal-800 rounded-lg px-3 py-2 text-xs text-teal-200">
          ⚠ এই সিমুলেটর শুধুমাত্র বিশ্লেষণের জন্য। কোনো আসল হিসাব পরিবর্তন হয় না।
        </div>
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* Result Summary — sticky at top */}
        <div className={`rounded-2xl p-4 ${result.profitFull >= 0 ? 'bg-green-900' : 'bg-red-900'} text-white`}>
          <h2 className="text-xs font-medium mb-2 opacity-70">সম্ভাব্য ফলাফল ({unitLabel})</h2>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-xs opacity-70">উৎপাদন খরচ</p>
              <p className="font-bold text-lg">{fmtBDT(result.mfgPerUnit)}</p>
            </div>
            <div>
              <p className="text-xs opacity-70">বিক্রয় মূল্য</p>
              <p className="font-bold text-lg">{fmtBDT(result.revenuePerUnit)}</p>
            </div>
            <div>
              <p className="text-xs opacity-70">সম্ভাব্য লাভ</p>
              <p className={`font-bold text-lg ${result.profitFull >= 0 ? 'text-green-300' : 'text-red-300'}`}>
                {fmtBDT(result.profitFull)}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3 text-center text-xs">
            <div className="bg-white/10 rounded-lg p-2">
              <p className="opacity-70">উৎপাদন মার্জিন</p>
              <p className="font-bold">{fmtPct(result.marginMfg)}</p>
            </div>
            <div className="bg-white/10 rounded-lg p-2">
              <p className="opacity-70">সম্পূর্ণ মার্জিন</p>
              <p className="font-bold">{fmtPct(result.marginFull)}</p>
            </div>
          </div>
        </div>

        {/* Calculation unit */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-3">হিসাবের একক</h2>
          <div className="grid grid-cols-3 gap-2">
            {([1, 25, 50] as const).map(u => (
              <button
                key={u}
                onClick={() => setInputs(prev => ({ ...prev, calcUnit: u }))}
                className={`py-2 rounded-xl text-sm font-medium transition-colors ${
                  inputs.calcUnit === u
                    ? 'bg-teal-700 text-white'
                    : 'bg-gray-100 text-gray-700'
                }`}
              >
                {u === 1 ? 'প্রতি KG' : u === 25 ? '25 KG' : '50 KG'}
              </button>
            ))}
          </div>
        </div>

        {/* Input sections */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-2">🧵 উৎপাদন তথ্য</h2>
          <InputRow label="তারের সাইজ" value={Number(inputs.wireSize)} onChange={v => setInputs(p => ({...p, wireSize: String(v)}))} step={1} hint="নম্বর" />
          <InputRow label="মোট উৎপাদন (KG)" value={inputs.outputKg} onChange={set('outputKg')} step={10} />
          <InputRow label="BW ব্যবহার (KG)" value={inputs.bwConsumedKg} onChange={set('bwConsumedKg')} step={10} hint="ব্ল্যাক ওয়্যার ইনপুট" />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-2">💰 কাঁচামাল দর</h2>
          <InputRow label="BW ক্রয়দর (৳/KG)" value={inputs.bwRate} onChange={set('bwRate')} prefix="৳" />
          <div className="text-xs text-gray-500 py-1 px-2 bg-gray-50 rounded-lg mb-2">
            BW খরচ: {fmtBDT(result.bwCost)} ({inputs.outputKg > 0 ? fmtRate(result.bwCost / inputs.outputKg) : '—'}/KG)
          </div>
          <InputRow label="জিংক দর (৳/KG)" value={inputs.zincRate} onChange={set('zincRate')} prefix="৳" />
          <InputRow label="জিংক ব্যবহার (KG)" value={inputs.zincKg} onChange={set('zincKg')} />
          <div className="text-xs text-gray-500 py-1 px-2 bg-gray-50 rounded-lg mb-2">
            জিংক খরচ: {fmtBDT(result.zincCost)}
          </div>
          <InputRow label="শিশা দর (৳/KG)" value={inputs.leadRate} onChange={set('leadRate')} prefix="৳" />
          <InputRow label="শিশা ব্যবহার (KG)" value={inputs.leadKg} onChange={set('leadKg')} />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-2">👷 শ্রম ও ওভারহেড</h2>
          <InputRow label="শ্রমিক মজুরি (৳)" value={inputs.labourCost} onChange={set('labourCost')} step={100} prefix="৳" hint="সাপ্তাহিক মোট" />
          <InputRow label="বিদ্যুৎ খরচ (৳)" value={inputs.electricityCost} onChange={set('electricityCost')} step={100} prefix="৳" />
          <InputRow label="কারখানা ভাড়া (৳)" value={inputs.rentCost} onChange={set('rentCost')} step={100} prefix="৳" />
          <InputRow label="মেরামত (৳)" value={inputs.otherCost} onChange={set('otherCost')} step={50} prefix="৳" />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-2">🚚 পরিবহন ও এডমিন</h2>
          <InputRow label="পরিবহন খরচ (৳)" value={inputs.transportCost} onChange={set('transportCost')} step={50} prefix="৳" />
          <InputRow label="এডমিন খরচ (৳)" value={inputs.adminCost} onChange={set('adminCost')} step={50} prefix="৳" />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-2">🏷️ বিক্রয় মূল্য</h2>
          <InputRow label="বিক্রয় দর (৳/KG)" value={inputs.sellingRate} onChange={set('sellingRate')} prefix="৳" />
        </div>

        {/* Detailed breakdown */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-3">📊 বিস্তারিত হিসাব</h2>
          <table className="w-full text-sm">
            <tbody>
              <tr className="bg-blue-50">
                <td className="text-gray-700 py-1.5 px-2 font-medium">কাঁচামাল খরচ</td>
                <td className="text-right py-1.5 px-2 font-bold text-blue-800">{fmtBDT(result.directMat)}</td>
              </tr>
              <tr><td className="text-gray-500 py-1 px-4 text-xs">BW ({fmtKg(inputs.bwConsumedKg)} × {fmtRate(inputs.bwRate)})</td>
                <td className="text-right py-1 px-2 text-xs">{fmtBDT(result.bwCost)}</td></tr>
              <tr><td className="text-gray-500 py-1 px-4 text-xs">জিংক ({fmtKg(inputs.zincKg)} × {fmtRate(inputs.zincRate)})</td>
                <td className="text-right py-1 px-2 text-xs">{fmtBDT(result.zincCost)}</td></tr>
              {result.leadCost > 0 && (
                <tr><td className="text-gray-500 py-1 px-4 text-xs">শিশা</td>
                  <td className="text-right py-1 px-2 text-xs">{fmtBDT(result.leadCost)}</td></tr>
              )}
              <tr className="bg-orange-50">
                <td className="text-gray-700 py-1.5 px-2 font-medium">শ্রম ও ওভারহেড</td>
                <td className="text-right py-1.5 px-2 font-bold text-orange-800">{fmtBDT(result.labourTotal + result.overhead)}</td>
              </tr>
              <tr className="border-t border-gray-200 font-bold">
                <td className="text-gray-900 py-2 px-2">উৎপাদন খরচ (মোট)</td>
                <td className="text-right py-2 px-2 text-indigo-900">{fmtBDT(result.manufacturingCost)}</td>
              </tr>
              <tr>
                <td className="text-gray-500 py-1 px-4 text-xs">পরিবহন + এডমিন</td>
                <td className="text-right py-1 px-2 text-xs">{fmtBDT(inputs.transportCost + inputs.adminCost)}</td>
              </tr>
              <tr className="border-t border-gray-200 font-bold">
                <td className="text-gray-900 py-2 px-2">সম্পূর্ণ ব্যবসায়িক খরচ</td>
                <td className="text-right py-2 px-2 text-purple-900">{fmtBDT(result.fullyLoadedCost)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Profitability analysis */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-3">💡 লাভজনকতা বিশ্লেষণ</h2>
          <div className="space-y-2 text-sm">
            {[
              { label: `উৎপাদন ব্রেক-ইভেন (প্রতি KG)`, value: result.breakEvenMfg },
              { label: `সম্পূর্ণ ব্রেক-ইভেন (প্রতি KG)`, value: result.breakEvenFull },
              { label: `বিক্রয় দর (প্রতি KG)`, value: inputs.sellingRate },
              { label: `উৎপাদন মার্জিনে লাভ (${unitLabel})`, value: result.profitMfg, profit: true },
              { label: `সম্পূর্ণ খরচে লাভ (${unitLabel})`, value: result.profitFull, profit: true },
            ].map((item, i) => (
              <div key={i} className={`flex justify-between py-1.5 border-b border-gray-50 ${
                item.profit && item.value < 0 ? 'text-red-700' : item.profit && item.value > 0 ? 'text-green-700' : 'text-gray-700'
              }`}>
                <span>{item.label}</span>
                <span className="font-bold">{fmtBDT(item.value)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Sensitivity analysis */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-sm font-bold text-gray-800 mb-3">📉 সংবেদনশীলতা বিশ্লেষণ</h2>
          <p className="text-xs text-gray-500 mb-3">BW দর ৳1 বাড়লে প্রতি KG উৎপাদন খরচ কত বাড়বে?</p>
          {inputs.outputKg > 0 && (
            <div className="space-y-2 text-xs">
              {[
                { label: 'BW দর +৳1/KG', delta: inputs.bwConsumedKg / inputs.outputKg },
                { label: 'জিংক দর +৳10/KG', delta: inputs.zincKg * 10 / inputs.outputKg },
                { label: 'বিদ্যুৎ বিল +10%', delta: inputs.electricityCost * 0.1 / inputs.outputKg },
                { label: 'শ্রমিক মজুরি +5%', delta: inputs.labourCost * 0.05 / inputs.outputKg },
              ].map((item, i) => (
                <div key={i} className="flex justify-between py-1 border-b border-gray-50">
                  <span className="text-gray-600">{item.label}</span>
                  <span className="font-bold text-red-600">+{fmtRate(item.delta)}/KG</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Reset */}
        <button
          onClick={() => setInputs(DEFAULT)}
          className="w-full bg-gray-100 text-gray-700 py-3 rounded-xl text-sm font-medium active:bg-gray-200"
        >
          ডিফল্টে ফিরুন
        </button>
      </div>
    </MobileLayout>
  )
}
