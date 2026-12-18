import { useEffect, useRef, useState } from 'react'
import { api, getToken, BASE_URL, LEAD_SYNC_EVENT, TASK_SYNC_EVENT, ACTIVITY_SYNC_EVENT, PROPOSAL_SYNC_EVENT, PROJECT_SYNC_EVENT, INVOICE_SYNC_EVENT, NOTIFICATION_EVENT } from '../lib/api'
import type { Notification } from '../lib/api'
import { NotificationPanel, KindTile } from './NotificationPanel'
import { describe } from '../lib/notificationDisplay'
import { useEscapeStack } from '../lib/useEscapeStack'

const bellPath = 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9'

export default function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const [toasts, setToasts] = useState<Notification[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const unread = notifications.filter(n => !n.isRead).length

  // Initial load.
  function loadNotifications() {
    api<{ notifications: Notification[] }>('/notifications', { auth: true })
      .then(({ notifications }) => { setNotifications(notifications); setLoadError(null) })
      .catch(e => setLoadError(e instanceof Error ? e.message : 'Failed to load notifications.'))
  }
  useEffect(loadNotifications, [])

  // Live stream — pushes a new notification the instant the backend creates one.
  useEffect(() => {
    let es: EventSource | null = null
    let retryTimer: ReturnType<typeof setTimeout>
    let cancelled = false

    function connect() {
      if (cancelled) return
      const token = getToken()
      if (!token) {
        // No token yet (e.g. it's still being acquired asynchronously) — keep
        // checking instead of giving up, or the live stream never starts.
        retryTimer = setTimeout(connect, 1000)
        return
      }
      es = new EventSource(`${BASE_URL}/notifications/stream?token=${encodeURIComponent(token)}`)
      es.onmessage = ev => {
        const n = JSON.parse(ev.data) as Notification
        setNotifications(prev => [n, ...prev])
        setToasts(prev => [...prev, n])
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== n.id)), 6000)
        if (n.leadId) window.dispatchEvent(new CustomEvent(LEAD_SYNC_EVENT, { detail: { leadId: n.leadId } }))
        window.dispatchEvent(new Event(NOTIFICATION_EVENT))
      }
      // Public "a lead changed" ping — sent to every connected user (not just
      // whoever it's personally about), so any open leads list stays in sync
      // with creates/updates/deletes made by anyone, not only ones assigned to us.
      es.addEventListener('lead-update', ev => {
        const { leadId } = JSON.parse((ev as MessageEvent).data) as { leadId: string }
        window.dispatchEvent(new CustomEvent(LEAD_SYNC_EVENT, { detail: { leadId } }))
      })
      es.addEventListener('task-update', ev => {
        const { taskId } = JSON.parse((ev as MessageEvent).data) as { taskId: string }
        window.dispatchEvent(new CustomEvent(TASK_SYNC_EVENT, { detail: { taskId } }))
      })
      es.addEventListener('activity-update', ev => {
        const { leadId } = JSON.parse((ev as MessageEvent).data) as { leadId: string }
        window.dispatchEvent(new CustomEvent(ACTIVITY_SYNC_EVENT, { detail: { leadId } }))
      })
      es.addEventListener('proposal-update', ev => {
        const { proposalId } = JSON.parse((ev as MessageEvent).data) as { proposalId: string }
        window.dispatchEvent(new CustomEvent(PROPOSAL_SYNC_EVENT, { detail: { proposalId } }))
      })
      es.addEventListener('project-update', ev => {
        const { projectId } = JSON.parse((ev as MessageEvent).data) as { projectId: string }
        window.dispatchEvent(new CustomEvent(PROJECT_SYNC_EVENT, { detail: { projectId } }))
      })
      es.addEventListener('invoice-update', ev => {
        const { invoiceId } = JSON.parse((ev as MessageEvent).data) as { invoiceId: string }
        window.dispatchEvent(new CustomEvent(INVOICE_SYNC_EVENT, { detail: { invoiceId } }))
      })
      es.onerror = () => {
        es?.close()
        if (!cancelled) retryTimer = setTimeout(connect, 3000)
      }
    }
    connect()

    return () => {
      cancelled = true
      clearTimeout(retryTimer)
      es?.close()
    }
  }, [])

  useEscapeStack(() => setOpen(false), open)

  // Close dropdown on outside click.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  async function markRead(id: string) {
    setNotifications(prev => prev.map(n => (n.id === id ? { ...n, isRead: true } : n)))
    try { await api(`/notifications/${id}/read`, { method: 'PATCH', auth: true }) } catch { /* best-effort */ }
  }

  async function markAllRead() {
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })))
    try { await api('/notifications/read-all', { method: 'POST', auth: true }) } catch { /* best-effort */ }
  }

  async function clearAll() {
    setNotifications([])
    try { await api('/notifications', { method: 'DELETE', auth: true }) } catch { /* best-effort */ }
  }

  return (
    <>
      <div ref={rootRef} className="relative">
        <button
          onClick={() => setOpen(o => !o)}
          aria-label="Notifications"
          className="relative rounded-xl border border-gray-200 bg-white p-2 text-gray-500 transition hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
            <path strokeLinecap="round" strokeLinejoin="round" d={bellPath} />
          </svg>
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>

        {open && (
          <NotificationPanel
            notifications={notifications}
            loadError={loadError}
            onRetry={loadNotifications}
            onMarkRead={markRead}
            onMarkAllRead={markAllRead}
            onClearAll={clearAll}
          />
        )}
      </div>

      {/* toast pop-ups */}
      <div className="pointer-events-none fixed right-3 top-20 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-2 sm:right-6" role="status" aria-live="polite">
        {/* the open panel already lists a new alert, so no pop-up over it */}
        {!open && toasts.map(t => {
          const d = describe(t.message)
          return (
            <div key={t.id} className="fade-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-gray-200/80 bg-white p-3.5 shadow-xl shadow-gray-900/10 dark:border-gray-800 dark:bg-gray-900 dark:shadow-black/40">
              <KindTile kind={d.kind} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-gray-900 dark:text-gray-100">{d.title}</p>
                <p className="mt-0.5 line-clamp-3 break-words text-[13px] leading-snug text-gray-600 dark:text-gray-300">{d.detail}</p>
              </div>
              <button type="button" aria-label="Dismiss" onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))} className="-mr-1 -mt-1 rounded-lg p-1 text-gray-300 outline-none hover:bg-gray-100 hover:text-gray-500 focus-visible:ring-2 focus-visible:ring-orange-300 dark:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-400">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}
