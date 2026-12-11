import { useOnline } from '../hooks/useOnline'

export default function OfflineBanner() {
  const online = useOnline()
  if (online) return null
  return (
    <div className="fixed top-0 left-0 right-0 z-50 bg-red-600 text-white text-sm font-medium text-center py-2 px-4">
      ইন্টারনেট সংযোগ নেই — এন্ট্রি করা যাবে না
    </div>
  )
}
