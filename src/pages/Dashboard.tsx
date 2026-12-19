import { useState, useEffect } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router'
import MobileLayout from '../components/layout/MobileLayout'
import { supabase } from '../supabase'
import { formatBDT } from '../utils/formatBDT'

interface DashboardData {
  cash_in_hand: number
  bank_total: number
  today_date: string
  today_sales: number
  today_collections: number
  today_expenses: number
  today_production_kg: number
  pending_rate_count: number
  pending_approval_count: number
  kg_at_bhatti: number
  wire_stock_value: number
  raw_stock_value: number
  zinc_stock_value: number
  receivables_total: number
  payables_total: number
  net_position: number
  pl_net_profit_mtd: number
  integrity_issue_count: number
  total_wire_kg: number
}

// ── Chevron icon ─────────────────────────────────────────────
function ChevronRight() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}

// ── Quick action card ─────────────────────────────────────────
interface ActionProps {
  emoji: string; label: string; sub: string
  color: string; onClick: () => void
}
function ActionCard({ emoji, label, sub, color, onClick }: ActionProps) {
  return (
    <button
      onClick={onClick}
      className={`${color} rounded-2xl p-3.5 text-left press flex flex-col gap-1`}
    >
      <span className="text-2xl leading-none">{emoji}</span>
      <p className="text-sm font-bold text-white leading-tight">{label}</p>
      <p className="text-[11px] text-white/70 leading-tight">{sub}</p>
    </button>
  )
}

export default function Dashboard() {
  const { profile, signOut, hasAnyPermission } = useAuth()
  const navigate = useNavigate()
  const [dashData, setDashData] = useState<DashboardData | null>(null)
  const [pendingRateCount, setPendingRateCount] = useState<number | null>(null)
  const [pendingOrders] = useState<{ count: number; remaining_kg: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null)

  async function loadDashboard() {
    setLoading(true)
    setLoadError(null)
    try {
      const [
        pendingRatesResult,
        dashResult,
        suppResult,
        custResult,
        stockResult,
      ] = await Promise.all([
        supabase.from('v_pending_rates').select('id', { count: 'exact', head: true }),
        supabase.from('v_dashboard').select('*').maybeSingle(),
        supabase.from('v_supplier_summary').select('balance').gt('balance', 0),
        supabase.from('v_customer_summary').select('balance').gt('balance', 0),
        supabase.from('v_product_stock').select('factory_stock,at_bhatti,type').eq('status', 'active'),
      ])

      // Log any individual query errors for debugging
      if (pendingRatesResult.error) console.error('[Dashboard] v_pending_rates:', pendingRatesResult.error)
      if (dashResult.error)         console.error('[Dashboard] v_dashboard:', dashResult.error)
      if (suppResult.error)         console.error('[Dashboard] v_supplier_summary:', suppResult.error)
      if (custResult.error)         console.error('[Dashboard] v_customer_summary:', custResult.error)
      if (stockResult.error)        console.error('[Dashboard] v_product_stock:', stockResult.error)

      // If the main dashboard view failed, surface the error
      if (dashResult.error) {
        const msg = dashResult.error.message ?? dashResult.error.code ?? 'অজানা ত্রুটি'
        setLoadError(msg)
        setLoading(false)
        return
      }

      setPendingRateCount(pendingRatesResult.count ?? 0)

      const suppData  = suppResult.data  ?? []
      const custData  = custResult.data  ?? []
      const stockRows = stockResult.data ?? []

      const payables    = suppData.reduce((s: number, r: { balance: number }) => s + Number(r.balance ?? 0), 0)
      const receivables = custData.reduce((s: number, r: { balance: number }) => s + Number(r.balance ?? 0), 0)

      const totalWireKg = stockRows.reduce(
        (s: number, r: { factory_stock: number; at_bhatti: number }) =>
          s + Number(r.factory_stock ?? 0) + Number(r.at_bhatti ?? 0),
        0
      )

      const kgAtBhatti = stockRows.reduce(
        (s: number, r: { at_bhatti: number }) => s + Number(r.at_bhatti ?? 0), 0
      )

      const data = dashResult.data
      if (data) {
        const d = data as Record<string, unknown>
        setDashData({
          cash_in_hand:            Number(d.cash_in_hand            ?? 0),
          bank_total:              Number(d.bank_balance            ?? d.bank_total              ?? 0),
          today_date:              String(d.today_date              ?? ''),
          today_sales:             Number(d.today_sales_amount      ?? d.today_sales             ?? 0),
          today_collections:       Number(d.today_collections       ?? 0),
          today_expenses:          Number(d.today_expenses          ?? 0),
          today_production_kg:     Number(d.today_production_kg     ?? 0),
          pending_rate_count:      Number(d.pending_rate_count      ?? 0),
          pending_approval_count:  Number(d.pending_approval_count  ?? 0),
          kg_at_bhatti:            kgAtBhatti,
          wire_stock_value:        Number(d.wire_stock_value        ?? 0),
          raw_stock_value:         Number(d.raw_stock_value         ?? 0),
          zinc_stock_value:        Number(d.zinc_stock_value        ?? 0),
          receivables_total:       receivables,
          payables_total:          payables,
          net_position:            Number(d.net_position            ?? 0),
          pl_net_profit_mtd:       Number(d.monthly_profit          ?? d.pl_net_profit_mtd       ?? 0),
          integrity_issue_count:   Number(d.integrity_issue_count   ?? 0),
          total_wire_kg:           totalWireKg,
        })
      } else {
        // v_dashboard returned no rows — show zeros rather than stale data
        setDashData(null)
      }

      setLastRefreshed(new Date())
    } catch (err) {
      console.error('[Dashboard] unexpected error:', err)
      setLoadError('সংযোগ ব্যর্থ হয়েছে। পুনরায় চেষ্টা করুন।')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadDashboard() }, [])

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'
  const firstName = (profile?.full_name ?? profile?.email ?? '').split(' ')[0]

  const todayBn = new Date().toLocaleDateString('bn-BD', {
    weekday: 'long', day: 'numeric', month: 'long',
    timeZone: 'Asia/Dhaka',
  })

  return (
    <MobileLayout>
      {/* ── Header ───────────────────────────────────────────── */}
      <div className="bg-gradient-to-br from-green-800 to-green-600 text-white px-4 pt-5 pb-6">
        <div className="flex items-start justify-between mb-5">
          <div>
            <p className="text-xs text-green-200 mb-0.5">{todayBn}</p>
            <h1 className="text-xl font-bold">আস্সালামু আলাইকুম, {firstName}</h1>
          </div>
          <button
            onClick={handleSignOut}
            className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </button>
        </div>

        {/* Cash + Bank cards — cashbook permission only */}
        {hasAnyPermission('cashbook') && (
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => navigate('/ledger/cashbook')}
              className="bg-white/15 backdrop-blur rounded-2xl p-3.5 text-left press"
            >
              <p className="text-xs text-green-200 mb-1">হাতে নগদ</p>
              {loading
                ? <div className="h-5 w-24 bg-white/20 rounded animate-pulse" />
                : <>
                    <p className={`text-lg font-bold ${(dashData?.cash_in_hand ?? 0) < 0 ? 'text-red-300' : ''}`}>
                      {formatBDT(dashData?.cash_in_hand ?? 0)}
                    </p>
                    {(dashData?.cash_in_hand ?? 0) < 0 && (
                      <p className="text-[10px] text-red-300 mt-0.5">নগদ ঘাটতি</p>
                    )}
                  </>
              }
            </button>
            <button
              onClick={() => navigate('/ledger/cashbook')}
              className="bg-white/15 backdrop-blur rounded-2xl p-3.5 text-left press"
            >
              <p className="text-xs text-green-200 mb-1">ব্যাংক</p>
              {loading
                ? <div className="h-5 w-24 bg-white/20 rounded animate-pulse" />
                : <p className="text-lg font-bold">{formatBDT(dashData?.bank_total ?? 0)}</p>}
            </button>
          </div>
        )}
      </div>

      {/* ── Pending rates alert (cashbook only) ──────────────── */}
      {hasAnyPermission('cashbook') && pendingRateCount !== null && pendingRateCount > 0 && (
        <div className="px-4 -mt-3 mb-1 z-10 relative">
          <button
            onClick={() => navigate('/stock/pending-rates')}
            className="w-full bg-orange-50 border border-orange-200 rounded-2xl px-4 py-3 flex items-center gap-3 press shadow-sm"
          >
            <div className="w-8 h-8 bg-orange-100 rounded-xl flex items-center justify-center flex-shrink-0">
              <span className="text-base">⏳</span>
            </div>
            <div className="flex-1 text-left">
              <p className="text-xs font-bold text-orange-800">{pendingRateCount}টি এন্ট্রির রেট বাকি</p>
              <p className="text-[11px] text-orange-500">এখনই নিশ্চিত করুন</p>
            </div>
            <span className="bg-orange-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">!</span>
          </button>
        </div>
      )}

      {/* ── Pending approvals alert (super_admin only) ──────── */}
      {profile?.role === 'super_admin' && dashData && dashData.pending_approval_count > 0 && (
        <div className="px-4 mt-1 z-10 relative">
          <button
            onClick={() => navigate('/admin/approvals')}
            className="w-full bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex items-center gap-3 press shadow-sm"
          >
            <div className="w-8 h-8 bg-amber-100 rounded-xl flex items-center justify-center flex-shrink-0">
              <span className="text-base">🔔</span>
            </div>
            <div className="flex-1 text-left">
              <p className="text-xs font-bold text-amber-800">{dashData.pending_approval_count}টি এন্ট্রি অনুমোদনের অপেক্ষায়</p>
              <p className="text-[11px] text-amber-600">অনুমোদন কেন্দ্রে যান</p>
            </div>
            <span className="bg-amber-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">{dashData.pending_approval_count}</span>
          </button>
        </div>
      )}

      {/* ── Pending orders widget ────────────────────────────── */}
      {pendingOrders !== null && pendingOrders.count > 0 && (
        <div className={`px-4 mb-1 z-10 relative ${!(pendingRateCount && pendingRateCount > 0) ? '-mt-3' : 'mt-1'}`}>
          <button
            onClick={() => navigate('/orders')}
            className="w-full bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-3 flex items-center gap-3 press shadow-sm"
          >
            <div className="w-8 h-8 bg-indigo-100 rounded-xl flex items-center justify-center flex-shrink-0">
              <span className="text-base">📋</span>
            </div>
            <div className="flex-1 text-left">
              <p className="text-xs font-bold text-indigo-800">
                আজকের {pendingOrders.count}টি অর্ডার বাকি
              </p>
              <p className="text-[11px] text-indigo-500">
                {pendingOrders.remaining_kg.toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG ডেলিভারি বাকি
              </p>
            </div>
            <span className="bg-indigo-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">
              {pendingOrders.count}
            </span>
          </button>
        </div>
      )}

      <div className="px-4 py-4 space-y-5">

        {/* ── Load error banner ────────────────────────────── */}
        {loadError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-start gap-3">
            <span className="text-lg flex-shrink-0">⚠️</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-red-800">ডেটা লোড ব্যর্থ হয়েছে</p>
              <p className="text-[11px] text-red-600 break-words mt-0.5">{loadError}</p>
            </div>
            <button
              onClick={loadDashboard}
              className="flex-shrink-0 bg-red-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl active:bg-red-700"
            >
              আবার চেষ্টা
            </button>
          </div>
        )}

        {/* ── Last refreshed + manual refresh ─────────────── */}
        {!loadError && lastRefreshed && (
          <div className="flex items-center justify-between">
            <p className="text-[10px] text-gray-300">
              আপডেট: {lastRefreshed.toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' })}
            </p>
            <button
              onClick={loadDashboard}
              disabled={loading}
              className="text-[11px] text-green-700 font-semibold active:text-green-900 disabled:opacity-40"
            >
              {loading ? 'লোড হচ্ছে…' : '↻ রিফ্রেশ'}
            </button>
          </div>
        )}

        {/* ── Integrity alert (admin only) ──────────────────── */}
        {isAdmin && dashData && dashData.integrity_issue_count > 0 && (
          <button
            onClick={() => navigate('/admin/integrity')}
            className="w-full bg-red-50 border border-red-200 rounded-2xl px-4 py-3 flex items-center gap-3 press shadow-sm"
          >
            <div className="w-8 h-8 bg-red-100 rounded-xl flex items-center justify-center flex-shrink-0">
              <span className="text-base">⚠️</span>
            </div>
            <div className="flex-1 text-left">
              <p className="text-xs font-bold text-red-800">{dashData.integrity_issue_count}টি ডেটা সমস্যা পাওয়া গেছে</p>
              <p className="text-[11px] text-red-500">ইন্টিগ্রিটি চেক দেখুন</p>
            </div>
            <span className="bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">!</span>
          </button>
        )}

        {/* ── Receivables / Payables / Net Position (admin) ─── */}
        {isAdmin && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-4 pt-3 pb-1">
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">আর্থিক অবস্থান</p>
            </div>
            <div className="grid grid-cols-3 divide-x divide-gray-100">
              {[
                { label: 'পাওনা (ক্রেতা)', value: dashData?.receivables_total ?? 0, color: 'text-teal-700', path: '/ledger/customers' },
                { label: 'দেনা (সরবরাহ)', value: dashData?.payables_total ?? 0,    color: 'text-rose-700', path: '/ledger/suppliers' },
                { label: 'নেট',           value: dashData?.net_position ?? 0,      color: 'text-indigo-700', path: '' },
              ].map(item => (
                <button key={item.label}
                  onClick={() => item.path && navigate(item.path)}
                  className={`px-3 py-3 text-center ${item.path ? 'active:bg-gray-50' : ''}`}>
                  <p className="text-[10px] text-gray-400 mb-0.5 leading-tight">{item.label}</p>
                  {loading
                    ? <div className="h-4 bg-gray-100 rounded animate-pulse mx-auto w-16" />
                    : <p className={`text-sm font-bold ${item.color}`}>{formatBDT(item.value)}</p>}
                </button>
              ))}
            </div>
            <div className="border-t border-gray-100 px-4 py-2.5 flex items-center justify-between">
              <p className="text-xs text-gray-400">এই মাসের মুনাফা</p>
              {loading
                ? <div className="h-4 bg-gray-100 rounded animate-pulse w-20" />
                : <p className={`text-sm font-bold ${(dashData?.pl_net_profit_mtd ?? 0) >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                    {formatBDT(dashData?.pl_net_profit_mtd ?? 0)}
                  </p>}
            </div>
          </div>
        )}

        {/* ── Today stats row ───────────────────────────────── */}
        {(() => {
          const statCards = [
            hasAnyPermission('cashbook') && (
              <button key="sales" onClick={() => navigate('/ledger/cashbook')}
                className="bg-white rounded-2xl p-3.5 shadow-sm press border border-gray-100">
                <p className="text-[11px] text-gray-400 mb-1">আজকের বিক্রয়</p>
                {loading ? <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-base font-bold text-teal-700">{formatBDT(dashData?.today_sales ?? 0)}</p>}
              </button>
            ),
            hasAnyPermission('production') && (
              <button key="prod" onClick={() => navigate('/stock/production')}
                className="bg-white rounded-2xl p-3.5 shadow-sm press border border-gray-100">
                <p className="text-[11px] text-gray-400 mb-1">আজকের উৎপাদন</p>
                {loading ? <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-base font-bold text-indigo-700">
                      {(dashData?.today_production_kg ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG
                    </p>}
              </button>
            ),
            hasAnyPermission('stock') && (
              <button key="stock" onClick={() => navigate('/stock/products')}
                className="bg-white rounded-2xl p-3.5 shadow-sm press border border-gray-100">
                <p className="text-[11px] text-gray-400 mb-1">তারের স্টক</p>
                {loading ? <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" /> : (
                  <div>
                    <p className="text-base font-bold text-orange-700">
                      {(dashData?.total_wire_kg ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG
                    </p>
                    <p className="text-[10px] text-gray-400">{formatBDT(dashData?.wire_stock_value ?? 0)}</p>
                  </div>
                )}
              </button>
            ),
            hasAnyPermission('bhatti') && (
              <button key="bhatti" onClick={() => navigate('/stock/products')}
                className="bg-white rounded-2xl p-3.5 shadow-sm press border border-gray-100">
                <p className="text-[11px] text-gray-400 mb-1">ভাটিতে মাল</p>
                {loading ? <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-base font-bold text-purple-700">
                      {(dashData?.kg_at_bhatti ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} KG
                    </p>}
              </button>
            ),
            isAdmin && hasAnyPermission('cashbook') && (
              <button key="collections" onClick={() => navigate('/ledger/cashbook')}
                className="bg-white rounded-2xl p-3.5 shadow-sm press border border-gray-100">
                <p className="text-[11px] text-gray-400 mb-1">আজকের আদায়</p>
                {loading ? <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-base font-bold text-green-700">{formatBDT(dashData?.today_collections ?? 0)}</p>}
              </button>
            ),
            isAdmin && hasAnyPermission('cashbook') && (
              <button key="expenses" onClick={() => navigate('/ledger/cashbook')}
                className="bg-white rounded-2xl p-3.5 shadow-sm press border border-gray-100">
                <p className="text-[11px] text-gray-400 mb-1">আজকের খরচ</p>
                {loading ? <div className="h-5 w-20 bg-gray-100 rounded animate-pulse" />
                  : <p className="text-base font-bold text-red-700">{formatBDT(dashData?.today_expenses ?? 0)}</p>}
              </button>
            ),
          ].filter(Boolean)
          if (statCards.length === 0) return null
          return <div className="grid grid-cols-2 gap-2.5">{statCards}</div>
        })()}

        {/* ── Quick Actions ─────────────────────────────────── */}
        {(() => {
          const allCards = [
            { module: 'cashbook',        emoji: '➕', label: 'নতুন এন্ট্রি',   sub: 'ক্যাশবুক',       color: 'bg-green-600',  path: '/entry' },
            { module: 'production',      emoji: '🏭', label: 'উৎপাদন',        sub: 'প্রোডাকশন লগ',  color: 'bg-indigo-700', path: '/entry/production' },
            { module: 'workers_payroll', emoji: '👷', label: 'হাজিরা',         sub: 'দৈনিক ও বেতন',  color: 'bg-purple-700', path: '/entry/daily-attendance' },
            { module: 'suppliers',       emoji: '🏪', label: 'সরবরাহকারী',    sub: 'হিসাব',          color: 'bg-orange-600', path: '/ledger/suppliers' },
            { module: 'customers',       emoji: '🛒', label: 'ক্রেতা',         sub: 'হিসাব',          color: 'bg-cyan-700',   path: '/ledger/customers' },
            { module: 'stock',           emoji: '📦', label: 'কাঁচামাল',      sub: 'স্টক',           color: 'bg-teal-700',   path: '/stock/materials' },
            { module: 'loans',           emoji: '💰', label: 'ঋণ',            sub: 'ঋণ ও বিনিয়োগ', color: 'bg-rose-700',   path: '/ledger/loans' },
            { module: 'assets',          emoji: '🏗️', label: 'সম্পদ',          sub: 'রেজিস্টার',      color: 'bg-slate-600',  path: '/reports/assets' },
            { module: 'trips',           emoji: '🚚', label: 'ট্রিপ',          sub: 'গাড়ি লগ',       color: 'bg-amber-600',  path: '/entry/trip' },
            { module: '*',               emoji: '✅', label: 'কাজের তালিকা',  sub: 'টাস্ক',          color: 'bg-sky-700',    path: '/tasks' },
          ]
          const visibleCards = allCards.filter(c => c.module === '*' || hasAnyPermission(c.module))
          if (visibleCards.length === 0) return null
          return (
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2.5 px-0.5">দ্রুত এক্সেস</p>
              <div className="grid grid-cols-3 gap-2.5">
                {visibleCards.map(c => (
                  <ActionCard key={c.module} emoji={c.emoji} label={c.label} sub={c.sub} color={c.color} onClick={() => navigate(c.path)} />
                ))}
              </div>
            </div>
          )
        })()}

        {/* ── Help section (super_admin only) ──────────────── */}
        {profile?.role === 'super_admin' && (
          <button
            onClick={() => navigate('/help')}
            className="w-full bg-indigo-50 rounded-2xl px-4 py-3.5 flex items-center gap-3 press border border-indigo-100"
          >
            <span className="text-2xl">📖</span>
            <div className="flex-1 text-left">
              <div className="text-sm font-semibold text-indigo-800">ব্যবহার নির্দেশিকা</div>
              <div className="text-xs text-indigo-500">সব ফিচারের ধাপে ধাপে গাইড</div>
            </div>
            <ChevronRight />
          </button>
        )}

        {/* ── Reports list ─────────────────────────────────── */}
        {hasAnyPermission('reports') && <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2.5 px-0.5">রিপোর্ট</p>
          <div className="bg-white rounded-2xl shadow-sm overflow-hidden border border-gray-100">
            {[
              { emoji: '📊', label: 'P&L রিপোর্ট',     path: '/reports/pl' },
              { emoji: '🏭', label: 'উৎপাদন রিপোর্ট',  path: '/reports/production' },
              { emoji: '👷', label: 'পেরোল রিপোর্ট',   path: '/reports/payroll' },
            ].map((item, i, arr) => (
              <button
                key={item.path}
                onClick={() => navigate(item.path)}
                className={`w-full px-4 py-3.5 flex items-center gap-3 press ${i < arr.length - 1 ? 'border-b border-gray-100' : ''}`}
              >
                <span className="text-lg w-7 text-center">{item.emoji}</span>
                <span className="text-sm font-semibold text-gray-800 flex-1 text-left">{item.label}</span>
                <ChevronRight />
              </button>
            ))}
          </div>
        </div>}

        {/* ── Admin shortcuts ───────────────────────────────── */}
        {isAdmin && (
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2.5 px-0.5">অ্যাডমিন</p>
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden border border-gray-100">
              {[
                { emoji: '🗂', label: 'মাস্টার ডেটা',          sub: 'পণ্য, পার্টি, অ্যাকাউন্ট',  path: '/admin/master' },
                { emoji: '📋', label: 'এন্ট্রি ব্যবস্থাপনা',  sub: 'সম্পাদনা, মুছুন, রেট নিশ্চিত', path: '/admin/transactions' },
                { emoji: '👥', label: 'ব্যবহারকারী',           sub: 'অনুমোদন ও অনুমতি',         path: '/admin/users' },
                { emoji: '💳', label: 'ঋণ ব্যবস্থাপনা',       sub: 'ঋণ তৈরি ও সম্পাদনা',        path: '/admin/loans' },
                { emoji: '🏭', label: 'সম্পদ ব্যবস্থাপনা',    sub: 'সম্পদ তৈরি ও সম্পাদনা',     path: '/admin/assets' },
                { emoji: '🔍', label: 'ইন্টিগ্রিটি চেক',        sub: 'ডেটা সমস্যা যাচাই',         path: '/admin/integrity' },
                { emoji: '📜', label: 'অডিট লগ',               sub: 'সকল অ্যাডমিন কার্যকলাপ',   path: '/admin/audit-log' },
                { emoji: '📥', label: 'ব্যাকআপ ও এক্সপোর্ট',  sub: 'ডেটা ডাউনলোড',              path: '/admin/backup' },
              ].map((item, i, arr) => (
                <button
                  key={item.path}
                  onClick={() => navigate(item.path)}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 press ${i < arr.length - 1 ? 'border-b border-gray-100' : ''}`}
                >
                  <div className="w-9 h-9 bg-purple-50 rounded-xl flex items-center justify-center flex-shrink-0 text-lg">
                    {item.emoji}
                  </div>
                  <div className="flex-1 text-left min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{item.label}</p>
                    <p className="text-xs text-gray-400">{item.sub}</p>
                  </div>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── Role badge ───────────────────────────────────── */}
        <div className="flex items-center justify-center py-2">
          <span className="text-[11px] text-gray-300 font-medium">
            {profile?.role === 'super_admin' ? 'সুপার অ্যাডমিন'
              : profile?.role === 'admin' ? 'অ্যাডমিন'
              : 'স্টাফ'} · AMA Metal
          </span>
        </div>
      </div>
    </MobileLayout>
  )
}
