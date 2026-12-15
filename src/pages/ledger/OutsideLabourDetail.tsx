import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface BillRow {
  id: string
  entry_date: string
  work_description: string | null
  days: number
  rate: number
  lump_sum: number
}

interface Summary {
  party_name: string
  total_bill: number
  total_paid: number
  balance: number
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

function DetailRow({ label, value, bold = false, accent = 'text-gray-800' }: {
  label: string; value: string; bold?: boolean; accent?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-gray-500">{label}</span>
      <span className={`text-xs text-right ${bold ? `font-black ${accent}` : 'text-gray-700'}`}>{value}</span>
    </div>
  )
}

export default function OutsideLabourDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,  setSummary]  = useState<Summary | null>(null)
  const [bills,    setBills]    = useState<BillRow[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading,  setLoading]  = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    const [{ data: sumData }, { data: billData }] = await Promise.all([
      supabase.from('v_outside_labour_ledger')
        .select('party_name, total_bill, total_paid, balance')
        .eq('party_id', id).single(),
      supabase.from('outside_labour_bills')
        .select('id, entry_date, work_description, days, rate, lump_sum')
        .eq('party_id', id)
        .order('entry_date', { ascending: false }),
    ])
    if (sumData) setSummary(sumData as Summary)
    setBills((billData ?? []) as BillRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const balance = Number(summary?.balance ?? 0)
  const owes    = balance > 0

  return (
    <MobileLayout>
      <div className="sticky top-0 z-20">
        {/* Header */}
        <div className="bg-gradient-to-br from-yellow-700 via-yellow-600 to-amber-500 text-white px-4 pt-5 pb-3">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/ledger/outside-labour')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-base font-extrabold truncate leading-tight">{summary?.party_name ?? '…'}</h1>
              <p className="text-xs text-yellow-100 mt-0.5">🔧 বাইরের শ্রমিক</p>
            </div>
            <div className="bg-white/20 rounded-xl px-3 py-1.5 text-center flex-shrink-0">
              <p className="text-[10px] text-yellow-100">বিল</p>
              <p className="text-sm font-bold">{bills.length}</p>
            </div>
          </div>

          {!loading && summary && (
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                <p className="text-[10px] text-yellow-100 mb-0.5">মোট বিল</p>
                <p className="text-sm font-black">{formatBDT(Number(summary.total_bill ?? 0))}</p>
              </div>
              <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                <p className="text-[10px] text-yellow-100 mb-0.5">পরিশোধ</p>
                <p className="text-sm font-black">{formatBDT(Number(summary.total_paid ?? 0))}</p>
              </div>
              <div className={`rounded-2xl px-3 py-2.5 text-center ${owes ? 'bg-red-500/40' : balance < 0 ? 'bg-green-500/40' : 'bg-white/15'}`}>
                <p className="text-[10px] text-yellow-100 mb-0.5">{owes ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম' : 'পরিশোধিত'}</p>
                <p className="text-sm font-black">{balance === 0 ? '—' : formatBDT(Math.abs(balance))}</p>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border-b border-gray-100 px-4 py-2.5 flex items-center justify-between">
          <p className="text-xs text-gray-500 font-medium">{bills.length}টি বিল</p>
          <span className="text-[10px] text-gray-400">ট্যাপ করুন বিস্তারিত দেখতে</span>
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-2 pb-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-yellow-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>
        ) : bills.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🔧</p>
            <p className="text-sm">কোনো বিল নেই</p>
          </div>
        ) : (
          <>
            {bills.map((r, idx) => {
              const isLump   = Number(r.lump_sum ?? 0) > 0
              const amount   = isLump ? Number(r.lump_sum) : Number(r.days ?? 0) * Number(r.rate ?? 0)
              const isExp    = expanded === r.id

              return (
                <div key={r.id}>
                  {(idx === 0 || formatDate(bills[idx-1].entry_date).split(' ').slice(1).join(' ') !==
                    formatDate(r.entry_date).split(' ').slice(1).join(' ')) && (
                    <div className="flex items-center gap-2 my-3 first:mt-0">
                      <div className="flex-1 h-px bg-gray-100" />
                      <span className="text-[10px] text-gray-400 font-medium px-2">
                        {new Date(r.entry_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })}
                      </span>
                      <div className="flex-1 h-px bg-gray-100" />
                    </div>
                  )}

                  <button onClick={() => setExpanded(isExp ? null : r.id)}
                    className={`w-full text-left bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${
                      isExp ? 'border-yellow-200 shadow-md' : 'border-gray-100 active:bg-gray-50'}`}>
                    <div className="flex items-stretch">
                      <div className="w-1 flex-shrink-0 bg-yellow-500" />
                      <div className="flex-1 px-4 py-3">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-xl bg-yellow-50 flex items-center justify-center flex-shrink-0 text-base">🔧</div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-800 truncate">
                              {r.work_description ?? 'কাজের বিবরণ নেই'}
                            </p>
                            <p className="text-xs text-gray-400 mt-0.5">{formatDate(r.entry_date)}</p>
                            <p className="text-xs text-gray-500 mt-0.5">
                              {isLump ? 'একমুঠো বিল' : `${Number(r.days).toFixed(1)} দিন × ৳${Number(r.rate).toLocaleString('bn-BD')}`}
                            </p>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <p className="text-sm font-black text-red-600">{formatBDT(amount)}</p>
                            <p className="text-[9px] text-gray-400 mt-0.5">বিল</p>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center pr-3 pl-1">
                        <svg className={`w-4 h-4 text-gray-300 transition-transform duration-200 ${isExp ? 'rotate-180' : ''}`}
                          fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    </div>

                    {isExp && (
                      <div className="border-t border-yellow-100 bg-yellow-50/50 px-4 py-3 space-y-2">
                        {r.work_description && <DetailRow label="কাজের বিবরণ" value={r.work_description} />}
                        {!isLump ? (
                          <>
                            <DetailRow label="দিন" value={`${Number(r.days).toFixed(1)} দিন`} />
                            <DetailRow label="দৈনিক রেট" value={`৳${Number(r.rate).toLocaleString()}`} />
                            <div className="border-t border-yellow-200 pt-2 mt-1">
                              <DetailRow label="মোট বিল" value={formatBDT(amount)} bold accent="text-red-700" />
                            </div>
                          </>
                        ) : (
                          <>
                            <DetailRow label="ধরন" value="একমুঠো" />
                            <div className="border-t border-yellow-200 pt-2 mt-1">
                              <DetailRow label="মোট বিল" value={formatBDT(amount)} bold accent="text-red-700" />
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </button>
                </div>
              )
            })}

            {/* Closing balance */}
            <div className={`rounded-2xl p-4 mt-4 ${owes ? 'bg-red-50 border border-red-100' : balance < 0 ? 'bg-green-50 border border-green-100' : 'bg-gray-50 border border-gray-200'}`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-500 font-medium">সমাপনী ব্যালেন্স</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">{bills.length}টি বিল</p>
                </div>
                <div className="text-right">
                  <p className={`text-xl font-black ${owes ? 'text-red-700' : balance < 0 ? 'text-green-700' : 'text-gray-500'}`}>
                    {balance === 0 ? '—' : formatBDT(Math.abs(balance))}
                  </p>
                  <p className={`text-xs font-semibold ${owes ? 'text-red-500' : balance < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                    {owes ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম আছে' : 'পরিশোধিত'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-gray-200">
                <div className="bg-white rounded-xl px-3 py-2">
                  <p className="text-[10px] text-gray-400">মোট বিল</p>
                  <p className="text-sm font-bold text-red-600">{formatBDT(Number(summary?.total_bill ?? 0))}</p>
                </div>
                <div className="bg-white rounded-xl px-3 py-2">
                  <p className="text-[10px] text-gray-400">পরিশোধ</p>
                  <p className="text-sm font-bold text-green-600">{formatBDT(Number(summary?.total_paid ?? 0))}</p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </MobileLayout>
  )
}
