import { useState, FormEvent } from 'react'
import { useNavigate, Link } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

const inputCls = 'w-full h-12 px-4 text-base bg-gray-50 border border-gray-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent focus:bg-white transition-colors'

export default function Login() {
  const { user, profile, loading } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (!loading && user && profile) {
    if (profile.status === 'active') navigate('/dashboard', { replace: true })
    else navigate('/pending', { replace: true })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSubmitting(true)

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(), password,
    })

    if (authError || !data.user) {
      setError(authError?.message.toLowerCase().includes('invalid') || authError?.message.toLowerCase().includes('credentials')
        ? 'ইমেইল বা পাসওয়ার্ড ভুল হয়েছে।'
        : (authError?.message ?? 'লগইন ব্যর্থ। আবার চেষ্টা করুন।'))
      setSubmitting(false)
      return
    }

    const { data: profRows } = await supabase.rpc('get_my_profile')
    const prof = profRows?.[0]

    if (prof?.status === 'active') {
      navigate('/dashboard', { replace: true })
    } else if (prof?.status === 'inactive' || prof?.status === 'deleted') {
      await supabase.auth.signOut()
      setError('আপনার অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।')
    } else {
      navigate('/pending', { replace: true })
    }
    setSubmitting(false)
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-700 to-blue-900 overflow-y-auto">
      {/* Logo area — compact, not flex-1 */}
      <div className="flex flex-col items-center pt-14 pb-6 px-6">
        <div className="w-16 h-16 bg-white/20 rounded-3xl flex items-center justify-center mb-4 shadow-lg">
          <span className="text-3xl">🏭</span>
        </div>
        <h1 className="text-2xl font-bold text-white mb-0.5">AMA Metal</h1>
        <p className="text-sm text-blue-200">হিসাব ও উৎপাদন সিস্টেম</p>
      </div>

      {/* Form card */}
      <div className="bg-white rounded-t-3xl px-6 pt-8 pb-12 shadow-2xl min-h-[55vh]">
        <h2 className="text-xl font-bold text-gray-800 mb-6">লগইন করুন</h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-gray-600 mb-1.5">ইমেইল</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoComplete="email"
              inputMode="email"
              className={inputCls}
              placeholder="example@email.com"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-gray-600 mb-1.5">পাসওয়ার্ড</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className={inputCls + ' pr-12'}
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPass(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 active:text-gray-600 p-1"
              >
                {showPass
                  ? <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" /></svg>
                  : <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>}
              </button>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
              <p className="text-sm text-red-700 text-center">{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 bg-blue-700 text-white text-base font-bold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-60 press mt-2"
          >
            {submitting
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'লগইন করুন'}
          </button>
        </form>

        <p className="text-sm text-gray-500 text-center mt-6">
          অ্যাকাউন্ট নেই?{' '}
          <Link to="/register" className="text-blue-700 font-bold">নিবন্ধন করুন</Link>
        </p>
      </div>
    </div>
  )
}
