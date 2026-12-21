import { Router, Response, NextFunction } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma'
import { Prisma } from '../generated/prisma/client'
import { authenticate, requireAdmin, AuthRequest } from '../middleware/authenticate'
import { getAccess, canAccessProject, canManageInvoices, invoiceScope, Access } from '../utils/access'
import { broadcastInvoiceUpdate } from '../services/notify'
import { nextInvoiceNumber, TX_OPTS } from '../utils/sequence'
import { sendError } from '../utils/errors'
import { syncLeadToPipeline, syncTrackerBestEffort } from '../utils/pipelineSync'
import { syncInvoiceToTracker } from '../utils/invoiceTrackerSync'
import { logActivity, invoiceSnapshot, invoiceLabel } from '../utils/auditLog'

type Db = typeof prisma | Prisma.TransactionClient

// Thrown from inside a $transaction callback to carry a specific, user-facing
// message back out (vs. the generic fallback the surrounding catch uses for
// anything else — a DB error, a constraint violation, etc).
export class ValidationError extends Error {}

const router = Router()
router.use(authenticate)

// Raising invoices and recording payments is the Accounts team's work (and admins').
// BD can see the invoices on their own projects, but not change them.
async function requireInvoiceWriter(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  if (!canManageInvoices(await getAccess(req.userId))) {
    sendError(res, 403, 'Invoices are managed by the Accounts team.')
    return
  }
  next()
}

export const INVOICE_STATUSES = ['Draft', 'Sent', 'Partially Paid', 'Paid', 'Overdue'] as const

const invoiceInclude = {
  project: { select: { id: true, workOrderNo: true, projectName: true, lead: { select: { id: true, expoCountry: true, expoName: true, plant: { select: { id: true, plantName: true, client: { select: { id: true, clientName: true } } } } } } } },
  payments: { where: { deletedAt: null }, orderBy: { paymentDate: 'desc' as const }, include: { recordedByUser: { select: { id: true, userName: true, email: true } } } },
  delays: { orderBy: { createdAt: 'desc' as const }, include: { recordedByUser: { select: { id: true, userName: true, email: true } } } },
  milestone: { select: { id: true, name: true, sortOrder: true } },
} as const

// Visibility (utils/access.ts invoiceScope): admins and Accounts see every invoice,
// BD only those on their own leads' projects — and BD read, never write.
async function findAccessibleInvoice(id: string, userId: string | undefined, access: Access) {
  return prisma.invoice.findFirst({
    where: { id, deletedAt: null, ...invoiceScope(access, userId) },
    include: invoiceInclude,
  })
}

// Sum of what's actually been paid on an invoice — voided (soft-deleted)
// payments don't count, same as everywhere else a voided payment is excluded.
// Takes a `db` client so it can be called with a `tx` from inside a
// transaction (needed wherever it must see a row lock taken in that same
// transaction) or with the plain `prisma` client otherwise.
async function totalPaid(db: Db, invoiceId: string): Promise<number> {
  const payments = await db.payment.findMany({ where: { invoiceId, deletedAt: null }, select: { amountReceived: true } })
  // amountReceived is a Decimal (exact storage) — convert to a plain number
  // here at the one place these get summed, rather than at every call site.
  // Decimal doesn't overload `+`, so leaving these as Decimal instances would
  // silently string-concatenate instead of adding.
  return payments.reduce((sum, p) => sum + Number(p.amountReceived), 0)
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

// A project can't be invoiced for more than its order — the value of the
// proposal it was won from. Locks the project row first, so two invoices
// raised at the same moment can't each see the same headroom and together
// go over (same reasoning as the payment lock below). Projects raised by hand
// without a proposal, or whose proposal has no value, have no limit.
// `excludeInvoiceId`: the invoice being edited, whose old amount is replaced.
export async function assertWithinOrderValue(tx: Prisma.TransactionClient, projectId: string, amount: number, excludeInvoiceId?: string) {
  await tx.$executeRaw`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`
  const project = await tx.project.findUnique({ where: { id: projectId }, select: { proposal: { select: { proposalNumber: true, value: true } } } })
  const orderValue = project?.proposal?.value != null ? Number(project.proposal.value) : null
  if (orderValue == null || orderValue <= 0) return
  const others = await tx.invoice.findMany({
    where: { projectId, deletedAt: null, ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}) },
    select: { amount: true },
  })
  const invoiced = Math.round(others.reduce((s, i) => s + Number(i.amount), 0) * 100) / 100
  const left = Math.max(0, Math.round((orderValue - invoiced) * 100) / 100)
  if (Math.round((invoiced + amount) * 100) / 100 > orderValue) {
    throw new ValidationError(
      left === 0
        ? `This project is fully invoiced — ${inr(invoiced)} of its ${inr(orderValue)} order (${project!.proposal!.proposalNumber}). If the order grew, raise the proposal's value first.`
        : `Only ${inr(left)} is left to invoice on this project (${inr(invoiced)} of its ${inr(orderValue)} order already invoiced). If the order grew, raise the proposal's value first.`,
    )
  }
}

// Recomputes status from what's actually been paid — Paid/Partially Paid are
// derived, never hand-set, so they can't drift out of sync with payments.
// Draft/Sent/Overdue stay manual (Overdue has no time-based auto-trigger —
// there's no background job in this app — so it's set by whoever notices).
// Doesn't sync to the Tracker itself — see the note on `syncInvoiceToTracker`
// below on why that's deliberately kept out of this (and every) transaction.
async function recomputeStatus(db: Db, invoiceId: string): Promise<void> {
  const invoice = await db.invoice.findUnique({ where: { id: invoiceId } })
  if (!invoice) return
  const paid = await totalPaid(db, invoiceId)
  // paid can now drop back to 0 (voiding the last payment on an invoice), not
  // just rise — if that leaves a derived state (Paid/Partially Paid) with
  // nothing behind it, fall back to Sent rather than leaving it stuck. A
  // manual state (Draft/Sent/Overdue) with paid=0 is untouched either way.
  const wasDerived = invoice.status === 'Paid' || invoice.status === 'Partially Paid'
  const nextStatus =
    paid >= Number(invoice.amount) ? 'Paid' :
    paid > 0 ? 'Partially Paid' :
    wasDerived ? 'Sent' :
    invoice.status
  if (nextStatus !== invoice.status) {
    await db.invoice.update({ where: { id: invoiceId }, data: { status: nextStatus } })
  }
}


// GET /invoices?projectId=xxx
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const access = await getAccess(req.userId)
  const projectId = req.query.projectId ? String(req.query.projectId) : undefined
  const invoices = await prisma.invoice.findMany({
    where: {
      deletedAt: null,
      ...(projectId ? { projectId } : {}),
      ...invoiceScope(access, req.userId),
    },
    include: invoiceInclude,
    orderBy: { createdAt: 'desc' },
  })
  res.json({ invoices })
})

router.get('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const access = await getAccess(req.userId)
  const invoice = await findAccessibleInvoice(String(req.params.id), req.userId, access)
  if (!invoice) {
    sendError(res, 404, 'Invoice not found.')
    return
  }
  res.json({ invoice })
})

// POST /invoices
const createSchema = z.object({
  projectId: z.string().min(1),
  amount: z.coerce.number().positive('Amount must be greater than 0.'),
  invoiceDate: z.coerce.date().optional(),
  dueDate: z.coerce.date().optional(),
})

router.post('/', requireInvoiceWriter, async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = createSchema.safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid invoice data.')
    return
  }
  const d = parse.data
  const access = await getAccess(req.userId)
  const project = await canAccessProject(d.projectId, req.userId, access)
  if (!project) {
    sendError(res, 404, 'Project not found.')
    return
  }
  if (project.billingMode === 'milestones') {
    sendError(res, 400, 'This project is billed by milestone — its invoices are raised when each milestone is submitted (Projects → Billing milestones).')
    return
  }
  try {
    // Reserving the invoice number and creating the row together — see the
    // same reasoning in projects.ts/proposals.ts.
    const invoice = await prisma.$transaction(async tx => {
      await assertWithinOrderValue(tx, d.projectId, d.amount)
      const invoiceNumber = await nextInvoiceNumber(tx, d.invoiceDate ?? new Date())
      const created = await tx.invoice.create({
        data: {
          invoiceNumber,
          projectId: d.projectId,
          amount: d.amount,
          invoiceDate: d.invoiceDate ?? null,
          dueDate: d.dueDate ?? null,
          createdByUserId: req.userId!,
        },
        include: invoiceInclude,
      })
      return created
    }, TX_OPTS)
    // Adds it to the Tracker's Invoice Register and sector summary, and moves
    // the lead's Pipeline row to the Invoice stage. After the transaction,
    // not inside it.
    await syncTrackerBestEffort(() => syncInvoiceToTracker(prisma, invoice.id))
    await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, project.leadId))
    broadcastInvoiceUpdate(invoice.id)
    await logActivity({ userId: req.userId, entity: 'invoice', entityId: invoice.id, label: invoiceLabel(invoice), leadId: project.leadId, action: 'created', after: invoiceSnapshot(invoice) })
    res.status(201).json({ invoice })
  } catch (e) {
    sendError(res, 400, e instanceof ValidationError ? e.message : 'Could not create invoice.')
  }
})

// PATCH /invoices/:id — manual edits (amount/dates/status). A hand-set status
// (including Paid/Partially Paid) is overwritten again the moment a payment
// is logged or the amount changes, since `recomputeStatus` always wins once
// real payment data disagrees with it — but until then, a hand-set Paid is
// still treated as genuinely paid for the Tracker sync (see syncInvoiceToTracker).
const updateSchema = z.object({
  amount: z.coerce.number().positive().optional(),
  invoiceDate: z.coerce.date().nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
})

router.patch('/:id', requireInvoiceWriter, async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = updateSchema.safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, 'Invalid update data.')
    return
  }
  const access = await getAccess(req.userId)
  const existing = await findAccessibleInvoice(String(req.params.id), req.userId, access)
  if (!existing) {
    sendError(res, 404, 'Invoice not found.')
    return
  }

  const d = parse.data
  const data: Record<string, unknown> = {}
  if (d.amount) data.amount = d.amount
  if ('invoiceDate' in d) data.invoiceDate = d.invoiceDate
  if ('dueDate' in d) data.dueDate = d.dueDate
  if (d.status) data.status = d.status

  try {
    const invoice = await prisma.$transaction(async tx => {
      if (d.amount) await assertWithinOrderValue(tx, existing.projectId, d.amount, existing.id)
      await tx.invoice.update({ where: { id: existing.id }, data })
      // Amount changed → what's already been paid may no longer cover it (or
      // now covers it in full), so the derived Paid/Partially Paid state
      // can't be trusted until it's recomputed against the new amount — this
      // takes priority over (and can overwrite) a `status` sent in the same
      // request. Same transaction as the update, so a status left stale by a
      // crash mid-request isn't possible.
      if ('amount' in data) await recomputeStatus(tx, existing.id)
      return tx.invoice.findUnique({ where: { id: existing.id }, include: invoiceInclude })
    }, TX_OPTS)
    if (invoice) {
      // Whatever's now current — either just recomputed from real payments,
      // or (a bare status change, e.g. the dropdown) hand-set directly with
      // no payment math to re-derive. After the transaction, not inside it.
      await syncTrackerBestEffort(() => syncInvoiceToTracker(prisma, existing.id))
      // The lead's Pipeline row shows this invoice's status ("Invoice:Paid").
      await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, invoice.project.lead.id))
      await logActivity({ userId: req.userId, entity: 'invoice', entityId: invoice.id, label: invoiceLabel(invoice), leadId: invoice.project.lead.id, action: 'updated', before: invoiceSnapshot(existing), after: invoiceSnapshot(invoice) })
    }
    broadcastInvoiceUpdate(existing.id)
    res.json({ invoice })
  } catch (e) {
    sendError(res, 400, e instanceof ValidationError ? e.message : 'Could not update invoice.')
  }
})

// POST /invoices/:id/payments — log a payment, then recompute the invoice's status.
const paymentSchema = z.object({
  amountReceived: z.coerce.number().positive('Amount received must be greater than 0.'),
  paymentDate: z.coerce.date().optional(),
  notes: z.string().optional(),
  // When the next instalment is expected — Accounts is reminded on this date.
  nextPaymentDate: z.coerce.date().nullable().optional(),
})

router.post('/:id/payments', requireInvoiceWriter, async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = paymentSchema.safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid payment data.')
    return
  }
  const access = await getAccess(req.userId)
  const existing = await findAccessibleInvoice(String(req.params.id), req.userId, access)
  if (!existing) {
    sendError(res, 404, 'Invoice not found.')
    return
  }
  const d = parse.data
  try {
    const invoice = await prisma.$transaction(async tx => {
      // Lock the invoice row for the rest of this transaction — a second,
      // near-simultaneous payment on the *same* invoice has to wait here
      // until this one commits or rolls back, instead of reading the same
      // "remaining balance" this one just read and both passing the
      // overpayment check below. Without this lock, two concurrent requests
      // under Postgres's default READ COMMITTED isolation could each see the
      // pre-payment balance and together overpay the invoice — the row lock
      // is what actually closes that race; the check on its own wouldn't.
      await tx.$executeRaw`SELECT id FROM invoices WHERE id = ${existing.id} FOR UPDATE`

      // Re-read what's paid now that the lock is held — `existing.payments`
      // was fetched before the lock, so it could already be stale.
      const alreadyPaid = await totalPaid(tx, existing.id)
      const remaining = Math.round((Number(existing.amount) - alreadyPaid) * 100) / 100
      // Reject rather than silently allow an overpayment — simplest safe
      // default for money data; a genuine overpayment (bank charges,
      // rounding, a client paying extra) is rare enough that requiring the
      // amount be corrected first is preferable to the invoice silently
      // reporting the wrong total.
      if (d.amountReceived > remaining) {
        throw new ValidationError(`Amount received (${d.amountReceived}) exceeds the remaining balance (${remaining}). Void or correct an existing payment first if this is wrong.`)
      }

      // A part payment leaves money to collect, so say when — that date is what
      // Accounts gets reminded on. A payment that clears the invoice needs none.
      if (d.amountReceived < remaining && !d.nextPaymentDate) {
        throw new ValidationError('This is a part payment — enter when the next payment is due.')
      }

      await tx.payment.create({
        data: {
          invoiceId: existing.id,
          amountReceived: d.amountReceived,
          paymentDate: d.paymentDate ?? new Date(),
          notes: d.notes?.trim() || null,
          recordedByUserId: req.userId!,
        },
      })
      await recomputeStatus(tx, existing.id)
      // Fully paid → nothing left to chase. Otherwise remember when the next
      // instalment is due (only if one was given — a bare payment keeps the old date).
      const fresh = await tx.invoice.findUnique({ where: { id: existing.id }, select: { status: true } })
      if (fresh?.status === 'Paid') await tx.invoice.update({ where: { id: existing.id }, data: { nextPaymentDate: null } })
      else if (d.nextPaymentDate !== undefined) await tx.invoice.update({ where: { id: existing.id }, data: { nextPaymentDate: d.nextPaymentDate } })
      return tx.invoice.findUnique({ where: { id: existing.id }, include: invoiceInclude })
    }, TX_OPTS)
    if (invoice) {
      await syncTrackerBestEffort(() => syncInvoiceToTracker(prisma, existing.id))
      await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, invoice.project.lead.id))
      await logActivity({
        userId: req.userId, entity: 'invoice', entityId: invoice.id, label: invoiceLabel(invoice), leadId: invoice.project.lead.id, action: 'payment',
        summary: `${inr(d.amountReceived)} received${d.paymentDate ? ` on ${d.paymentDate.toISOString().slice(0, 10)}` : ''}`,
        before: invoiceSnapshot(existing), after: invoiceSnapshot(invoice),
      })
    }
    broadcastInvoiceUpdate(existing.id)
    res.status(201).json({ invoice })
  } catch (e) {
    if (e instanceof ValidationError) {
      sendError(res, 400, e.message)
      return
    }
    sendError(res, 400, 'Could not record payment.')
  }
})

// POST /invoices/:id/missed-payment — the payment wasn't received by its due
// date (the next-payment date, else the invoice due date). Accounts must say
// why and when it's now expected; that new date is what they're reminded on
// next, and the reason stays on the invoice as a record.
const missedSchema = z.object({
  reason: z.string({ message: 'Please give the reason the payment was not received.' }).trim().min(3, 'Please give the reason the payment was not received (at least 3 characters).'),
  nextPaymentDate: z.coerce.date({ message: 'Enter when the payment is now expected.' }),
})
const isoDay = (d: Date) => d.toISOString().slice(0, 10)

router.post('/:id/missed-payment', requireInvoiceWriter, async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = missedSchema.safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid data.')
    return
  }
  const access = await getAccess(req.userId)
  const existing = await findAccessibleInvoice(String(req.params.id), req.userId, access)
  if (!existing) {
    sendError(res, 404, 'Invoice not found.')
    return
  }
  const d = parse.data
  try {
    const invoice = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT id FROM invoices WHERE id = ${existing.id} FOR UPDATE`
      const fresh = await tx.invoice.findUniqueOrThrow({ where: { id: existing.id } })
      const missed = fresh.nextPaymentDate ?? fresh.dueDate
      const outstanding = Number(fresh.amount) - (await totalPaid(tx, existing.id))
      if (fresh.status === 'Paid' || fresh.status === 'Draft' || outstanding <= 0 || !missed || isoDay(missed) > isoDay(new Date())) {
        throw new ValidationError('This invoice has no missed payment date to explain.')
      }
      if (isoDay(d.nextPaymentDate) <= isoDay(missed) || isoDay(d.nextPaymentDate) < isoDay(new Date())) {
        throw new ValidationError('The new expected payment date must be after the missed date and not in the past.')
      }
      await tx.paymentDelay.create({
        data: { invoiceId: existing.id, missedDate: missed, reason: d.reason, newDate: d.nextPaymentDate, recordedByUserId: req.userId! },
      })
      await tx.invoice.update({ where: { id: existing.id }, data: { nextPaymentDate: d.nextPaymentDate } })
      return tx.invoice.findUnique({ where: { id: existing.id }, include: invoiceInclude })
    }, TX_OPTS)
    if (invoice) {
      await logActivity({
        userId: req.userId, entity: 'invoice', entityId: invoice.id, label: invoiceLabel(invoice), leadId: invoice.project.lead.id, action: 'payment missed',
        summary: `Payment due ${isoDay(existing.nextPaymentDate ?? existing.dueDate ?? new Date())} not received — "${d.reason}". Now expected ${isoDay(d.nextPaymentDate)}`,
      })
    }
    broadcastInvoiceUpdate(existing.id)
    res.status(201).json({ invoice })
  } catch (e) {
    sendError(res, 400, e instanceof ValidationError ? e.message : 'Could not save the reason.')
  }
})

// DELETE /invoices/:id/payments/:paymentId — admin-only. Voids (soft-deletes)
// a wrongly-entered payment, same pattern as everywhere else — the row (and
// who recorded it) stays for the audit trail, it just stops counting toward
// what's been paid. Correcting an amount is void-and-re-enter, not edit in
// place, so there's always a record that a correction happened.
router.delete('/:id/payments/:paymentId', requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  const invoiceId = String(req.params.id)
  const paymentId = String(req.params.paymentId)
  const payment = await prisma.payment.findFirst({ where: { id: paymentId, invoiceId, deletedAt: null } })
  if (!payment) {
    sendError(res, 404, 'Payment not found.')
    return
  }
  const before = await prisma.invoice.findUnique({ where: { id: invoiceId } })
  const invoice = await prisma.$transaction(async tx => {
    await tx.payment.update({ where: { id: paymentId }, data: { deletedAt: new Date() } })
    await recomputeStatus(tx, invoiceId)
    return tx.invoice.findUnique({ where: { id: invoiceId }, include: invoiceInclude })
  }, TX_OPTS)
  if (invoice) {
    await syncTrackerBestEffort(() => syncInvoiceToTracker(prisma, invoiceId))
    await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, invoice.project.lead.id))
    await logActivity({
      userId: req.userId, entity: 'invoice', entityId: invoice.id, label: invoiceLabel(invoice), leadId: invoice.project.lead.id, action: 'payment voided',
      summary: `${inr(Number(payment.amountReceived))} payment voided`,
      before: before ? invoiceSnapshot(before) : null, after: invoiceSnapshot(invoice),
    })
  }
  broadcastInvoiceUpdate(invoiceId)
  res.json({ invoice })
})

// DELETE /invoices/:id — admin-only soft delete, same pattern as leads/tasks/proposals/projects.
router.delete('/:id', requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  const existing = await prisma.invoice.findFirst({ where: { id: String(req.params.id), deletedAt: null }, include: invoiceInclude })
  if (!existing) {
    sendError(res, 404, 'Invoice not found.')
    return
  }
  await prisma.$transaction([
    prisma.invoice.update({ where: { id: existing.id }, data: { deletedAt: new Date() } }),
    // A milestone whose invoice is deleted goes back to planned, so it can be submitted again.
    prisma.projectMilestone.updateMany({ where: { invoiceId: existing.id }, data: { invoiceId: null, submittedAt: null, submittedByUserId: null } }),
  ])
  await logActivity({ userId: req.userId, entity: 'invoice', entityId: existing.id, label: invoiceLabel(existing), leadId: existing.project.lead.id, action: 'deleted', summary: `${inr(Number(existing.amount))} invoice` })
  // Takes it back out of the Tracker's Invoice Register and sector summary.
  await syncTrackerBestEffort(() => syncInvoiceToTracker(prisma, existing.id))
  // If that was the lead's only invoice, its Pipeline row drops back to the
  // Working Project stage.
  const project = await prisma.project.findUnique({ where: { id: existing.projectId }, select: { leadId: true } })
  if (project) await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, project.leadId))
  broadcastInvoiceUpdate(existing.id)
  res.json({ message: 'Invoice deleted.' })
})

export default router
