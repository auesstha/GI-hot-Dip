import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface BhattiRow {
  id: string
  send_date: string
  product_name: string
  sent_kg: number
  returned_kg: number
  rate_per_kg: number | null
  status: string
}

interface Summary {
  party_name: string
  total_sent_kg: number
  total_at_bhatti_kg: number
  total_returned_kg: number
  total_loss_kg: number
  total_bill: number
  total_paid: number
  balance: number
}

const STATUS_LABEL: Record<string, string> = { open: 'খোলা', partial: 'আংশিক', closed: 'বন্ধ' }
const STATUS_COLOR: Record<string, string>  = {
  open:    'bg-orange-100 text-orange-700',
  partial: 'bg-yellow-100 text-yellow-700',
  closed:  'bg-green-100  text-green-700',
}
const STATUS_ICON: Record<string, string>   = { open: '🔥', partial: '⚡', closed: '✅' }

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

export default function BhattiOwnerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary,  setSummary]  = useState<Summary | null>(null)
  const [rows,     setRows]     = useState<BhattiRow[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading,  setLoading]  = useState(true)
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'partial' | 'closed'>('all')

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    type BhattiRaw = {
      id: string; send_date: string; product_id: string
      sent_kg: number; returned_kg: number; rate_per_kg: number | null; status: string
      products: { name: string }[] | { name: string } | null
    }

    const [{ data: sumData }, { data: bhattiData }] = await Promise.all([
      supabase.from('v_bhatti_owner_ledger')
        .select('party_name, total_sent_kg, total_at_bhatti_kg, total_returned_kg, total_loss_kg, total_bill, total_paid, balance')
        .eq('party_id', id).single(),
      supabase.from('bhatti_log')
        .select('id, send_date, product_id, sent_kg, returned_kg, rate_per_kg, status, products(name)')
        .eq('bhatti_owner_id', id)
        .order('send_date', { ascending: false }),
    ])

    if (sumData) setSummary(sumData as Summary)
    setRows(((bhattiData ?? []) as BhattiRaw[]).map(r => ({
      id:           r.id,
      send_date:    r.send_date,
      product_name: (Array.isArray(r.products) ? r.products[0]?.name : r.products?.name) ?? r.product_id,
      sent_kg:      r.sent_kg,
      returned_kg:  r.returned_kg ?? 0,
      rate_per_kg:  r.rate_per_kg,
      status:       r.status,
    })))
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const balance    = Number(summary?.balance ?? 0)
  const owes       = balance > 0
  const openCount  = rows.filter(r => r.status === 'open').length
  const filtered   = rows.filter(r => statusFilter === 'all' || r.status === statusFilter)

  return (
    <MobileLayout>
      <div className="sticky top-0 z-20">
        {/* Header */}
        <div className="bg-gradient-to-br from-orange-900 via-orange-800 to-red-700 text-white px-4 pt-5 pb-3">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate('/ledger/bhatti-owners')}
              className="w-9 h-9 bg-white/20 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="text-base font-extrabold truncate leading-tight">{summary?.party_name ?? '…'}</h1>
              <p className="text-xs text-orange-200 mt-0.5">🔥 ভাট্টি মালিক</p>
            </div>
            {openCount > 0 && (
              <div className="bg-red-500/60 rounded-xl px-3 py-1.5 text-center flex-shrink-0">
                <p className="text-[10px] text-orange-200">খোলা</p>
                <p className="text-sm font-bold">{openCount}</p>
              </div>
            )}
          </div>

          {!loading && summary && (
            <>
              {/* KG strip */}
              <div className="grid grid-cols-3 gap-2 mb-2">
                <div className="bg-white/15 rounded-xl px-2 py-1.5 text-center">
                  <p className="text-[9px] text-orange-200">পাঠানো</p>
                  <p className="text-xs font-black">{Number(summary.total_sent_kg).toLocaleString()} KG</p>
                </div>
                <div className="bg-white/15 rounded-xl px-2 py-1.5 text-center">
                  <p className="text-[9px] text-orange-200">ভাট্টিতে</p>
                  <p className="text-xs font-black">{Number(summary.total_at_bhatti_kg).toLocaleString()} KG</p>
                </div>
                <div className="bg-white/15 rounded-xl px-2 py-1.5 text-center">
                  <p className="text-[9px] text-orange-200">ফেরত</p>
                  <p className="text-xs font-black">{Number(summary.total_returned_kg).toLocaleString()} KG</p>
                </div>
              </div>
              {/* Money strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                  <p className="text-[10px] text-orange-200 mb-0.5">মোট বিল</p>
                  <p className="text-sm font-black">{formatBDT(Number(summary.total_bill ?? 0))}</p>
                </div>
                <div className="bg-white/15 rounded-2xl px-3 py-2.5 text-center">
                  <p className="text-[10px] text-orange-200 mb-0.5">পরিশোধ</p>
                  <p className="text-sm font-black">{formatBDT(Number(summary.total_paid ?? 0))}</p>
                </div>
                <div className={`rounded-2xl px-3 py-2.5 text-center ${owes ? 'bg-red-500/40' : balance < 0 ? 'bg-green-500/40' : 'bg-white/15'}`}>
                  <p className="text-[10px] text-orange-200 mb-0.5">{owes ? 'আমরা দেব' : balance < 0 ? 'অগ্রিম' : 'পরিশোধিত'}</p>
                  <p className="text-sm font-black">{balance === 0 ? '—' : formatBDT(Math.abs(balance))}</p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Filter tabs */}
        <div className="bg-white border-b border-gray-100 px-4 py-2 flex gap-2 overflow-x-auto no-scrollbar">
          {([
            ['all',     'সব'],
            ['open',    '🔥 খোলা'],
            ['partial', '⚡ আংশিক'],
            ['closed',  '✅ বন্ধ'],
          ] as ['all'|'open'|'partial'|'closed', string][]).map(([k, l]) => (
            <button key={k} onClick={() => setStatusFilter(k)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                statusFilter === k ? 'bg-orange-700 text-white shadow-sm' : 'bg-gray-100 text-gray-500 active:bg-gray-200'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="px-4 py-3 space-y-2 pb-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-gray-400">লোড হচ্ছে…</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">🔥</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>
        ) : (
          <>
            <p className="text-xs text-gray-400 px-1 pb-1">{filtered.length}টি রেকর্ড</p>

            {filtered.map((r, idx) => {
              const atBhatti = Number(r.sent_kg ?? 0) - Number(r.returned_kg ?? 0)
              const bill     = r.rate_per_kg != null ? (Number(r.sent_kg) * Number(r.rate_per_kg)) : null
              const isExp    = expanded === r.id
              const lossKg   = Number(r.sent_kg) - Number(r.returned_kg)

              return (
                <div key={r.id}>
                  {(idx === 0 || formatDate(filtered[idx-1].send_date).split(' ').slice(1).join(' ') !==
                    formatDate(r.send_date).split(' ').slice(1).join(' ')) && (
                    <div className="flex items-center gap-2 my-3 first:mt-0">
                      <div className="flex-1 h-px bg-gray-100" />
                      <span className="text-[10px] text-gray-400 font-medium px-2">
                        {new Date(r.send_date).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })}
                      </span>
                      <div className="flex-1 h-px bg-gray-100" />
                    </div>
                  )}

                  <button onClick={() => setExpanded(isExp ? null : r.id)}
                    className={`w-full text-left bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${
                      isExp ? 'border-orange-200 shadow-md' : 'border-gray-100 active:bg-gray-50'}`}>
                    <div className="flex items-stretch">
                      <div className={`w-1 flex-shrink-0 ${r.status === 'open' ? 'bg-orange-500' : r.status === 'partial' ? 'bg-yellow-400' : 'bg-green-500'}`} />
                      <div className="flex-1 px-4 py-3">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center flex-shrink-0 text-base">
                            {STATUS_ICON[r.status] ?? '🔥'}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-bold text-gray-800 truncate">{r.product_name}</p>
                              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0 ${STATUS_COLOR[r.status] ?? 'bg-gray-100 text-gray-600'}`}>
                                {STATUS_LABEL[r.status] ?? r.status}
                              </span>
                            </div>
                            <p className="text-xs text-gray-400 mt-0.5">{formatDate(r.send_date)}</p>
                            <div className="flex gap-3 mt-1 text-xs text-gray-500">
                              <span>পাঠানো: <span className="font-semibold text-gray-700">{Number(r.sent_kg).toLocaleString()} KG</span></span>
                              {Number(r.returned_kg) > 0 && (
                                <span>ফেরত: <span className="font-semibold text-green-700">{Number(r.returned_kg).toLocaleString()} KG</span></span>
                              )}
                            </div>
                          </div>
                          <div className="text-right flex-shrink-0">
                            {atBhatti > 0 && (
                              <>
                                <p className="text-sm font-black text-orange-600">{atBhatti.toLocaleString()} KG</p>
                                <p className="text-[9px] text-orange-400">ভাট্টিতে</p>
                              </>
                            )}
                            {bill != null && (
                              <p className="text-xs font-bold text-red-600 mt-1">{formatBDT(bill)}</p>
                            )}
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
                      <div className="border-t border-orange-100 bg-orange-50/50 px-4 py-3 space-y-2">
                        <DetailRow label="পণ্য" value={r.product_name} />
                        <DetailRow label="পাঠানোর তারিখ" value={formatDate(r.send_date)} />
                        <DetailRow label="পাঠানো" value={`${Number(r.sent_kg).toLocaleString()} KG`} />
                        {Number(r.returned_kg) > 0 && (
                          <DetailRow label="ফেরত" value={`${Number(r.returned_kg).toLocaleString()} KG`} accent="text-green-700" />
                        )}
                        {atBhatti > 0 && (
                          <DetailRow label="ভাট্টিতে আছে" value={`${atBhatti.toLocaleString()} KG`} accent="text-orange-600" />
                        )}
                        {r.rate_per_kg != null && (
                          <>
                            <DetailRow label="রেট" value={`${formatBDT(r.rate_per_kg)} / KG`} />
                            <div className="border-t border-orange-200 pt-2 mt-1">
                              <DetailRow label="আনুমানিক বিল" value={formatBDT(Number(r.sent_kg) * r.rate_per_kg)} bold accent="text-red-700" />
                            </div>
                          </>
                        )}
                        {r.status !== 'closed' && lossKg > 0 && (
                          <div className="bg-red-50 rounded-xl px-3 py-2 mt-1">
                            <p className="text-xs text-red-600 font-semibold">⚠️ এখনো ভাট্টিতে: {atBhatti.toLocaleString()} KG</p>
                          </div>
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
                  <p className="text-[10px] text-gray-400 mt-0.5">{rows.length}টি রেকর্ড</p>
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
