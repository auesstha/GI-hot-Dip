/**
 * NotificationCenter — permission-aware alert panel
 *
 * Pulls alert conditions from live DB without a dedicated notifications table:
 *   • Pending rates (v_pending_rates count)
 *   • Pending approval transactions (for super_admin)
 *   • Tasks due today / overdue
 *   • Negative stock items (v_product_stock)
 *   • Overdue customer balances (v_customer_ledger)
 *
 * Read state stored per-user in localStorage.
 */
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router'
import { supabase } from '../supabase'
import { useAuth } from '../contexts/AuthContext'

interface Alert {
  id: string
  type: 'rate' | 'approval' | 'task' | 'stock' | 'payment'
  title: string
  body: string
  path: string
  color: string
  icon: string
}

function readKey(userId: string) { return `notif_read_${userId}` }
function loadRead(userId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(readKey(userId)) ?? '[]')) }
  catch { return new Set() }
}
function saveRead(userId: string, ids: Set<string>) {
  localStorage.setItem(readKey(userId), JSON.stringify([...ids]))
}

interface Props {
  open: boolean
  onClose: () => void
  onUnreadChange: (count: number) => void
}

export default function NotificationCenter({ open, onClose, onUnreadChange }: Props) {
  const { profile, hasAnyPermission } = useAuth()
  const navigate = useNavigate()
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [loading, setLoading] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(new Set())

  const isAdmin = profile?.role === 'super_admin' || profile?.role === 'admin'
  const isSuperAdmin = profile?.role === 'super_admin'

  // Load read state from localStorage on mount
  useEffect(() => {
    if (profile?.id) setReadIds(loadRead(profile.id))
  }, [profile?.id])

  const fetchAlerts = useCallback(async () => {
    if (!profile) return
    setLoading(true)
    const newAlerts: Alert[] = []

    await Promise.allSettled([
      // ── Pending rates ────────────────────────────────────────────
      (async () => {
        if (!hasAnyPermission('cashbook')) return
        const { count } = await supabase
          .from('v_pending_rates')
          .select('id', { count: 'exact', head: true })
        if ((count ?? 0) > 0) {
          newAlerts.push({
            id: 'pending_rates',
            type: 'rate',
            title: `${count} টি রেট নির্ধারণ বাকি`,
            body: 'লেনদেনে রেট এখনো দেওয়া হয়নি — P&L সঠিক হবে না।',
            path: '/stock/pending-rates',
            color: 'bg-orange-100 border-orange-300',
            icon: '⏳',
          })
        }
      })(),

      // ── Pending approval transactions (super_admin only) ─────────
      (async () => {
        if (!isSuperAdmin) return
        const { count } = await supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending_approval')
          .eq('is_deleted', false)
        if ((count ?? 0) > 0) {
          newAlerts.push({
            id: 'pending_approval',
            type: 'approval',
            title: `${count} টি লেনদেন অনুমোদনের অপেক্ষায়`,
            body: 'অনুমোদন না হওয়া পর্যন্ত হিসাবে যোগ হবে না।',
            path: '/admin/approvals',
            color: 'bg-red-100 border-red-300',
            icon: '🔔',
          })
        }
      })(),

      // ── Tasks due today or overdue ────────────────────────────────
      (async () => {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
        const { count } = await supabase
          .from('tasks')
          .select('id', { count: 'exact', head: true })
          .or(`assigned_to.eq.${profile.id},created_by.eq.${profile.id}`)
          .lte('due_date', today)
          .not('status', 'eq', 'completed')
          .not('status', 'eq', 'cancelled')
        if ((count ?? 0) > 0) {
          newAlerts.push({
            id: 'tasks_due',
            type: 'task',
            title: `${count} টি কাজের সময়সীমা অতিক্রান্ত`,
            body: 'নির্ধারিত সময়সীমার মধ্যে সম্পন্ন হয়নি।',
            path: '/tasks',
            color: 'bg-yellow-100 border-yellow-300',
            icon: '✅',
          })
        }
      })(),

      // ── Negative stock items ──────────────────────────────────────
      (async () => {
        if (!hasAnyPermission('stock')) return
        const { count } = await supabase
          .from('v_product_stock')
          .select('product_id', { count: 'exact', head: true })
          .lt('factory_stock', 0)
        if ((count ?? 0) > 0) {
          newAlerts.push({
            id: 'negative_stock',
            type: 'stock',
            title: `${count} টি পণ্যের স্টক ঋণাত্মক`,
            body: 'স্টক শূন্যের নিচে গেছে — ডেটা যাচাই করুন।',
            path: '/stock/products',
            color: 'bg-purple-100 border-purple-300',
            icon: '📦',
          })
        }
      })(),

      // ── Overdue supplier payments (admin only) ────────────────────
      (async () => {
        if (!isAdmin || !hasAnyPermission('suppliers')) return
        const { count } = await supabase
          .from('v_supplier_ledger')
          .select('party_id', { count: 'exact', head: true })
          .gt('balance', 0)
        if ((count ?? 0) > 0) {
          newAlerts.push({
            id: 'supplier_dues',
            type: 'payment',
            title: `${count} জন সাপ্লায়ারের বকেয়া আছে`,
            body: 'সরবরাহকারীকে পেমেন্ট বাকি।',
            path: '/ledger/suppliers',
            color: 'bg-blue-100 border-blue-300',
            icon: '🏪',
          })
        }
      })(),
    ])

    setAlerts(newAlerts)
    setLoading(false)
  }, [profile, hasAnyPermission, isAdmin, isSuperAdmin])

  // Fetch on open
  useEffect(() => {
    if (open) fetchAlerts()
  }, [open, fetchAlerts])

  // Update unread count whenever alerts or readIds change
  useEffect(() => {
    const unread = alerts.filter(a => !readIds.has(a.id)).length
    onUnreadChange(unread)
  }, [alerts, readIds, onUnreadChange])

  function markAllRead() {
    if (!profile?.id) return
    const all = new Set([...readIds, ...alerts.map(a => a.id)])
    setReadIds(all)
    saveRead(profile.id, all)
  }

  function handleAlertClick(alert: Alert) {
    if (!profile?.id) return
    const updated = new Set([...readIds, alert.id])
    setReadIds(updated)
    saveRead(profile.id, updated)
    onClose()
    navigate(alert.path)
  }

  const unreadCount = alerts.filter(a => !readIds.has(a.id)).length

  if (!open) return null

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 z-[70]"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-[75] bg-white dark:bg-gray-900 rounded-t-3xl shadow-2xl max-h-[80vh] flex flex-col">
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 bg-gray-300 dark:bg-gray-600 rounded-full" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 dark:border-gray-700">
          <div>
            <h2 className="font-bold text-gray-900 dark:text-white text-base">বিজ্ঞপ্তি</h2>
            {unreadCount > 0 && (
              <p className="text-xs text-gray-500 dark:text-gray-400">{unreadCount} টি নতুন</p>
            )}
          </div>
          <div className="flex items-center gap-3">
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                className="text-xs text-blue-600 dark:text-blue-400 font-medium"
              >
                সব পড়া হিসেবে চিহ্নিত করুন
              </button>
            )}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center"
            >
              <svg className="w-4 h-4 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : alerts.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-3xl mb-2">✅</p>
              <p className="text-sm text-gray-500 dark:text-gray-400">সব ঠিক আছে — কোনো সতর্কতা নেই</p>
            </div>
          ) : (
            alerts.map(alert => {
              const isRead = readIds.has(alert.id)
              return (
                <button
                  key={alert.id}
                  onClick={() => handleAlertClick(alert)}
                  className={`w-full text-left border rounded-2xl px-4 py-3.5 flex items-start gap-3 press ${alert.color} ${isRead ? 'opacity-60' : ''}`}
                >
                  <span className="text-xl flex-shrink-0 mt-0.5">{alert.icon}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-sm text-gray-800 leading-tight">{alert.title}</p>
                      {!isRead && (
                        <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">{alert.body}</p>
                  </div>
                  <svg className="w-4 h-4 text-gray-400 flex-shrink-0 mt-1" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                  </svg>
                </button>
              )
            })
          )}
        </div>

        {/* Refresh button */}
        <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-700">
          <button
            onClick={fetchAlerts}
            disabled={loading}
            className="w-full h-10 rounded-xl bg-gray-100 dark:bg-gray-700 text-sm text-gray-600 dark:text-gray-300 font-medium disabled:opacity-50"
          >
            {loading ? 'আপডেট হচ্ছে…' : 'পুনরায় লোড করুন'}
          </button>
        </div>
      </div>
    </>
  )
}
