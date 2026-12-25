/**
 * Supabase Edge Function: backup-trigger
 *
 * Triggered by the Backup Center UI to:
 *   1. Create a backup_log entry
 *   2. Dispatch a GitHub Actions workflow_dispatch event
 *   3. Return the log ID for status polling
 *
 * Deploy: supabase functions deploy backup-trigger
 *
 * Required secrets (supabase secrets set KEY=value):
 *   GITHUB_TOKEN          — Personal access token with repo:workflow scope (auesstha account)
 *   GITHUB_OWNER          — auesstha
 *   GITHUB_REPO           — GI-hot-Dip
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    // Auth: must be super_admin
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } }
    )

    // Verify caller is super_admin
    const { data: { user }, error: authErr } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    )
    if (authErr || !user) return json({ error: 'Invalid token' }, 401)

    const { data: profile } = await supabase
      .from('profiles')
      .select('role, status')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'super_admin' || profile?.status !== 'active') {
      return json({ error: 'Only Super Admin can trigger backups' }, 403)
    }

    // Parse request body
    const body = await req.json().catch(() => ({}))
    const triggerType = body.trigger_type || 'manual'
    const notes       = body.notes        || ''

    // Create backup_log entry
    const appVersion = Deno.env.get('APP_VERSION') || 'unknown'
    const { data: logEntry, error: logErr } = await supabase
      .from('backup_log')
      .insert({
        trigger_type:  triggerType,
        triggered_by:  user.id,
        status:        'running',
        app_version:   appVersion,
        notes:         notes,
      })
      .select()
      .single()

    if (logErr) return json({ error: `Failed to create log: ${logErr.message}` }, 500)

    // Dispatch GitHub Actions workflow
    const githubToken = Deno.env.get('GITHUB_TOKEN')
    const githubOwner = Deno.env.get('GITHUB_OWNER') || 'auesstha'
    const githubRepo  = Deno.env.get('GITHUB_REPO')  || 'GI-hot-Dip'

    if (githubToken) {
      const dispatchRes = await fetch(
        `https://api.github.com/repos/${githubOwner}/${githubRepo}/actions/workflows/daily-backup.yml/dispatches`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${githubToken}`,
            'Accept':        'application/vnd.github+json',
            'Content-Type':  'application/json',
          },
          body: JSON.stringify({
            ref: 'main',
            inputs: {
              trigger_type: triggerType,
              notes:        notes,
            },
          }),
        }
      )

      if (!dispatchRes.ok) {
        const dispatchErr = await dispatchRes.text()
        // Update log as failed but still return log ID
        await supabase.from('backup_log').update({
          status:        'failed',
          completed_at:  new Date().toISOString(),
          error_message: `GitHub dispatch failed: ${dispatchErr}`,
        }).eq('id', logEntry.id)

        return json({
          success: false,
          log_id: logEntry.id,
          error: `GitHub Actions dispatch failed: ${dispatchErr}`,
          message: 'Backup log created but workflow dispatch failed. Check GitHub PAT permissions.',
        }, 500)
      }
    } else {
      // No GitHub token — update log as incomplete
      await supabase.from('backup_log').update({
        status:        'failed',
        completed_at:  new Date().toISOString(),
        error_message: 'GITHUB_TOKEN secret not configured in Edge Function',
      }).eq('id', logEntry.id)
    }

    return json({
      success:      true,
      log_id:       logEntry.id,
      trigger_type: triggerType,
      message:      githubToken
        ? 'Backup workflow dispatched — check status in Backup History'
        : 'Backup log created but GITHUB_TOKEN not configured',
    })

  } catch (err) {
    console.error('backup-trigger error:', err)
    return json({ error: err instanceof Error ? err.message : String(err) }, 500)
  }
})

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}
