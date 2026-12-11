import { useState, FormEvent } from 'react'
import { useNavigate, Link } from 'react-router'
import { supabase } from '../../supabase'

export default function Register() {
  const navigate = useNavigate()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')

    if (!fullName.trim()) {
      setError('নাম লিখুন।')
      return
    }
    if (password.length < 6) {
      setError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।')
      return
    }
    if (password !== confirmPassword) {
      setError('পাসওয়ার্ড মিলছে না।')
      return
    }

    setSubmitting(true)

    const { error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: fullName.trim() },
      },
    })

    if (signUpError) {
      setError(
        signUpError.message.toLowerCase().includes('already')
          ? 'এই ইমেইলটি আগেই নিবন্ধিত।'
          : 'নিবন্ধন ব্যর্থ হয়েছে। আবার চেষ্টা করুন।'
      )
      setSubmitting(false)
      return
    }

    // Trigger auto-creates profile with status=pending
    navigate('/pending', { replace: true })
  }

  return (
    <div className="min-h-screen bg-blue-50 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-md px-6 py-8">
        <h1 className="text-xl font-bold text-blue-800 text-center mb-1">নিবন্ধন</h1>
        <p className="text-sm text-gray-500 text-center mb-6">নতুন অ্যাকাউন্ট তৈরি করুন</p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              পূর্ণ নাম
            </label>
            <input
              type="text"
              value={fullName}
              onChange={e => setFullName(e.target.value)}
              required
              autoComplete="name"
              className="w-full h-12 px-4 text-base border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              placeholder="আপনার নাম লিখুন"
            />
          </div>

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

          <div className="mb-4">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              পাসওয়ার্ড
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              autoComplete="new-password"
              className="w-full h-12 px-4 text-base border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              placeholder="কমপক্ষে ৬ অক্ষর"
            />
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              পাসওয়ার্ড নিশ্চিত করুন
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              required
              autoComplete="new-password"
              className="w-full h-12 px-4 text-base border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              placeholder="আবার পাসওয়ার্ড দিন"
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
              : 'নিবন্ধন করুন'
            }
          </button>
        </form>

        <p className="text-sm text-gray-500 text-center mt-6">
          অ্যাকাউন্ট আছে?{' '}
          <Link to="/login" className="text-blue-700 font-medium">
            লগইন করুন
          </Link>
        </p>
      </div>
    </div>
  )
}
