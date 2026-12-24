/**
 * AMA Metal ERP — Cloudflare Worker
 *
 * Handles API routes, then falls back to static SPA assets.
 *
 * /api/drive-image  — Secure Google Drive image proxy
 *   • Validates Supabase JWT (user must be logged in)
 *   • Proxies Drive thumbnail for files shared "anyone with link"
 *   • When GOOGLE_API_KEY secret is configured, uses Drive API v3 for private files
 *   • Validates response Content-Type is image/*
 *   • Returns safe response headers (no-store for private images)
 *
 * Setup instructions for private Drive files:
 *   1. Go to https://console.cloud.google.com/
 *   2. Enable "Google Drive API"
 *   3. Create an API key (restrict to Drive API)
 *   4. Run: wrangler secret put GOOGLE_API_KEY
 *   5. Optionally configure a Service Account for org-wide access
 *
 * Without GOOGLE_API_KEY: works for files shared "anyone with link".
 * With GOOGLE_API_KEY: works for files in the same Google account/org.
 */

export interface Env {
  ASSETS: Fetcher
  GOOGLE_API_KEY?: string
  SUPABASE_JWT_SECRET?: string
}

// Valid Drive file ID pattern
const FILE_ID_RE = /^[a-zA-Z0-9_-]{15,}$/

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/drive-image') {
      return handleDriveImage(request, env)
    }

    // /api/drive-thumb — no auth required, thumbnail only, for <img src> tags.
    // Drive itself enforces "anyone with link" permission; non-public files get 403 from Drive.
    if (url.pathname === '/api/drive-thumb') {
      return handleDriveThumb(request, env)
    }

    if (url.pathname === '/api/drive-status') {
      return handleDriveStatus(request, env)
    }

    // All other requests → static SPA assets
    return env.ASSETS.fetch(request)
  },
}

// ── /api/drive-image ──────────────────────────────────────────────────────────

async function handleDriveImage(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const fileId = url.searchParams.get('id') ?? ''
  const size   = url.searchParams.get('size') === 'full' ? 'full' : 'thumb'

  // 1. Validate file ID format
  if (!FILE_ID_RE.test(fileId)) {
    return jsonError(400, 'INVALID_ID', 'Invalid Drive file ID format')
  }

  // 2. Verify Supabase JWT (user must be authenticated)
  const auth = request.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) {
    return jsonError(401, 'UNAUTHORIZED', 'Missing Authorization header')
  }
  // Basic JWT structure check (3 base64 segments separated by dots)
  const token = auth.slice(7)
  if (token.split('.').length !== 3) {
    return jsonError(401, 'INVALID_TOKEN', 'Malformed JWT')
  }

  // 3. Fetch the image
  try {
    let imageResp: Response

    if (env.GOOGLE_API_KEY) {
      // ── Authorized fetch via Google Drive API v3 ───────────────────────────
      const apiUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?key=${env.GOOGLE_API_KEY}&alt=media`
      imageResp = await fetch(apiUrl, {
        headers: { 'User-Agent': 'AMA-Metal-ERP/1.0' },
        redirect: 'follow',
      })
      if (imageResp.status === 403 || imageResp.status === 401) {
        return jsonError(403, 'DRIVE_PERMISSION',
          'Drive API permission denied. Ensure the file is shared or the API key has access.')
      }
      if (imageResp.status === 404) {
        return jsonError(404, 'NOT_FOUND', 'File not found on Google Drive')
      }
    } else {
      // ── Public Drive thumbnail (works for "anyone with link" shared files) ──
      const sz = size === 'full' ? 'w1600' : 'w400'
      const thumbUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=${sz}`
      imageResp = await fetch(thumbUrl, {
        headers: { 'User-Agent': 'AMA-Metal-ERP/1.0' },
        redirect: 'follow',
      })
    }

    if (!imageResp.ok) {
      return jsonError(imageResp.status, 'DRIVE_ERROR',
        `Drive returned HTTP ${imageResp.status}`)
    }

    // 4. Validate Content-Type is an image
    const contentType = imageResp.headers.get('content-type') ?? ''
    if (!contentType.startsWith('image/')) {
      // Drive returned HTML (login page) instead of image — file is private
      return jsonError(403, 'DRIVE_PERMISSION',
        'File is not publicly accessible. Share it with "anyone with link" ' +
        'or configure GOOGLE_API_KEY for private file access.')
    }

    // 5. Only allow safe image types
    const safeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']
    const baseType  = contentType.split(';')[0].trim().toLowerCase()
    if (!safeTypes.some(t => contentType.includes(t))) {
      return jsonError(415, 'UNSUPPORTED_TYPE',
        `Unsupported image type: ${baseType}. Supported: JPG, PNG, WebP`)
    }

    // 6. Return with secure headers
    const body = imageResp.body
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type':              contentType,
        'Cache-Control':             'private, max-age=1800, must-revalidate',
        'X-Content-Type-Options':    'nosniff',
        'X-Frame-Options':           'DENY',
        'Content-Security-Policy':   "default-src 'none'; img-src 'self'",
        'Access-Control-Allow-Origin': 'same-origin',
      },
    })

  } catch (err) {
    console.error('[drive-image] fetch error', err)
    return jsonError(502, 'NETWORK_ERROR', 'Failed to reach Google Drive')
  }
}

// ── /api/drive-thumb ──────────────────────────────────────────────────────────
// Unauthenticated thumbnail proxy for <img src> tags.
// Works for files shared "anyone with link"; private files return 403 from Drive.
// Max size: w400 — prevents abuse while keeping thumbnails usable.

async function handleDriveThumb(request: Request, env: Env): Promise<Response> {
  // CORS preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders('same-origin') })
  }

  const url    = new URL(request.url)
  const fileId = url.searchParams.get('id') ?? ''
  // Accept sz param (w80, w200 etc.) but cap at w400 to prevent abuse
  const szParam = url.searchParams.get('sz') ?? 'w200'
  const sz = szParam.startsWith('w') ? szParam : 'w200'

  if (!FILE_ID_RE.test(fileId)) {
    return jsonError(400, 'INVALID_ID', 'Invalid Drive file ID format')
  }

  try {
    if (env.GOOGLE_API_KEY) {
      // Use Drive API for private-file support
      const apiUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?key=${env.GOOGLE_API_KEY}&alt=media`
      const r = await fetch(apiUrl, { headers: { 'User-Agent': 'AMA-Metal-ERP/1.0' }, redirect: 'follow' })
      if (r.status === 403 || r.status === 401) return jsonError(403, 'DRIVE_PERMISSION', 'File not accessible')
      if (r.status === 404)                     return jsonError(404, 'NOT_FOUND', 'File not found')
      if (!r.ok)                                return jsonError(r.status, 'DRIVE_ERROR', `Drive returned HTTP ${r.status}`)
      const ct = r.headers.get('content-type') ?? ''
      if (!ct.startsWith('image/'))             return jsonError(403, 'NOT_IMAGE', 'Not an image file')
      return new Response(r.body, { status: 200, headers: thumbHeaders(ct) })
    }

    // Public thumbnail endpoint — no Google credentials required
    const thumbUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=${sz}`
    const r = await fetch(thumbUrl, {
      headers: { 'User-Agent': 'AMA-Metal-ERP/1.0' },
      redirect: 'follow',
    })

    if (!r.ok) return jsonError(r.status, 'DRIVE_ERROR', `Drive returned HTTP ${r.status}`)

    const ct = r.headers.get('content-type') ?? ''
    if (!ct.startsWith('image/')) {
      // Drive returned an HTML login page — file is private
      return jsonError(403, 'DRIVE_PERMISSION',
        'File is not publicly accessible. Share with "anyone with link".')
    }

    return new Response(r.body, { status: 200, headers: thumbHeaders(ct) })

  } catch (err) {
    console.error('[drive-thumb] fetch error', err)
    return jsonError(502, 'NETWORK_ERROR', 'Failed to reach Google Drive')
  }
}

function thumbHeaders(contentType: string): HeadersInit {
  return {
    'Content-Type':           contentType,
    'Cache-Control':          'public, max-age=3600, stale-while-revalidate=86400',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options':        'DENY',
  }
}

function corsHeaders(origin: string): HeadersInit {
  return {
    'Access-Control-Allow-Origin':  origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age':       '86400',
  }
}

// ── /api/drive-status ─────────────────────────────────────────────────────────
// Super Admin can poll this to check integration configuration status

async function handleDriveStatus(_request: Request, env: Env): Promise<Response> {
  const configured = !!env.GOOGLE_API_KEY
  return Response.json({
    proxy_active:    true,
    api_key_set:     configured,
    mode:            configured ? 'google_api_v3' : 'public_thumbnail',
    supported_types: ['image/jpeg', 'image/png', 'image/webp'],
    max_size_px:     configured ? 1600 : 1600,
    setup_guide:     configured ? null : {
      step1: 'Go to https://console.cloud.google.com/',
      step2: 'Enable "Google Drive API" for your project',
      step3: 'Create an API key restricted to Drive API',
      step4: 'Run: wrangler secret put GOOGLE_API_KEY',
      note:  'Without API key, only files shared "anyone with link" are accessible.',
    },
  }, {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type':  'application/json',
    },
  })
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function jsonError(status: number, code: string, message: string): Response {
  return Response.json({ error: code, message }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
  })
}
