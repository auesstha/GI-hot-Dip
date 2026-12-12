import { useNavigate } from 'react-router'

const CARDS = [
  { label: 'পণ্য', sublabel: 'তার ও স্ক্র্যাপ', icon: '🧵', path: '/admin/master/products', color: 'bg-blue-700' },
  { label: 'কাঁচামাল', sublabel: 'জিংক, সীসা ইত্যাদি', icon: '⚗️', path: '/admin/master/materials', color: 'bg-teal-700' },
  { label: 'ব্যয় আইটেম', sublabel: 'P&L গ্রুপ', icon: '📋', path: '/admin/master/expenses', color: 'bg-orange-700' },
  { label: 'পার্টি', sublabel: 'সরবরাহকারী, ক্রেতা ইত্যাদি', icon: '🏪', path: '/admin/master/parties', color: 'bg-purple-700' },
  { label: 'শ্রমিক', sublabel: 'বেতন ও পদবি', icon: '👷', path: '/admin/master/workers', color: 'bg-indigo-700' },
  { label: 'পেমেন্ট অ্যাকাউন্ট', sublabel: 'নগদ ও ব্যাংক', icon: '💳', path: '/admin/master/accounts', color: 'bg-green-700' },
  { label: 'কস্ট সেন্টার', sublabel: 'উৎপাদন, ভাটি, অফিস', icon: '🏭', path: '/admin/master/cost-centers', color: 'bg-rose-700' },
]

export default function MasterIndex() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-blue-800 text-white px-4 py-4 flex items-center gap-3">
        <button onClick={() => navigate('/dashboard')} className="text-blue-200 active:text-white">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div>
          <h1 className="text-lg font-bold">মাস্টার ডেটা</h1>
          <p className="text-xs text-blue-200">রেফারেন্স ডেটা ব্যবস্থাপনা</p>
        </div>
      </div>

      <div className="px-4 py-4 grid grid-cols-2 gap-3">
        {CARDS.map(card => (
          <button
            key={card.path}
            onClick={() => navigate(card.path)}
            className={`${card.color} text-white rounded-2xl p-4 text-left active:opacity-80`}
          >
            <p className="text-2xl mb-1">{card.icon}</p>
            <p className="text-sm font-bold">{card.label}</p>
            <p className="text-xs opacity-75 mt-0.5">{card.sublabel}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
