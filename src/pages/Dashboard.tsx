import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router'
import MobileLayout from '../components/layout/MobileLayout'

export default function Dashboard() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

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
        </div>

        {/* Phase placeholder */}
        <div className="bg-white rounded-2xl shadow-sm p-5 text-center">
          <p className="text-sm text-gray-400">Phase ৭-এ পূর্ণ ড্যাশবোর্ড আসবে</p>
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

        {/* Admin link */}
        {isAdmin && (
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
        )}
      </div>
    </MobileLayout>
  )
}
