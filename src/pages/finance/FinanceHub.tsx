import { useNavigate } from 'react-router'
import MobileLayout from '../../components/layout/MobileLayout'

const CARDS = [
  { label: 'বিনিয়োগকারী তালিকা',  sub: 'মূলধন ও রিটার্ন',         path: '/finance/investors',      color: 'from-violet-700 to-violet-500', icon: '💼' },
  { label: 'সাপ্তাহিক বিল',         sub: 'বিনিয়োগকারী সাপ্তাহিক',  path: '/finance/weekly-bills',   color: 'from-violet-600 to-purple-500', icon: '📋' },
  { label: 'ঋণ ব্যবস্থাপনা',         sub: 'কিস্তি ও সময়সূচী',        path: '/finance/loans',          color: 'from-rose-700 to-rose-500',     icon: '🏦' },
  { label: 'কারখানা বন্ধ',           sub: 'ছুটির সপ্তাহ নিবন্ধন',   path: '/finance/factory-closure', color: 'from-orange-600 to-orange-400', icon: '🔒' },
]

export default function FinanceHub() {
  const navigate = useNavigate()

  return (
    <MobileLayout>
      <div className="min-h-screen bg-gray-50 pb-6">
        <div className="bg-gradient-to-r from-slate-800 to-slate-600 text-white px-4 pt-5 pb-6">
          <div className="flex items-center gap-3 mb-1">
            <button onClick={() => navigate('/dashboard')} className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
            </button>
            <div>
              <h1 className="text-base font-bold">ফিনান্স মডিউল</h1>
              <p className="text-xs text-slate-300">বিনিয়োগ · ঋণ · রিটার্ন</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-4 grid grid-cols-2 gap-3">
          {CARDS.map(c => (
            <button key={c.path} onClick={() => navigate(c.path)}
              className={`bg-gradient-to-br ${c.color} text-white rounded-2xl p-4 text-left active:opacity-80 shadow-sm`}>
              <span className="text-3xl block mb-2">{c.icon}</span>
              <p className="text-sm font-bold leading-tight">{c.label}</p>
              <p className="text-[10px] opacity-80 mt-0.5">{c.sub}</p>
            </button>
          ))}
        </div>
      </div>
    </MobileLayout>
  )
}
