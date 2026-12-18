import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

export default function Pending() {
  const { user, profile, signOut } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (profile?.status === 'active') {
      navigate('/dashboard', { replace: true })
      return
    }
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
    <div className="min-h-screen bg-gradient-to-b from-amber-500 to-amber-700 overflow-y-auto">
      <div className="flex flex-col items-center pt-16 pb-8 px-6">
        <div className="relative">
          <div className="w-24 h-24 bg-white/20 rounded-full flex items-center justify-center mb-5 shadow-lg">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-12 h-12 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z" />
            </svg>
          </div>
          {/* Pulsing ring */}
          <div className="absolute inset-0 rounded-full border-2 border-white/40 animate-ping" />
        </div>
        <h1 className="text-2xl font-bold text-white mb-2 text-center">অনুমোদনের অপেক্ষায়</h1>
        <p className="text-sm text-amber-100 text-center max-w-xs leading-relaxed">
          আপনার নিবন্ধন সম্পন্ন হয়েছে। অ্যাডমিন অনুমোদন করলে আপনি স্বয়ংক্রিয়ভাবে লগইন হবেন।
        </p>
        {profile?.email && (
          <p className="text-xs text-amber-200 mt-3 break-all">{profile.email}</p>
        )}
      </div>

      <div className="bg-white rounded-t-3xl px-6 pt-6 pb-10 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
          <p className="text-sm text-gray-500">অ্যাডমিনের অনুমোদনের জন্য চেক করা হচ্ছে…</p>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-6">
          <p className="text-sm text-amber-800 font-semibold mb-1">পরবর্তী পদক্ষেপ</p>
          <p className="text-xs text-amber-700 leading-relaxed">
            অ্যাডমিন আপনার অ্যাকাউন্ট অনুমোদন করলে এই পেজ থেকে স্বয়ংক্রিয়ভাবে ড্যাশবোর্ডে চলে যাবেন। পেজ খোলা রাখুন।
          </p>
        </div>

        <button
          onClick={handleSignOut}
          className="w-full h-12 border-2 border-gray-200 text-gray-700 text-base font-semibold rounded-2xl press"
        >
          সাইন আউট
        </button>
      </div>
    </div>
  )
}
