import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { formatBDT } from '../../utils/formatBDT'
import { ENTRY_TYPE_MAP, type EntryType } from '../entry/entryTypes'
import MobileLayout from '../../components/layout/MobileLayout'

function dhakaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}
function dhakaMonthStart(offset = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).toLocaleDateString('en-CA')
}
function dhakaMonthEnd(offset = 0): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), d.getMonth() + offset + 1, 0).toLocaleDateString('en-CA')
}
function dhakaYearStart(): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }))
  return new Date(d.getFullYear(), 0, 1).toLocaleDateString('en-CA')
}

interface TxnRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  amount: number
  party_name: string | null
  account_name: string | null
  description: string | null
  reference: string | null
  cost_center_name: string | null
}

interface MonthlySummary {
  month: string
  total: number
  count: number
}

const PRESETS = [
  { key: 'month',    label: 'এই মাস',  from: () => dhakaMonthStart(0),  to: () => dhakaMonthEnd(0) },
  { key: 'prevmonth',label: 'গত মাস',  from: () => dhakaMonthStart(-1), to: () => dhakaMonthEnd(-1) },
  { key: 'year',     label: 'এই বছর', from: dhakaYearStart,            to: () => dhakaToday() },
  { key: 'all',      label: 'সব',      from: () => '',                   to: () => '' },
]

export default function CategoryLedger() {
  const { expenseItemId } = useParams<{ expenseItemId: string }>()
  const navigate = useNavigate()

  const [categoryName, setCategoryName] = useState('')
  const [plGroup, setPlGroup] = useState('')
  const [rows, setRows] = useState<TxnRow[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFrom, setDateFrom] = useState(() => dhakaMonthStart(0))
  const [dateTo, setDateTo] = useState(() => dhakaMonthEnd(0))
  const [activePreset, setActivePreset] = useState('month')
  const [monthlySummary, setMonthlySummary] = useState<MonthlySummary[]>([])

  useEffect(() => {
    if (!expenseItemId) return
    supabase.from('expense_items').select('name,pl_group').eq('id', expenseItemId).single()
      .then(({ data }) => {
        if (data) { setCategoryName(data.name); setPlGroup(data.pl_group ?? '') }
      })
  }, [expenseItemId])

  const fetchRows = useCallback(async () => {
    if (!expenseItemId) return
    setLoading(true)

    let q = supabase
      .from('transactions')
      .select(`
        id, txn_no, entry_date, entry_type, amount_input, qty_in_kg, qty_out_kg, rate, discount,
        parties(name),
        payment_accounts(name),
        cost_centers(name),
        description, reference
      `)
      .eq('expense_item_id', expenseItemId)
      .eq('is_deleted', false)
      .order('entry_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1000)

    if (dateFrom) q = q.gte('entry_date', dateFrom)
    if (dateTo)   q = q.lte('entry_date', dateTo)

    const { data } = await q

    const mapped: TxnRow[] = (data ?? []).map((r: Record<string, unknown>) => {
      const amtInput = r.amount_input as number | null
      const qty = Math.max(Number(r.qty_in_kg ?? 0), Number(r.qty_out_kg ?? 0))
      const rateVal = r.rate as number | null
      const disc = Number(r.discount ?? 0)
      const gross = amtInput != null ? amtInput : (rateVal != null ? qty * rateVal : 0)
      const amount = gross - disc
      return {
        id: r.id as string,
        txn_no: r.txn_no as string,
        entry_date: r.entry_date as string,
        entry_type: r.entry_type as string,
        amount,
        party_name: (r.parties as { name: string } | null)?.name ?? null,
        account_name: (r.payment_accounts as { name: string } | null)?.name ?? null,
        cost_center_name: (r.cost_centers as { name: string } | null)?.name ?? null,
        description: r.description as string | null,
        reference: r.reference as string | null,
      }
    })

    setRows(mapped)

    // Build monthly summary
    const byMonth: Record<string, { total: number; count: number }> = {}
    for (const row of mapped) {
      const month = row.entry_date.substring(0, 7)
      if (!byMonth[month]) byMonth[month] = { total: 0, count: 0 }
      byMonth[month].total += row.amount
      byMonth[month].count++
    }
    const summary = Object.entries(byMonth)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, v]) => ({ month, ...v }))
    setMonthlySummary(summary)

    setLoading(false)
  }, [expenseItemId, dateFrom, dateTo])

  useEffect(() => { fetchRows() }, [fetchRows])

  const totalAmount = rows.reduce((s, r) => s + r.amount, 0)

  const PL_GROUP_LABEL: Record<string, string> = {
    repairs_spares: 'মেরামত ও যন্ত্রাংশ',
    utilities_rent: 'বিদ্যুৎ, গ্যাস ও ভাড়া',
    food: 'খাদ্য',
    local_transport: 'স্থানীয় পরিবহন',
    truck: 'ট্রাক / লরি',
    wages_expense: 'মজুরি ব্যয়',
    office_other: 'অফিস ও অন্যান্য',
    finance: 'অর্থায়ন ব্যয়',
  }

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-4">
        {/* Header */}
        <div className="bg-gradient-to-r from-purple-800 to-purple-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <button onClick={() => navigate(-1)} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
            </button>
            <div className="flex-1 min-w-0">
              <p className="text-purple-200 text-[11px]">খাত লেজার</p>
              <h1 className="text-base font-bold truncate">{categoryName || '…'}</h1>
              {plGroup && <p className="text-purple-200 text-[10px]">{PL_GROUP_LABEL[plGroup] ?? plGroup}</p>}
            </div>
          </div>
          {!loading && (
            <div className="grid grid-cols-3 gap-1.5">
              <div className="bg-white/15 rounded-xl px-2 py-1.5 text-center">
                <p className="text-purple-100 text-[9px]">মোট এন্ট্রি</p>
                <p className="font-bold text-[13px] text-white">{rows.length}</p>
              </div>
              <div className="bg-white/15 rounded-xl px-2 py-1.5 text-center">
                <p className="text-purple-100 text-[9px]">মোট ব্যয়</p>
                <p className="font-bold text-[13px] text-white">{formatBDT(totalAmount)}</p>
              </div>
              <div className="bg-white/15 rounded-xl px-2 py-1.5 text-center">
                <p className="text-purple-100 text-[9px]">মাসিক গড়</p>
                <p className="font-bold text-[13px] text-white">
                  {monthlySummary.length > 0 ? formatBDT(totalAmount / monthlySummary.length) : '—'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Filters */}
        <div className="bg-white border-b border-gray-100 px-4 py-3 space-y-2">
          <div className="flex gap-1 overflow-x-auto scrollbar-none pb-0.5">
            {PRESETS.map(p => (
              <button key={p.key}
                onClick={() => { setDateFrom(p.from()); setDateTo(p.to()); setActivePreset(p.key) }}
                className={`flex-shrink-0 text-[11px] px-3 py-1.5 rounded-full font-semibold ${
                  activePreset === p.key ? 'bg-purple-700 text-white' : 'bg-gray-100 text-gray-500'
                }`}>{p.label}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setActivePreset('custom') }}
              className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-purple-300" />
            <span className="text-gray-400 self-center text-xs">—</span>
            <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setActivePreset('custom') }}
              className="flex-1 h-9 bg-gray-50 border border-gray-200 rounded-xl px-2 text-xs focus:outline-none focus:ring-2 focus:ring-purple-300" />
          </div>
        </div>

        <div className="px-4 py-3 space-y-3">
          {/* Monthly summary table */}
          {monthlySummary.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
              <div className="bg-purple-50 px-4 py-2.5 border-b border-purple-100">
                <p className="text-xs font-bold text-purple-800">মাসওয়ারি সারসংক্ষেপ</p>
              </div>
              <div className="divide-y divide-gray-50">
                {monthlySummary.map(m => {
                  const [yr, mo] = m.month.split('-')
                  const label = new Date(parseInt(yr), parseInt(mo) - 1, 1)
                    .toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' })
                  return (
                    <div key={m.month} className="flex items-center justify-between px-4 py-2.5">
                      <div>
                        <p className="text-sm font-medium text-gray-800">{label}</p>
                        <p className="text-xs text-gray-400">{m.count}টি এন্ট্রি</p>
                      </div>
                      <p className="text-sm font-bold text-red-700">{formatBDT(m.total)}</p>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Transaction list */}
          {loading ? (
            <div className="flex justify-center py-16">
              <div className="w-8 h-8 border-4 border-purple-700 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : rows.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-4xl mb-3">📂</p>
              <p className="text-sm">এই সময়ে কোনো এন্ট্রি নেই</p>
            </div>
          ) : (
            rows.map(r => {
              const typeMeta = ENTRY_TYPE_MAP[r.entry_type as EntryType]
              return (
                <div key={r.id} className="bg-white rounded-2xl shadow-sm p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-800">{typeMeta?.label ?? r.entry_type}</p>
                      {r.party_name && <p className="text-xs text-gray-500 truncate">{r.party_name}</p>}
                      {r.description && <p className="text-xs text-gray-400 italic truncate">{r.description}</p>}
                      <div className="flex gap-2 mt-1 flex-wrap">
                        {r.account_name && (
                          <span className="text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded-full">{r.account_name}</span>
                        )}
                        {r.cost_center_name && (
                          <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{r.cost_center_name}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-red-700">{formatBDT(r.amount)}</p>
                      <p className="text-[10px] text-gray-400">
                        {new Date(r.entry_date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })}
                      </p>
                      <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </MobileLayout>
  )
}
