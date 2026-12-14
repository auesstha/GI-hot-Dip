import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import MobileLayout from '../../components/layout/MobileLayout'
import { formatBDT } from '../../utils/formatBDT'

interface PendingRow {
  id: string
  txn_no: string
  entry_date: string
  entry_type: string
  party_name: string | null
  product_code: string | null
  product_name: string | null
  qty_in_kg: number
  qty_out_kg: number
  days_pending: number
  reference: string | null
}

const ENTRY_TYPE_BN: Record<string, string> = {
  sale: 'বিক্রয়',
  purchase: 'ক্রয়',
  sales_return: 'বিক্রয় ফেরত',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function PendingRatesList() {
  const navigate     = useNavigate()
  const { profile }  = useAuth()
  const isAdmin      = profile?.role === 'super_admin' || profile?.role === 'admin'

  const [rows,    setRows]    = useState<PendingRow[]>([])
  const [loading, setLoading] = useState(true)

  // ── Inline rate edit state ─────────────────────────────────────────────────
  const [editingId,  setEditingId]  = useState<string | null>(null)
  const [rateInput,  setRateInput]  = useState('')
  const [saving,     setSaving]     = useState(false)
  const [saveError,  setSaveError]  = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('v_pending_rates')
      .select('*')
      .order('entry_date', { ascending: true })
    setRows((data ?? []) as PendingRow[])
    setLoading(false)
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // ── Save rate ──────────────────────────────────────────────────────────────
  async function handleSaveRate(row: PendingRow) {
    const rateVal = parseFloat(rateInput)
    if (!rateVal || rateVal <= 0) { setSaveError('সঠিক রেট দিন'); return }
    setSaving(true)
    setSaveError(null)
    try {
      const { error: err } = await supabase
        .from('transactions')
        .update({
          rate:        rateVal,
          rate_status: 'confirmed',
          updated_by:  profile!.id,
          updated_at:  new Date().toISOString(),
        })
        .eq('id', row.id)
      if (err) throw err

      await supabase.from('audit_log').insert({
        performed_by: profile!.id,
        action:       'confirm_rate',
        target_table: 'transactions',
        target_id:    row.id,
        old_value:    { rate: null, rate_status: 'pending' },
        new_value:    { rate: rateVal, rate_status: 'confirmed' },
      })

      setEditingId(null)
      setRateInput('')
      fetchData()
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ হয়েছে')
    } finally {
      setSaving(false)
    }
  }

  // Group rows by bill reference (reference starting with BILL-)
  const billGroups: Record<string, PendingRow[]> = {}
  const standalone: PendingRow[] = []
  for (const r of rows) {
    if (r.reference?.startsWith('BILL-')) {
      if (!billGroups[r.reference]) billGroups[r.reference] = []
      billGroups[r.reference].push(r)
    } else {
      standalone.push(r)
    }
  }

  const totalQty = rows.reduce((s, r) => s + Number(r.qty_in_kg ?? r.qty_out_kg ?? 0), 0)

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-orange-700 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="text-orange-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-lg font-bold">রেট বাকি</h1>
          <p className="text-xs text-orange-200">Rate Pending Transactions</p>
        </div>
        {!loading && rows.length > 0 && (
          <span className="bg-white text-orange-700 text-xs font-bold px-2.5 py-1 rounded-full">
            {rows.length}
          </span>
        )}
      </div>

      {/* Summary */}
      {!loading && rows.length > 0 && (
        <div className="bg-orange-50 border-b border-orange-100 px-4 py-2 flex gap-6 text-xs">
          <div>
            <span className="text-gray-400">মোট এন্ট্রি: </span>
            <span className="font-bold text-orange-700">{rows.length}টি</span>
          </div>
          <div>
            <span className="text-gray-400">মোট পরিমাণ: </span>
            <span className="font-bold text-orange-700">{totalQty.toLocaleString('en-BD', { maximumFractionDigits: 1 })} KG</span>
          </div>
        </div>
      )}

      <div className="px-4 py-3 space-y-4">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-orange-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <p className="text-4xl mb-3">✅</p>
            <p className="text-sm font-medium text-green-600">সব রেট নিশ্চিত করা হয়েছে</p>
            <p className="text-xs text-gray-400 mt-1">কোনো পেন্ডিং রেট নেই</p>
          </div>
        ) : (
          <>
            {/* Bill groups */}
            {Object.entries(billGroups).map(([billNo, billRows]) => (
              <div key={billNo} className="bg-white rounded-2xl border border-orange-200 shadow-sm overflow-hidden">
                {/* Bill header */}
                <div className="bg-orange-50 px-4 py-2.5 border-b border-orange-100 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-orange-700">{billNo}</p>
                    <p className="text-xs text-gray-500">{billRows[0].party_name} · {formatDate(billRows[0].entry_date)}</p>
                  </div>
                  <span className="text-xs bg-orange-100 text-orange-700 font-semibold px-2 py-0.5 rounded-full">
                    {billRows.length}টি আইটেম
                  </span>
                </div>

                {/* Bill items */}
                {billRows.map((r, i) => (
                  <RateRow key={r.id} row={r} isAdmin={isAdmin}
                    editingId={editingId} rateInput={rateInput} saving={saving} saveError={saveError}
                    onEdit={() => { setEditingId(r.id); setRateInput(''); setSaveError(null) }}
                    onCancel={() => { setEditingId(null); setSaveError(null) }}
                    onRateChange={setRateInput}
                    onSave={() => handleSaveRate(r)}
                    bordered={i > 0}
                  />
                ))}
              </div>
            ))}

            {/* Standalone rows */}
            {standalone.length > 0 && (
              <div className="space-y-2">
                {standalone.map(r => (
                  <div key={r.id} className="bg-white rounded-2xl border border-orange-100 shadow-sm overflow-hidden">
                    <RateRow row={r} isAdmin={isAdmin}
                      editingId={editingId} rateInput={rateInput} saving={saving} saveError={saveError}
                      onEdit={() => { setEditingId(r.id); setRateInput(''); setSaveError(null) }}
                      onCancel={() => { setEditingId(null); setSaveError(null) }}
                      onRateChange={setRateInput}
                      onSave={() => handleSaveRate(r)}
                      bordered={false}
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </MobileLayout>
  )
}

// ── Rate row sub-component ────────────────────────────────────────────────────
function RateRow({ row, isAdmin, editingId, rateInput, saving, saveError,
  onEdit, onCancel, onRateChange, onSave, bordered }: {
  row: PendingRow
  isAdmin: boolean
  editingId: string | null
  rateInput: string
  saving: boolean
  saveError: string | null
  onEdit: () => void
  onCancel: () => void
  onRateChange: (v: string) => void
  onSave: () => void
  bordered: boolean
}) {
  const qty      = Number(row.qty_in_kg ?? 0) > 0 ? row.qty_in_kg : row.qty_out_kg
  const isUrgent = row.days_pending > 7
  const isEditing = editingId === row.id
  const previewAmt = rateInput && parseFloat(rateInput) > 0
    ? parseFloat(rateInput) * Number(qty)
    : null

  return (
    <div className={`px-4 py-3 ${bordered ? 'border-t border-gray-100' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
              isUrgent ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
            }`}>
              {ENTRY_TYPE_BN[row.entry_type] ?? row.entry_type}
            </span>
            <span className={`text-xs ${isUrgent ? 'text-red-600 font-semibold' : 'text-gray-500'}`}>
              {row.days_pending} দিন
            </span>
          </div>
          {row.party_name && !row.reference?.startsWith('BILL-') && (
            <p className="text-sm font-bold text-gray-800 truncate">{row.party_name}</p>
          )}
          {row.product_name && (
            <p className="text-sm font-semibold text-gray-700">
              {row.product_code ? `${row.product_code} · ` : ''}{row.product_name}
            </p>
          )}
          <div className="flex gap-3 mt-0.5 text-xs text-gray-500">
            {!row.reference?.startsWith('BILL-') && <span>{formatDate(row.entry_date)}</span>}
            <span className="font-medium text-gray-700">
              {Number(qty).toLocaleString('en-BD', { maximumFractionDigits: 1 })} KG
            </span>
          </div>
        </div>
        <div className="flex-shrink-0 text-right">
          <p className="text-[10px] text-gray-400">{row.txn_no}</p>
          {!isEditing && isAdmin && (
            <button onClick={onEdit}
              className="mt-1 bg-orange-600 text-white text-xs font-semibold px-3 py-1 rounded-full active:bg-orange-700">
              রেট দিন
            </button>
          )}
          {!isEditing && !isAdmin && (
            <span className="mt-1 inline-block text-[10px] bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
              রেট বাকি
            </span>
          )}
        </div>
      </div>

      {/* Inline rate edit form */}
      {isEditing && (
        <div className="mt-3 bg-orange-50 border border-orange-200 rounded-xl p-3">
          <p className="text-xs font-semibold text-orange-700 mb-2">
            রেট দিন — {row.product_name} ({Number(qty).toLocaleString()} KG)
          </p>
          <div className="flex gap-2 items-center">
            <input
              type="number"
              inputMode="decimal"
              placeholder="৳/KG"
              value={rateInput}
              onChange={e => onRateChange(e.target.value)}
              autoFocus
              className="flex-1 border border-orange-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-orange-500"
            />
            <button onClick={onSave} disabled={saving}
              className="bg-orange-600 text-white px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-60 active:bg-orange-700">
              {saving ? '...' : 'সেভ'}
            </button>
            <button onClick={onCancel}
              className="text-gray-500 px-3 py-2 rounded-xl text-sm font-semibold active:bg-gray-100">
              বাতিল
            </button>
          </div>
          {previewAmt !== null && (
            <p className="text-xs text-orange-700 font-semibold mt-1.5">
              মোট: {formatBDT(previewAmt)}
            </p>
          )}
          {saveError && (
            <p className="text-xs text-red-600 mt-1">{saveError}</p>
          )}
        </div>
      )}
    </div>
  )
}
