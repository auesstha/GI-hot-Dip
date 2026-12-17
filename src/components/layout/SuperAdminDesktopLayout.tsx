import { useNavigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { CHANGELOG } from '../../data/changelog'

// ── Nav structure ────────────────────────────────────────────────
const NAV_SECTIONS = [
  {
    header: 'ড্যাশবোর্ড',
    links: [
      { label: 'ড্যাশবোর্ড', path: '/dashboard', icon: '🏠' },
    ],
  },
  {
    header: 'এন্ট্রি',
    links: [
      { label: 'ক্যাশবুক এন্ট্রি',  path: '/entry',               icon: '💵' },
      { label: 'উৎপাদন',            path: '/entry/production',     icon: '🏭' },
      { label: 'হাজিরা',             path: '/entry/daily-attendance', icon: '👷' },
      { label: 'বাইরের শ্রম',        path: '/entry/outside-labour', icon: '🔧' },
      { label: 'ট্রিপ',              path: '/entry/trip',           icon: '🚚' },
      { label: 'ভাট্টি',             path: '/entry/bhatti',         icon: '🔥' },
    ],
  },
  {
    header: 'হিসাব',
    links: [
      { label: 'ক্যাশবুক',         path: '/ledger/cashbook',       icon: '📒' },
      { label: 'সাপ্লায়ার',         path: '/ledger/suppliers',      icon: '🏪' },
      { label: 'ক্রেতা',            path: '/ledger/customers',      icon: '🛒' },
      { label: 'শ্রমিক',            path: '/ledger/workers',        icon: '👷' },
      { label: 'বাইরের শ্রম',       path: '/ledger/outside-labour', icon: '🔧' },
      { label: 'ড্রাইভার',          path: '/ledger/drivers',        icon: '🚗' },
      { label: 'ভাট্টি মালিক',      path: '/ledger/bhatti-owners',  icon: '🔥' },
      { label: 'ঋণ',               path: '/ledger/loans',          icon: '💳' },
      { label: 'বিনিয়োগকারী',       path: '/ledger/investors',      icon: '💰' },
    ],
  },
  {
    header: 'স্টক',
    links: [
      { label: 'পণ্য স্টক',    path: '/stock/products',      icon: '📦' },
      { label: 'কাঁচামাল',     path: '/stock/materials',     icon: '🧱' },
      { label: 'পেন্ডিং রেট',  path: '/stock/pending-rates', icon: '⏳' },
    ],
  },
  {
    header: 'রিপোর্ট',
    links: [
      { label: 'P&L',       path: '/reports/pl',         icon: '📊' },
      { label: 'উৎপাদন',    path: '/reports/production', icon: '🏭' },
      { label: 'পেরোল',     path: '/reports/payroll',    icon: '💼' },
      { label: 'সম্পদ',     path: '/reports/assets',     icon: '🏗️' },
    ],
  },
  {
    header: 'কাজ',
    links: [
      { label: 'আমার কাজ',           path: '/tasks',          icon: '✅' },
      { label: 'ক্যালেন্ডার',         path: '/tasks/calendar', icon: '📅' },
      { label: 'সব কাজ (অ্যাডমিন)',  path: '/admin/tasks',    icon: '📋' },
    ],
  },
  {
    header: 'অ্যাডমিন',
    links: [
      { label: 'ব্যবহারকারী',      path: '/admin/users',   icon: '👥' },
      { label: 'মাস্টার ডেটা',     path: '/admin/master',  icon: '🗂' },
      { label: 'ঋণ ব্যবস্থাপনা',   path: '/admin/loans',   icon: '💳' },
      { label: 'সম্পদ ব্যবস্থাপনা', path: '/admin/assets', icon: '🏭' },
      { label: 'ব্যাকআপ',          path: '/admin/backup',  icon: '📥' },
      { label: 'নির্দেশিকা',        path: '/help',          icon: '📖' },
    ],
  },
]

interface Props { children: ReactNode }

export default function SuperAdminDesktopLayout({ children }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { profile, signOut } = useAuth()

  const displayName = profile?.full_name ?? profile?.email ?? ''
  const email = profile?.email ?? ''

  function isActive(path: string) {
    if (path === '/dashboard') return pathname === '/dashboard'
    return pathname.startsWith(path)
  }

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex h-screen w-full overflow-hidden">
      {/* ── Sidebar ───────────────────────────────────────────── */}
      <aside
        className="w-[260px] flex-shrink-0 bg-green-900 flex flex-col h-full"
        style={{ width: '260px' }}
      >
        {/* Brand */}
        <div className="px-4 pt-5 pb-4 border-b border-green-800">
          <p className="text-[11px] italic text-yellow-400 leading-snug mb-2 text-center">
            بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ
          </p>
          <div className="flex items-center gap-2.5">
            <span className="text-2xl">🏭</span>
            <div>
              <p className="text-white font-bold text-base leading-tight">AMA Metal</p>
              <p className="text-green-400 text-xs">জিআই ওয়্যার ফ্যাক্টরি</p>
            </div>
          </div>
        </div>

        {/* Nav links */}
        <nav className="sidebar-nav flex-1 overflow-y-auto py-2 px-2">
          {NAV_SECTIONS.map(section => (
            <div key={section.header}>
              <p className="text-green-400 text-xs font-bold uppercase tracking-widest px-3 mb-1 mt-4 select-none">
                {section.header}
              </p>
              {section.links.map(link => {
                const active = isActive(link.path)
                return (
                  <button
                    key={link.path}
                    onClick={() => navigate(link.path)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors duration-100 ${
                      active
                        ? 'bg-green-700 text-white'
                        : 'text-green-200 hover:bg-green-800 hover:text-white'
                    }`}
                  >
                    <span className="text-base w-5 text-center flex-shrink-0">{link.icon}</span>
                    <span className="text-left leading-tight">{link.label}</span>
                  </button>
                )
              })}
            </div>
          ))}
          {/* Bottom spacer */}
          <div className="h-4" />
        </nav>

        {/* User + sign out */}
        <div className="border-t border-green-800 px-3 py-3">
          <div className="flex items-center gap-2.5 mb-2.5">
            <div className="w-8 h-8 bg-green-700 rounded-full flex items-center justify-center flex-shrink-0">
              <span className="text-sm text-white font-bold">
                {displayName.charAt(0).toUpperCase() || '?'}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-white text-xs font-semibold truncate">{displayName}</p>
              <p className="text-green-400 text-[10px] truncate">{email}</p>
              <button
                onClick={() => navigate('/admin/version')}
                className="mt-1 flex items-center gap-1 group"
                title="ভার্সন ইতিহাস দেখুন"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse flex-shrink-0" />
                <span className="text-green-300 text-[10px] font-bold group-hover:text-white transition-colors">
                  {CHANGELOG[0].version}
                </span>
              </button>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-green-300 hover:bg-green-800 hover:text-white rounded-lg transition-colors duration-100"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            সাইন আউট
          </button>
        </div>
      </aside>

      {/* ── Main content ──────────────────────────────────────── */}
      <main className="bg-gray-50 flex-1 overflow-y-auto h-full">
        {children}
      </main>
    </div>
  )
}
