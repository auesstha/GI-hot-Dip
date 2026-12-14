import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../supabase'
import { useAuth } from '../contexts/AuthContext'

type Permission = 'default' | 'granted' | 'denied' | 'unsupported'

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw     = window.atob(base64)
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
}

export function usePushNotifications() {
  const { user } = useAuth()

  const supported = typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window

  const [permission,    setPermission]    = useState<Permission>(() => {
    if (!supported) return 'unsupported'
    return Notification.permission as Permission
  })
  const [isSubscribed,  setIsSubscribed]  = useState(false)
  const [loading,       setLoading]       = useState(false)

  // Check if already subscribed on mount
  useEffect(() => {
    if (!supported || !user) return
    navigator.serviceWorker.ready.then(async (reg) => {
      const sub = await reg.pushManager.getSubscription()
      setIsSubscribed(!!sub)
    }).catch(() => {})
  }, [supported, user])

  const subscribe = useCallback(async (): Promise<boolean> => {
    if (!supported || !user) return false

    // Public VAPID key — safe to hardcode (it is not a secret)
    const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
      ?? 'BCMfTLr9S2kIyvzxjKhwMLJPcec9mV2EBaYexsqochv8Uhmfsx7o0aHBMUxY5SPYJrny1ginWUIKTDCC5YMLv4Y'

    setLoading(true)
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      })

      const json   = sub.toJSON()
      const keys   = json.keys as { p256dh: string; auth: string }
      const { error } = await supabase.from('push_subscriptions').upsert(
        {
          user_id:    user.id,
          endpoint:   sub.endpoint,
          p256dh:     keys.p256dh,
          auth_key:   keys.auth,
          user_agent: navigator.userAgent.slice(0, 200),
        },
        { onConflict: 'user_id,endpoint' }
      )

      if (error) throw error
      setIsSubscribed(true)
      setPermission('granted')
      return true
    } catch (err) {
      console.error('Push subscribe failed:', err)
      return false
    } finally {
      setLoading(false)
    }
  }, [supported, user])

  const promptAndSubscribe = useCallback(async (): Promise<boolean> => {
    if (!supported) return false
    const result = await Notification.requestPermission()
    setPermission(result as Permission)
    if (result !== 'granted') return false
    return subscribe()
  }, [supported, subscribe])

  const unsubscribe = useCallback(async () => {
    if (!supported || !user) return
    setLoading(true)
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        await supabase.from('push_subscriptions')
          .delete()
          .eq('user_id', user.id)
          .eq('endpoint', sub.endpoint)
        await sub.unsubscribe()
      }
      setIsSubscribed(false)
    } finally {
      setLoading(false)
    }
  }, [supported, user])

  return { supported, permission, isSubscribed, loading, promptAndSubscribe, unsubscribe }
}
