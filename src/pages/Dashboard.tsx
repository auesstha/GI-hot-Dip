import { useAuth } from '../contexts/AuthContext'
import { useNavigate } from 'react-router'

export default function Dashboard() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-gray-50">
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

      <div className="px-4 py-6 space-y-4">
        <div className="bg-white rounded-2xl shadow-sm p-6 text-center">
          <p className="text-2xl font-bold text-blue-800 mb-1">ড্যাশবোর্ড</p>
          <p className="text-sm text-gray-400">Phase ৭-এ পূর্ণ ড্যাশবোর্ড আসবে</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-4">
          <p className="text-xs text-gray-400 mb-1">ভূমিকা</p>
          <p className="text-sm font-semibold text-gray-700">
            {profile?.role === 'super_admin' ? 'সুপার অ্যাডমিন'
              : profile?.role === 'admin' ? 'অ্যাডমিন'
              : 'স্টাফ'}
          </p>
        </div>
      </div>
    </div>
  )
}
