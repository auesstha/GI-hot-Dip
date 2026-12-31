import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'

interface PreviousReading {
  id: string
  reading_date: string
  reading_time: string
  reg_1_8_0: number
  reg_1_8_1: number
  reg_1_8_2: number
}

type ReadingType = 'routine' | 'month_start' | 'month_end' | 'bill_reading' | 'correction'

const READING_TYPE_LABELS: Record<ReadingType, string> = {
  routine: 'রুটিন',
  month_start: 'মাস শুরু',
  month_end: 'মাস শেষ',
  bill_reading: 'বিল রিডিং',
  correction: 'সংশোধন',
}

function todayDhaka() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function nowTimeDhaka() {
  return new Date().toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatDateTime(date: string, time: string) {
  if (!date) return '—'
  const d = new Date(date + 'T00:00:00')
  const dateStr = d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' })
  return time ? `${dateStr}, ${time}` : dateStr
}

export default function NewReading() {
  const navigate = useNavigate()

  const [meterId, setMeterId] = useState<string | null>(null)
  const [prevReading, setPrevReading] = useState<PreviousReading | null>(null)
  const [loadingMeter, setLoadingMeter] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [splitWarning, setSplitWarning] = useState('')
  const [backwardWarning, setBackwardWarning] = useState('')

  const [readingDate, setReadingDate] = useState(todayDhaka())
  const [readingTime, setReadingTime] = useState(nowTimeDhaka())
  const [readingType, setReadingType] = useState<ReadingType>('routine')
  const [val180, setVal180] = useState('')
  const [val181, setVal181] = useState('')
  const [val182, setVal182] = useState('')
  const [notes, setNotes] = useState('')

  useEffect(() => {
    fetchMeterAndPrev()
  }, [])

  async function fetchMeterAndPrev() {
    setLoadingMeter(true)
    setError('')
    try {
      const { data: meterData, error: meterErr } = await supabase
        .from('electricity_meters')
        .select('id')
        .eq('serial_no', '00014339')
        .eq('status', 'active')
        .single()

      if (meterErr) throw meterErr
      setMeterId(meterData.id)

      const { data: prev, error: prevErr } = await supabase
        .from('electricity_readings')
        .select('id, reading_date, reading_time, reg_1_8_0, reg_1_8_1, reg_1_8_2')
        .eq('meter_id', meterData.id)
        .order('reading_date', { ascending: false })
        .order('reading_time', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (prevErr) throw prevErr
      setPrevReading(prev)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'মিটার তথ্য লোড করতে সমস্যা হয়েছে')
    } finally {
      setLoadingMeter(false)
    }
  }

  const validate = useCallback(() => {
    const v180 = parseFloat(val180)
    const v181 = parseFloat(val181)
    const v182 = parseFloat(val182)

    // Split check
    if (!isNaN(v180) && !isNaN(v181) && !isNaN(v182)) {
      const diff = Math.abs(v181 + v182 - v180)
      if (diff > 0.1) {
        setSplitWarning(
          `সতর্কতা: ১.৮.১ (${v181.toFixed(1)}) + ১.৮.২ (${v182.toFixed(1)}) = ${(v181 + v182).toFixed(1)} — ১.৮.০ (${v180.toFixed(1)}) থেকে ${diff.toFixed(2)} kWh পার্থক্য`
        )
      } else {
        setSplitWarning('')
      }
    } else {
      setSplitWarning('')
    }

    // Backward rollover check
    if (prevReading) {
      const warnings: string[] = []
      if (!isNaN(v180) && v180 < prevReading.reg_1_8_0) {
        warnings.push(`১.৮.০: ${v180.toFixed(1)} < আগের ${prevReading.reg_1_8_0.toFixed(1)}`)
      }
      if (!isNaN(v181) && v181 < prevReading.reg_1_8_1) {
        warnings.push(`১.৮.১: ${v181.toFixed(1)} < আগের ${prevReading.reg_1_8_1.toFixed(1)}`)
      }
      if (!isNaN(v182) && v182 < prevReading.reg_1_8_2) {
        warnings.push(`১.৮.২: ${v182.toFixed(1)} < আগের ${prevReading.reg_1_8_2.toFixed(1)}`)
      }
      setBackwardWarning(
        warnings.length > 0
          ? `সতর্কতা: মান কমে গেছে — ${warnings.join(', ')}`
          : ''
      )
    }
  }, [val180, val181, val182, prevReading])

  useEffect(() => {
    validate()
  }, [validate])

  // Computed consumption vs previous
  const consumption180 =
    prevReading && val180 !== ''
      ? parseFloat(val180) - prevReading.reg_1_8_0
      : null
  const consumption181 =
    prevReading && val181 !== ''
      ? parseFloat(val181) - prevReading.reg_1_8_1
      : null
  const consumption182 =
    prevReading && val182 !== ''
      ? parseFloat(val182) - prevReading.reg_1_8_2
      : null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!meterId) {
      setError('মিটার পাওয়া যায়নি')
      return
    }
    if (!val180 || !val181 || !val182) {
      setError('সব রিডিং মান দিন')
      return
    }

    const v180 = parseFloat(val180)
    const v181 = parseFloat(val181)
    const v182 = parseFloat(val182)

    // Validate T1 + T2 must equal Total within 0.1 (meter consistency check)
    if (!(v181 === 0 && v182 === 0) && Math.abs(v181 + v182 - v180) >= 0.1) {
      setError(
        `রিডিং মেলেনি: T1 (${v181}) + T2 (${v182}) = ${(v181 + v182).toFixed(1)}, কিন্তু মোট ${v180}। পার্থক্য ${Math.abs(v181 + v182 - v180).toFixed(2)} kWh।`
      )
      return
    }

    setSaving(true)
    setError('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('লগইন করুন')
      const timeStr = readingTime || '00:00'
      const payload: Record<string, unknown> = {
        meter_id: meterId,
        reading_date: readingDate,
        reading_time: timeStr,
        reading_datetime_dhaka: `${readingDate}T${timeStr}:00+06:00`,
        reading_type: readingType,
        reg_1_8_0: v180,
        reg_1_8_1: v181,
        reg_1_8_2: v182,
        note: notes || null,
        prev_reading_id: prevReading?.id ?? null,
        consumption_since_prev_total:
          prevReading != null ? v180 - prevReading.reg_1_8_0 : null,
        consumption_since_prev_t1:
          prevReading != null ? v181 - prevReading.reg_1_8_1 : null,
        consumption_since_prev_t2:
          prevReading != null ? v182 - prevReading.reg_1_8_2 : null,
        verified: false,
        created_by: user.id,
      }

      const { error: insertErr } = await supabase
        .from('electricity_readings')
        .insert(payload)

      if (insertErr) throw insertErr
      navigate('/electricity')
    } catch (err: unknown) {
      const msg = err instanceof Error
        ? err.message
        : (err as { message?: string })?.message ?? JSON.stringify(err)
      setError(msg || 'সেভ করতে সমস্যা হয়েছে')
    } finally {
      setSaving(false)
    }
  }

  return (
    <MobileLayout>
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
          <div>
            <h1 className="text-xl font-bold text-gray-900">নতুন রিডিং</h1>
            <p className="text-xs text-gray-500">New Meter Reading</p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4 pb-32">
        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">{error}</div>
        )}

        {/* Previous Reading Reference */}
        {!loadingMeter && prevReading && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <p className="text-xs font-semibold text-blue-700 mb-2">আগের রিডিং (রেফারেন্স)</p>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-xs text-blue-600">১.৮.০</p>
                <p className="font-bold text-blue-800 text-sm">{prevReading.reg_1_8_0.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-xs text-blue-600">১.৮.১ (T1)</p>
                <p className="font-bold text-blue-800 text-sm">{prevReading.reg_1_8_1.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-xs text-blue-600">১.৮.২ (T2)</p>
                <p className="font-bold text-blue-800 text-sm">{prevReading.reg_1_8_2.toFixed(1)}</p>
              </div>
            </div>
            <p className="text-xs text-blue-500 mt-2 text-center">
              {formatDateTime(prevReading.reading_date, prevReading.reading_time)}
            </p>
          </div>
        )}

        {loadingMeter && (
          <div className="text-center py-4 text-gray-500 text-sm">লোড হচ্ছে...</div>
        )}

        {/* Date & Time */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">তারিখ ও সময়</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                রিডিং তারিখ <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={readingDate}
                onChange={(e) => setReadingDate(e.target.value)}
                required
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                রিডিং সময়
              </label>
              <input
                type="time"
                value={readingTime}
                onChange={(e) => setReadingTime(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Reading Type */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              রিডিং ধরন <span className="text-red-500">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(READING_TYPE_LABELS) as ReadingType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setReadingType(type)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    readingType === type
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-gray-600 border-gray-300 hover:border-blue-400'
                  }`}
                >
                  {READING_TYPE_LABELS[type]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Reading Values */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">মিটার রিডিং (kWh)</h2>

          {/* 1.8.0 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ১.৮.০ মোট <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={val180}
              onChange={(e) => setVal180(e.target.value)}
              required
              placeholder="0.0"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {consumption180 !== null && !isNaN(consumption180) && (
              <p className="text-xs mt-1 text-gray-500">
                আগের রিডিং থেকে:{' '}
                <span className={consumption180 < 0 ? 'text-red-600 font-medium' : 'text-green-700 font-medium'}>
                  {consumption180.toFixed(1)} kWh
                </span>
              </p>
            )}
          </div>

          {/* 1.8.1 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ১.৮.১ T1 / পিক <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={val181}
              onChange={(e) => setVal181(e.target.value)}
              required
              placeholder="0.0"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {consumption181 !== null && !isNaN(consumption181) && (
              <p className="text-xs mt-1 text-gray-500">
                T1 ব্যবহার:{' '}
                <span className={consumption181 < 0 ? 'text-red-600 font-medium' : 'text-blue-700 font-medium'}>
                  {consumption181.toFixed(1)} kWh
                </span>
              </p>
            )}
          </div>

          {/* 1.8.2 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ১.৮.২ T2 / অফ-পিক <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={val182}
              onChange={(e) => setVal182(e.target.value)}
              required
              placeholder="0.0"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {consumption182 !== null && !isNaN(consumption182) && (
              <p className="text-xs mt-1 text-gray-500">
                T2 ব্যবহার:{' '}
                <span className={consumption182 < 0 ? 'text-red-600 font-medium' : 'text-indigo-700 font-medium'}>
                  {consumption182.toFixed(1)} kWh
                </span>
              </p>
            )}
          </div>

          {/* Consumption Summary */}
          {prevReading &&
            consumption180 !== null &&
            consumption181 !== null &&
            consumption182 !== null &&
            !isNaN(consumption180) &&
            !isNaN(consumption181) &&
            !isNaN(consumption182) && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                <p className="text-xs font-semibold text-green-700 mb-1">
                  আগের রিডিং থেকে ব্যবহার
                </p>
                <p className="text-sm text-green-800">
                  মোট: <strong>{consumption180.toFixed(1)} kWh</strong>
                  {'  '}(T1: {consumption181.toFixed(1)}, T2: {consumption182.toFixed(1)})
                </p>
              </div>
            )}

          {/* Split warning */}
          {splitWarning && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
              <p className="text-xs text-yellow-700">{splitWarning}</p>
            </div>
          )}

          {/* Backward warning */}
          {backwardWarning && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
              <p className="text-xs text-red-700">{backwardWarning}</p>
            </div>
          )}
        </div>

        {/* Notes */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            নোট (ঐচ্ছিক)
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="কোনো বিশেষ তথ্য থাকলে লিখুন..."
            rows={3}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
          />
        </div>

        {/* Submit */}
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4">
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => navigate('/electricity')}
              className="flex-1 py-3 rounded-xl border border-gray-300 text-gray-600 font-medium text-sm"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={saving || loadingMeter}
              className="flex-1 py-3 rounded-xl bg-blue-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              {saving ? 'সেভ হচ্ছে...' : 'রিডিং সেভ করুন'}
            </button>
          </div>
        </div>
      </form>
    </div>
    </MobileLayout>
  )
}
