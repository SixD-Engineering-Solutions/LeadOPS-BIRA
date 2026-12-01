import { prisma } from '../prisma'
import { notifyUser } from './notify'

const CHECK_INTERVAL_MS = 15 * 60 * 1000

/**
 * Notify the assigned user for each lead whose most recent follow-up
 * (nextActionDate) has arrived or passed. Only the latest activity per lead
 * counts — same rule as GET /activities/follow-ups — so a lead that's
 * already been followed up on doesn't keep re-alerting on stale activities.
 * dueNotifiedAt marks an activity as already alerted so restarts/interval
 * ticks don't send the same reminder twice.
 */
export async function checkFollowUpReminders(): Promise<void> {
  const activities = await prisma.activity.findMany({
    where: { nextActionDate: { not: null }, lead: { deletedAt: null } },
    include: { lead: { select: { id: true, assignedToUserId: true, plant: { select: { plantName: true } } } } },
    orderBy: [{ leadId: 'asc' }, { activityDate: 'desc' }],
  })

  const latestByLead = new Map<string, (typeof activities)[number]>()
  for (const a of activities) if (!latestByLead.has(a.leadId)) latestByLead.set(a.leadId, a)

  const now = new Date()
  for (const activity of latestByLead.values()) {
    if (activity.dueNotifiedAt) continue
    if (activity.nextActionDate! > now) continue
    if (!activity.lead.assignedToUserId) continue

    await notifyUser(
      activity.lead.assignedToUserId,
      `Follow-up due: ${activity.lead.plant.plantName} — action needed`,
      activity.leadId,
    ).catch(err => console.error('notifyUser failed:', err.message))

    await prisma.activity.update({ where: { id: activity.id }, data: { dueNotifiedAt: now } })
  }
}

const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })

/**
 * Notify the assignee of every unfinished task whose deadline has passed.
 * deadlineNotifiedFor stores the deadline already alerted, so each deadline
 * alerts once and a task whose deadline is moved later is re-armed.
 */
export async function checkTaskReminders(): Promise<void> {
  const now = new Date()
  const tasks = await prisma.task.findMany({
    where: { deletedAt: null, status: { not: 'Done' }, deadline: { lte: now } },
    select: { id: true, title: true, deadline: true, assignedToUserId: true, deadlineNotifiedFor: true },
  })
  for (const task of tasks) {
    if (task.deadlineNotifiedFor?.getTime() === task.deadline.getTime()) continue
    await notifyUser(task.assignedToUserId, `Task overdue: "${task.title}" was due ${fmtDate(task.deadline)}`)
      .catch(err => console.error('notifyUser failed:', err.message))
    await prisma.task.update({ where: { id: task.id }, data: { deadlineNotifiedFor: task.deadline } })
  }
}

/**
 * Remind Accounts about every unpaid invoice that has reached its reminder
 * date: the expected next instalment (set when a part payment is logged) if
 * there is one, otherwise the invoice due date. Falls back to admins if no
 * active Accounts user exists, same as the billing hand-off.
 */
export async function checkInvoiceReminders(): Promise<void> {
  const now = new Date()
  const invoices = await prisma.invoice.findMany({
    where: { deletedAt: null, status: { notIn: ['Paid', 'Draft'] } },
    include: {
      payments: { where: { deletedAt: null }, select: { amountReceived: true } },
      project: { select: { workOrderNo: true, leadId: true } },
    },
  })
  const due = invoices
    .map(inv => ({ inv, remindOn: inv.nextPaymentDate ?? inv.dueDate }))
    .filter(({ inv, remindOn }) => remindOn && remindOn <= now && inv.reminderNotifiedFor?.getTime() !== remindOn.getTime())
  if (!due.length) return

  const accounts = await prisma.user.findMany({ where: { role: 'accounts', isActive: true }, select: { id: true } })
  const recipients = accounts.length ? accounts : await prisma.user.findMany({ where: { role: 'admin', isActive: true }, select: { id: true } })

  for (const { inv, remindOn } of due) {
    const paid = inv.payments.reduce((s, p) => s + Number(p.amountReceived), 0)
    const outstanding = Math.round((Number(inv.amount) - paid) * 100) / 100
    if (outstanding <= 0) continue
    const what = inv.nextPaymentDate ? 'Next payment due' : 'Payment overdue'
    const message = `${what}: ${inv.invoiceNumber} (${inv.project.workOrderNo}) — ₹${outstanding.toLocaleString('en-IN')} outstanding, due ${fmtDate(remindOn!)}`
    for (const r of recipients) {
      await notifyUser(r.id, message, inv.project.leadId).catch(err => console.error('notifyUser failed:', err.message))
    }
    await prisma.invoice.update({ where: { id: inv.id }, data: { reminderNotifiedFor: remindOn } })
  }
}

async function runReminderChecks(): Promise<void> {
  for (const [name, check] of [['checkFollowUpReminders', checkFollowUpReminders], ['checkTaskReminders', checkTaskReminders], ['checkInvoiceReminders', checkInvoiceReminders]] as const) {
    await check().catch(err => console.error(`${name} failed:`, err instanceof Error ? err.message : err))
  }
}

export function startFollowUpReminderJob(): void {
  void runReminderChecks()
  setInterval(() => void runReminderChecks(), CHECK_INTERVAL_MS)
}
