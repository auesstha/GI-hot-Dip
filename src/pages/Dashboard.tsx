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
  today_production_kg: number
  pending_rate_count: number
  kg_at_bhatti: number
  wire_stock_value: number
  raw_stock_value: number
}

export default function Dashboard() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [dashData, setDashData] = useState<DashboardData | null>(null)
  const [pendingRateCount, setPendingRateCount] = useState<number | null>(null)

  useEffect(() => {
    supabase
      .from('v_pending_rates')
      .select('id', { count: 'exact', head: true })
      .then(({ count }) => setPendingRateCount(count ?? 0))

    supabase
      .from('v_dashboard')
      .select('*')
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setDashData({
            cash_in_hand: Number(data.cash_in_hand ?? 0),
            bank_total: Number(data.bank_total ?? 0),
            today_date: data.today_date ?? '',
            today_sales: Number(data.today_sales ?? 0),
            today_production_kg: Number(data.today_production_kg ?? 0),
            pending_rate_count: Number(data.pending_rate_count ?? 0),
            kg_at_bhatti: Number(data.kg_at_bhatti ?? 0),
            wire_stock_value: Number(data.wire_stock_value ?? 0),
            raw_stock_value: Number(data.raw_stock_value ?? 0),
          })
        }
      })
  }, [])

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'

  return (
    <MobileLayout>
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold">AMA Metal</h1>
          <p className="text-xs text-blue-200">{profile?.full_name ?? profile?.email}</p>
        </div>
        <button
          onClick={handleSignOut}
          className="text-xs text-blue-200 border border-blue-500 px-3 py-1.5 rounded-lg active:bg-blue-700"
        >
          বের হন
        </button>
      </div>

      <div className="px-4 py-4 space-y-3">
        {/* Quick actions */}
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => navigate('/entry')}
            className="bg-green-600 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">+</p>
            <p className="text-sm font-bold">নতুন এন্ট্রি</p>
            <p className="text-xs opacity-80">ক্যাশবুক</p>
          </button>
          <button
            onClick={() => navigate('/entry/production')}
            className="bg-indigo-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">🏭</p>
            <p className="text-sm font-bold">উৎপাদন</p>
            <p className="text-xs opacity-80">প্রোডাকশন লগ</p>
          </button>
          <button
            onClick={() => navigate('/stock/products')}
            className="bg-teal-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">📦</p>
            <p className="text-sm font-bold">স্টক</p>
            <p className="text-xs opacity-80">পণ্য ও কাঁচামাল</p>
          </button>
          <button
            onClick={() => navigate('/ledger/cashbook')}
            className="bg-blue-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">📒</p>
            <p className="text-sm font-bold">ক্যাশবুক</p>
            <p className="text-xs opacity-80">সব এন্ট্রি দেখুন</p>
          </button>
          <button
            onClick={() => navigate('/ledger/suppliers')}
            className="bg-orange-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">🏪</p>
            <p className="text-sm font-bold">সরবরাহকারী</p>
            <p className="text-xs opacity-80">হিসাব ও ব্যালেন্স</p>
          </button>
          <button
            onClick={() => navigate('/ledger/customers')}
            className="bg-cyan-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">🛒</p>
            <p className="text-sm font-bold">ক্রেতা</p>
            <p className="text-xs opacity-80">হিসাব ও ব্যালেন্স</p>
          </button>
          <button
            onClick={() => navigate('/ledger/loans')}
            className="bg-rose-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">💰</p>
            <p className="text-sm font-bold">ঋণ</p>
            <p className="text-xs opacity-80">ঋণ ও বিনিয়োগ</p>
          </button>
          <button
            onClick={() => navigate('/reports/assets')}
            className="bg-slate-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">🏗️</p>
            <p className="text-sm font-bold">সম্পদ</p>
            <p className="text-xs opacity-80">সম্পদ রেজিস্টার</p>
          </button>
          <button
            onClick={() => navigate('/ledger/workers')}
            className="bg-purple-700 text-white rounded-2xl p-4 text-left active:opacity-80"
          >
            <p className="text-2xl mb-1">👷</p>
            <p className="text-sm font-bold">শ্রমিক</p>
            <p className="text-xs opacity-80">হাজিরা ও বেতন</p>
          </button>
        </div>

        {/* Stats grid from v_dashboard */}
        {dashData && (
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => navigate('/ledger/cashbook')}
              className="bg-green-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">হাতে নগদ</p>
              <p className="text-base font-bold">{formatBDT(dashData.cash_in_hand)}</p>
            </button>
            <button
              onClick={() => navigate('/ledger/cashbook')}
              className="bg-blue-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">ব্যাংক</p>
              <p className="text-base font-bold">{formatBDT(dashData.bank_total)}</p>
            </button>
            <button
              onClick={() => navigate('/ledger/cashbook')}
              className="bg-teal-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">আজকের বিক্রয়</p>
              <p className="text-base font-bold">{formatBDT(dashData.today_sales)}</p>
            </button>
            <button
              onClick={() => navigate('/stock/production')}
              className="bg-indigo-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">আজকের উৎপাদন</p>
              <p className="text-base font-bold">{dashData.today_production_kg.toLocaleString('en-IN', { maximumFractionDigits: 1 })} KG</p>
            </button>
            <button
              onClick={() => navigate('/stock/products')}
              className="bg-orange-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">তারের স্টক মূল্য</p>
              <p className="text-base font-bold">{formatBDT(dashData.wire_stock_value)}</p>
            </button>
            <button
              onClick={() => navigate('/stock/materials')}
              className="bg-yellow-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">কাঁচামাল স্টক</p>
              <p className="text-base font-bold">{formatBDT(dashData.raw_stock_value)}</p>
            </button>
            <button
              onClick={() => navigate('/stock/products')}
              className="bg-purple-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">ভাটিতে মাল</p>
              <p className="text-base font-bold">{dashData.kg_at_bhatti.toLocaleString('en-IN', { maximumFractionDigits: 1 })} KG</p>
            </button>
            <button
              onClick={() => navigate('/stock/pending-rates')}
              className="bg-red-600 text-white rounded-2xl p-3 text-left active:opacity-80"
            >
              <p className="text-xs opacity-80 mb-0.5">রেট বাকি</p>
              <p className="text-base font-bold">{dashData.pending_rate_count}টি</p>
            </button>
          </div>
        )}

        {/* Pending rates alert */}
        {pendingRateCount !== null && pendingRateCount > 0 && (
          <button
            onClick={() => navigate('/stock/pending-rates')}
            className="w-full bg-orange-50 border border-orange-200 rounded-2xl p-4 flex items-center gap-3 active:bg-orange-100 text-left"
          >
            <div className="w-10 h-10 bg-orange-100 rounded-xl flex items-center justify-center flex-shrink-0">
              <span className="text-lg">⏳</span>
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-orange-800">রেট বাকি</p>
              <p className="text-xs text-orange-600">{pendingRateCount}টি এন্ট্রির রেট নিশ্চিত করা হয়নি</p>
            </div>
            <span className="bg-orange-600 text-white text-xs font-bold px-2.5 py-1 rounded-full">
              {pendingRateCount}
            </span>
          </button>
        )}

        {/* Report quick-links */}
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100">
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">রিপোর্ট</p>
          </div>
          <div className="divide-y divide-gray-100">
            <button
              onClick={() => navigate('/reports/pl')}
              className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <span className="text-lg">📊</span>
                <span className="text-sm font-semibold text-gray-800">P&L রিপোর্ট</span>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <button
              onClick={() => navigate('/reports/production')}
              className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <span className="text-lg">🏭</span>
                <span className="text-sm font-semibold text-gray-800">উৎপাদন রিপোর্ট</span>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <button
              onClick={() => navigate('/reports/payroll')}
              className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <span className="text-lg">👷</span>
                <span className="text-sm font-semibold text-gray-800">পেরোল রিপোর্ট</span>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>

        {/* Role */}
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <p className="text-xs text-gray-400 mb-1">ভূমিকা</p>
          <p className="text-sm font-semibold text-gray-700">
            {profile?.role === 'super_admin' ? 'সুপার অ্যাডমিন'
              : profile?.role === 'admin' ? 'অ্যাডমিন'
              : 'স্টাফ'}
          </p>
        </div>

        {/* Admin links */}
        {isAdmin && (
          <div className="space-y-2">
            <button
              onClick={() => navigate('/admin/master')}
              className="w-full bg-white rounded-2xl shadow-sm p-4 flex items-center gap-3 active:bg-gray-50 text-left"
            >
              <div className="w-10 h-10 bg-purple-100 rounded-xl flex items-center justify-center flex-shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-purple-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                </svg>
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-gray-800">মাস্টার ডেটা</p>
                <p className="text-xs text-gray-400">পণ্য, পার্টি, অ্যাকাউন্ট ইত্যাদি</p>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <button
              onClick={() => navigate('/admin/users')}
              className="w-full bg-white rounded-2xl shadow-sm p-4 flex items-center gap-3 active:bg-gray-50 text-left"
            >
              <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center flex-shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-blue-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-gray-800">ব্যবহারকারী ব্যবস্থাপনা</p>
                <p className="text-xs text-gray-400">অনুমোদন, ভূমিকা ও অনুমতি</p>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => navigate('/admin/backup')}
                className="bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
              >
                <p className="text-xl mb-1">📥</p>
                <p className="text-sm font-semibold text-gray-800">ব্যাকআপ</p>
                <p className="text-xs text-gray-400">ডেটা এক্সপোর্ট</p>
              </button>
              <button
                onClick={() => navigate('/admin/import')}
                className="bg-white rounded-2xl shadow-sm p-4 text-left active:bg-gray-50"
              >
                <p className="text-xl mb-1">📤</p>
                <p className="text-sm font-semibold text-gray-800">আমদানি</p>
                <p className="text-xs text-gray-400">CSV ইম্পোর্ট</p>
              </button>
            </div>
          </div>
        )}
      </div>
    </MobileLayout>
  )
}
