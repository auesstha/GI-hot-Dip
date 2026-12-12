import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'
import { useOnline } from '../../hooks/useOnline'
import MobileLayout from '../../components/layout/MobileLayout'

// ─── Types ───────────────────────────────────────────────────────────────────

interface ProductRow {
  id: string
  code: string
  name: string
  type: string
  factory_stock: number
}

interface MaterialRow {
  id: string
  name: string
  unit: string
  stock: number
}

interface CountEntry {
  itemType: 'product' | 'material'
  id: string
  name: string
  unit: string
  systemQty: number
  counted: string   // user input string
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function todayDhaka(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
}

function fmt(n: number) {
  return n.toLocaleString('en-BD', { maximumFractionDigits: 1 })
}

const PRODUCT_TYPE_LABEL: Record<string, string> = {
  black_wire:      'ব্ল্যাক ওয়্যার',
  black_wire_pora: 'ব্ল্যাক ওয়্যার (পোড়া)',
  gi_wire:         'জিআই ওয়্যার',
  jhar_wire:       'ঝার ওয়্যার',
  scrap:           'স্ক্র্যাপ',
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function PhysicalCountForm() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const online = useOnline()
  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  // ── Tabs: product | material
  const [tab, setTab] = useState<'product' | 'material'>('product')
  const [countDate, setCountDate] = useState(todayDhaka())

  // ── Data
  const [products, setProducts] = useState<ProductRow[]>([])
  const [materials, setMaterials] = useState<MaterialRow[]>([])
  const [loadingData, setLoadingData] = useState(true)

  // ── Per-item counted values: keyed by id
  const [counted, setCounted] = useState<Record<string, string>>({})

  // ── UI state
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<{ count: number } | null>(null)
  const [showOnlyDiff, setShowOnlyDiff] = useState(false)

  // ── Load stock data
  useEffect(() => {
    async function load() {
      setLoadingData(true)
      const [{ data: pData }, { data: mData }] = await Promise.all([
        supabase
          .from('v_product_stock')
          .select('id,code,name,type,factory_stock')
          .eq('status', 'active')
          .order('type')
          .order('name'),
        supabase
          .from('v_material_stock')
          .select('id,name,unit,stock')
          .eq('status', 'active')
          .order('name'),
      ])
      setProducts((pData ?? []) as ProductRow[])
      setMaterials((mData ?? []) as MaterialRow[])
      setLoadingData(false)
    }
    load()
  }, [])

  // ── Build entry list for current tab
  const entries: CountEntry[] = tab === 'product'
    ? products.map(p => ({
        itemType: 'product',
        id: p.id,
        name: `${p.name}${p.code ? ' (' + p.code + ')' : ''}`,
        unit: 'KG',
        systemQty: p.factory_stock,
        counted: counted[p.id] ?? '',
      }))
    : materials.map(m => ({
        itemType: 'material',
        id: m.id,
        name: m.name,
        unit: m.unit,
        systemQty: m.stock,
        counted: counted[m.id] ?? '',
      }))

  const filledEntries = entries.filter(e => e.counted !== '')
  const diffEntries   = filledEntries.filter(e => {
    const diff = parseFloat(e.counted) - e.systemQty
    return Math.abs(diff) > 0.001
  })

  const displayEntries = showOnlyDiff ? diffEntries : entries

  // ── Save
  async function handleSave() {
    if (!online) { setError('ইন্টারনেট সংযোগ নেই।'); return }
    if (!isAdmin && countDate !== todayDhaka()) {
      setError('আজকের তারিখ ছাড়া এন্ট্রি করা যাবে না।'); return
    }
    if (filledEntries.length === 0) {
      setError('অন্তত একটি পরিমাণ দিন।'); return
    }

    setError(null)
    setSaving(true)

    try {
      const rows = filledEntries.map(e => ({
        count_date:  countDate,
        item_type:   e.itemType,
        product_id:  e.itemType === 'product'  ? e.id : null,
        material_id: e.itemType === 'material' ? e.id : null,
        counted_qty: parseFloat(e.counted),
        system_qty:  e.systemQty,
        notes:       notes || null,
        created_by:  profile!.id,
      }))

      const { error: insertErr } = await supabase
        .from('physical_stock_counts')
        .insert(rows)

      if (insertErr) throw insertErr

      setSaved({ count: rows.length })
      setCounted({})
      setNotes('')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'সংরক্ষণ ব্যর্থ।')
    } finally {
      setSaving(false)
    }
  }

  // ── Helpers
  function setCount(id: string, val: string) {
    setCounted(prev => ({ ...prev, [id]: val }))
  }

  function clearAll() {
    const keysForTab = (tab === 'product' ? products : materials).map(x => x.id)
    setCounted(prev => {
      const next = { ...prev }
      keysForTab.forEach(k => delete next[k])
      return next
    })
  }

  const totalFilledProduct  = products.filter(p => counted[p.id] !== undefined && counted[p.id] !== '').length
  const totalFilledMaterial = materials.filter(m => counted[m.id] !== undefined && counted[m.id] !== '').length

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <MobileLayout>
      {/* Header */}
      <div className="bg-gradient-to-r from-emerald-800 to-emerald-600 text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 mb-3">
          <button
            onClick={() => navigate(-1)}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 flex-shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="text-base font-bold">ফিজিক্যাল স্টক গণনা</h1>
            <p className="text-xs text-emerald-200">সিস্টেম স্টকের সাথে মিলিয়ে নিন</p>
          </div>
        </div>

        {/* Summary */}
        {!loadingData && (
          <div className="grid grid-cols-3 gap-1.5">
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-emerald-200 text-[9px]">পণ্য গণনা</p>
              <p className="text-xs font-bold">{totalFilledProduct}/{products.length}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-emerald-200 text-[9px]">কাঁচামাল</p>
              <p className="text-xs font-bold">{totalFilledMaterial}/{materials.length}</p>
            </div>
            <div className="bg-white/10 rounded-xl px-2 py-1.5 text-center">
              <p className="text-emerald-200 text-[9px]">পার্থক্য</p>
              <p className={`text-xs font-bold ${diffEntries.length > 0 ? 'text-orange-300' : 'text-white'}`}>
                {diffEntries.length}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="px-4 py-4 space-y-4">

        {/* Offline banner */}
        {!online && (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3 text-sm text-orange-800 font-semibold">
            ইন্টারনেট সংযোগ নেই — সংরক্ষণ করা যাবে না।
          </div>
        )}

        {/* Success banner */}
        {saved && (
          <div className="bg-green-50 border border-green-200 rounded-2xl px-4 py-4 text-center">
            <p className="text-2xl mb-1">✅</p>
            <p className="text-sm font-bold text-green-800">{saved.count}টি আইটেম সংরক্ষিত হয়েছে।</p>
            <button
              onClick={() => setSaved(null)}
              className="mt-2 text-xs text-green-700 underline"
            >
              আরো গণনা করুন
            </button>
          </div>
        )}

        {/* Date */}
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <label className="text-xs font-semibold text-gray-500 mb-1.5 block">গণনার তারিখ</label>
          <input
            type="date"
            value={countDate}
            onChange={e => setCountDate(e.target.value)}
            max={todayDhaka()}
            disabled={!isAdmin}
            className="w-full h-11 border border-gray-200 rounded-xl px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:bg-gray-50 disabled:text-gray-400"
          />
          {!isAdmin && (
            <p className="text-xs text-gray-400 mt-1">শুধুমাত্র আজকের তারিখে গণনা করা যাবে।</p>
          )}
        </div>

        {/* Tab switcher */}
        <div className="flex gap-2">
          <button
            onClick={() => setTab('product')}
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors ${
              tab === 'product' ? 'bg-emerald-700 text-white' : 'bg-white text-gray-500 shadow-sm'
            }`}
          >
            পণ্য {totalFilledProduct > 0 && <span className="ml-1 text-xs opacity-80">({totalFilledProduct})</span>}
          </button>
          <button
            onClick={() => setTab('material')}
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors ${
              tab === 'material' ? 'bg-emerald-700 text-white' : 'bg-white text-gray-500 shadow-sm'
            }`}
          >
            কাঁচামাল {totalFilledMaterial > 0 && <span className="ml-1 text-xs opacity-80">({totalFilledMaterial})</span>}
          </button>
        </div>

        {/* Filter + clear */}
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => setShowOnlyDiff(d => !d)}
            className={`text-xs px-3 py-1.5 rounded-full font-semibold transition-colors ${
              showOnlyDiff ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-500'
            }`}
          >
            ⚠ পার্থক্য আছে ({diffEntries.length})
          </button>
          {filledEntries.length > 0 && (
            <button onClick={clearAll} className="text-xs text-gray-400 active:text-red-500">
              সব মুছুন
            </button>
          )}
        </div>

        {/* Item list */}
        {loadingData ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-emerald-700 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="space-y-2">
            {/* Product type headers */}
            {tab === 'product' ? (
              (() => {
                // Group by type
                const groups: Record<string, CountEntry[]> = {}
                displayEntries.forEach(e => {
                  const p = products.find(x => x.id === e.id)
                  const type = p?.type ?? 'other'
                  if (!groups[type]) groups[type] = []
                  groups[type].push(e)
                })

                return Object.entries(groups).map(([type, groupEntries]) => (
                  <div key={type}>
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider px-1 mb-1.5 mt-3 first:mt-0">
                      {PRODUCT_TYPE_LABEL[type] ?? type}
                    </p>
                    {groupEntries.map(e => (
                      <CountRow key={e.id} entry={e} onChange={val => setCount(e.id, val)} />
                    ))}
                  </div>
                ))
              })()
            ) : (
              displayEntries.map(e => (
                <CountRow key={e.id} entry={e} onChange={val => setCount(e.id, val)} />
              ))
            )}

            {displayEntries.length === 0 && (
              <div className="text-center py-10 text-gray-400">
                <p className="text-3xl mb-2">📦</p>
                <p className="text-sm">
                  {showOnlyDiff ? 'কোনো পার্থক্য নেই।' : 'কোনো আইটেম নেই।'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Notes */}
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <label className="text-xs font-semibold text-gray-500 mb-1.5 block">মন্তব্য (ঐচ্ছিক)</label>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="গণনার কারণ বা মন্তব্য লিখুন…"
            rows={2}
            className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400 resize-none"
          />
        </div>

        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 text-sm text-red-700 font-semibold">
            {error}
          </div>
        )}

        {/* Diff summary before save */}
        {filledEntries.length > 0 && diffEntries.length > 0 && (
          <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4">
            <p className="text-xs font-bold text-orange-800 mb-2">⚠ পার্থক্য পাওয়া গেছে</p>
            <div className="space-y-1">
              {diffEntries.slice(0, 5).map(e => {
                const diff = parseFloat(e.counted) - e.systemQty
                return (
                  <div key={e.id} className="flex justify-between text-xs">
                    <span className="text-orange-700 truncate flex-1 mr-2">{e.name}</span>
                    <span className={`font-bold flex-shrink-0 ${diff > 0 ? 'text-green-700' : 'text-red-700'}`}>
                      {diff > 0 ? '+' : ''}{fmt(diff)} {e.unit}
                    </span>
                  </div>
                )
              })}
              {diffEntries.length > 5 && (
                <p className="text-xs text-orange-500">…আরো {diffEntries.length - 5}টি</p>
              )}
            </div>
          </div>
        )}

        {/* Save button */}
        {!saved && (
          <button
            onClick={handleSave}
            disabled={saving || !online || filledEntries.length === 0}
            className="w-full bg-emerald-700 text-white text-sm font-bold py-4 rounded-2xl active:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'সংরক্ষণ হচ্ছে…' : `${filledEntries.length}টি আইটেম সংরক্ষণ করুন`}
          </button>
        )}

        {saved && (
          <button
            onClick={() => navigate('/stock/products')}
            className="w-full bg-teal-700 text-white text-sm font-bold py-4 rounded-2xl active:opacity-80"
          >
            স্টক দেখুন →
          </button>
        )}

      </div>
    </MobileLayout>
  )
}

// ─── Single count row ─────────────────────────────────────────────────────────

function CountRow({
  entry,
  onChange,
}: {
  entry: CountEntry
  onChange: (val: string) => void
}) {
  const countedNum = entry.counted !== '' ? parseFloat(entry.counted) : null
  const diff       = countedNum !== null ? countedNum - entry.systemQty : null
  const hasDiff    = diff !== null && Math.abs(diff) > 0.001

  return (
    <div className={`bg-white rounded-2xl shadow-sm p-3.5 ${hasDiff ? 'border border-orange-200' : ''}`}>
      <div className="flex items-start gap-3">
        {/* Diff indicator */}
        <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
          diff === null ? 'bg-gray-200' :
          hasDiff ? (diff > 0 ? 'bg-green-500' : 'bg-red-500') : 'bg-emerald-500'
        }`} />

        <div className="flex-1 min-w-0">
          {/* Name */}
          <p className="text-sm font-semibold text-gray-800 truncate mb-1">{entry.name}</p>

          {/* System qty row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 text-xs text-gray-400">
              <span>সিস্টেম: <span className="text-gray-600 font-medium">{fmt(entry.systemQty)} {entry.unit}</span></span>
              {diff !== null && (
                <span className={`font-bold ${hasDiff ? (diff > 0 ? 'text-green-600' : 'text-red-600') : 'text-emerald-600'}`}>
                  {hasDiff ? (diff > 0 ? `+${fmt(diff)}` : fmt(diff)) : '✓ মিলেছে'}
                </span>
              )}
            </div>

            {/* Input */}
            <input
              type="number"
              inputMode="decimal"
              placeholder="গণনা"
              value={entry.counted}
              onChange={e => onChange(e.target.value)}
              className={`w-24 h-9 border rounded-xl px-2 text-sm text-right focus:outline-none focus:ring-2 ${
                hasDiff
                  ? 'border-orange-300 focus:ring-orange-300 bg-orange-50'
                  : diff !== null
                  ? 'border-emerald-300 focus:ring-emerald-300 bg-emerald-50'
                  : 'border-gray-200 focus:ring-emerald-300'
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
