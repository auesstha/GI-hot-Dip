import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router'
import { supabase } from '../../supabase'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface OrderSummaryRow {
  id: string
  order_no: string
  order_date: string
  status: string
  total_ordered_kg: number
  total_ordered_pieces: number
  total_delivered_kg: number
  total_remaining_kg: number
}

const ORDER_STATUS_COLOR: Record<string, string> = {
  confirmed:           'bg-blue-100 text-blue-700',
  stock_shortage:      'bg-red-100 text-red-700',
  pending_delivery:    'bg-orange-100 text-orange-700',
  partially_delivered: 'bg-purple-100 text-purple-700',
  fully_delivered:     'bg-emerald-100 text-emerald-700',
  cancelled:           'bg-gray-100 text-gray-400',
}

const ORDER_STATUS_BN: Record<string, string> = {
  draft:               'ড্রাফট',
  confirmed:           'নিশ্চিত',
  stock_shortage:      'স্টক ঘাটতি',
  pending_delivery:    'ডেলিভারি বাকি',
  partially_delivered: 'আংশিক',
  fully_delivered:     'সম্পূর্ণ',
  cancelled:           'বাতিল',
}

interface LedgerRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  description: string | null
  rate_status: string
  debit: number
  credit: number
}

interface PartyInfo {
  name: string
  phone: string | null
  address: string | null
  credit_limit: number
}

const ENTRY_TYPE_BN: Record<string, string> = {
  sale: 'বিক্রয়',
  customer_collection: 'আদায়',
  customer_advance: 'অগ্রিম',
  sales_discount: 'বিক্রয় ছাড়',
  sales_return: 'বিক্রয় ফেরত',
  opening_balance: 'প্রারম্ভিক',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function CustomerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [party, setParty] = useState<PartyInfo | null>(null)
  const [rows, setRows] = useState<LedgerRow[]>([])
  const [orders, setOrders] = useState<OrderSummaryRow[]>([])
  const [activeTab, setActiveTab] = useState<'ledger' | 'orders'>('ledger')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)

    const [{ data: partyData, error: partyErr }, { data: ledgerData, error: ledgerErr }, { data: orderData }] = await Promise.all([
      supabase.from('parties').select('name, phone, address, credit_limit').eq('id', id).single(),
      supabase
        .from('v_customer_ledger')
        .select('id, txn_no, entry_date, entry_type, description, rate_status, debit, credit')
        .eq('party_id', id)
        .order('entry_date', { ascending: true })
        .order('txn_no', { ascending: true }),
      supabase
        .from('v_market_orders')
        .select('id,order_no,order_date,status,total_ordered_kg,total_ordered_pieces,total_delivered_kg,total_remaining_kg')
        .eq('party_id', id)
        .order('order_date', { ascending: false }),
    ])

    if (partyErr) setError(partyErr.message)
    else if (ledgerErr) setError(ledgerErr.message)
    if (partyData) setParty({ ...(partyData as PartyInfo), credit_limit: Number((partyData as { credit_limit: unknown }).credit_limit ?? 0) })
    setRows((ledgerData ?? []) as LedgerRow[])
    setOrders((orderData ?? []) as OrderSummaryRow[])
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  // Running balance
  let running = 0
  const rowsWithBalance = rows.map(r => {
    running += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    return { ...r, running_balance: running }
  })

  const totalDebit = rows.reduce((s, r) => s + Number(r.debit ?? 0), 0)
  const totalCredit = rows.reduce((s, r) => s + Number(r.credit ?? 0), 0)
  const balance = totalDebit - totalCredit
  const creditLimit = party?.credit_limit ?? 0
  const overLimit = creditLimit > 0 && balance > creditLimit
  const usedPct = creditLimit > 0 ? Math.min(100, (balance / creditLimit) * 100) : 0

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/customers')} className="text-blue-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{party?.name ?? '...'}</h1>
            {party?.phone && <p className="text-xs text-blue-200">{party.phone}</p>}
          </div>
        </div>

        {/* Summary grid */}
        {!loading && (
          <div className="grid grid-cols-3 gap-2 mt-2 bg-blue-900/40 rounded-xl p-2 text-xs text-center">
            <div>
              <p className="text-blue-300">মোট বিক্রয়</p>
              <p className="font-bold">{formatBDT(totalDebit)}</p>
            </div>
            <div>
              <p className="text-blue-300">মোট আদায়</p>
              <p className="font-bold">{formatBDT(totalCredit)}</p>
            </div>
            <div>
              <p className="text-blue-300">{balance > 0 ? 'পাওনা' : 'অগ্রিম'}</p>
              <p className={`font-bold ${balance > 0 ? 'text-yellow-300' : 'text-green-300'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Over-limit warning */}
      {!loading && overLimit && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 flex items-center gap-2">
          <span className="text-red-600 text-lg">⚠️</span>
          <div>
            <p className="text-sm font-bold text-red-700">ক্রেডিট লিমিট অতিক্রম!</p>
            <p className="text-xs text-red-500">বর্তমান পাওনা {formatBDT(balance)} — লিমিট {formatBDT(creditLimit)}</p>
          </div>
        </div>
      )}

      {/* Credit limit bar */}
      {!loading && creditLimit > 0 && (
        <div className="bg-white border-b border-gray-100 px-4 py-2">
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>ক্রেডিট ব্যবহার</span>
            <span>{formatBDT(balance)} / {formatBDT(creditLimit)}</span>
          </div>
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${overLimit ? 'bg-red-500' : usedPct > 80 ? 'bg-orange-500' : 'bg-green-500'}`}
              style={{ width: `${usedPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Tab switcher */}
      <div className="flex border-b border-gray-200 bg-white sticky top-[88px] z-10">
        <button
          onClick={() => setActiveTab('ledger')}
          className={`flex-1 py-2.5 text-xs font-bold transition-colors ${activeTab === 'ledger' ? 'text-blue-700 border-b-2 border-blue-700' : 'text-gray-400'}`}>
          লেজার
        </button>
        <button
          onClick={() => setActiveTab('orders')}
          className={`flex-1 py-2.5 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${activeTab === 'orders' ? 'text-indigo-700 border-b-2 border-indigo-700' : 'text-gray-400'}`}>
          অর্ডার
          {orders.filter(o => !['cancelled','fully_delivered'].includes(o.status)).length > 0 && (
            <span className="bg-indigo-600 text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
              {orders.filter(o => !['cancelled','fully_delivered'].includes(o.status)).length}
            </span>
          )}
        </button>
      </div>

      {/* Orders tab */}
      {activeTab === 'orders' && (
        <div className="p-4 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-xs text-gray-500 font-medium">{orders.length}টি অর্ডার</span>
            <button
              onClick={() => navigate('/orders/new')}
              className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-full active:bg-indigo-100">
              + নতুন অর্ডার
            </button>
          </div>
          {orders.length === 0 ? (
            <div className="text-center py-10 text-gray-400">
              <p className="text-3xl mb-2">📋</p>
              <p className="text-sm">এই কাস্টমারের কোনো অর্ডার নেই</p>
            </div>
          ) : (
            orders.map(o => {
              const pct = o.total_ordered_kg > 0
                ? Math.round((o.total_delivered_kg / o.total_ordered_kg) * 100)
                : 0
              return (
                <button key={o.id} onClick={() => navigate(`/orders/${o.id}`)}
                  className="w-full bg-white border border-gray-100 rounded-2xl p-4 shadow-sm text-left active:bg-gray-50">
                  <div className="flex items-start justify-between mb-1">
                    <div>
                      <span className="text-xs text-gray-400">{o.order_no}</span>
                      <div className="text-sm font-bold text-gray-800">{o.order_date}</div>
                    </div>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${ORDER_STATUS_COLOR[o.status] ?? 'bg-gray-100 text-gray-500'}`}>
                      {ORDER_STATUS_BN[o.status] ?? o.status}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-gray-600 mb-1.5">
                    <span>অর্ডার: {o.total_ordered_kg?.toFixed(0)} KG</span>
                    <span className="text-emerald-600">ডেলিভারি: {o.total_delivered_kg?.toFixed(0)} KG</span>
                    <span className="text-orange-600">বাকি: {o.total_remaining_kg?.toFixed(0)} KG</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </button>
              )
            })
          )}
        </div>
      )}

      {/* Ledger tab */}
      {activeTab === 'ledger' && <>

      {/* Table header */}
      <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 grid grid-cols-12 gap-1 text-[10px] text-gray-500 font-medium">
        <div className="col-span-3">তারিখ</div>
        <div className="col-span-3">ধরন</div>
        <div className="col-span-2 text-right">ডেবিট</div>
        <div className="col-span-2 text-right">ক্রেডিট</div>
        <div className="col-span-2 text-right">ব্যালেন্স</div>
      </div>

      {/* Rows */}
      <div className="divide-y divide-gray-100">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="text-center py-16 px-4 text-red-500">
            <p className="text-sm font-medium mb-1">ডেটা লোড করা যায়নি</p>
            <p className="text-xs text-gray-400">{error}</p>
          </div>
        ) : rowsWithBalance.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">📋</p>
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>
        ) : (
          rowsWithBalance.map(r => {
            const owes = r.running_balance > 0
            return (
              <div key={r.id} className="px-4 py-2.5 bg-white">
                <div className="grid grid-cols-12 gap-1 items-start text-xs">
                  <div className="col-span-3 text-gray-500 leading-tight">
                    <p>{formatDate(r.entry_date)}</p>
                    <p className="text-[10px] text-gray-300">{r.txn_no}</p>
                  </div>
                  <div className="col-span-3 leading-tight">
                    <p className="font-medium text-gray-700">
                      {ENTRY_TYPE_BN[r.entry_type] ?? r.entry_type}
                    </p>
                    {r.rate_status === 'pending' && (
                      <span className="text-[9px] bg-orange-100 text-orange-700 px-1 py-0.5 rounded-full">রেট বাকি</span>
                    )}
                    {r.description && <p className="text-[10px] text-gray-400 truncate">{r.description}</p>}
                  </div>
                  <div className="col-span-2 text-right">
                    {Number(r.debit) > 0 && (
                      <p className="text-blue-700 font-medium">{formatBDT(r.debit)}</p>
                    )}
                  </div>
                  <div className="col-span-2 text-right">
                    {Number(r.credit) > 0 && (
                      <p className="text-green-700 font-medium">{formatBDT(r.credit)}</p>
                    )}
                  </div>
                  <div className="col-span-2 text-right">
                    <p className={`font-bold ${owes ? 'text-blue-700' : 'text-orange-600'}`}>
                      {formatBDT(Math.abs(r.running_balance))}
                    </p>
                    <p className={`text-[9px] ${owes ? 'text-blue-400' : 'text-orange-400'}`}>
                      {owes ? 'পাওনা' : 'অগ্রিম'}
                    </p>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Footer balance */}
      {!loading && rowsWithBalance.length > 0 && (
        <div className={`mx-4 my-3 rounded-2xl p-4 ${overLimit ? 'bg-red-50 border border-red-200' : balance > 0 ? 'bg-blue-50' : 'bg-green-50'}`}>
          <div className="flex justify-between items-center">
            <p className="text-sm font-semibold text-gray-700">সমাপনী ব্যালেন্স</p>
            <div className="text-right">
              <p className={`text-lg font-bold ${balance > 0 ? 'text-blue-700' : 'text-orange-600'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
              <p className={`text-xs ${balance > 0 ? 'text-blue-500' : 'text-orange-500'}`}>
                {balance > 0 ? 'ক্রেতা দেবে' : balance < 0 ? 'অগ্রিম দেওয়া আছে' : 'পরিশোধিত'}
              </p>
            </div>
          </div>
        </div>
      )}

      </>} {/* end ledger tab */}
    </MobileLayout>
  )
}
