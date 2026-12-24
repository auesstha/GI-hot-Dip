/**
 * SmartImageViewer — full-screen in-app image viewer for Drive evidence.
 *
 * Features: zoom, pinch-to-zoom, pan, rotate, swipe navigation,
 * keyboard navigation, mobile safe-areas, Bengali error messages.
 *
 * Uses the Worker proxy at /api/drive-image for authenticated retrieval,
 * which works for files shared "anyone with link" immediately, and for
 * private files when GOOGLE_API_KEY is configured in the Worker.
 */

import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../supabase'

export interface ViewerImage {
  fileId:   string | null
  url:      string        // original Google Drive URL (fallback)
  title:    string | null
  category: string
  txnRef?:  string | null
}

interface Props {
  images:       ViewerImage[]
  initialIndex?: number
  onClose:      () => void
}

// ── Category labels ───────────────────────────────────────────────────────────

const CAT_LABELS: Record<string, string> = {
  weighing_slip: 'ওজন স্লিপ',  scale_copy: 'স্কেল কপি',
  invoice:       'ক্রয় বিল',   sales_bill: 'বিক্রয় বিল',
  delivery_challan: 'চালান',   goods_photo: 'মালের ছবি',
  receipt:       'পেমেন্ট রসিদ', payment_receipt: 'পেমেন্ট রসিদ',
  bank_slip:     'ব্যাংক স্লিপ', cheque: 'চেক',
  contract:      'চুক্তি',       transport_receipt: 'পরিবহন রসিদ',
  photo:         'ছবি',          document: 'ডকুমেন্ট',
  maintenance:   'রক্ষণাবেক্ষণ', folder: 'ফোল্ডার',
  other:         'অন্যান্য',
}

// ── Error messages (Bengali) ──────────────────────────────────────────────────

function errorMsg(code: string | null): string {
  switch (code) {
    case 'auth':        return 'লগইন সেশন মেয়াদ শেষ। আবার লগইন করুন।'
    case 'permission':  return 'ড্রাইভ ফাইলের অনুমতি পাওয়া যায়নি।\nফাইলটি "যে কেউ লিংক দিয়ে দেখতে পাবে" শেয়ার করুন।'
    case 'not_found':   return 'ছবিটি পাওয়া যাচ্ছে না।'
    case 'not_image':   return 'এই লিংকটি ছবি ফরম্যাট নয়।'
    case 'no_id':       return 'লিংকটি সঠিক নয়।'
    case 'network':     return 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।'
    default:            return 'ছবি দেখা যাচ্ছে না।'
  }
}

// ── Custom hook: authenticated Drive image fetch ──────────────────────────────

function useDriveImage(fileId: string | null, fallbackUrl: string) {
  const [src,       setSrc]       = useState<string | null>(null)
  const [status,    setStatus]    = useState<'loading' | 'loaded' | 'error'>('loading')
  const [errorCode, setErrorCode] = useState<string | null>(null)

  const load = useCallback(async () => {
    setStatus('loading'); setSrc(null); setErrorCode(null)

    // Determine fetch URL
    const proxyUrl = fileId
      ? `/api/drive-image?id=${fileId}&size=full`
      : null

    if (!proxyUrl) {
      setStatus('error'); setErrorCode('no_id'); return
    }

    let objectUrl: string | null = null
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const headers: HeadersInit = session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}

      const resp = await fetch(proxyUrl, { headers })

      if (resp.status === 401) throw { code: 'auth' }
      if (resp.status === 403) throw { code: 'permission' }
      if (resp.status === 404) throw { code: 'not_found' }
      if (!resp.ok)            throw { code: 'network' }

      const blob = await resp.blob()
      if (!blob.type.startsWith('image/')) throw { code: 'not_image' }

      objectUrl = URL.createObjectURL(blob)
      setSrc(objectUrl)
      setStatus('loaded')
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code ?? 'network'
      setStatus('error'); setErrorCode(code)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [fileId])

  useEffect(() => {
    load()
    return () => { /* blob URL freed in load() */ }
  }, [load])

  return { src, status, errorCode, retry: load, fallbackUrl }
}

// ── Main component ────────────────────────────────────────────────────────────

export default function SmartImageViewer({ images, initialIndex = 0, onClose }: Props) {
  const [idx,       setIdx]       = useState(Math.max(0, Math.min(initialIndex, images.length - 1)))
  const [scale,     setScale]     = useState(1)
  const [rotation,  setRotation]  = useState(0)
  const [panX,      setPanX]      = useState(0)
  const [panY,      setPanY]      = useState(0)

  const imgRef       = useRef<HTMLImageElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  // Touch gesture state (ref to avoid stale closure issues)
  const gestureRef = useRef({
    // pinch
    isPinching:  false,
    startDist:   0,
    startScale:  1,
    // pan
    isPanning:   false,
    startX:      0,
    startY:      0,
    startPanX:   0,
    startPanY:   0,
    // double-tap
    lastTap:     0,
    // swipe detection
    swipeStartX: 0,
    swipeStartY: 0,
  })

  const img   = images[idx]
  const total = images.length
  const { src, status, errorCode, retry, fallbackUrl } = useDriveImage(img.fileId, img.url)

  // ── Reset transform when image changes ─────────────────────────────────────
  useEffect(() => {
    setScale(1); setRotation(0); setPanX(0); setPanY(0)
  }, [idx])

  // ── Lock body scroll, hide bottom nav ──────────────────────────────────────
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    // Hide Tailwind bottom-nav (z-50) by temporarily overlaying at z-[200]
    return () => { document.body.style.overflow = '' }
  }, [])

  // ── Keyboard navigation ────────────────────────────────────────────────────
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape')      onClose()
      if (e.key === 'ArrowRight')  goNext()
      if (e.key === 'ArrowLeft')   goPrev()
      if (e.key === '+')           zoomIn()
      if (e.key === '-')           zoomOut()
      if (e.key === 'r')           rotateRight()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ── Prevent passive touchmove (allows e.preventDefault) ───────────────────
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    function block(e: TouchEvent) { e.preventDefault() }
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])

  // ── Navigation ─────────────────────────────────────────────────────────────
  const goNext = useCallback(() => setIdx(i => Math.min(i + 1, total - 1)), [total])
  const goPrev = useCallback(() => setIdx(i => Math.max(i - 1, 0)),         [])

  // ── Zoom / rotate ──────────────────────────────────────────────────────────
  const zoomIn    = () => setScale(s => Math.min(s * 1.3, 6))
  const zoomOut   = () => { setScale(s => { const n = Math.max(s / 1.3, 1); if (n <= 1) { setPanX(0); setPanY(0) } return n }) }
  const resetAll  = () => { setScale(1); setRotation(0); setPanX(0); setPanY(0) }
  const rotateLeft  = () => setRotation(r => r - 90)
  const rotateRight = () => setRotation(r => r + 90)

  // ── Touch handlers ─────────────────────────────────────────────────────────
  function onTouchStart(e: React.TouchEvent) {
    const g = gestureRef.current

    if (e.touches.length === 1) {
      const t = e.touches[0]
      g.isPinching  = false
      g.isPanning   = scale > 1
      g.startX      = t.clientX
      g.startY      = t.clientY
      g.startPanX   = panX
      g.startPanY   = panY
      g.swipeStartX = t.clientX
      g.swipeStartY = t.clientY

      // Double-tap detection
      const now = Date.now()
      if (now - g.lastTap < 300) {
        if (scale > 1) { resetAll() } else { setScale(2.5) }
      }
      g.lastTap = now

    } else if (e.touches.length === 2) {
      const t0 = e.touches[0], t1 = e.touches[1]
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
      g.isPinching = true
      g.isPanning  = false
      g.startDist  = dist
      g.startScale = scale
    }
  }

  function onTouchMove(e: React.TouchEvent) {
    const g = gestureRef.current

    if (e.touches.length === 2 && g.isPinching) {
      const t0 = e.touches[0], t1 = e.touches[1]
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
      const newScale = Math.max(1, Math.min(6, g.startScale * (dist / g.startDist)))
      setScale(newScale)
      if (newScale <= 1) { setPanX(0); setPanY(0) }

    } else if (e.touches.length === 1 && g.isPanning) {
      const t = e.touches[0]
      const dx = t.clientX - g.startX
      const dy = t.clientY - g.startY
      setPanX(g.startPanX + dx)
      setPanY(g.startPanY + dy)
    }
  }

  function onTouchEnd(e: React.TouchEvent) {
    const g = gestureRef.current
    g.isPinching = false
    g.isPanning  = false

    // Swipe navigation only when scale = 1
    if (scale <= 1 && e.changedTouches.length === 1) {
      const t  = e.changedTouches[0]
      const dx = t.clientX - g.swipeStartX
      const dy = Math.abs(t.clientY - g.swipeStartY)
      if (Math.abs(dx) > 60 && dy < 80) {
        if (dx < 0) goNext()
        else        goPrev()
      }
    }
  }

  // ── Mouse pan (desktop) ────────────────────────────────────────────────────
  const mouseRef = useRef({ dragging: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 })

  function onMouseDown(e: React.MouseEvent) {
    if (scale <= 1) return
    mouseRef.current = { dragging: true, startX: e.clientX, startY: e.clientY, startPanX: panX, startPanY: panY }
    e.preventDefault()
  }
  function onMouseMove(e: React.MouseEvent) {
    const m = mouseRef.current
    if (!m.dragging) return
    setPanX(m.startPanX + e.clientX - m.startX)
    setPanY(m.startPanY + e.clientY - m.startY)
  }
  function onMouseUp() { mouseRef.current.dragging = false }

  // ── Render ─────────────────────────────────────────────────────────────────
  const imgStyle: React.CSSProperties = {
    transform:  `scale(${scale}) rotate(${rotation}deg) translate(${panX / scale}px, ${panY / scale}px)`,
    transition: scale === 1 ? 'transform 0.2s ease' : 'none',
    cursor:     scale > 1 ? 'grab' : 'default',
    maxWidth:   '100%',
    maxHeight:  '100%',
    objectFit:  'contain',
    userSelect: 'none',
    WebkitUserSelect: 'none',
  }

  const viewer = (
    <div
      className="fixed inset-0 z-[200] flex flex-col bg-black select-none"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* ── Top bar ── */}
      <div className="flex items-center gap-3 px-4 py-3 bg-black/80 backdrop-blur-sm flex-shrink-0">
        <button
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center active:bg-white/20 text-white text-xl"
          aria-label="বন্ধ করুন"
        >✕</button>

        <div className="flex-1 min-w-0">
          <p className="text-white text-sm font-semibold truncate">
            {img.title ?? CAT_LABELS[img.category] ?? img.category}
          </p>
          {img.txnRef && (
            <p className="text-white/50 text-xs truncate">{img.txnRef}</p>
          )}
        </div>

        {total > 1 && (
          <span className="text-white/70 text-xs font-semibold bg-white/10 px-2.5 py-1 rounded-full flex-shrink-0">
            {idx + 1} / {total}
          </span>
        )}
      </div>

      {/* ── Image area ── */}
      <div
        ref={containerRef}
        className="flex-1 flex items-center justify-center overflow-hidden relative"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        {status === 'loading' && (
          <div className="text-center">
            <div className="w-10 h-10 border-4 border-white/30 border-t-white rounded-full animate-spin mx-auto mb-3" />
            <p className="text-white/60 text-sm">ছবি লোড হচ্ছে...</p>
          </div>
        )}

        {status === 'error' && (
          <div className="text-center px-8 max-w-sm">
            <p className="text-5xl mb-4">🖼️</p>
            <p className="text-white text-sm font-semibold mb-2 whitespace-pre-line leading-relaxed">
              {errorMsg(errorCode)}
            </p>
            <div className="flex flex-col gap-2 mt-4">
              <button
                onClick={retry}
                className="bg-white/10 text-white text-sm px-5 py-2 rounded-xl active:bg-white/20"
              >
                আবার চেষ্টা করুন
              </button>
              <a
                href={fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-300 text-xs underline py-1"
              >
                Google Drive-এ সরাসরি দেখুন ↗
              </a>
            </div>
            <p className="text-white/40 text-[10px] mt-4">
              সমস্যা চলতে থাকলে সুপার অ্যাডমিনের সঙ্গে যোগাযোগ করুন।
            </p>
          </div>
        )}

        {status === 'loaded' && src && (
          <img
            ref={imgRef}
            src={src}
            alt={img.title ?? CAT_LABELS[img.category] ?? 'ছবি'}
            style={imgStyle}
            draggable={false}
          />
        )}

        {/* ── Side nav arrows (desktop / tablet) ── */}
        {total > 1 && (
          <>
            <button
              onClick={goPrev}
              disabled={idx === 0}
              className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 text-white text-xl flex items-center justify-center disabled:opacity-20 active:bg-black/70 hidden sm:flex"
              aria-label="আগের ছবি"
            >‹</button>
            <button
              onClick={goNext}
              disabled={idx === total - 1}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 text-white text-xl flex items-center justify-center disabled:opacity-20 active:bg-black/70 hidden sm:flex"
              aria-label="পরের ছবি"
            >›</button>
          </>
        )}
      </div>

      {/* ── Bottom toolbar ── */}
      <div className="bg-black/80 backdrop-blur-sm px-4 py-3 flex items-center justify-between gap-2 flex-shrink-0">

        {/* Navigate (mobile) */}
        {total > 1 ? (
          <div className="flex gap-1">
            <button onClick={goPrev} disabled={idx === 0}
              className="w-9 h-9 rounded-full bg-white/10 text-white disabled:opacity-30 flex items-center justify-center active:bg-white/20 text-lg"
              aria-label="আগের ছবি">‹</button>
            <button onClick={goNext} disabled={idx === total - 1}
              className="w-9 h-9 rounded-full bg-white/10 text-white disabled:opacity-30 flex items-center justify-center active:bg-white/20 text-lg"
              aria-label="পরের ছবি">›</button>
          </div>
        ) : <div />}

        {/* Zoom + Rotate */}
        <div className="flex items-center gap-1">
          <ToolBtn onClick={zoomOut}    label="−"  title="জুম কমান"  disabled={scale <= 1} />
          <ToolBtn onClick={resetAll}   label="⟳"  title="রিসেট"     />
          <ToolBtn onClick={zoomIn}     label="+"  title="জুম বাড়ান" />
          <div className="w-px h-5 bg-white/20 mx-1" />
          <ToolBtn onClick={rotateLeft}  label="↺" title="বামে ঘোরান" />
          <ToolBtn onClick={rotateRight} label="↻" title="ডানে ঘোরান" />
        </div>

        {/* Open in Drive */}
        <a
          href={img.url}
          target="_blank"
          rel="noopener noreferrer"
          className="w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center active:bg-white/20 text-sm"
          title="Drive-এ খুলুন"
          aria-label="Google Drive-এ খুলুন"
        >↗</a>
      </div>

      {/* ── Thumbnail strip (when multiple images) ── */}
      {total > 1 && (
        <div className="bg-black/90 px-4 pb-2 flex gap-2 overflow-x-auto no-scrollbar flex-shrink-0">
          {images.map((im, i) => (
            <ThumbStrip
              key={i}
              image={im}
              active={i === idx}
              onClick={() => setIdx(i)}
            />
          ))}
        </div>
      )}
    </div>
  )

  return createPortal(viewer, document.body)
}

// ── Sub-components ────────────────────────────────────────────────────────────

function ToolBtn({ onClick, label, title, disabled }: {
  onClick: () => void; label: string; title: string; disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className="w-9 h-9 rounded-full bg-white/10 text-white text-sm font-bold flex items-center justify-center active:bg-white/25 disabled:opacity-30"
    >
      {label}
    </button>
  )
}

function ThumbStrip({ image, active, onClick }: {
  image: ViewerImage; active: boolean; onClick: () => void
}) {
  const [loaded, setLoaded] = useState(false)
  // Route through Worker proxy to avoid Android triggering Google account selector
  const thumbUrl = image.fileId
    ? `/api/drive-thumb?id=${image.fileId}&sz=w80`
    : null

  return (
    <button
      onClick={onClick}
      className={`flex-shrink-0 w-12 h-12 rounded-lg overflow-hidden border-2 transition-colors ${
        active ? 'border-white' : 'border-white/20'
      }`}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={image.title ?? ''}
          className={`w-full h-full object-cover transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
        />
      ) : (
        <div className="w-full h-full bg-white/10 flex items-center justify-center text-white/50 text-xs">📄</div>
      )}
    </button>
  )
}
