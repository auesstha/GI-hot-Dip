import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface DriverRow {
  party_id: string
  party_name: string
  total_fare: number
  total_paid: number
  balance: number
}

interface TripRow {
  id: string
  entry_date: string
  driver_name: string
  driver_id: string
  vehicle: string | null
  from_location: string
  to_location: string
  goods: string | null
  weight_kg: number
  trip_count: number
  fare_per_trip: number
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
}
function fmtNum(n: number) {
  return n.toLocaleString('bn-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

// Returns the Saturday (week start) for a given date string (YYYY-MM-DD)
function getWeekStartSat(iso: string): string {
  const d = new Date(iso + 'T00:00:00')
  const day = d.getDay() // 0=Sun,6=Sat
  const daysFromSat = day === 6 ? 0 : day + 1
  d.setDate(d.getDate() - daysFromSat)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function getWeekEndFri(satIso: string): string {
  const d = new Date(satIso + 'T00:00:00')
  d.setDate(d.getDate() + 6)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function fmtWeekLabel(satIso: string, friIso: string): string {
  const s = new Date(satIso + 'T00:00:00')
  const f = new Date(friIso + 'T00:00:00')
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
  return `${s.toLocaleDateString('bn-BD', opts)} – ${f.toLocaleDateString('bn-BD', opts)}`
}

type TabKey = 'drivers' | 'trips' | 'weekly'

export default function DriverList() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<TabKey>('drivers')
  const [drivers, setDrivers] = useState<DriverRow[]>([])
  const [trips, setTrips] = useState<TripRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    const [{ data: driverData }, { data: tripData }] = await Promise.all([
      supabase
        .from('v_driver_ledger')
        .select('party_id, party_name, total_fare, total_paid, balance'),
      supabase
        .from('trips')
        .select(`
          id, entry_date, vehicle, from_location, to_location,
          goods, weight_kg, trip_count, fare_per_trip,
          driver:driver_id(id, name)
        `)
        .order('entry_date', { ascending: false })
        .limit(500),
    ])
    setDrivers(((driverData ?? []) as DriverRow[]).sort((a, b) => a.party_name.localeCompare(b.party_name)))
    setTrips(((tripData ?? []) as any[]).map((r: any) => ({
      ...r,
      driver_name: r.driver?.name ?? '—',
      driver_id:   r.driver?.id ?? '',
    })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const filteredDrivers = search
    ? drivers.filter(r => r.party_name.toLowerCase().includes(search.toLowerCase()))
    : drivers

  const filteredTrips = search
    ? trips.filter(r =>
        r.driver_name.toLowerCase().includes(search.toLowerCase()) ||
        r.from_location.toLowerCase().includes(search.toLowerCase()) ||
        r.to_location.toLowerCase().includes(search.toLowerCase()) ||
        (r.goods ?? '').toLowerCase().includes(search.toLowerCase())
      )
    : trips

  // Group trips by month
  const tripsByMonth: { month: string; rows: TripRow[] }[] = []
  filteredTrips.forEach(r => {
    const month = fmtMonth(r.entry_date)
    const existing = tripsByMonth.find(g => g.month === month)
    if (existing) existing.rows.push(r)
    else tripsByMonth.push({ month, rows: [r] })
  })

  // Group ALL trips (unfiltered) by week for weekly bill tab
  const weeklyGroups: { weekStart: string; weekEnd: string; rows: TripRow[] }[] = []
  trips.forEach(r => {
    const ws = getWeekStartSat(r.entry_date)
    const we = getWeekEndFri(ws)
    const existing = weeklyGroups.find(g => g.weekStart === ws)
    if (existing) existing.rows.push(r)
    else weeklyGroups.push({ weekStart: ws, weekEnd: we, rows: [r] })
  })

  const totalAllFare = trips.reduce((s, r) => s + Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0), 0)

  return (
    <MobileLayout>

      {/* Header */}
      <div className="bg-gradient-to-r from-slate-800 to-slate-700 text-white px-4 pt-5 pb-4">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold">চালক / ট্রিপ</h1>
            <p className="text-xs text-slate-300">{drivers.length}জন চালক · {trips.length}টি ট্রিপ রেকর্ড</p>
          </div>
          <button
            onClick={() => navigate('/entry/trip')}
            className="bg-white/20 hover:bg-white/30 text-white text-xs font-semibold px-3 py-2 rounded-xl"
          >
            + ট্রিপ
          </button>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-white/15 rounded-xl p-2.5 text-center">
            <div className="text-lg font-bold">{drivers.length}</div>
            <div className="text-[10px] text-slate-300">চালক</div>
          </div>
          <div className="bg-white/15 rounded-xl p-2.5 text-center">
            <div className="text-lg font-bold">{trips.length}</div>
            <div className="text-[10px] text-slate-300">ট্রিপ</div>
          </div>
          <div className="bg-white/15 rounded-xl p-2.5 text-center">
            <div className="text-sm font-bold">{formatBDT(totalAllFare)}</div>
            <div className="text-[10px] text-slate-300">মোট ভাড়া</div>
          </div>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="bg-white border-b border-gray-200 px-4 pt-2 pb-0">
        <div className="flex gap-1 mb-2">
          <button
            onClick={() => setTab('drivers')}
            className={`flex-1 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors ${
              tab === 'drivers' ? 'border-slate-700 text-slate-700' : 'border-transparent text-gray-400'
            }`}
          >
            🚛 চালক ({drivers.length})
          </button>
          <button
            onClick={() => setTab('trips')}
            className={`flex-1 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors ${
              tab === 'trips' ? 'border-slate-700 text-slate-700' : 'border-transparent text-gray-400'
            }`}
          >
            📋 সব ট্রিপ ({trips.length})
          </button>
          <button
            onClick={() => setTab('weekly')}
            className={`flex-1 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors ${
              tab === 'weekly' ? 'border-orange-600 text-orange-600' : 'border-transparent text-gray-400'
            }`}
          >
            📆 সাপ্তাহিক বিল
          </button>
        </div>
      </div>

      {/* Search — hidden on weekly tab */}
      {tab !== 'weekly' && (
        <div className="bg-white border-b border-gray-100 px-4 py-2">
          <input
            type="search"
            placeholder={tab === 'drivers' ? 'নাম দিয়ে খুঁজুন...' : 'চালক / রুট / মালামাল খুঁজুন...'}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-slate-400"
          />
        </div>
      )}

      <div className="px-4 py-3 space-y-2">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-slate-700 border-t-transparent rounded-full animate-spin" />
          </div>

        ) : tab === 'drivers' ? (
          filteredDrivers.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">🚛</p>
              <p className="text-sm">কোনো চালক নেই</p>
            </div>
          ) : (
            filteredDrivers.map(r => {
              const owes = Number(r.balance) > 0
              return (
                <button
                  key={r.party_id}
                  onClick={() => navigate(`/ledger/driver/${r.party_id}`)}
                  className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left active:bg-gray-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-gray-800 truncate">{r.party_name}</p>
                      <div className="flex gap-3 mt-2 text-xs text-gray-500">
                        <span>মোট ভাড়া: {formatBDT(Number(r.total_fare ?? 0))}</span>
                        <span>পরিশোধ: {formatBDT(Number(r.total_paid ?? 0))}</span>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className={`text-sm font-bold ${owes ? 'text-red-700' : Number(r.balance) < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                        {formatBDT(Math.abs(Number(r.balance ?? 0)))}
                      </p>
                      <p className={`text-[10px] mt-0.5 ${owes ? 'text-red-500' : Number(r.balance) < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                        {owes ? 'আমরা দেব' : Number(r.balance) < 0 ? 'অগ্রিম' : 'পরিশোধিত'}
                      </p>
                      <svg className="w-4 h-4 text-gray-300 mt-1 ml-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                      </svg>
                    </div>
                  </div>
                </button>
              )
            })
          )

        ) : tab === 'weekly' ? (
          // ── Weekly Bill tab ──
          weeklyGroups.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">📆</p>
              <p className="text-sm">কোনো ট্রিপ নেই</p>
            </div>
          ) : (
            weeklyGroups.map(group => {
              const weekFare = group.rows.reduce((s, r) => s + Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0), 0)
              const weekTrips = group.rows.reduce((s, r) => s + Number(r.trip_count ?? 1), 0)
              const label = fmtWeekLabel(group.weekStart, group.weekEnd)
              return (
                <div key={group.weekStart} className="mb-3">
                  {/* Week header card */}
                  <div className="bg-orange-50 border border-orange-200 rounded-2xl p-3 mb-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold text-orange-800">📆 {label}</p>
                        <p className="text-[10px] text-orange-500 mt-0.5">{fmtNum(weekTrips)}টি ট্রিপ</p>
                      </div>
                      <div className="text-right">
                        <p className="text-base font-bold text-orange-700">{formatBDT(weekFare)}</p>
                        <p className="text-[10px] text-orange-400">সাপ্তাহিক ভাড়া</p>
                      </div>
                    </div>
                    {/* Per-driver breakdown */}
                    {(() => {
                      const byDriver: Record<string, { name: string; fare: number; count: number }> = {}
                      group.rows.forEach(r => {
                        if (!byDriver[r.driver_id]) byDriver[r.driver_id] = { name: r.driver_name, fare: 0, count: 0 }
                        byDriver[r.driver_id].fare += Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0)
                        byDriver[r.driver_id].count += Number(r.trip_count ?? 1)
                      })
                      const drivers = Object.entries(byDriver)
                      if (drivers.length <= 1) return null
                      return (
                        <div className="mt-2 pt-2 border-t border-orange-200 flex flex-wrap gap-2">
                          {drivers.map(([id, d]) => (
                            <button
                              key={id}
                              onClick={() => navigate(`/ledger/driver/${id}`)}
                              className="text-[10px] bg-orange-100 text-orange-800 px-2 py-0.5 rounded-full"
                            >
                              {d.name}: {formatBDT(d.fare)}
                            </button>
                          ))}
                        </div>
                      )
                    })()}
                  </div>

                  {/* Trip rows */}
                  <div className="space-y-1.5 pl-1">
                    {group.rows.map(r => {
                      const fare = Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0)
                      return (
                        <button
                          key={r.id}
                          onClick={() => navigate(`/ledger/driver/${r.driver_id}`)}
                          className="w-full bg-white rounded-xl border border-gray-100 shadow-sm p-2.5 text-left active:bg-gray-50"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className="text-xs">🚛</span>
                                <span className="text-xs font-bold text-gray-800 truncate">
                                  {r.from_location} → {r.to_location}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5 text-[10px] text-gray-500">
                                <span className="font-semibold text-slate-600">{r.driver_name}</span>
                                <span>{fmtDate(r.entry_date)}</span>
                                {r.goods && <span>📦 {r.goods}</span>}
                              </div>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="text-xs font-bold text-red-700">{formatBDT(fare)}</p>
                              {Number(r.trip_count ?? 1) > 1 && (
                                <p className="text-[10px] text-gray-400">{r.trip_count}×</p>
                              )}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })
          )

        ) : (
          // ── All Trips tab ──
          filteredTrips.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">📋</p>
              <p className="text-sm">{search ? 'কোনো ফলাফল নেই' : 'কোনো ট্রিপ নেই'}</p>
            </div>
          ) : (
            tripsByMonth.map(group => {
              const monthTotal = group.rows.reduce((s, r) => s + Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0), 0)
              const monthTrips = group.rows.reduce((s, r) => s + Number(r.trip_count ?? 1), 0)
              return (
                <div key={group.month}>
                  {/* Month header */}
                  <div className="flex items-center justify-between gap-2 pt-3 pb-1.5">
                    <div className="flex items-center gap-2">
                      <div className="h-px flex-1 bg-gray-200 w-4" />
                      <span className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1 rounded-full">
                        📅 {group.month}
                      </span>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className="text-xs font-bold text-red-700">{formatBDT(monthTotal)}</span>
                      <span className="text-[10px] text-gray-400 ml-1">({fmtNum(monthTrips)}টি)</span>
                    </div>
                  </div>

                  {/* Trip cards */}
                  <div className="space-y-2">
                    {group.rows.map(r => {
                      const fare = Number(r.trip_count ?? 1) * Number(r.fare_per_trip ?? 0)
                      return (
                        <button
                          key={r.id}
                          onClick={() => navigate(`/ledger/driver/${r.driver_id}`)}
                          className="w-full bg-white rounded-2xl border border-gray-100 shadow-sm p-3 text-left active:bg-gray-50"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              {/* Route */}
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-sm">🚛</span>
                                <span className="text-sm font-bold text-gray-800 truncate">
                                  {r.from_location} → {r.to_location}
                                </span>
                              </div>

                              {/* Meta row */}
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-500">
                                <span className="font-semibold text-slate-600">{r.driver_name}</span>
                                <span>{fmtDate(r.entry_date)}</span>
                                {r.vehicle && <span>🚗 {r.vehicle}</span>}
                                {r.goods && <span>📦 {r.goods}</span>}
                                {Number(r.weight_kg ?? 0) > 0 && <span>{fmtNum(Number(r.weight_kg))} KG</span>}
                              </div>
                            </div>

                            {/* Fare */}
                            <div className="text-right flex-shrink-0">
                              <p className="text-sm font-bold text-red-700">{formatBDT(fare)}</p>
                              {Number(r.trip_count ?? 1) > 1 && (
                                <p className="text-[10px] text-gray-400">{r.trip_count}টি × {formatBDT(Number(r.fare_per_trip))}</p>
                              )}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })
          )
        )}
      </div>
    </MobileLayout>
  )
}
