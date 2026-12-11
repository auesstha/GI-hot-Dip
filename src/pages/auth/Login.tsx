import { useState, FormEvent } from 'react'
import { useNavigate, Link } from 'react-router'
import { supabase } from '../../supabase'
import { useAuth } from '../../contexts/AuthContext'

export default function Login() {
  const { user, profile, loading } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Redirect if already logged in
  if (!loading && user && profile) {
    if (profile.status === 'active') {
      navigate('/dashboard', { replace: true })
    } else {
      navigate('/pending', { replace: true })
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSubmitting(true)

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })

    if (authError || !data.user) {
      setError('ইমেইল বা পাসওয়ার্ড ভুল হয়েছে।')
      setSubmitting(false)
      return
    }

    const { data: prof } = await supabase
      .from('profiles')
      .select('status, role')
      .eq('id', data.user.id)
      .single()

    if (prof?.status === 'active') {
      navigate('/dashboard', { replace: true })
    } else if (prof?.status === 'inactive' || prof?.status === 'deleted') {
      await supabase.auth.signOut()
      setError('আপনার অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।')
    } else {
      // null profile (RLS/timing) or pending → go to pending, it will auto-redirect when active
      navigate('/pending', { replace: true })
    }

    setSubmitting(false)
  }

  return (
    <div className="min-h-screen bg-blue-50 flex items-center justify-center px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-md px-6 py-8">
        <h1 className="text-xl font-bold text-blue-800 text-center mb-1">AMA Metal</h1>
        <p className="text-sm text-gray-500 text-center mb-6">হিসাব ও উৎপাদন সিস্টেম</p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ইমেইল
            </label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoComplete="email"
              inputMode="email"
              className="w-full h-12 px-4 text-base border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              placeholder="example@email.com"
            />
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              পাসওয়ার্ড
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              className="w-full h-12 px-4 text-base border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p className="text-sm text-red-600 mb-4 text-center">{error}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 bg-blue-700 text-white text-base font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-60 active:bg-blue-800"
          >
            {submitting
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'লগইন করুন'
            }
          </button>
        </form>

        <p className="text-sm text-gray-500 text-center mt-6">
          অ্যাকাউন্ট নেই?{' '}
          <Link to="/register" className="text-blue-700 font-medium">
            নিবন্ধন করুন
          </Link>
        </p>
      </div>
    </div>
  )
}
