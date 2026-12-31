import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'

interface Bill {
  id: string
  bill_month: string
  meter_id: string
  reading_start_id: string | null
  reading_end_id: string | null
  kwh_total: number
  kwh_t1: number
  kwh_t2: number
  rate_t1: number
  rate_t2: number
  amount_before_vat: number
  vat_amount: number
  total_amount: number
  status: string
  approved_by: string | null
  approved_at: string | null
  transaction_id: string | null
  notes: string | null
  created_at: string
}

interface ReadingOption {
  id: string
  reading_date: string
  reading_time: string | null
  obis_1_8_0: number
}

interface ActiveTariff {
  id: string
  name: string
  type: string
  rate_per_kwh: number
  vat_pct: number
}

type BillStatus = 'draft' | 'approved' | 'paid'

const STATUS_LABELS: Record<BillStatus, string> = {
  draft: 'খসড়া',
  approved: 'অনুমোদিত',
  paid: 'পরিশোধ',
}

const STATUS_COLORS: Record<BillStatus, string> = {
  draft: 'bg-yellow-100 text-yellow-700',
  approved: 'bg-blue-100 text-blue-700',
  paid: 'bg-green-100 text-green-700',
}

function getMonthOptions() {
  const months: { value: string; label: string }[] = []
  const now = new Date()
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const value = d.toLocaleDateString('en-CA').substring(0, 7)
    const label = d.toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
    months.push({ value, label })
  }
  return months
}

function formatDate(dateStr: string) {
  if (!dateStr) return '—'
  const d = new Date(dateStr.substring(0, 10) + 'T00:00:00')
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatMonthLabel(monthStr: string) {
  if (!monthStr) return '—'
  const d = new Date(monthStr + '-01T00:00:00')
  return d.toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function prevMonthStr() {
  const now = new Date()
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  return d.toLocaleDateString('en-CA').substring(0, 7)
}

export default function MonthlyBills() {
  const navigate = useNavigate()
  const [meterId, setMeterId] = useState<string | null>(null)
  const [bills, setBills] = useState<Bill[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [expandedBill, setExpandedBill] = useState<string | null>(null)
  const [approving, setApproving] = useState<string | null>(null)
  const [userRole, setUserRole] = useState('')

  // Create form state
  const [createMonth, setCreateMonth] = useState(prevMonthStr())
  const [startReadingId, setStartReadingId] = useState('')
  const [endReadingId, setEndReadingId] = useState('')
  const [readings, setReadings] = useState<ReadingOption[]>([])
  const [activeTariffs, setActiveTariffs] = useState<ActiveTariff[]>([])
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const monthOptions = getMonthOptions()

  useEffect(() => {
    fetchInit()
  }, [])

  async function fetchInit() {
    setLoading(true)
    setError('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()
        setUserRole(profileData?.role || '')
      }

      const { data: meterData, error: meterErr } = await supabase
        .from('electricity_meters')
        .select('id')
        .eq('serial_no', '00014339')
        .eq('status', 'active')
        .single()

      if (meterErr) throw meterErr
      setMeterId(meterData.id)

      await fetchBills(meterData.id)
      await fetchReadingsForForm(meterData.id)
      await fetchActiveTariffs()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ডেটা লোড করতে সমস্যা হয়েছে')
    } finally {
      setLoading(false)
    }
  }

  async function fetchBills(mId: string) {
    const { data, error: billErr } = await supabase
      .from('electricity_bills')
      .select('*')
      .eq('meter_id', mId)
      .order('bill_month', { ascending: false })

    if (billErr) throw billErr
    setBills(data || [])
  }

  async function fetchReadingsForForm(mId: string) {
    const { data } = await supabase
      .from('electricity_readings')
      .select('id, reading_date, reading_time, obis_1_8_0')
      .eq('meter_id', mId)
      .order('reading_date', { ascending: false })
      .order('reading_time', { ascending: false })
      .limit(50)

    setReadings(data || [])
  }

  async function fetchActiveTariffs() {
    const { data } = await supabase
      .from('electricity_tariffs')
      .select('id, name, type, rate_per_kwh, vat_pct')
      .eq('status', 'active')

    setActiveTariffs(data || [])
  }

  // Compute bill from selected readings
  const startReading = readings.find((r) => r.id === startReadingId)
  const endReading = readings.find((r) => r.id === endReadingId)

  const computedKwh =
    startReading && endReading
      ? endReading.obis_1_8_0 - startReading.obis_1_8_0
      : null

  const peakTariff = activeTariffs.find((t) => t.type === 'peak')
  const offPeakTariff = activeTariffs.find((t) => t.type === 'off_peak')
  const flatTariff = activeTariffs.find((t) => t.type === 'flat')
  const effectiveTariff = peakTariff || flatTariff || activeTariffs[0]

  async function handleCreateBill(e: React.FormEvent) {
    e.preventDefault()
    setCreateError('')
    if (!meterId) return
    if (!startReadingId || !endReadingId) {
      setCreateError('শুরু ও শেষ রিডিং নির্বাচন করুন')
      return
    }
    if (!startReading || !endReading) {
      setCreateError('রিডিং তথ্য পাওয়া যায়নি')
      return
    }
    if (endReading.obis_1_8_0 <= startReading.obis_1_8_0) {
      setCreateError('শেষ রিডিং শুরু রিডিং থেকে বেশি হতে হবে')
      return
    }

    const kwhTotal = endReading.obis_1_8_0 - startReading.obis_1_8_0
    const rateT1 = peakTariff?.rate_per_kwh ?? effectiveTariff?.rate_per_kwh ?? 0
    const rateT2 = offPeakTariff?.rate_per_kwh ?? rateT1
    const vatPct = effectiveTariff?.vat_pct ?? 15
    const amountBeforeVat = kwhTotal * rateT1
    const vatAmount = amountBeforeVat * (vatPct / 100)
    const totalAmount = amountBeforeVat + vatAmount

    setCreating(true)
    try {
      const { error: insertErr } = await supabase
        .from('electricity_bills')
        .insert({
          meter_id: meterId,
          bill_month: createMonth + '-01',
          reading_start_id: startReadingId,
          reading_end_id: endReadingId,
          kwh_total: kwhTotal,
          kwh_t1: kwhTotal,
          kwh_t2: 0,
          rate_t1: rateT1,
          rate_t2: rateT2,
          amount_before_vat: amountBeforeVat,
          vat_amount: vatAmount,
          total_amount: totalAmount,
          status: 'draft',
        })

      if (insertErr) throw insertErr

      setShowCreateForm(false)
      setStartReadingId('')
      setEndReadingId('')
      await fetchBills(meterId)
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'বিল তৈরি করতে সমস্যা হয়েছে')
    } finally {
      setCreating(false)
    }
  }

  const handleApproveBill = useCallback(
    async (billId: string) => {
      setApproving(billId)
      setError('')
      try {
        const { data: { user } } = await supabase.auth.getUser()
        const { error: updateErr } = await supabase
          .from('electricity_bills')
          .update({
            status: 'approved',
            approved_by: user?.id ?? null,
            approved_at: new Date().toISOString(),
          })
          .eq('id', billId)

        if (updateErr) throw updateErr
        if (meterId) await fetchBills(meterId)
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'অনুমোদন করতে সমস্যা হয়েছে')
      } finally {
        setApproving(null)
      }
    },
    [meterId]
  )

  const isAdmin = userRole === 'super_admin' || userRole === 'admin'

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/electricity')}
            className="text-gray-500 hover:text-gray-700 p-1"
          >
            ←
          </button>
          <div className="flex-1">
            <h1 className="text-xl font-bold text-gray-900">মাসিক বিল</h1>
            <p className="text-xs text-gray-500">Monthly Electricity Bills</p>
          </div>
          {isAdmin && (
            <button
              onClick={() => setShowCreateForm(!showCreateForm)}
              className="bg-blue-600 text-white text-xs font-medium px-3 py-2 rounded-lg"
            >
              {showCreateForm ? 'বাতিল' : '+ নতুন বিল'}
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4 pb-24">
        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{error}</div>
        )}

        {/* Create Bill Form */}
        {showCreateForm && isAdmin && (
          <div className="bg-white rounded-xl shadow-sm border border-blue-200 p-4">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">নতুন বিল তৈরি</h2>
            <form onSubmit={handleCreateBill} className="space-y-3">
              {createError && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{createError}</div>
              )}

              {/* Month */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  বিলের মাস <span className="text-red-500">*</span>
                </label>
                <select
                  value={createMonth}
                  onChange={(e) => setCreateMonth(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {monthOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Start Reading */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  শুরুর রিডিং <span className="text-red-500">*</span>
                </label>
                <select
                  value={startReadingId}
                  onChange={(e) => setStartReadingId(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">নির্বাচন করুন</option>
                  {readings.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.reading_date} — {r.obis_1_8_0.toFixed(1)} kWh
                    </option>
                  ))}
                </select>
              </div>

              {/* End Reading */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  শেষের রিডিং <span className="text-red-500">*</span>
                </label>
                <select
                  value={endReadingId}
                  onChange={(e) => setEndReadingId(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">নির্বাচন করুন</option>
                  {readings.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.reading_date} — {r.obis_1_8_0.toFixed(1)} kWh
                    </option>
                  ))}
                </select>
              </div>

              {/* Preview */}
              {computedKwh !== null && computedKwh > 0 && effectiveTariff && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-1">
                  <p className="text-xs font-semibold text-blue-700">বিল প্রিভিউ</p>
                  <div className="grid grid-cols-2 gap-2 text-xs text-blue-800">
                    <span>মোট ব্যবহার:</span>
                    <span className="font-semibold text-right">{computedKwh.toFixed(1)} kWh</span>
                    <span>রেট:</span>
                    <span className="font-semibold text-right">৳{effectiveTariff.rate_per_kwh.toFixed(4)}/kWh</span>
                    <span>VAT ({effectiveTariff.vat_pct}%):</span>
                    <span className="font-semibold text-right">
                      ৳{(computedKwh * effectiveTariff.rate_per_kwh * effectiveTariff.vat_pct / 100).toFixed(0)}
                    </span>
                    <span className="font-bold">মোট বিল:</span>
                    <span className="font-bold text-right">
                      ৳{(computedKwh * effectiveTariff.rate_per_kwh * (1 + effectiveTariff.vat_pct / 100)).toFixed(0)}
                    </span>
                  </div>
                </div>
              )}

              {computedKwh !== null && computedKwh <= 0 && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">
                  শেষ রিডিং শুরু রিডিং থেকে বেশি হতে হবে
                </div>
              )}

              <button
                type="submit"
                disabled={creating || !startReadingId || !endReadingId}
                className="w-full py-3 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
              >
                {creating ? 'তৈরি হচ্ছে...' : 'বিল তৈরি করুন (খসড়া)'}
              </button>
            </form>
          </div>
        )}

        {/* Bills List */}
        {loading ? (
          <div className="text-center py-8 text-gray-500">লোড হচ্ছে...</div>
        ) : bills.length === 0 ? (
          <div className="text-center py-8 text-gray-400">
            <p className="text-lg">কোনো বিল নেই</p>
            <p className="text-sm mt-1">নতুন বিল তৈরি করুন</p>
          </div>
        ) : (
          <div className="space-y-3">
            {bills.map((bill) => {
              const status = bill.status as BillStatus
              const isExpanded = expandedBill === bill.id
              return (
                <div
                  key={bill.id}
                  className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden"
                >
                  {/* Bill summary row */}
                  <button
                    className="w-full p-4 text-left"
                    onClick={() => setExpandedBill(isExpanded ? null : bill.id)}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-semibold text-gray-800">
                          {formatMonthLabel(bill.bill_month.substring(0, 7))}
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {bill.kwh_total.toFixed(1)} kWh
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <p className="font-bold text-gray-800">
                            ৳{bill.total_amount.toFixed(0)}
                          </p>
                        </div>
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                            STATUS_COLORS[status] || 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {STATUS_LABELS[status] || status}
                        </span>
                        <span className="text-gray-400 text-sm">{isExpanded ? '▲' : '▼'}</span>
                      </div>
                    </div>
                  </button>

                  {/* Expanded detail */}
                  {isExpanded && (
                    <div className="border-t border-gray-100 p-4 bg-gray-50 space-y-3">
                      {/* kWh breakdown */}
                      <div>
                        <p className="text-xs font-semibold text-gray-600 mb-2">kWh ভাগ</p>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="bg-white rounded-lg p-2 text-center">
                            <p className="text-xs text-gray-500">মোট</p>
                            <p className="font-bold text-gray-800 text-sm">
                              {bill.kwh_total.toFixed(1)}
                            </p>
                          </div>
                          <div className="bg-blue-50 rounded-lg p-2 text-center">
                            <p className="text-xs text-blue-500">T1 পিক</p>
                            <p className="font-bold text-blue-700 text-sm">
                              {bill.kwh_t1.toFixed(1)}
                            </p>
                          </div>
                          <div className="bg-indigo-50 rounded-lg p-2 text-center">
                            <p className="text-xs text-indigo-500">T2 অফ-পিক</p>
                            <p className="font-bold text-indigo-700 text-sm">
                              {bill.kwh_t2.toFixed(1)}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Calculation */}
                      <div className="bg-white rounded-lg p-3 space-y-1">
                        <p className="text-xs font-semibold text-gray-600 mb-2">হিসাব</p>
                        <div className="space-y-1 text-xs">
                          <div className="flex justify-between">
                            <span className="text-gray-600">
                              T1: {bill.kwh_t1.toFixed(1)} kWh × ৳{bill.rate_t1.toFixed(4)}
                            </span>
                            <span className="font-medium">
                              ৳{(bill.kwh_t1 * bill.rate_t1).toFixed(0)}
                            </span>
                          </div>
                          {bill.kwh_t2 > 0 && (
                            <div className="flex justify-between">
                              <span className="text-gray-600">
                                T2: {bill.kwh_t2.toFixed(1)} kWh × ৳{bill.rate_t2.toFixed(4)}
                              </span>
                              <span className="font-medium">
                                ৳{(bill.kwh_t2 * bill.rate_t2).toFixed(0)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between pt-1 border-t border-gray-100">
                            <span className="text-gray-600">VAT আগে</span>
                            <span className="font-medium">৳{bill.amount_before_vat.toFixed(0)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-gray-600">VAT</span>
                            <span className="font-medium">৳{bill.vat_amount.toFixed(0)}</span>
                          </div>
                          <div className="flex justify-between pt-1 border-t border-gray-200 font-bold text-gray-800">
                            <span>মোট</span>
                            <span>৳{bill.total_amount.toFixed(0)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Transaction link */}
                      {bill.transaction_id && (
                        <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                          <p className="text-xs text-green-700 font-medium">
                            ক্যাশবুকে এন্ট্রি আছে
                          </p>
                          <p className="text-xs text-green-600 mt-0.5">
                            Txn ID: {bill.transaction_id.substring(0, 8)}...
                          </p>
                        </div>
                      )}

                      {/* Actions */}
                      {isAdmin && bill.status === 'draft' && (
                        <button
                          onClick={() => handleApproveBill(bill.id)}
                          disabled={approving === bill.id}
                          className="w-full py-2 rounded-lg bg-green-600 text-white font-medium text-sm disabled:opacity-50"
                        >
                          {approving === bill.id ? 'হচ্ছে...' : 'অনুমোদন করুন'}
                        </button>
                      )}

                      {bill.notes && (
                        <p className="text-xs text-gray-500 italic">"{bill.notes}"</p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
