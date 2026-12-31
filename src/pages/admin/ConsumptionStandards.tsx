import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

interface Standard {
  id: string
  wire_size: string
  product_id: string | null
  reference_output_kg: number
  zinc_grams: number | null
  lead_grams: number | null
  lead_mode: string
  scrap_rate_pct: number | null
  version: number
  effective_from: string
  effective_to: string | null
  review_interval: string
  next_review_date: string | null
  change_reason: string | null
  supporting_evidence: string | null
  status: string
  approved_by: string | null
  approved_at: string | null
  created_at: string
  product_name?: string
}

interface Product { id: string; name: string; size: string; type: string }

const STATUS_COLORS: Record<string, string> = {
  draft:            'bg-gray-100 text-gray-700',
  pending_approval: 'bg-yellow-100 text-yellow-800',
  approved:         'bg-green-100 text-green-800',
  superseded:       'bg-orange-100 text-orange-700',
  archived:         'bg-red-100 text-red-700',
}
const STATUS_LABELS: Record<string, string> = {
  draft:            'Draft',
  pending_approval: 'Pending Approval',
  approved:         'Approved',
  superseded:       'Superseded',
  archived:         'Archived',
}
const REVIEW_LABELS: Record<string, string> = {
  '1_month':  'Monthly',
  '3_months': 'Every 3 months',
  '6_months': 'Every 6 months',
  '12_months':'Yearly',
  'custom':   'Custom date',
  'on_demand':'On-demand',
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
function zinc_per_ton(grams: number | null, ref: number): string {
  if (grams === null) return 'Not configured'
  return `${(grams / ref * 1000 / 1000).toFixed(1)} KG/ton`
}

// ── Empty form ──
const emptyForm = {
  wire_size: '',
  product_id: '',
  reference_output_kg: '50',
  // ── Zinc: stored in DB as grams, entered/displayed in KG ──
  zinc_kg: '',      // KG per reference_output_kg (multiply × 1000 → zinc_grams for DB)
  lead_kg: '',      // KG per reference_output_kg (multiply × 1000 → lead_grams for DB)
  lead_mode: 'cost_only',
  sala_yards_per_hontor: '',
  scrap_rate_pct: '',
  effective_from: new Date().toLocaleDateString('en-CA'),
  effective_to: '',
  review_interval: '6_months',
  next_review_date: '',
  change_reason: '',
  supporting_evidence: '',
}

export default function ConsumptionStandards() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isSuperAdmin = profile?.role === 'super_admin'
  const isAdmin = isSuperAdmin || profile?.role === 'admin'

  const [standards, setStandards]   = useState<Standard[]>([])
  const [products,  setProducts]    = useState<Product[]>([])
  const [loading,   setLoading]     = useState(true)
  const [showForm,  setShowForm]    = useState(false)
  const [editId,    setEditId]      = useState<string | null>(null)
  const [form,      setForm]        = useState({ ...emptyForm })
  const [saving,    setSaving]      = useState(false)
  const [error,     setError]       = useState<string | null>(null)
  const [filterSize, setFilterSize] = useState('')
  const [filterStatus, setFilterStatus] = useState('all')
  const [historyFor, setHistoryFor] = useState<string | null>(null) // wire_size for history panel

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('consumption_standards')
      .select('*')
      .order('wire_size')
      .order('version', { ascending: false })
    setStandards((data ?? []) as Standard[])
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
    supabase.from('products').select('id,name,size,type')
      .eq('status','active')
      .in('type',['gi_wire','jhar_wire'])
      .order('name')
      .then(({ data }) => setProducts((data ?? []) as Product[]))
  }, [load])

  // ── Filtered list ──────────────────────────────────────────────────────────
  const filtered = standards.filter(s => {
    if (filterSize && s.wire_size !== filterSize) return false
    if (filterStatus !== 'all' && s.status !== filterStatus) return false
    return true
  })

  // Group by wire_size for the summary view
  const sizes = [...new Set(standards.map(s => s.wire_size))].sort()
  // Latest approved standard per size
  const latestApproved = (size: string) =>
    standards.find(s => s.wire_size === size && s.status === 'approved')
  const latestDraft = (size: string) =>
    standards.find(s => s.wire_size === size && s.status === 'draft')

  // ── Form helpers ───────────────────────────────────────────────────────────
  function openCreate() {
    setEditId(null)
    setForm({ ...emptyForm })
    setError(null)
    setShowForm(true)
  }
  function openEdit(s: Standard) {
    setEditId(s.id)
    setForm({
      wire_size:            s.wire_size,
      product_id:           s.product_id ?? '',
      reference_output_kg:  String(s.reference_output_kg),
      // Convert grams → KG for display
      zinc_kg:              s.zinc_grams !== null ? String(s.zinc_grams / 1000) : '',
      lead_kg:              s.lead_grams !== null ? String(s.lead_grams / 1000) : '',
      lead_mode:            s.lead_mode,
      sala_yards_per_hontor: (s as Standard & { sala_yards_per_hontor?: number | null }).sala_yards_per_hontor != null
                              ? String((s as Standard & { sala_yards_per_hontor?: number | null }).sala_yards_per_hontor)
                              : '',
      scrap_rate_pct:       s.scrap_rate_pct !== null ? String(s.scrap_rate_pct) : '',
      effective_from:       s.effective_from,
      effective_to:         s.effective_to ?? '',
      review_interval:      s.review_interval,
      next_review_date:     s.next_review_date ?? '',
      change_reason:        s.change_reason ?? '',
      supporting_evidence:  s.supporting_evidence ?? '',
    })
    setError(null)
    setShowForm(true)
  }

  async function handleSave() {
    if (!form.wire_size.trim()) { setError('Wire size is required'); return }
    if (!form.effective_from)   { setError('Effective from date is required'); return }
    setSaving(true)
    setError(null)

    // Determine version for new records
    let version = 1
    if (!editId) {
      const existing = standards.filter(s => s.wire_size === form.wire_size)
      version = existing.length > 0 ? Math.max(...existing.map(s => s.version)) + 1 : 1
    }

    const payload = {
      wire_size:              form.wire_size.trim(),
      product_id:             form.product_id || null,
      reference_output_kg:    parseFloat(form.reference_output_kg) || 50,
      // Convert KG → grams for DB storage (1 KG = 1000 g)
      zinc_grams:             form.zinc_kg !== '' ? parseFloat(form.zinc_kg) * 1000 : null,
      lead_grams:             form.lead_kg !== '' ? parseFloat(form.lead_kg) * 1000 : null,
      lead_mode:              form.lead_mode,
      sala_yards_per_hontor:  form.sala_yards_per_hontor !== '' ? parseFloat(form.sala_yards_per_hontor) : null,
      scrap_rate_pct:         form.scrap_rate_pct !== '' ? parseFloat(form.scrap_rate_pct) : null,
      effective_from:      form.effective_from,
      effective_to:        form.effective_to || null,
      review_interval:     form.review_interval,
      next_review_date:    form.next_review_date || null,
      change_reason:       form.change_reason || null,
      supporting_evidence: form.supporting_evidence || null,
      created_by:          profile!.id,
    }

    let err
    if (editId) {
      const { error: e } = await supabase.from('consumption_standards').update(payload).eq('id', editId)
      err = e
    } else {
      const { error: e } = await supabase.from('consumption_standards').insert({ ...payload, version, status: 'draft' })
      err = e
    }

    setSaving(false)
    if (err) { setError(err.message); return }
    setShowForm(false)
    load()
  }

  async function handleSubmitForApproval(id: string) {
    const { error: e } = await supabase.from('consumption_standards')
      .update({ status: 'pending_approval' }).eq('id', id)
    if (e) alert(e.message)
    else load()
  }

  async function handleApprove(id: string) {
    if (!isSuperAdmin) return
    // Supersede any currently approved standard for the same wire_size
    const std = standards.find(s => s.id === id)
    if (!std) return
    const currentApproved = standards.filter(s =>
      s.wire_size === std.wire_size && s.status === 'approved' && s.id !== id)
    for (const ca of currentApproved) {
      await supabase.from('consumption_standards').update({ status: 'superseded', effective_to: std.effective_from })
        .eq('id', ca.id)
    }
    const { error: e } = await supabase.from('consumption_standards').update({
      status:      'approved',
      approved_by: profile!.id,
      approved_at: new Date().toISOString(),
    }).eq('id', id)
    if (e) alert(e.message)
    else load()
  }

  async function handleArchive(id: string) {
    if (!isSuperAdmin) return
    const { error: e } = await supabase.from('consumption_standards').update({ status: 'archived' }).eq('id', id)
    if (e) alert(e.message)
    else load()
  }

  // ── Zinc KG/ton preview + sanity check ────────────────────────────────────
  const zinc_kg_num  = parseFloat(form.zinc_kg) || 0
  const ref_kg_num   = parseFloat(form.reference_output_kg) || 50
  const zincPerTon   = zinc_kg_num > 0 ? zinc_kg_num / ref_kg_num * 1000 : 0
  const previewZinc  = form.zinc_kg ? zincPerTon.toFixed(2) : null
  // Sanity: typical GI wire zinc coating 10–45 KG/ton; outside that range = suspicious
  const zincSanity: 'ok' | 'warn' | 'error' | null = form.zinc_kg ? (
    zincPerTon < 0.5    ? 'error' :   // < 0.5 KG/ton = almost certainly a unit error (grams entered as KG)
    zincPerTon < 5      ? 'warn'  :   // 0.5–5 KG/ton = unusually low
    zincPerTon > 100    ? 'error' :   // > 100 KG/ton = definitely wrong
    zincPerTon > 60     ? 'warn'  :   // 60–100 KG/ton = very high
    'ok'
  ) : null
  const zincSanityMsg: Record<string, string> = {
    error: zincPerTon < 5
      ? `⚠ অতিরিক্ত কম (${zincPerTon.toFixed(3)} KG/টন) — মান ভুল হতে পারে। গ্রাম ইউনিটে লেখা হয়েছে কি? (যেমন: 1.5 KG এর বদলে 1.5 গ্রাম)`
      : `⚠ অতিরিক্ত বেশি (${zincPerTon.toFixed(1)} KG/টন) — মান যাচাই করুন`,
    warn: zincPerTon < 10
      ? `⚠ কম মনে হচ্ছে (${zincPerTon.toFixed(2)} KG/টন) — সাধারণত ১০–৪৫ KG/টন হয়`
      : `⚠ বেশি মনে হচ্ছে (${zincPerTon.toFixed(1)} KG/টন) — সাধারণত ১০–৪৫ KG/টন হয়`,
  }

  // ── Size summary cards ─────────────────────────────────────────────────────
  const allSizes = [...new Set([...sizes, ...['10','12','14','16']])].sort()

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3 sticky top-0 z-10 shadow-sm">
        <button onClick={() => navigate(-1)} className="text-blue-200 active:text-white">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>
        <div className="flex-1">
          <h1 className="text-base font-bold">Consumption Standards</h1>
          <p className="text-xs text-blue-200">উৎপাদন উপকরণ ব্যবহার হার</p>
        </div>
        {isAdmin && (
          <button onClick={openCreate}
            className="bg-white/20 text-white text-xs font-bold px-3 py-1.5 rounded-full active:bg-white/30">
            + New Standard
          </button>
        )}
      </div>

      <div className="px-4 py-4 space-y-4">

        {/* ── Size summary cards ─────────────────────────────────────────────── */}
        <section>
          <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Current Standards by Size</p>
          <div className="grid grid-cols-2 gap-3">
            {allSizes.map(size => {
              const approved = latestApproved(size)
              const draft    = latestDraft(size)
              return (
                <div key={size}
                  className={`bg-white rounded-2xl border p-3 shadow-sm ${approved ? 'border-green-200' : 'border-gray-200'}`}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-lg font-black text-blue-800">Size {size}</span>
                    {approved
                      ? <span className="text-[10px] font-bold bg-green-100 text-green-800 px-2 py-0.5 rounded-full">Approved v{approved.version}</span>
                      : <span className="text-[10px] font-bold bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">Not approved</span>
                    }
                  </div>
                  {approved ? (
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-gray-500">Zinc</span>
                        <span className="font-semibold">
                          {approved.zinc_grams !== null
                            ? `${(approved.zinc_grams/1000).toFixed(3)} KG / ${approved.reference_output_kg}KG`
                            : 'Not configured'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Per ton</span>
                        <span className="font-semibold text-blue-700">
                          {approved.zinc_grams !== null
                            ? `${(approved.zinc_grams / approved.reference_output_kg).toFixed(1)} KG`
                            : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Lead</span>
                        <span className="font-semibold">
                          {approved.lead_grams !== null
                            ? `${(approved.lead_grams/1000).toFixed(3)} KG / ${approved.reference_output_kg}KG`
                            : 'Not configured'}
                        </span>
                      </div>
                      {approved.scrap_rate_pct !== null && (
                        <div className="flex justify-between">
                          <span className="text-gray-500">Scrap</span>
                          <span className="font-semibold">{approved.scrap_rate_pct}%</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400">
                      {draft ? `Draft v${draft.version} pending` : 'No standard configured'}
                    </p>
                  )}
                  <button
                    onClick={() => setHistoryFor(historyFor === size ? null : size)}
                    className="mt-2 text-[10px] text-blue-600 font-semibold">
                    {historyFor === size ? 'Hide history' : 'View history'}
                  </button>
                </div>
              )
            })}
          </div>
        </section>

        {/* ── History panel ─────────────────────────────────────────────────── */}
        {historyFor && (
          <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
              <p className="text-sm font-bold text-gray-800">Size {historyFor} — All Versions</p>
              <button onClick={() => setHistoryFor(null)} className="text-gray-400 text-xs">Close</button>
            </div>
            <div className="divide-y divide-gray-100">
              {standards.filter(s => s.wire_size === historyFor).map(s => (
                <div key={s.id} className="px-4 py-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-bold text-gray-800">v{s.version}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[s.status] ?? ''}`}>
                      {STATUS_LABELS[s.status] ?? s.status}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500 space-y-0.5">
                    <p>Zinc: {s.zinc_grams !== null
                      ? `${(s.zinc_grams/1000).toFixed(3)} KG per ${s.reference_output_kg}KG (${(s.zinc_grams/s.reference_output_kg).toFixed(1)} KG/টন)`
                      : 'Not configured'}</p>
                    <p>Lead: {s.lead_grams !== null
                      ? `${(s.lead_grams/1000).toFixed(3)} KG per ${s.reference_output_kg}KG`
                      : 'Not configured'}</p>
                    <p>Effective: {fmtDate(s.effective_from)} → {s.effective_to ? fmtDate(s.effective_to) : 'ongoing'}</p>
                    {s.change_reason && <p>Reason: {s.change_reason}</p>}
                  </div>
                  {isAdmin && s.status === 'draft' && (
                    <div className="flex gap-2 mt-2">
                      <button onClick={() => openEdit(s)}
                        className="text-xs text-blue-600 font-semibold">Edit</button>
                      <button onClick={() => handleSubmitForApproval(s.id)}
                        className="text-xs text-orange-600 font-semibold">Submit for Approval</button>
                    </div>
                  )}
                  {isSuperAdmin && s.status === 'pending_approval' && (
                    <button onClick={() => handleApprove(s.id)}
                      className="mt-2 text-xs text-green-700 font-bold">✓ Approve & Activate</button>
                  )}
                  {isSuperAdmin && s.status === 'approved' && (
                    <button onClick={() => handleArchive(s.id)}
                      className="mt-2 text-xs text-red-600 font-semibold">Archive</button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Filters + full list ───────────────────────────────────────────── */}
        <section>
          <div className="flex gap-2 mb-3">
            <select value={filterSize} onChange={e => setFilterSize(e.target.value)}
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white">
              <option value="">All sizes</option>
              {sizes.map(s => <option key={s} value={s}>Size {s}</option>)}
            </select>
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white">
              <option value="all">All status</option>
              {Object.entries(STATUS_LABELS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>

          {loading ? (
            <div className="text-center py-8 text-gray-400 text-sm">Loading...</div>
          ) : (
            <div className="space-y-2">
              {filtered.map(s => (
                <div key={s.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="font-bold text-gray-800">Size {s.wire_size}</span>
                        <span className="text-xs text-gray-400">v{s.version}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[s.status] ?? ''}`}>
                          {STATUS_LABELS[s.status] ?? s.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-gray-600">
                        <span>Zinc: {s.zinc_grams !== null
                          ? <><span className="font-semibold">{(s.zinc_grams/1000).toFixed(3)} KG</span>/{s.reference_output_kg}KG{' '}
                              <span className="text-blue-600">({(s.zinc_grams/s.reference_output_kg).toFixed(1)} KG/টন)</span></>
                          : <span className="text-orange-600">Not configured</span>}
                        </span>
                        <span>Per ton: {zinc_per_ton(s.zinc_grams, s.reference_output_kg)}</span>
                        <span>Lead: {s.lead_grams !== null
                          ? `${(s.lead_grams/1000).toFixed(3)} KG/${s.reference_output_kg}KG`
                          : <span className="text-gray-400">Not configured</span>}
                        </span>
                        <span>Lead mode: {s.lead_mode === 'cost_only' ? 'Cost only' : 'Weight + Cost'}</span>
                        {s.scrap_rate_pct !== null && <span>Scrap: {s.scrap_rate_pct}%</span>}
                        <span className="col-span-2 text-gray-400">
                          Effective: {fmtDate(s.effective_from)} → {s.effective_to ? fmtDate(s.effective_to) : 'ongoing'} · Review: {REVIEW_LABELS[s.review_interval] ?? s.review_interval}
                        </span>
                        {s.change_reason && <span className="col-span-2 text-gray-400 italic">{s.change_reason}</span>}
                      </div>
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex gap-3 mt-2 pt-2 border-t border-gray-100">
                      {s.status === 'draft' && (
                        <>
                          <button onClick={() => openEdit(s)} className="text-xs text-blue-600 font-semibold">Edit</button>
                          <button onClick={() => handleSubmitForApproval(s.id)} className="text-xs text-orange-600 font-semibold">Submit for Approval</button>
                        </>
                      )}
                      {isSuperAdmin && s.status === 'pending_approval' && (
                        <button onClick={() => handleApprove(s.id)} className="text-xs text-green-700 font-bold">✓ Approve & Activate</button>
                      )}
                      {isSuperAdmin && s.status === 'approved' && (
                        <button onClick={() => handleArchive(s.id)} className="text-xs text-red-600 font-semibold">Archive</button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {filtered.length === 0 && !loading && (
                <div className="text-center py-6 text-gray-400 text-sm">No standards found</div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* ── Create / Edit Form Modal ─────────────────────────────────────────── */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end justify-center">
          <div className="bg-white w-full max-w-lg rounded-t-3xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-100 px-4 py-4 flex items-center justify-between">
              <h2 className="font-bold text-gray-800">{editId ? 'Edit Standard' : 'New Consumption Standard'}</h2>
              <button onClick={() => setShowForm(false)} className="text-gray-400 text-xl">×</button>
            </div>
            <div className="px-4 py-4 space-y-3">

              {/* Warning for edit */}
              {editId && (
                <div className="bg-orange-50 border border-orange-200 rounded-xl px-3 py-2 text-xs text-orange-800">
                  Editing an existing standard. To preserve history, consider creating a new version instead.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">Wire Size *</label>
                  <input value={form.wire_size} onChange={e => setForm(f=>({...f,wire_size:e.target.value}))}
                    placeholder="10, 12, 14, 16..."
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"/>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">Reference Output KG</label>
                  <input type="number" value={form.reference_output_kg}
                    onChange={e => setForm(f=>({...f,reference_output_kg:e.target.value}))}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"/>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">GI Wire Product (optional)</label>
                <select value={form.product_id} onChange={e => setForm(f=>({...f,product_id:e.target.value}))}
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500">
                  <option value="">— Any product of this size —</option>
                  {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>

              {/* Zinc — input in KG, stored as grams (×1000) */}
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 space-y-2">
                <p className="text-xs font-bold text-blue-700">জিংক মান (Zinc Standard)</p>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">
                    জিংক — <span className="text-blue-700 font-bold">KG</span> per {form.reference_output_kg || 50} KG উৎপাদন
                    <span className="text-gray-400 font-normal ml-1">(খালি রাখুন = নির্ধারিত নয়)</span>
                  </label>
                  <div className="relative">
                    <input type="number" step="0.001" value={form.zinc_kg}
                      onChange={e => setForm(f=>({...f,zinc_kg:e.target.value}))}
                      placeholder={`যেমন: Size 12 → 1 KG, Size 16 → 1.7 KG`}
                      className={`w-full border rounded-xl px-3 py-2 text-sm bg-white focus:outline-none ${
                        zincSanity === 'error' ? 'border-red-400 focus:border-red-500' :
                        zincSanity === 'warn'  ? 'border-yellow-400 focus:border-yellow-500' :
                        'border-gray-300 focus:border-blue-500'
                      }`}/>
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-blue-600">KG</span>
                  </div>
                  {/* Sanity warning */}
                  {zincSanity === 'error' && form.zinc_kg && (
                    <div className="mt-1 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">
                      {zincSanityMsg.error}
                    </div>
                  )}
                  {zincSanity === 'warn' && form.zinc_kg && (
                    <div className="mt-1 bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2 text-xs text-yellow-800">
                      {zincSanityMsg.warn}
                    </div>
                  )}
                  {/* Multi-level preview */}
                  {previewZinc && (
                    <div className="mt-2 bg-white rounded-lg px-3 py-2 space-y-1 text-xs">
                      <div className="flex justify-between text-gray-600">
                        <span>{form.reference_output_kg || 50} KG উৎপাদন</span>
                        <span className="font-semibold">{form.zinc_kg} KG জিংক</span>
                      </div>
                      <div className="flex justify-between text-gray-600">
                        <span>৫০০ KG উৎপাদন</span>
                        <span className="font-semibold">{(zinc_kg_num / ref_kg_num * 500).toFixed(2)} KG জিংক</span>
                      </div>
                      <div className="flex justify-between font-bold text-blue-700 border-t border-blue-100 pt-1">
                        <span>প্রতি টন (১০০০ KG)</span>
                        <span>{previewZinc} KG/টন</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Lead — input in KG, stored as grams (×1000) */}
              <div className="bg-orange-50 border border-orange-100 rounded-xl p-3 space-y-2">
                <p className="text-xs font-bold text-orange-700">সীসা মান (Lead Standard)</p>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">
                    সীসা — <span className="text-orange-700 font-bold">KG</span> per {form.reference_output_kg || 50} KG উৎপাদন
                    <span className="text-gray-400 font-normal ml-1">(খালি রাখুন = নির্ধারিত নয়)</span>
                  </label>
                  <div className="relative">
                    <input type="number" step="0.001" value={form.lead_kg}
                      onChange={e => setForm(f=>({...f,lead_kg:e.target.value}))}
                      placeholder="KG লিখুন (না থাকলে খালি)"
                      className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-orange-400"/>
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-orange-600">KG</span>
                  </div>
                  {form.lead_kg && (
                    <p className="text-xs text-orange-700 font-medium mt-1">
                      = {(parseFloat(form.lead_kg)/ref_kg_num*1000).toFixed(2)} KG/টন
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">Lead Accounting Mode</label>
                  <select value={form.lead_mode} onChange={e => setForm(f=>({...f,lead_mode:e.target.value}))}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none">
                    <option value="cost_only">Cost Only (deduct stock, no weight effect)</option>
                    <option value="weight_and_cost">Weight + Cost (deduct stock and reduce BW weight)</option>
                  </select>
                  <p className="text-xs text-gray-400 mt-1">
                    {form.lead_mode === 'cost_only'
                      ? 'Recommended default until factory confirms incorporation.'
                      : 'Use only when Lead physically becomes part of the wire weight.'}
                  </p>
                </div>
              </div>

              {/* Sala-Chot */}
              <div className="bg-green-50 border border-green-100 rounded-xl p-3 space-y-2">
                <p className="text-xs font-bold text-green-700">সালা-চট মান (Sala-Chot Standard)</p>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">
                    সালা — গজ (yards) per হন্টর
                    <span className="text-gray-400 font-normal ml-1">(খালি রাখুন = নির্ধারিত নয়)</span>
                  </label>
                  <div className="relative">
                    <input type="number" step="0.1" value={form.sala_yards_per_hontor}
                      onChange={e => setForm(f=>({...f,sala_yards_per_hontor:e.target.value}))}
                      placeholder="যেমন: 1 গজ per হন্টর"
                      className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-green-400"/>
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-green-600">গজ</span>
                  </div>
                  <p className="text-xs text-gray-400 mt-1">সব সাইজের জন্য মান প্রয়োগ করতে Wire Size = ALL লিখুন</p>
                </div>
              </div>

              {/* Scrap */}
              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">
                  Scrap Rate % — leave blank until factory data is available
                </label>
                <input type="number" step="0.01" value={form.scrap_rate_pct}
                  onChange={e => setForm(f=>({...f,scrap_rate_pct:e.target.value}))}
                  placeholder="e.g. 0.5 — do not guess"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:border-blue-500"/>
              </div>

              {/* Dates */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">Effective From *</label>
                  <input type="date" value={form.effective_from}
                    onChange={e => setForm(f=>({...f,effective_from:e.target.value}))}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none"/>
                </div>
                <div>
                  <label className="text-xs font-semibold text-gray-500 block mb-1">Effective To (blank = ongoing)</label>
                  <input type="date" value={form.effective_to}
                    onChange={e => setForm(f=>({...f,effective_to:e.target.value}))}
                    className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none"/>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">Review Interval</label>
                <select value={form.review_interval} onChange={e => setForm(f=>({...f,review_interval:e.target.value}))}
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none">
                  {Object.entries(REVIEW_LABELS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">Change Reason</label>
                <textarea rows={2} value={form.change_reason}
                  onChange={e => setForm(f=>({...f,change_reason:e.target.value}))}
                  placeholder="Why is this standard being created or changed?"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none resize-none"/>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">Supporting Evidence</label>
                <textarea rows={2} value={form.supporting_evidence}
                  onChange={e => setForm(f=>({...f,supporting_evidence:e.target.value}))}
                  placeholder="Measurement records, production data, etc."
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none resize-none"/>
              </div>

              <div className="bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2 text-xs text-yellow-800">
                Saved as <strong>Draft</strong>. Only Super Admin can approve and activate a standard.
                Historical production records are never changed when a new rate is approved.
              </div>

              {error && <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-red-700 text-sm">{error}</div>}

              <button onClick={handleSave} disabled={saving}
                className="w-full h-12 bg-blue-700 text-white font-bold rounded-xl flex items-center justify-center disabled:opacity-60">
                {saving ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"/> : 'Save Draft'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
