import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface ElectricityIntensity {
  sample_intervals: number
  total_kwh: number
  total_mach_hours: number
  kwh_per_hour: number
  t1_fraction: number
  reliability: string
}

interface MeterInfo {
  id: string
  model: string
  serial_no: string
  status: string
}

interface LatestReading {
  reading_date: string
  reading_time: string
  reg_1_8_0: number
  consumption_since_prev_total: number | null
}

interface CurrentTariff {
  tariff_name: string
  rate_per_kwh: number
  vat_pct: number
  tariff_type: string
}

function todayStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function formatDate(dateStr: string) {
  if (!dateStr) return '—'
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function ElectricityHub() {
  const navigate = useNavigate()
  const [meter, setMeter] = useState<MeterInfo | null>(null)
  const [latestReading, setLatestReading] = useState<LatestReading | null>(null)
  const [tariffs, setTariffs] = useState<CurrentTariff[]>([])
  const [estimatedMonthlyCost, setEstimatedMonthlyCost] = useState<number | null>(null)
  const [intensity, setIntensity] = useState<ElectricityIntensity | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    fetchData()
  }, [])

  async function fetchData() {
    setLoading(true)
    setError('')
    try {
      // Fetch meter
      const { data: meterData, error: meterErr } = await supabase
        .from('electricity_meters')
        .select('id, model, serial_no, status')
        .eq('serial_no', '00014339')
        .eq('status', 'active')
        .single()

      if (meterErr) throw meterErr
      setMeter(meterData)

      // Fetch latest reading
      const { data: readingData, error: readingErr } = await supabase
        .from('electricity_readings')
        .select('reading_date, reading_time, reg_1_8_0, consumption_since_prev_total')
        .eq('meter_id', meterData.id)
        .order('reading_date', { ascending: false })
        .order('reading_time', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (readingErr) throw readingErr
      setLatestReading(readingData)

      // Fetch active tariffs
      const { data: tariffData, error: tariffErr } = await supabase
        .from('electricity_tariffs')
        .select('tariff_name, rate_per_kwh, vat_pct, tariff_type')
        .eq('status', 'active')

      if (tariffErr) throw tariffErr
      setTariffs(tariffData || [])

      // Estimate monthly cost from readings in current month
      const today = todayStr()
      const monthStart = today.substring(0, 7) + '-01'
      const { data: monthReadings, error: monthErr } = await supabase
        .from('electricity_readings')
        .select('consumption_since_prev_total')
        .eq('meter_id', meterData.id)
        .gte('reading_date', monthStart)
        .lte('reading_date', today)

      if (monthErr) throw monthErr

      if (monthReadings && monthReadings.length > 0 && tariffData && tariffData.length > 0) {
        const totalKwh = monthReadings.reduce(
          (sum, r) => sum + (r.consumption_since_prev_total || 0),
          0
        )
        // Use average rate from active tariffs
        const avgRate = tariffData.reduce((sum, t) => {
          const rateWithVat = t.rate_per_kwh * (1 + t.vat_pct / 100)
          return sum + rateWithVat
        }, 0) / tariffData.length
        setEstimatedMonthlyCost(totalKwh * avgRate)
      }
      // Fetch historical intensity (best-effort; ignore errors)
      const { data: intensityData } = await supabase.rpc('fn_electricity_historical_intensity')
      if (intensityData && intensityData.length > 0) {
        setIntensity(intensityData[0] as ElectricityIntensity)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ডেটা লোড করতে সমস্যা হয়েছে')
    } finally {
      setLoading(false)
    }
  }

  const navCards = [
    {
      title: 'নতুন রিডিং',
      subtitle: 'মিটার রিডিং এন্ট্রি করুন',
      icon: '📊',
      path: '/electricity/new-reading',
      color: 'bg-blue-50 border-blue-200',
      iconBg: 'bg-blue-100',
    },
    {
      title: 'রিডিং তালিকা',
      subtitle: 'সব রিডিং দেখুন',
      icon: '📋',
      path: '/electricity/readings',
      color: 'bg-green-50 border-green-200',
      iconBg: 'bg-green-100',
    },
    {
      title: 'মাসিক বিল',
      subtitle: 'মাসিক বিল ও পেমেন্ট',
      icon: '🧾',
      path: '/electricity/bills',
      color: 'bg-yellow-50 border-yellow-200',
      iconBg: 'bg-yellow-100',
    },
    {
      title: 'ট্যারিফ সেটিং',
      subtitle: 'রেট ও ভ্যাট কনফিগার',
      icon: '⚙️',
      path: '/electricity/tariffs',
      color: 'bg-purple-50 border-purple-200',
      iconBg: 'bg-purple-100',
    },
    {
      title: 'উৎপাদন মানদণ্ড',
      subtitle: 'সাইজ-ভিত্তিক ক্ষমতা',
      icon: '⚡',
      path: '/electricity/capacity-standards',
      color: 'bg-indigo-50 border-indigo-200',
      iconBg: 'bg-indigo-100',
    },
  ]

  return (
    <MobileLayout>
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="text-gray-500 hover:text-gray-700 p-1"
          >
            ←
          </button>
          <div>
            <h1 className="text-xl font-bold text-gray-900">বিদ্যুৎ ব্যবস্থাপনা</h1>
            <p className="text-xs text-gray-500">Electricity Management</p>
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4 pb-24">
        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{error}</div>
        )}

        {/* Meter Info Card */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-gray-800">মিটার তথ্য</h2>
            <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full font-medium">
              সক্রিয়
            </span>
          </div>
          {loading ? (
            <div className="text-center py-4 text-gray-500 text-sm">লোড হচ্ছে...</div>
          ) : meter ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-gray-50 rounded-lg p-3">
                <p className="text-xs text-gray-500 mb-1">মডেল</p>
                <p className="font-semibold text-gray-800 text-sm">{meter.model}</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-3">
                <p className="text-xs text-gray-500 mb-1">সিরিয়াল নম্বর</p>
                <p className="font-semibold text-gray-800 text-sm">{meter.serial_no}</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-500">মিটার তথ্য পাওয়া যায়নি</p>
          )}
        </div>

        {/* Summary Stats */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">সারসংক্ষেপ</h2>
          {loading ? (
            <div className="text-center py-4 text-gray-500 text-sm">লোড হচ্ছে...</div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">সর্বশেষ রিডিং তারিখ</span>
                <span className="font-semibold text-gray-800 text-sm">
                  {latestReading ? formatDate(latestReading.reading_date) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">১.৮.০ মোট (kWh)</span>
                <span className="font-semibold text-blue-700 text-sm">
                  {latestReading
                    ? `${latestReading.reg_1_8_0.toFixed(1)} kWh`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">সর্বশেষ ব্যবহার</span>
                <span className="font-semibold text-gray-800 text-sm">
                  {latestReading?.consumption_since_prev_total != null
                    ? `${latestReading.consumption_since_prev_total.toFixed(1)} kWh`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-sm text-gray-600">চলতি মাসের আনু. খরচ</span>
                <span className="font-semibold text-orange-600 text-sm">
                  {estimatedMonthlyCost != null
                    ? `৳${estimatedMonthlyCost.toFixed(0)}`
                    : '—'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Historical Intensity Intelligence */}
        {!loading && intensity && intensity.sample_intervals > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-gray-800">⚡ বিদ্যুৎ তীব্রতা বিশ্লেষণ</h2>
              <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                intensity.reliability === 'high'
                  ? 'bg-green-100 text-green-700'
                  : intensity.reliability === 'medium'
                  ? 'bg-yellow-100 text-yellow-700'
                  : 'bg-orange-100 text-orange-700'
              }`}>
                {intensity.reliability === 'high' ? 'উচ্চ নির্ভরযোগ্যতা'
                  : intensity.reliability === 'medium' ? 'মধ্যম নির্ভরযোগ্যতা'
                  : 'কম নির্ভরযোগ্যতা'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="bg-blue-50 rounded-lg p-3">
                <p className="text-xs text-blue-600 mb-1">kWh / মেশিন ঘণ্টা</p>
                <p className="font-bold text-blue-800 text-lg">{intensity.kwh_per_hour.toFixed(2)}</p>
                <p className="text-xs text-blue-500">ঐতিহাসিক গড়</p>
              </div>
              <div className="bg-purple-50 rounded-lg p-3">
                <p className="text-xs text-purple-600 mb-1">নমুনা বিরতি</p>
                <p className="font-bold text-purple-800 text-lg">{intensity.sample_intervals}</p>
                <p className="text-xs text-purple-500">রিডিং জোড়া</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-3">
                <p className="text-xs text-gray-500 mb-1">মোট kWh</p>
                <p className="font-bold text-gray-800">{intensity.total_kwh.toFixed(0)}</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-3">
                <p className="text-xs text-gray-500 mb-1">T1 অনুপাত</p>
                <p className="font-bold text-gray-800">{(intensity.t1_fraction * 100).toFixed(0)}%</p>
                <p className="text-xs text-gray-400">পিক ব্যবহার</p>
              </div>
            </div>
            <p className="text-xs text-gray-400 mt-2 text-center">
              এই ডেটা দিয়ে রিডিং না থাকলে উৎপাদন থেকে বিদ্যুৎ খরচ অনুমান করা হয়
            </p>
          </div>
        )}

        {/* Active Tariffs */}
        {!loading && tariffs.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
            <h2 className="text-lg font-semibold text-gray-800 mb-3">সক্রিয় ট্যারিফ</h2>
            <div className="space-y-2">
              {tariffs.map((t, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-medium text-gray-700">{t.tariff_name}</p>
                    <p className="text-xs text-gray-500">
                      {t.tariff_type === 'peak' ? 'পিক' : t.tariff_type === 'off_peak' ? 'অফ-পিক' : 'ফ্ল্যাট'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-gray-800">
                      ৳{t.rate_per_kwh.toFixed(2)}/kWh
                    </p>
                    <p className="text-xs text-gray-500">
                      +{t.vat_pct}% VAT = ৳{(t.rate_per_kwh * (1 + t.vat_pct / 100)).toFixed(2)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Navigation Cards */}
        <div className="grid grid-cols-2 gap-3">
          {navCards.map((card) => (
            <button
              key={card.path}
              onClick={() => navigate(card.path)}
              className={`bg-white rounded-xl shadow-sm border p-4 text-left hover:shadow-md transition-shadow ${card.color}`}
            >
              <div className={`w-10 h-10 rounded-lg ${card.iconBg} flex items-center justify-center text-xl mb-3`}>
                {card.icon}
              </div>
              <p className="font-semibold text-gray-800 text-sm leading-tight">{card.title}</p>
              <p className="text-xs text-gray-500 mt-1">{card.subtitle}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
    </MobileLayout>
  )
}
