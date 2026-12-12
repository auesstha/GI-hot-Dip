import { useState, useEffect } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISSED_KEY = 'pwa_install_dismissed'

export default function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (localStorage.getItem(DISMISSED_KEY)) return

    const handler = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setVisible(true)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  async function handleInstall() {
    if (!deferredPrompt) return
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    if (outcome === 'accepted') {
      setVisible(false)
      setDeferredPrompt(null)
    }
  }

  function handleDismiss() {
    setVisible(false)
    localStorage.setItem(DISMISSED_KEY, '1')
  }

  if (!visible) return null

  return (
    <div className="fixed bottom-16 left-0 right-0 z-40 px-4 pb-2">
      <div className="bg-blue-800 text-white rounded-2xl shadow-xl p-4 flex items-center gap-3">
        <div className="text-2xl flex-shrink-0">📲</div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold">অ্যাপটি ইনস্টল করুন</p>
          <p className="text-xs text-blue-200 truncate">হোম স্ক্রিনে সরাসরি অ্যাক্সেস করুন</p>
        </div>
        <button
          onClick={handleInstall}
          className="bg-white text-blue-800 text-xs font-bold px-3 py-1.5 rounded-lg flex-shrink-0 active:opacity-80"
        >
          ইনস্টল
        </button>
        <button
          onClick={handleDismiss}
          className="text-blue-200 text-lg leading-none flex-shrink-0 active:text-white"
          aria-label="বাতিল"
        >
          ×
        </button>
      </div>
    </div>
  )
}
