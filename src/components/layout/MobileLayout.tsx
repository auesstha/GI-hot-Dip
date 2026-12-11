import { useNavigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'

const TABS = [
  {
    path: '/entry',
    label: 'এন্ট্রি',
    icon: (active: boolean) => (
      <svg xmlns="http://www.w3.org/2000/svg" className={`w-6 h-6 ${active ? 'text-blue-700' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
      </svg>
    ),
  },
  {
    path: '/ledger/cashbook',
    label: 'ক্যাশবুক',
    icon: (active: boolean) => (
      <svg xmlns="http://www.w3.org/2000/svg" className={`w-6 h-6 ${active ? 'text-blue-700' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
    ),
  },
  {
    path: '/dashboard',
    label: 'হোম',
    icon: (active: boolean) => (
      <svg xmlns="http://www.w3.org/2000/svg" className={`w-6 h-6 ${active ? 'text-blue-700' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    ),
  },
  {
    path: '/stock/products',
    label: 'স্টক',
    icon: (active: boolean) => (
      <svg xmlns="http://www.w3.org/2000/svg" className={`w-6 h-6 ${active ? 'text-blue-700' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
      </svg>
    ),
  },
  {
    path: '/more',
    label: 'আরও',
    icon: (active: boolean) => (
      <svg xmlns="http://www.w3.org/2000/svg" className={`w-6 h-6 ${active ? 'text-blue-700' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    ),
  },
]

interface Props { children: ReactNode }

export default function MobileLayout({ children }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      {children}
      {/* Bottom nav */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 z-20 flex">
        {TABS.map(tab => {
          const active = pathname.startsWith(tab.path)
          return (
            <button
              key={tab.path}
              onClick={() => navigate(tab.path)}
              className="flex-1 flex flex-col items-center justify-center py-2 gap-0.5 active:bg-gray-50"
            >
              {tab.icon(active)}
              <span className={`text-[10px] font-medium ${active ? 'text-blue-700' : 'text-gray-400'}`}>
                {tab.label}
              </span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
