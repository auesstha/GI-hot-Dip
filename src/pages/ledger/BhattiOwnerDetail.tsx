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

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

const STATUS_LABEL: Record<string, string> = {
  open: 'খোলা',
  partial: 'আংশিক',
  closed: 'বন্ধ',
}

const STATUS_COLOR: Record<string, string> = {
  open: 'bg-orange-100 text-orange-700',
  partial: 'bg-yellow-100 text-yellow-700',
  closed: 'bg-green-100 text-green-700',
}

export default function BhattiOwnerDetail() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()

  const [summary, setSummary] = useState<Summary | null>(null)
  const [rows, setRows] = useState<BhattiRow[]>([])
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
    if (!id) return
    setLoading(true)

    const [{ data: sumData }, { data: bhattiData }] = await Promise.all([
      supabase
        .from('v_bhatti_owner_ledger')
        .select('party_name, total_sent_kg, total_at_bhatti_kg, total_returned_kg, total_loss_kg, total_bill, total_paid, balance')
        .eq('party_id', id)
        .single(),
      supabase
        .from('bhatti_log')
        .select('id, send_date, product_id, sent_kg, returned_kg, rate_per_kg, status, products(name)')
        .eq('bhatti_owner_id', id)
        .order('send_date', { ascending: false }),
    ])

    if (sumData) setSummary(sumData as Summary)

    type BhattiRaw = {
      id: string
      send_date: string
      product_id: string
      sent_kg: number
      returned_kg: number
      rate_per_kg: number | null
      status: string
      products: { name: string }[] | { name: string } | null
    }

    setRows(((bhattiData ?? []) as BhattiRaw[]).map(r => ({
      id: r.id,
      send_date: r.send_date,
      product_name: (Array.isArray(r.products) ? r.products[0]?.name : r.products?.name) ?? r.product_id,
      sent_kg: r.sent_kg,
      returned_kg: r.returned_kg ?? 0,
      rate_per_kg: r.rate_per_kg,
      status: r.status,
    })))
    setLoading(false)
  }, [id])

  useEffect(() => { fetchData() }, [fetchData])

  const balance = Number(summary?.balance ?? 0)
  const owes = balance > 0

  return (
    <MobileLayout>
      <div className="bg-orange-800 text-white px-4 py-4 sticky top-0 z-10">
        <div className="flex items-center gap-3 mb-1">
          <button onClick={() => navigate('/ledger/bhatti-owners')} className="text-orange-200 active:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold truncate">{summary?.party_name ?? '...'}</h1>
            <p className="text-xs text-orange-200">ভাট্টি মালিক</p>
          </div>
        </div>

        {!loading && summary && (
          <div className="grid grid-cols-4 gap-1 mt-2 bg-orange-900/40 rounded-xl p-2 text-[10px] text-center">
            <div>
              <p className="text-orange-300">পাঠানো</p>
              <p className="font-bold">{Number(summary.total_sent_kg ?? 0).toLocaleString()} KG</p>
            </div>
            <div>
              <p className="text-orange-300">ভাট্টিতে</p>
              <p className="font-bold">{Number(summary.total_at_bhatti_kg ?? 0).toLocaleString()} KG</p>
            </div>
            <div>
              <p className="text-orange-300">ফেরত</p>
              <p className="font-bold">{Number(summary.total_returned_kg ?? 0).toLocaleString()} KG</p>
            </div>
            <div>
              <p className="text-orange-300">{owes ? 'আমরা দেব' : 'অগ্রিম'}</p>
              <p className={`font-bold ${owes ? 'text-orange-200' : 'text-green-300'}`}>
                {formatBDT(Math.abs(balance))}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Table header */}
      <div className="bg-gray-100 border-b border-gray-200 px-4 py-2 grid grid-cols-12 gap-1 text-[10px] text-gray-500 font-medium">
        <div className="col-span-3">তারিখ</div>
        <div className="col-span-3">পণ্য</div>
        <div className="col-span-2 text-right">পাঠানো</div>
        <div className="col-span-2 text-right">ফেরত</div>
        <div className="col-span-2 text-right">অবস্থা</div>
      </div>

      <div className="divide-y divide-gray-100">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-orange-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-sm">কোনো লেনদেন নেই</p>
          </div>
        ) : rows.map(r => {
          const atBhatti = Number(r.sent_kg ?? 0) - Number(r.returned_kg ?? 0)
          return (
            <div key={r.id} className="px-4 py-2.5 bg-white">
              <div className="grid grid-cols-12 gap-1 items-start text-xs">
                <div className="col-span-3 text-gray-500 leading-tight">
                  {formatDate(r.send_date)}
                  {r.rate_per_kg && (
                    <p className="text-[10px] text-gray-400">৳{r.rate_per_kg}/KG</p>
                  )}
                </div>
                <div className="col-span-3 text-gray-700 leading-tight truncate">
                  {r.product_name}
                </div>
                <div className="col-span-2 text-right text-gray-800 font-medium">
                  {Number(r.sent_kg ?? 0).toLocaleString()}
                  {atBhatti > 0 && (
                    <p className="text-[10px] text-orange-500">ভাট্টিতে: {atBhatti.toLocaleString()}</p>
                  )}
                </div>
                <div className="col-span-2 text-right text-green-700 font-medium">
                  {Number(r.returned_kg ?? 0).toLocaleString()}
                </div>
                <div className="col-span-2 text-right">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${STATUS_COLOR[r.status] ?? 'bg-gray-100 text-gray-600'}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {!loading && rows.length > 0 && (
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
