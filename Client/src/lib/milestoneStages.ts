import type { MilestoneRow } from './api'
import { BADGE_TONES } from './statusStyles'
import { daysFromToday } from './relativeTime'

// Where a milestone stands, in the order work moves: planned → due soon /
// overdue (not submitted yet) → submitted: awaiting payment → paid.
export const STAGES = ['Overdue', 'Due soon', 'Planned', 'Payment overdue', 'Awaiting payment', 'Paid'] as const
export type Stage = (typeof STAGES)[number]
export const DUE_SOON_DAYS = 7

export const STAGE_TONES: Record<Stage, string> = {
  Overdue: BADGE_TONES.rose, 'Due soon': BADGE_TONES.amber, Planned: BADGE_TONES.gray,
  'Payment overdue': BADGE_TONES.rose, 'Awaiting payment': BADGE_TONES.sky, Paid: BADGE_TONES.emerald,
}

export const paidOf = (m: MilestoneRow) => (m.invoice?.payments ?? []).reduce((s, p) => s + p.amountReceived, 0)
export const outstandingOf = (m: MilestoneRow) => (m.invoice ? Math.max(0, m.invoice.amount - paidOf(m)) : 0)
export const payDueOf = (m: MilestoneRow) => m.invoice?.nextPaymentDate ?? m.invoice?.dueDate ?? null
export const achieved = (m: MilestoneRow) => !!m.submittedAt
export const clientOf = (m: MilestoneRow) => m.project.lead?.plant?.client?.clientName ?? m.project.lead?.plant?.plantName ?? null

export function stageOf(m: MilestoneRow): Stage {
  if (m.submittedAt) {
    if (m.invoice && outstandingOf(m) <= 0) return 'Paid'
    const due = payDueOf(m)
    return due && daysFromToday(due) < 0 ? 'Payment overdue' : 'Awaiting payment'
  }
  if (!m.expectedDate) return 'Planned'
  const d = daysFromToday(m.expectedDate)
  return d < 0 ? 'Overdue' : d <= DUE_SOON_DAYS ? 'Due soon' : 'Planned'
}
