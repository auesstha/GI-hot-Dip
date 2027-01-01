/**
 * DesktopLayout — full-width sidebar layout for all roles on ≥1024px viewports.
 * Permission-filtered nav: each section/link is hidden if the user lacks access.
 * Super Admin: sees all sections.
 * Admin / Staff: sees only sections they have explicit permissions for.
 */
import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { CHANGELOG } from '../../data/changelog'
import NotificationCenter from '../NotificationCenter'
import GlobalSearch from '../GlobalSearch'

interface NavLink {
  label: string
  path: string
  icon: string
  module?: string        // hasAnyPermission(module) must be true
  superAdminOnly?: boolean
}
interface NavSection {
  header: string
  links: NavLink[]
}

const NAV_SECTIONS: NavSection[] = [
  {
    header: 'ড্যাশবোর্ড',
    links: [
      { label: 'ড্যাশবোর্ড', path: '/dashboard', icon: '🏠' },
    ],
  },
  {
    header: 'এন্ট্রি',
    links: [
      { label: 'ক্যাশবুক এন্ট্রি',  path: '/entry',                   icon: '💵', module: 'cashbook' },
      { label: 'উৎপাদন',            path: '/entry/production',         icon: '🏭', module: 'production' },
      { label: 'হাজিরা',             path: '/entry/daily-attendance',   icon: '👷', module: 'workers_payroll' },
      { label: 'বাইরের শ্রম',        path: '/entry/outside-labour',     icon: '🔧', module: 'outside_labour' },
      { label: 'ট্রিপ',              path: '/entry/trip',               icon: '🚚', module: 'trips' },
      { label: 'ভাট্টি',             path: '/entry/bhatti',             icon: '🔥', module: 'bhatti' },
      { label: 'বিক্রয় রিটার্ন',    path: '/entry/sales-return',       icon: '↩', module: 'customers' },
      { label: 'ক্রয় রিটার্ন',      path: '/entry/purchase-return',    icon: '↩', module: 'suppliers' },
    ],
  },
  {
    header: 'হিসাব',
    links: [
      { label: 'ক্যাশবুক',         path: '/ledger/cashbook',       icon: '📒', module: 'cashbook' },
      { label: 'সাপ্লায়ার',         path: '/ledger/suppliers',      icon: '🏪', module: 'suppliers' },
      { label: 'ক্রেতা',            path: '/ledger/customers',      icon: '🛒', module: 'customers' },
      { label: 'শ্রমিক',            path: '/ledger/workers',        icon: '👷', module: 'workers_payroll' },
      { label: 'বাইরের শ্রম',       path: '/ledger/outside-labour', icon: '🔧', module: 'outside_labour' },
      { label: 'ড্রাইভার',          path: '/ledger/drivers',        icon: '🚗', module: 'trips' },
      { label: 'ভাট্টি মালিক',      path: '/ledger/bhatti-owners',  icon: '🔥', module: 'bhatti' },
      { label: 'ঋণ',               path: '/ledger/loans',          icon: '💳', module: 'loans' },
      { label: 'বিনিয়োগকারী',       path: '/ledger/investors',      icon: '💰', module: 'loans' },
      { label: 'রিটার্ন তালিকা',    path: '/returns',               icon: '↩', module: 'cashbook' },
    ],
  },
  {
    header: 'স্টক',
    links: [
      { label: 'পণ্য স্টক',    path: '/stock/products',      icon: '📦', module: 'stock' },
      { label: 'কাঁচামাল',     path: '/stock/materials',     icon: '🧱', module: 'stock' },
      { label: 'পেন্ডিং রেট',  path: '/stock/pending-rates', icon: '⏳', module: 'cashbook' },
    ],
  },
  {
    header: 'ফিনান্স',
    links: [
      { label: 'ফিনান্স হোম',       path: '/finance',                 icon: '🏦', module: 'loans' },
      { label: 'বিনিয়োগকারী',       path: '/finance/investors',       icon: '💼', module: 'loans' },
      { label: 'সাপ্তাহিক বিল',      path: '/finance/weekly-bills',    icon: '📋', module: 'loans' },
      { label: 'ঋণ ব্যবস্থাপনা',    path: '/finance/loans',           icon: '💳', module: 'loans' },
      { label: 'কারখানা বন্ধ',       path: '/finance/factory-closure', icon: '🔒', module: 'loans' },
    ],
  },
  {
    header: 'কোস্টিং',
    links: [
      { label: 'খরচ বিশ্লেষণ',      path: '/costing',                  icon: '💹', module: 'reports' },
      { label: 'ক্রয়দর বিশ্লেষণ',   path: '/costing/purchase-rates',   icon: '📈', module: 'reports' },
      { label: 'সাইজ-ভিত্তিক খরচ',  path: '/costing/size-wise',        icon: '🔢', module: 'reports' },
      { label: 'এলুমিনিয়াম চক্র',   path: '/costing/material-cycles',  icon: '🔄', module: 'reports' },
      { label: 'এসিড চক্র',          path: '/costing/acid-cycles',      icon: '🧪', module: 'reports' },
      { label: 'খরচ সিমুলেটর',       path: '/costing/simulator',        icon: '🧮', module: 'reports' },
      { label: 'AI খরচ ডাক্তার',     path: '/costing/doctor',           icon: '🩺', module: 'reports' },
      { label: 'খরচ যাচাই কেন্দ্র',  path: '/costing/completeness',     icon: '✅', module: 'reports' },
      { label: 'যুক্ত হয়নি',          path: '/costing/unmapped',         icon: '⚠', module: 'reports' },
      { label: 'তারের দর নির্ধারণ',   path: '/costing/pricing',          icon: '💰', module: 'reports' },
      { label: 'AI পরামর্শ',          path: '/costing/ask-ai',           icon: '🤖', module: 'reports' },
    ],
  },
  {
    header: 'বিদ্যুৎ',
    links: [
      { label: 'বিদ্যুৎ হিসাব',      path: '/electricity',              icon: '⚡' },
      { label: 'নতুন রিডিং',         path: '/electricity/new-reading',  icon: '📟' },
      { label: 'রিডিং তালিকা',       path: '/electricity/readings',     icon: '📋' },
      { label: 'মাসিক বিল',          path: '/electricity/bills',        icon: '🧾' },
      { label: 'ট্যারিফ সেটিং',      path: '/electricity/tariffs',      icon: '⚙️', superAdminOnly: true },
    ],
  },
  {
    header: 'অর্ডার',
    links: [
      { label: 'অর্ডার তালিকা',      path: '/orders',     icon: '📦', module: 'customers' },
      { label: 'নতুন অর্ডার',        path: '/orders/new', icon: '➕', module: 'customers' },
    ],
  },
  {
    header: 'রিপোর্ট',
    links: [
      { label: 'P&L',               path: '/reports/pl',              icon: '📊', module: 'reports' },
      { label: 'উৎপাদন',            path: '/reports/production',      icon: '🏭', module: 'reports' },
      { label: 'পেরোল',             path: '/reports/payroll',         icon: '💼', module: 'reports' },
      { label: 'মাসিক মিটিং',       path: '/reports/monthly-meeting', icon: '📅', module: 'reports' },
      { label: 'ক্যাশবুক রিপোর্ট',  path: '/ledger/cashbook-report',  icon: '📒', module: 'cashbook' },
      { label: 'মজুরি বিল',         path: '/payroll/wage-bill',       icon: '💵', module: 'workers_payroll' },
      { label: 'সম্পদ',             path: '/reports/assets',          icon: '🏗️', module: 'assets' },
    ],
  },
  {
    header: 'কাজ',
    links: [
      { label: 'আমার কাজ',          path: '/tasks',          icon: '✅' },
      { label: 'ক্যালেন্ডার',        path: '/tasks/calendar', icon: '📅' },
      { label: 'সব কাজ',            path: '/admin/tasks',    icon: '📋', superAdminOnly: true },
    ],
  },
  {
    header: 'অ্যাডমিন',
    links: [
      { label: 'ব্যবহারকারী',       path: '/admin/users',   icon: '👥', superAdminOnly: true },
      { label: 'মাস্টার ডেটা',      path: '/admin/master',  icon: '🗂',  superAdminOnly: true },
      { label: 'খরচের মান',          path: '/admin/consumption-standards', icon: '⚗️', superAdminOnly: true },
      { label: 'ডকুমেন্ট কেন্দ্র',   path: '/admin/documents',            icon: '📎', superAdminOnly: true },
      { label: 'ঋণ ব্যবস্থাপনা',    path: '/admin/loans',   icon: '💳', superAdminOnly: true },
      { label: 'সম্পদ ব্যবস্থাপনা', path: '/admin/assets',  icon: '🏭', superAdminOnly: true },
      { label: 'ব্যাকআপ',           path: '/admin/backup',  icon: '📥', superAdminOnly: true },
      { label: 'নির্দেশিকা',         path: '/help',          icon: '📖', superAdminOnly: true },
    ],
  },
]

interface Props { children: ReactNode }

export default function DesktopLayout({ children }: Props) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { profile, signOut, hasAnyPermission, isSuperAdmin } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const [collapsed, setCollapsed] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [notifCount, setNotifCount] = useState(0)

  const displayName = profile?.full_name ?? profile?.email ?? ''

  function isActive(path: string) {
    if (path === '/dashboard') return pathname === '/dashboard'
    return pathname.startsWith(path)
  }

  function linkVisible(link: NavLink): boolean {
    if (link.superAdminOnly) return isSuperAdmin
    if (!link.module) return true
    return hasAnyPermission(link.module)
  }

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  const roleLabel = isSuperAdmin ? 'সুপার অ্যাডমিন' : profile?.role === 'admin' ? 'অ্যাডমিন' : 'স্টাফ'

  return (
    <div className={`flex h-screen w-full overflow-hidden ${isDark ? 'bg-gray-900' : 'bg-gray-100'}`}>

      {/* ── Sidebar ──────────────────────────────────────────────── */}
      <aside className={`flex-shrink-0 bg-green-900 flex flex-col h-full transition-all duration-200 ${
        collapsed ? 'w-[60px]' : 'w-[240px] xl:w-[260px]'
      }`}>
        {/* Brand */}
        <div className={`px-3 pt-4 pb-3 border-b border-green-800 flex-shrink-0 ${collapsed ? 'items-center' : ''}`}>
          {!collapsed && (
            <p className="text-[10px] italic text-yellow-400 leading-snug mb-2 text-center">
              بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيْمِ
            </p>
          )}
          <div className="flex items-center gap-2">
            <span className="text-xl flex-shrink-0">🏭</span>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-white font-bold text-sm leading-tight truncate">AMA Metal</p>
                <p className="text-green-400 text-[10px] truncate">জিআই ওয়্যার ফ্যাক্টরি</p>
              </div>
            )}
            <button
              onClick={() => setCollapsed(c => !c)}
              className="ml-auto w-7 h-7 rounded-lg bg-green-800 flex items-center justify-center hover:bg-green-700 flex-shrink-0"
              title={collapsed ? 'সাইডবার বড় করুন' : 'সাইডবার ছোট করুন'}
            >
              <svg className="w-3.5 h-3.5 text-green-300" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                {collapsed
                  ? <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  : <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />}
              </svg>
            </button>
          </div>
        </div>

        {/* Nav links — scrollable */}
        <nav className="sidebar-nav flex-1 overflow-y-auto py-2 px-1.5">
          {NAV_SECTIONS.map(section => {
            const visibleLinks = section.links.filter(linkVisible)
            if (visibleLinks.length === 0) return null
            return (
              <div key={section.header}>
                {!collapsed && (
                  <p className="text-green-400 text-[10px] font-bold uppercase tracking-widest px-2 mb-1 mt-3 select-none truncate">
                    {section.header}
                  </p>
                )}
                {collapsed && <div className="my-1 mx-1 border-t border-green-800" />}
                {visibleLinks.map(link => {
                  const active = isActive(link.path)
                  return (
                    <button
                      key={link.path}
                      onClick={() => navigate(link.path)}
                      title={collapsed ? link.label : undefined}
                      className={`w-full flex items-center gap-2 px-2 py-2 text-sm rounded-lg transition-colors duration-100 ${
                        active
                          ? 'bg-green-700 text-white'
                          : 'text-green-200 hover:bg-green-800 hover:text-white'
                      } ${collapsed ? 'justify-center' : ''}`}
                    >
                      <span className="text-base w-5 text-center flex-shrink-0">{link.icon}</span>
                      {!collapsed && <span className="text-left leading-tight truncate">{link.label}</span>}
                    </button>
                  )
                })}
              </div>
            )
          })}
          <div className="h-4" />
        </nav>

        {/* User + controls */}
        <div className="border-t border-green-800 px-2 py-2 flex-shrink-0 space-y-1">
          {/* Search */}
          <button
            onClick={() => setSearchOpen(true)}
            title="খোঁজুন"
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-green-300 hover:bg-green-800 hover:text-white transition-colors ${collapsed ? 'justify-center' : ''}`}
          >
            <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 0z" />
            </svg>
            {!collapsed && <span className="text-xs truncate">খোঁজুন…</span>}
          </button>

          {/* Notifications */}
          <button
            onClick={() => setNotifOpen(true)}
            title="বিজ্ঞপ্তি"
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-green-300 hover:bg-green-800 hover:text-white transition-colors relative ${collapsed ? 'justify-center' : ''}`}
          >
            <span className="relative flex-shrink-0">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6 6 0 10-12 0v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {notifCount > 0 && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 text-white text-[8px] font-bold rounded-full flex items-center justify-center">
                  {notifCount > 9 ? '9+' : notifCount}
                </span>
              )}
            </span>
            {!collapsed && <span className="text-xs truncate">বিজ্ঞপ্তি</span>}
          </button>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            title={isDark ? 'লাইট মোড' : 'ডার্ক মোড'}
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-green-300 hover:bg-green-800 hover:text-white transition-colors ${collapsed ? 'justify-center' : ''}`}
          >
            {isDark
              ? <svg className="w-4 h-4 flex-shrink-0" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2.25a.75.75 0 01.75.75v2.25a.75.75 0 01-1.5 0V3a.75.75 0 01.75-.75zM7.5 12a4.5 4.5 0 119 0 4.5 4.5 0 01-9 0zM18.894 6.166a.75.75 0 00-1.06-1.06l-1.591 1.59a.75.75 0 101.06 1.061l1.591-1.59zM21.75 12a.75.75 0 01-.75.75h-2.25a.75.75 0 010-1.5H21a.75.75 0 01.75.75zM17.834 18.894a.75.75 0 001.06-1.06l-1.59-1.591a.75.75 0 10-1.061 1.06l1.59 1.591zM12 18a.75.75 0 01.75.75V21a.75.75 0 01-1.5 0v-2.25A.75.75 0 0112 18zM7.166 17.834a.75.75 0 00-1.06 1.06l1.59 1.591a.75.75 0 001.061-1.06l-1.59-1.591zM6 12a.75.75 0 01-.75.75H3a.75.75 0 010-1.5h2.25A.75.75 0 016 12zM6.166 6.166a.75.75 0 001.06-1.06L5.636 3.515a.75.75 0 00-1.06 1.06l1.59 1.591z"/></svg>
              : <svg className="w-4 h-4 flex-shrink-0" fill="currentColor" viewBox="0 0 24 24"><path fillRule="evenodd" d="M9.528 1.718a.75.75 0 01.162.819A8.97 8.97 0 009 6a9 9 0 009 9 8.97 8.97 0 003.463-.69.75.75 0 01.981.98 10.503 10.503 0 01-9.694 6.46c-5.799 0-10.5-4.701-10.5-10.5 0-4.368 2.667-8.112 6.46-9.694a.75.75 0 01.818.162z" clipRule="evenodd"/></svg>
            }
            {!collapsed && <span className="text-xs">{isDark ? 'লাইট মোড' : 'ডার্ক মোড'}</span>}
          </button>

          {/* User info */}
          {!collapsed && (
            <div className="flex items-center gap-2 px-2 py-1.5">
              <div className="w-7 h-7 bg-green-700 rounded-full flex items-center justify-center flex-shrink-0">
                <span className="text-xs text-white font-bold">{displayName.charAt(0).toUpperCase() || '?'}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-white text-[11px] font-semibold truncate">{displayName}</p>
                <p className="text-green-400 text-[10px] truncate">{roleLabel}</p>
              </div>
              <button
                onClick={() => navigate('/admin/version')}
                title="ভার্সন"
                className="flex-shrink-0"
              >
                <span className="text-green-400 text-[10px] font-bold hover:text-white">{CHANGELOG[0]?.version}</span>
              </button>
            </div>
          )}

          {/* Sign out */}
          <button
            onClick={handleSignOut}
            title="সাইন আউট"
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-green-300 hover:bg-red-800 hover:text-white transition-colors ${collapsed ? 'justify-center' : ''}`}
          >
            <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            {!collapsed && <span className="text-xs">সাইন আউট</span>}
          </button>
        </div>
      </aside>

      {/* ── Main content ──────────────────────────────────────────── */}
      <main className={`flex-1 overflow-y-auto h-full ${isDark ? 'bg-gray-800' : 'bg-gray-50'}`}>
        <div className="max-w-3xl mx-auto min-h-full">
          {children}
        </div>
      </main>

      {/* Overlays */}
      <NotificationCenter
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        onUnreadChange={setNotifCount}
      />
      <GlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  )
}
