import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

export default function Pending() {
  const { user, profile, signOut } = useAuth()
  const navigate = useNavigate()

  // If already active, go to dashboard immediately
  useEffect(() => {
    if (profile?.status === 'active') {
      navigate('/dashboard', { replace: true })
      return
    }

    // Poll every 3 seconds in case admin approves while on this screen
    const interval = setInterval(async () => {
      if (!user) return
      const { data } = await supabase
        .from('profiles')
        .select('status')
        .eq('id', user.id)
        .single()
      if (data?.status === 'active') {
        clearInterval(interval)
        navigate('/dashboard', { replace: true })
      }
    }, 3000)

    return () => clearInterval(interval)
  }, [profile, user, navigate])

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-blue-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-md px-6 py-10 text-center">
        <div className="w-16 h-16 bg-yellow-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-8 h-8 text-yellow-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z"
            />
          </svg>
        </div>

        <h1 className="text-lg font-bold text-gray-800 mb-2">
          অ্যাডমিনের অনুমোদনের অপেক্ষায়
        </h1>
        <p className="text-sm text-gray-500 mb-2">
          আপনার অ্যাকাউন্ট নিবন্ধন সম্পন্ন হয়েছে।
        </p>
        <p className="text-sm text-gray-500 mb-6">
          অ্যাডমিন অনুমোদন করলে আপনি স্বয়ংক্রিয়ভাবে লগইন হবেন।
        </p>

        {profile?.email && (
          <p className="text-xs text-gray-400 mb-6 break-all">{profile.email}</p>
        )}

        <button
          onClick={handleSignOut}
          className="w-full h-12 border border-gray-300 text-gray-700 text-base font-medium rounded-lg active:bg-gray-50"
        >
          সাইন আউট
        </button>
      </div>
    </div>
  )
}
