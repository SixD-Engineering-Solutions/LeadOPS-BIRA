import type { Notification } from './api'

// How a notification is shown: the server sends one plain sentence, so the
// kind of alert, a short headline and the detail are worked out from its
// wording. A sentence this doesn't recognise still shows, as a plain
// "Notification" with the whole text.

export type Kind = 'payment' | 'milestone' | 'billing' | 'followup' | 'task' | 'overdue' | 'lead' | 'tracker' | 'sync' | 'other'
export type Described = { kind: Kind; title: string; detail: string }

const RULES: { re: RegExp; kind: Kind; title: string; detail?: (m: RegExpMatchArray) => string }[] = [
  { re: /^Payment overdue: (.+)$/s, kind: 'payment', title: 'Payment overdue', detail: m => m[1] },
  { re: /^Next payment due: (.+)$/s, kind: 'payment', title: 'Next payment due', detail: m => m[1] },
  { re: /: milestone "[^"]*" submitted/, kind: 'milestone', title: 'Milestone submitted' },
  { re: /is completed — ready for invoicing/, kind: 'billing', title: 'Ready for invoicing' },
  { re: /^Follow-up due: (.+?) — action needed/s, kind: 'followup', title: 'Follow-up due', detail: m => m[1] },
  { re: /^Task overdue: (.+)$/s, kind: 'overdue', title: 'Task overdue', detail: m => m[1] },
  { re: /^(?:New task assigned|You've been assigned a task): (.+)$/s, kind: 'task', title: 'New task', detail: m => m[1] },
  { re: /^You've been assigned (?:a new lead|a lead): (.+)$/s, kind: 'lead', title: 'Lead assigned', detail: m => m[1] },
  { re: /asked you to approve a change/, kind: 'tracker', title: 'Change to approve' },
  { re: /^Your change to .* was approved/s, kind: 'tracker', title: 'Change approved' },
  { re: /^Your change to .* was declined/s, kind: 'tracker', title: 'Change declined' },
  { re: /^The sync from the SharePoint/, kind: 'sync', title: 'Sheet sync failed' },
]

export function describe(message: string): Described {
  for (const r of RULES) {
    const m = message.match(r.re)
    if (m) return { kind: r.kind, title: r.title, detail: r.detail ? r.detail(m) : message }
  }
  return { kind: 'other', title: 'Notification', detail: message }
}

// Tile colour (background + icon) for each kind.
export const KIND_TONE: Record<Kind, string> = {
  payment: 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
  milestone: 'bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300',
  billing: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  followup: 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  overdue: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  task: 'bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
  lead: 'bg-orange-100 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300',
  tracker: 'bg-teal-100 text-teal-600 dark:bg-teal-500/15 dark:text-teal-300',
  sync: 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
  other: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
}

// Outline icon paths (24×24, stroke).
export const KIND_ICON: Record<Kind, string> = {
  payment: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  milestone: 'M5 21V4m0 0h11l-2 4 2 4H5',
  billing: 'M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z',
  followup: 'M3 5a2 2 0 012-2h1.5a1 1 0 01.97.757l.9 3.6a1 1 0 01-.27.95L6.7 9.8a11 11 0 005.5 5.5l.99-1.4a1 1 0 011.05-.39l3.6.9a1 1 0 01.76.97V17a2 2 0 01-2 2h-1C8.82 19 3 13.18 3 6V5z',
  overdue: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  task: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
  lead: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  tracker: 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5zm0 5h18M9 10v11',
  sync: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
  other: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
}

export function timeAgo(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

// Today / Yesterday / Earlier, by calendar day (not by 24-hour windows).
export type Group = 'Today' | 'Yesterday' | 'Earlier'
export function groupOf(iso: string, now = new Date()): Group {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const t = new Date(iso).getTime()
  return t >= start ? 'Today' : t >= start - 86_400_000 ? 'Yesterday' : 'Earlier'
}

export function groupNotifications(list: Notification[], now = new Date()): { group: Group; items: Notification[] }[] {
  const out: { group: Group; items: Notification[] }[] = []
  for (const g of ['Today', 'Yesterday', 'Earlier'] as const) {
    const items = list.filter(n => groupOf(n.createdAt, now) === g)
    if (items.length) out.push({ group: g, items })
  }
  return out
}
