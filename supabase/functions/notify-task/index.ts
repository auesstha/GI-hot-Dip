// Supabase Edge Function — notify-task
// Receives a task event and sends Web Push notifications to the assigned user.
// Deploy: supabase functions deploy notify-task
//
// Required secrets (set via: supabase secrets set KEY=value):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Minimal VAPID / Web Push sender (no npm:web-push — Deno compatible)
// Uses the WebCrypto API built into Deno.
async function buildVapidHeaders(endpoint: string) {
  const sub  = Deno.env.get('VAPID_SUBJECT')  ?? 'mailto:admin@example.com'
  const pub  = Deno.env.get('VAPID_PUBLIC_KEY')  ?? ''
  const priv = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''

  if (!pub || !priv) return null

  // Build JWT manually
  const audience = new URL(endpoint).origin
  const header   = btoa(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
  const payload  = btoa(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 86400, sub }))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')

  const data = new TextEncoder().encode(`${header}.${payload}`)

  // Import private key
  const rawPriv = Uint8Array.from(atob(priv.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8', rawPriv,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, ['sign']
  ).catch(() => null)

  if (!cryptoKey) return null

  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, data)
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')

  const jwt = `${header}.${payload}.${sigB64}`

  return {
    'Authorization': `vapid t=${jwt},k=${pub}`,
    'Content-Type':  'application/json',
    'TTL':           '86400',
  }
}

const TYPE_LABEL: Record<string, string> = {
  general:            'সাধারণ',
  shop_visit:         'শপ ভিজিট',
  follow_up:          'ফলো-আপ',
  payment_collection: 'পেমেন্ট',
  reminder:           'রিমাইন্ডার',
}

const STATUS_LABEL: Record<string, string> = {
  pending:     'অপেক্ষমাণ',
  in_progress: 'চলছে',
  done:        'সম্পন্ন',
  cancelled:   'বাতিল',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const { task_id, event, user_id } = await req.json()

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    // Fetch task details
    const { data: task } = await supabase
      .from('tasks')
      .select('title, task_type, due_date, status, party:parties(name)')
      .eq('id', task_id)
      .single()

    if (!task) return new Response('task not found', { status: 404, headers: CORS })

    // Fetch push subscriptions for the user
    const { data: subs } = await supabase
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth_key')
      .eq('user_id', user_id)

    if (!subs || subs.length === 0) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })

    // Build notification text
    const typeLabel = TYPE_LABEL[task.task_type] ?? task.task_type
    let title = 'AMA Metal'
    let body  = task.title

    if (event === 'assigned') {
      title = `নতুন কাজ — ${typeLabel}`
      body  = `${task.title}${task.party?.name ? ` (${task.party.name})` : ''} · ${task.due_date}`
    } else if (event === 'status_changed') {
      title = 'কাজ আপডেট'
      body  = `"${task.title}" এখন ${STATUS_LABEL[task.status] ?? task.status}`
    } else if (event === 'due_reminder') {
      title = 'আজকের কাজ'
      body  = `"${task.title}" আজই সম্পন্ন করুন`
    }

    const pushPayload = JSON.stringify({
      title,
      body,
      icon:  '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag:   `task-${task_id}`,
      data:  { url: `/tasks/${task_id}` },
    })

    let sent = 0, failed = 0
    const staleIds: string[] = []

    for (const sub of subs) {
      const headers = await buildVapidHeaders(sub.endpoint)
      if (!headers) { failed++; continue }

      try {
        const res = await fetch(sub.endpoint, {
          method: 'POST',
          headers,
          body: pushPayload,
        })

        if (res.status === 201 || res.status === 200) {
          sent++
        } else if (res.status === 410 || res.status === 404) {
          staleIds.push(sub.id)
          failed++
        } else {
          failed++
        }
      } catch {
        failed++
      }
    }

    // Remove stale subscriptions
    if (staleIds.length > 0) {
      await supabase.from('push_subscriptions').delete().in('id', staleIds)
    }

    return new Response(JSON.stringify({ sent, failed }), { headers: CORS })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: CORS })
  }
})
