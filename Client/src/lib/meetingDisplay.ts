import type { Meeting } from './api'

// The meeting lifecycle, in order. The last three end it without a meeting.
export const MEETING_STATUSES = ['Identified', 'Intro sent', 'Scheduled', 'Done', 'Follow-up', 'Closed', 'Not available', 'Cancelled'] as const
export const MEETING_TYPES = ['Booth visit', 'In-person', 'Call / message', 'Virtual call'] as const
const ENDED = ['Closed', 'Not available', 'Cancelled']

const STYLES: Record<string, string> = {
  Identified: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
  'Intro sent': 'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/50',
  Scheduled: 'bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-500/20 dark:text-violet-200 dark:border-violet-500/50',
  Done: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/50',
  'Follow-up': 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/50',
  Closed: 'bg-teal-100 text-teal-700 border-teal-200 dark:bg-teal-500/20 dark:text-teal-200 dark:border-teal-500/50',
  'Not available': 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/50',
  Cancelled: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/50',
}
export const meetingStatusStyle = (s: string | null | undefined) => STYLES[s ?? ''] ?? STYLES.Identified
export const isMeetingOpen = (m: Meeting) => !ENDED.includes(m.status)
export const isMeetingUpcoming = (m: Meeting) => isMeetingOpen(m) && m.status !== 'Done' && !!m.scheduledAt && new Date(m.scheduledAt).getTime() >= Date.now() - 86_400_000
