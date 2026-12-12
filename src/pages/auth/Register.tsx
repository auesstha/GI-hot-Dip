import { useState, FormEvent } from 'react'
import { useNavigate, Link } from 'react-router'
import { supabase } from '../../supabase'

const inputCls = 'w-full h-12 px-4 text-base bg-gray-50 border border-gray-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent focus:bg-white transition-colors'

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
    if (!fullName.trim()) { setError('নাম লিখুন।'); return }
    if (password.length < 6) { setError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'); return }
    if (password !== confirmPassword) { setError('পাসওয়ার্ড মিলছে না।'); return }

    setSubmitting(true)
    const { error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim() } },
    })

    if (signUpError) {
      setError(signUpError.message.toLowerCase().includes('already')
        ? 'এই ইমেইলটি আগেই নিবন্ধিত।'
        : signUpError.message)
      setSubmitting(false)
      return
    }
    navigate('/pending', { replace: true })
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-700 to-blue-900 overflow-y-auto">
      {/* Logo — compact, not flex-1 */}
      <div className="flex flex-col items-center pt-12 pb-6 px-6">
        <div className="w-16 h-16 bg-white/20 rounded-3xl flex items-center justify-center mb-4 shadow-lg">
          <span className="text-3xl">🏭</span>
        </div>
        <h1 className="text-2xl font-bold text-white mb-0.5">AMA Metal</h1>
        <p className="text-sm text-blue-200">নতুন অ্যাকাউন্ট তৈরি করুন</p>
      </div>

      {/* Form card */}
      <div className="bg-white rounded-t-3xl px-6 pt-8 pb-12 shadow-2xl min-h-[60vh]">
        <h2 className="text-xl font-bold text-gray-800 mb-6">নিবন্ধন</h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-gray-600 mb-1.5">পূর্ণ নাম</label>
            <input type="text" value={fullName} onChange={e => setFullName(e.target.value)}
              required autoComplete="name" className={inputCls} placeholder="আপনার নাম লিখুন" />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-600 mb-1.5">ইমেইল</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)}
              required autoComplete="email" inputMode="email" className={inputCls} placeholder="example@email.com" />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-600 mb-1.5">পাসওয়ার্ড</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)}
              required autoComplete="new-password" className={inputCls} placeholder="কমপক্ষে ৬ অক্ষর" />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-600 mb-1.5">পাসওয়ার্ড নিশ্চিত করুন</label>
            <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
              required autoComplete="new-password" className={inputCls} placeholder="আবার পাসওয়ার্ড দিন" />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
              <p className="text-sm text-red-700 text-center">{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 bg-blue-700 text-white text-base font-bold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-60 active:opacity-80 mt-2"
          >
            {submitting
              ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'নিবন্ধন করুন'}
          </button>
        </form>

        <p className="text-sm text-gray-500 text-center mt-6">
          অ্যাকাউন্ট আছে?{' '}
          <Link to="/login" className="text-blue-700 font-bold">লগইন করুন</Link>
        </p>
      </div>
    </div>
  )
}
