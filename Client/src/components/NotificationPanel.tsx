import { useState } from 'react'
import type { Notification } from '../lib/api'
import { describe, groupNotifications, timeAgo, KIND_ICON, KIND_TONE } from '../lib/notificationDisplay'
import type { Kind } from '../lib/notificationDisplay'
import { ErrorBanner } from './ErrorBanner'
import { EmptyState } from './EmptyState'

// The dropdown under the bell: unread count, All / Unread tabs, alerts grouped
// by day with a coloured icon for the kind of alert, a headline and the detail.
// Clicking an alert marks it read. (The live stream and the data live in NotificationBell.)

const Icon = ({ d, className = 'h-4 w-4' }: { d: string; className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
)

export function KindTile({ kind, size = 'md' }: { kind: Kind; size?: 'sm' | 'md' }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-xl ${size === 'sm' ? 'h-7 w-7' : 'h-9 w-9'} ${KIND_TONE[kind]}`}>
      <Icon d={KIND_ICON[kind]} className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-[18px] w-[18px]'} />
    </span>
  )
}

export function NotificationPanel({ notifications, loadError, onRetry, onMarkRead, onMarkAllRead, onClearAll }: {
  notifications: Notification[]
  loadError: string | null
  onRetry: () => void
  onMarkRead: (id: string) => void
  onMarkAllRead: () => void
  onClearAll: () => void
}) {
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [confirmClear, setConfirmClear] = useState(false)
  const unread = notifications.filter(n => !n.isRead).length
  const shown = tab === 'unread' ? notifications.filter(n => !n.isRead) : notifications
  const groups = groupNotifications(shown)

  const tabCls = (on: boolean) => `relative px-1 pb-2 text-[13px] font-semibold outline-none transition focus-visible:text-orange-600 ${on
    ? 'text-gray-900 after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-orange-500 dark:text-gray-100'
    : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'}`

  return (
    <div
      role="dialog"
      aria-label="Notifications"
      className="fade-in fixed inset-x-3 top-16 z-30 overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-xl shadow-gray-900/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem] dark:border-gray-800 dark:bg-gray-900 dark:shadow-black/40"
    >
      <div className="px-4 pt-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">Notifications</h2>
            {unread > 0 && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-bold text-orange-700 dark:bg-orange-500/20 dark:text-orange-300">{unread} new</span>}
          </div>
          <button
            type="button"
            onClick={onMarkAllRead}
            disabled={unread === 0}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-orange-600 outline-none transition hover:bg-orange-50 focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-default disabled:text-gray-300 disabled:hover:bg-transparent dark:text-orange-400 dark:hover:bg-orange-500/10 dark:disabled:text-gray-600"
          >
            <Icon d="M5 13l4 4L19 7" className="h-3.5 w-3.5" />
            Mark all read
          </button>
        </div>
        <div className="mt-2.5 flex gap-5 border-b border-gray-100 dark:border-gray-800" role="tablist" aria-label="Show">
          <button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')} className={tabCls(tab === 'all')}>All</button>
          <button type="button" role="tab" aria-selected={tab === 'unread'} onClick={() => setTab('unread')} className={tabCls(tab === 'unread')}>
            Unread{unread > 0 && <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-600 dark:bg-gray-800 dark:text-gray-300">{unread}</span>}
          </button>
        </div>
      </div>

      <div className="max-h-[min(30rem,calc(100vh-11rem))] overflow-y-auto overscroll-contain">
        {loadError ? (
          <ErrorBanner message={loadError} onRetry={onRetry} />
        ) : groups.length === 0 ? (
          <EmptyState
            compact
            icon={tab === 'unread' && notifications.length > 0 ? 'check' : 'bell'}
            title={tab === 'unread' && notifications.length > 0 ? 'No unread notifications' : 'You’re all caught up'}
            message={tab === 'unread' && notifications.length > 0 ? 'Everything has been read.' : 'Lead assignments, tasks, payments and follow-up reminders will show up here.'}
          />
        ) : (
          groups.map(({ group, items }) => (
            <section key={group} aria-label={group}>
              <h3 className="sticky top-0 z-10 bg-gray-50/95 px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400 backdrop-blur dark:bg-gray-900/95 dark:text-gray-500">{group}</h3>
              <ul>
                {items.map(n => {
                  const d = describe(n.message)
                  return (
                    <li key={n.id} className="group relative border-b border-gray-50 last:border-b-0 dark:border-gray-800/70">
                      <button
                        type="button"
                        onClick={() => !n.isRead && onMarkRead(n.id)}
                        aria-label={`${d.title}. ${d.detail}${n.isRead ? '' : ' (unread — click to mark read)'}`}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left outline-none transition focus-visible:bg-gray-50 hover:bg-gray-50 dark:hover:bg-gray-800/60 dark:focus-visible:bg-gray-800/60 ${n.isRead ? '' : 'bg-orange-50/50 dark:bg-orange-500/[0.06]'}`}
                      >
                        {!n.isRead && <span className="absolute inset-y-0 left-0 w-[3px] bg-orange-500" aria-hidden="true" />}
                        <KindTile kind={d.kind} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className={`truncate text-sm ${n.isRead ? 'font-medium text-gray-700 dark:text-gray-300' : 'font-bold text-gray-900 dark:text-gray-100'}`}>{d.title}</span>
                            <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-gray-400 dark:text-gray-500">
                              {timeAgo(n.createdAt)}
                              {!n.isRead && <span className="h-2 w-2 rounded-full bg-orange-500" aria-hidden="true" />}
                            </span>
                          </span>
                          <span className={`mt-0.5 line-clamp-3 break-words text-[13px] leading-snug ${n.isRead ? 'text-gray-500 dark:text-gray-500' : 'text-gray-600 dark:text-gray-300'}`} title={d.detail}>{d.detail}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      {notifications.length > 0 && !loadError && (
        <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50/60 px-4 py-2 dark:border-gray-800 dark:bg-gray-900">
          {confirmClear ? (
            <>
              <span className="text-xs text-gray-600 dark:text-gray-300">Delete all {notifications.length} notifications?</span>
              <span className="flex items-center gap-1">
                <button type="button" onClick={() => setConfirmClear(false)} className="rounded-lg px-2 py-1 text-xs font-semibold text-gray-500 outline-none hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-orange-300 dark:hover:bg-gray-800">Cancel</button>
                <button type="button" onClick={() => { setConfirmClear(false); onClearAll() }} className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 outline-none hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-300 dark:text-rose-400 dark:hover:bg-rose-500/10">Delete all</button>
              </span>
            </>
          ) : (
            <>
              <span className="text-[11px] text-gray-400 dark:text-gray-500">{notifications.length} {notifications.length === 1 ? 'notification' : 'notifications'}</span>
              <button type="button" onClick={() => setConfirmClear(true)} className="rounded-lg px-2 py-1 text-xs font-semibold text-gray-500 outline-none transition hover:bg-gray-100 hover:text-gray-700 focus-visible:ring-2 focus-visible:ring-orange-300 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200">Clear all</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
