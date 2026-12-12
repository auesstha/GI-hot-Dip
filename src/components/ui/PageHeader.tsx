import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'

interface Props {
  title: string
  subtitle?: string
  color?: string         // tailwind gradient classes, e.g. 'from-blue-800 to-blue-600'
  onBack?: () => void    // custom back handler; default navigate(-1)
  backPath?: string      // navigate to specific path
  right?: ReactNode      // slot for right-side button/badge
  children?: ReactNode   // extra content below title row (e.g. summary pills)
}

function BackArrow() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
    </svg>
  )
}

export default function PageHeader({
  title, subtitle, color = 'from-blue-800 to-blue-700',
  onBack, backPath, right, children,
}: Props) {
  const navigate = useNavigate()

  function handleBack() {
    if (onBack) { onBack(); return }
    if (backPath) { navigate(backPath); return }
    navigate(-1)
  }

  return (
    <div className={`bg-gradient-to-r ${color} text-white px-4 pt-5 pb-4 sticky top-0 z-10 shadow-sm`}>
      <div className="flex items-center gap-3">
        <button
          onClick={handleBack}
          className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center active:bg-white/30 transition-colors flex-shrink-0"
        >
          <BackArrow />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold leading-tight truncate">{title}</h1>
          {subtitle && <p className="text-xs opacity-70 mt-0.5 truncate">{subtitle}</p>}
        </div>
        {right && <div className="flex-shrink-0">{right}</div>}
      </div>
      {children && <div className="mt-3">{children}</div>}
    </div>
  )
}
