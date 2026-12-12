import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface TripRow {
  id: string
  entry_date: string
  vehicle: string | null
  from_location: string
  to_location: string
  goods: string | null
  trip_count: number
  fare_per_trip: number
}

interface Summary {
  party_name: string
  total_fare: number
  total_paid: number
  balance: number
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function DriverDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary, setSummary] = useState<Summary | null>(null)
  const [trips, setTrips] = useState<TripRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: sumData }, { data: tripData }] = await Promise.all([
      supabase
        .from('v_driver_ledger')
        .select('party_name, total_fare, total_paid, balance')
        .eq('party_id', id)
        .single(),
      supabase
        .from('trips')
        .select('id, entry_date, vehicle, from_location, to_location, goods, trip_count, fare_per_trip')
        .eq('driver_id', id)
        .order('entry_date', { ascending: false }),
    ])

    if (sumData) setSummary(sumData as Summary)
    setTrips((tripData ?? []) as TripRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const balance = Number(summary?.balance ?? 0)
  const owes = balance > 0

  return (
    <MobileLayout>
      <div className="bg-blue-900 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/drivers')} className="text-blue-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{summary?.party_name ?? '...'}</h1>
            <p className="text-xs text-blue-200">চালক</p>
          </div>
        </div>

        {!loading && summary && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-blue-950/40 rounded-xl p-2 text-xs text-center">
            <div>
              <p className="text-blue-300">মোট ভাড়া</p>
              <p className="font-bold">{formatBDT(Number(summary.total_fare ?? 0))}</p>
            </div>
            <div>
              <p className="text-blue-300">মোট পরিশোধ</p>
              <p className="font-bold">{formatBDT(Number(summary.total_paid ?? 0))}</p>
            </div>
            <div>
              <p className="text-blue-300">{owes ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম' : 'পরিশোধিত'}</p>
              <p className={`font-bold ${owes ? 'text-orange-300' : 'text-green-300'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Table header */}
      <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 grid grid-cols-12 gap-1 text-[10px] text-gray-500 font-medium">
        <div className="col-span-3">তারিখ</div>
        <div className="col-span-5">রুট / মাল</div>
        <div className="col-span-4 text-right">ভাড়া</div>
      </div>

      <div className="divide-y divide-gray-100">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : trips.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-sm">কোনো ট্রিপ নেই</p>
          </div>
        ) : trips.map(r => {
          const totalFare = Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0)
          return (
            <div key={r.id} className="px-4 py-2.5 bg-white">
              <div className="grid grid-cols-12 gap-1 items-start text-xs">
                <div className="col-span-3 text-gray-500 leading-tight">
                  {formatDate(r.entry_date)}
                  {r.vehicle && <p className="text-[10px] text-gray-300 truncate">{r.vehicle}</p>}
                </div>
                <div className="col-span-5 leading-tight">
                  <p className="text-gray-700">{r.from_location} → {r.to_location}</p>
                  {r.goods && <p className="text-[10px] text-gray-400 truncate">{r.goods}</p>}
                  {Number(r.trip_count ?? 1) > 1 && (
                    <p className="text-[10px] text-gray-400">{r.trip_count} ট্রিপ × ৳{r.fare_per_trip}</p>
                  )}
                </div>
                <div className="col-span-4 text-right font-medium text-red-700">
                  {formatBDT(totalFare)}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {!loading && trips.length > 0 && (
        <div className={`mx-4 my-3 rounded-2xl p-4 ${owes ? 'bg-red-50' : 'bg-green-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">সমাপনী ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${owes ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
              <p className={`text-xs ${owes ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                {owes ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম আছে' : 'পরিশোধিত'}
              </p>
            </div>
          </div>
        </div>
      )}
    </MobileLayout>
  )
}
