import { useState, useEffect } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

// Don't show again for 7 days after dismiss
const DISMISSED_KEY = 'pwa_install_dismissed_until'

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as Window & { MSStream?: unknown }).MSStream
}

function isInStandaloneMode() {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function isDismissed() {
  const until = localStorage.getItem(DISMISSED_KEY)
  if (!until) return false
  return Date.now() < parseInt(until)
}

export default function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showAndroid, setShowAndroid] = useState(false)
  const [showIOS, setShowIOS] = useState(false)
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    // Already installed or dismissed recently
    if (isInStandaloneMode() || isDismissed()) return

    if (isIOS()) {
      // iOS Safari: show manual instructions
      setShowIOS(true)
      return
    }

    const handler = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setShowAndroid(true)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  function dismiss() {
    // Snooze for 7 days
    const until = Date.now() + 7 * 24 * 60 * 60 * 1000
    localStorage.setItem(DISMISSED_KEY, String(until))
    setShowAndroid(false)
    setShowIOS(false)
  }

  async function handleInstall() {
    if (!deferredPrompt) return
    setInstalling(true)
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    setInstalling(false)
    if (outcome === 'accepted') {
      setShowAndroid(false)
      setDeferredPrompt(null)
    }
  }

  // ── Android / Chrome install banner ─────────────────────────
  if (showAndroid) {
    return (
      <div className="fixed bottom-16 inset-x-0 z-50 px-3 pb-2">
        <div className="bg-green-900 text-white rounded-2xl shadow-2xl overflow-hidden">
          <div className="flex items-center gap-3 px-4 pt-4 pb-3">
            {/* App icon */}
            <img
              src="/icons/icon-192.png"
              alt="AMA Metal"
              className="w-12 h-12 rounded-2xl flex-shrink-0 shadow-md"
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold leading-tight">AMA Metal হিসাব</p>
              <p className="text-xs text-green-300 mt-0.5">হোম স্ক্রিনে ইনস্টল করুন</p>
            </div>
            <button
              onClick={dismiss}
              className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center active:bg-white/20 flex-shrink-0"
              aria-label="বাতিল"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="px-4 pb-4 flex gap-2">
            <button
              onClick={dismiss}
              className="flex-1 py-2.5 rounded-xl border border-white/20 text-xs font-semibold text-green-200 active:bg-white/10"
            >
              পরে দেখাবে
            </button>
            <button
              onClick={handleInstall}
              disabled={installing}
              className="flex-1 py-2.5 rounded-xl bg-white text-green-900 text-xs font-bold active:opacity-80 disabled:opacity-60"
            >
              {installing ? 'ইনস্টল হচ্ছে…' : '📲 ইনস্টল করুন'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── iOS Safari install instructions ─────────────────────────
  if (showIOS) {
    return (
      <div className="fixed bottom-16 inset-x-0 z-50 px-3 pb-2">
        <div className="bg-green-900 text-white rounded-2xl shadow-2xl overflow-hidden">
          <div className="flex items-start gap-3 px-4 pt-4 pb-2">
            <img
              src="/icons/icon-192.png"
              alt="AMA Metal"
              className="w-12 h-12 rounded-2xl flex-shrink-0 shadow-md mt-0.5"
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold">হোম স্ক্রিনে যোগ করুন</p>
              <p className="text-xs text-green-300 mt-0.5">ইন্টারনেট ছাড়াও দ্রুত খুলবে</p>
            </div>
            <button
              onClick={dismiss}
              className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center active:bg-white/20 flex-shrink-0"
              aria-label="বাতিল"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Step-by-step iOS guide */}
          <div className="mx-4 mb-4 bg-white/10 rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 bg-white/20 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">১</span>
              <p className="text-xs text-green-100">
                নিচের মেনুতে{' '}
                <span className="inline-flex items-center gap-1 bg-white/15 px-1.5 py-0.5 rounded font-semibold">
                  শেয়ার
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m9.032 4.026a3 3 0 10-5.432-2.684M6.684 10.658a3 3 0 10-5.368 2.684" />
                  </svg>
                </span>{' '}
                বাটনে চাপুন
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 bg-white/20 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">২</span>
              <p className="text-xs text-green-100">
                <span className="font-semibold">"Add to Home Screen"</span> বা{' '}
                <span className="font-semibold">"হোম স্ক্রিনে যোগ করুন"</span> এ চাপুন
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 bg-white/20 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">৩</span>
              <p className="text-xs text-green-100"><span className="font-semibold">"Add"</span> বাটনে চাপুন</p>
            </div>
          </div>

          {/* Arrow pointing down toward toolbar */}
          <div className="flex justify-center pb-3">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-green-400 animate-bounce" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      </div>
    )
  }

  return null
}
