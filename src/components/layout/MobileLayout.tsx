import { useNavigate, useLocation } from 'react-router'
import { useState, useEffect, type ReactNode } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import SuperAdminDesktopLayout from './SuperAdminDesktopLayout'

// Modules that make each tab visible (any permission on any of these)
const TAB_MODULES: Record<string, string[]> = {
  '/entry':           ['cashbook', 'production', 'workers_payroll', 'outside_labour', 'trips', 'bhatti'],
  '/ledger/cashbook': ['cashbook', 'suppliers', 'customers', 'loans', 'assets'],
  '/stock/products':  ['stock', 'production', 'bhatti'],
  '/orders':          ['cashbook', 'customers'],
}

// ── Icons ───────────────────────────────────────────────────────
function IconPlus({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      <circle cx="12" cy="12" r="9" fill={active ? 'currentColor' : 'none'} className={active ? 'opacity-15' : ''} />
      <path d="M12 8v8M8 12h8" />
    </svg>
  )
}

function IconBook({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <><rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor" fillOpacity="0.15" stroke="currentColor"/><path d="M9 7h6M9 11h6M9 15h4" /></>
        : <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 7h6M9 11h6M9 15h4" /></>}
    </svg>
  )
}

function IconHome({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" fill="currentColor" fillOpacity="0.15"/>
        : <path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />}
    </svg>
  )
}

function IconBox({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <><polygon points="12 2 20 7 20 17 12 22 4 17 4 7" fill="currentColor" fillOpacity="0.15" stroke="currentColor"/><path d="M12 22V12M20 7l-8 5-8-5" /></>
        : <><polygon points="12 2 20 7 20 17 12 22 4 17 4 7"/><path d="M12 22V12M20 7l-8 5-8-5" /></>}
    </svg>
  )
}

function IconMenu({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      <path d="M4 6h16M4 12h16M4 18h16"
        strokeOpacity={active ? 1 : 0.6}/>
    </svg>
  )
}

function IconClipboard({ active }: { active: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"
      className="w-[22px] h-[22px]">
      {active
        ? <><rect x="8" y="2" width="8" height="4" rx="1" fill="currentColor" fillOpacity="0.3" stroke="currentColor"/>
            <rect x="3" y="4" width="18" height="18" rx="2" fill="currentColor" fillOpacity="0.15" stroke="currentColor"/>
            <path d="M8 11h8M8 15h5"/></>
        : <><rect x="8" y="2" width="8" height="4" rx="1"/>
            <rect x="3" y="4" width="18" height="18" rx="2"/>
            <path d="M8 11h8M8 15h5"/></>}
    </svg>
  )
}

// ── Tab config ──────────────────────────────────────────────────
const TABS = [
  { path: '/entry',          label: 'এন্ট্রি',   Icon: IconPlus },
  { path: '/ledger/cashbook',label: 'ক্যাশবুক',  Icon: IconBook },
  { path: '/dashboard',      label: 'হোম',       Icon: IconHome },
  { path: '/orders',         label: 'অর্ডার',    Icon: IconClipboard },
  { path: '/stock/products', label: 'স্টক',      Icon: IconBox  },
]

interface Props { children: ReactNode }

export default function MobileLayout({ children }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { profile, hasAnyPermission } = useAuth()

  function tabVisible(path: string): boolean {
    if (profile?.role === 'super_admin' || profile?.role === 'admin') return true
    if (path === '/dashboard') return true   // home always visible
    if (path === '/help') return false // guide: super_admin only (already returned above)
    const modules = TAB_MODULES[path] ?? []
    return modules.some(m => hasAnyPermission(m))
  }
  const [isWide, setIsWide] = useState(() => window.innerWidth >= 1024)

  useEffect(() => {
    function onResize() { setIsWide(window.innerWidth >= 1024) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Super admin on wide screen → desktop sidebar layout
  if (profile?.role === 'super_admin' && isWide) {
    return <SuperAdminDesktopLayout>{children}</SuperAdminDesktopLayout>
  }

  return (
    /* Outer centering shell — gray bg visible on desktop */
    <div className="min-h-screen bg-gray-300 flex justify-center">
      {/* Phone frame */}
      <div className="w-full max-w-[430px] min-h-screen bg-gray-50 relative flex flex-col shadow-2xl">
        {/* Scrollable content area */}
        <div className="flex-1 pb-nav overflow-y-auto scroll-smooth">
          {children}
        </div>

        {/* Bottom nav */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white border-t border-gray-200 z-50 nav-safe shadow-[0_-1px_12px_rgba(0,0,0,0.08)]">
          <div className="flex h-[58px]">
            {TABS.filter(tab => tabVisible(tab.path)).map(tab => {
              const active = tab.path === '/dashboard'
                ? pathname === '/dashboard'
                : pathname.startsWith(tab.path)

              const isCenter = tab.path === '/dashboard'

              if (isCenter) {
                return (
                  <button
                    key={tab.path}
                    onClick={() => navigate(tab.path)}
                    className="flex-1 flex flex-col items-center justify-center gap-0.5 relative"
                  >
                    {/* Center button — prominent */}
                    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all duration-150 active:scale-90 ${
                      active ? 'bg-blue-700 text-white shadow-lg shadow-blue-200' : 'bg-blue-50 text-blue-700'
                    }`}>
                      <tab.Icon active={active} />
                    </div>
                  </button>
                )
              }

              return (
                <button
                  key={tab.path}
                  onClick={() => navigate(tab.path)}
                  className="flex-1 flex flex-col items-center justify-center gap-0.5 active:opacity-70 transition-opacity duration-100"
                >
                  <span className={active ? 'text-blue-700' : 'text-gray-400'}>
                    <tab.Icon active={active} />
                  </span>
                  <span className={`text-[10px] font-semibold leading-none ${active ? 'text-blue-700' : 'text-gray-400'}`}>
                    {tab.label}
                  </span>
                  {active && (
                    <span className="absolute bottom-1.5 w-1 h-1 rounded-full bg-blue-700" />
                  )}
                </button>
              )
            })}
          </div>
        </nav>
      </div>
    </div>
  )
}
