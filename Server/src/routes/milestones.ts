import { Router, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma'
import { authenticate, AuthRequest } from '../middleware/authenticate'
import { getAccess, projectScope } from '../utils/access'
import { broadcastInvoiceUpdate, broadcastProjectUpdate } from '../services/notify'
import { notifyMilestoneSubmitted } from '../services/billingHandoff'
import { nextSequenceNumber, TX_OPTS } from '../utils/sequence'
import { sendError } from '../utils/errors'
import { syncLeadToPipeline, syncTrackerBestEffort } from '../utils/pipelineSync'
import { syncInvoiceToTracker } from '../utils/invoiceTrackerSync'
import { logActivity, invoiceSnapshot, invoiceLabel, projectLabel } from '../utils/auditLog'
import { assertWithinOrderValue, ValidationError } from './invoices'

// Milestone billing: a project marked billingMode = 'milestones' is billed in
// several submissions. Each milestone has its own amount; submitting one raises
// its invoice (a Draft) and tells Accounts to collect that payment. A project
// left on 'single' never touches this and keeps the original flow — one invoice
// once the project is completed. Planning and submitting milestones is BD's (and
// admins'); Accounts only see them, and own the invoice from then on.

const router = Router({ mergeParams: true })
router.use(authenticate)

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const projectInclude = {
  lead: { select: { id: true, plant: { select: { id: true, plantName: true, client: { select: { id: true, clientName: true } } } } } },
  proposal: { select: { proposalNumber: true, value: true } },
} as const

export const milestoneSelect = { id: true, name: true, amount: true, expectedDate: true, sortOrder: true, submittedAt: true, invoiceId: true, invoice: { select: { id: true, invoiceNumber: true, status: true } } } as const
const listMilestones = (projectId: string) => prisma.projectMilestone.findMany({ where: { projectId, deletedAt: null }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: milestoneSelect })

// The project, if this person can see it; `write` also requires them to be BD/admin
// and the project to be milestone-billed.
async function loadProject(req: AuthRequest, res: Response, write: boolean) {
  const access = await getAccess(req.userId)
  const project = await prisma.project.findFirst({ where: { id: String(req.params.projectId), deletedAt: null, ...projectScope(access, req.userId) }, include: projectInclude })
  if (!project) { sendError(res, 404, 'Project not found.'); return null }
  if (write) {
    if (access.accounts) { sendError(res, 403, 'Milestones are submitted by the project team — Accounts raise and collect the invoice.'); return null }
    if (project.billingMode !== 'milestones') { sendError(res, 400, 'Turn on milestone billing for this project first.'); return null }
  }
  return project
}

// The planned milestones can't add up to more than the order.
async function assertPlanFitsOrder(project: { id: string; proposal: { value: unknown } | null }, extra: number, excludeId?: string) {
  const order = project.proposal?.value != null ? Number(project.proposal.value) : null
  if (order == null || order <= 0) return
  const others = await prisma.projectMilestone.findMany({ where: { projectId: project.id, deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { amount: true } })
  const planned = others.reduce((s, m) => s + Number(m.amount), 0)
  if (Math.round((planned + extra) * 100) / 100 > order) {
    throw new ValidationError(`Milestones would total ${inr(planned + extra)}, more than the ${inr(order)} order. ${inr(Math.max(0, order - planned))} is left to plan.`)
  }
}

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const project = await loadProject(req, res, false)
  if (!project) return
  res.json({ billingMode: project.billingMode, milestones: await listMilestones(project.id) })
})

const baseSchema = z.object({
  name: z.string({ message: 'Milestone name is required.' }).trim().min(1, 'Milestone name is required.').max(120),
  amount: z.coerce.number({ message: 'Amount is required.' }).positive('Amount must be greater than 0.'),
  expectedDate: z.coerce.date().nullable().optional(),
})

router.post('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = baseSchema.safeParse(req.body)
  if (!parse.success) { sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid milestone.'); return }
  const project = await loadProject(req, res, true)
  if (!project) return
  const d = parse.data
  try {
    await assertPlanFitsOrder(project, d.amount)
    const last = await prisma.projectMilestone.aggregate({ where: { projectId: project.id, deletedAt: null }, _max: { sortOrder: true } })
    await prisma.projectMilestone.create({ data: { projectId: project.id, name: d.name, amount: d.amount, expectedDate: d.expectedDate ?? null, sortOrder: (last._max.sortOrder ?? -1) + 1 } })
    await logActivity({ userId: req.userId, entity: 'project', entityId: project.id, label: projectLabel(project), leadId: project.leadId, action: 'updated', summary: `Milestone "${d.name}" added — ${inr(d.amount)}` })
    broadcastProjectUpdate(project.id)
    res.status(201).json({ milestones: await listMilestones(project.id) })
  } catch (e) {
    sendError(res, 400, e instanceof ValidationError ? e.message : 'Could not add the milestone.')
  }
})

router.patch('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = baseSchema.partial().safeParse(req.body)
  if (!parse.success) { sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid milestone.'); return }
  const project = await loadProject(req, res, true)
  if (!project) return
  const m = await prisma.projectMilestone.findFirst({ where: { id: String(req.params.id), projectId: project.id, deletedAt: null } })
  if (!m) { sendError(res, 404, 'Milestone not found.'); return }
  if (m.submittedAt) { sendError(res, 400, 'This milestone is already submitted and invoiced — change the invoice instead.'); return }
  const d = parse.data
  try {
    if (d.amount != null) await assertPlanFitsOrder(project, d.amount, m.id)
    await prisma.projectMilestone.update({ where: { id: m.id }, data: { ...(d.name != null ? { name: d.name } : {}), ...(d.amount != null ? { amount: d.amount } : {}), ...('expectedDate' in d ? { expectedDate: d.expectedDate ?? null } : {}) } })
    broadcastProjectUpdate(project.id)
    res.json({ milestones: await listMilestones(project.id) })
  } catch (e) {
    sendError(res, 400, e instanceof ValidationError ? e.message : 'Could not update the milestone.')
  }
})

router.delete('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const project = await loadProject(req, res, true)
  if (!project) return
  const m = await prisma.projectMilestone.findFirst({ where: { id: String(req.params.id), projectId: project.id, deletedAt: null } })
  if (!m) { sendError(res, 404, 'Milestone not found.'); return }
  if (m.submittedAt) { sendError(res, 400, 'This milestone is already submitted and invoiced, so it can’t be removed.'); return }
  await prisma.projectMilestone.update({ where: { id: m.id }, data: { deletedAt: new Date() } })
  await logActivity({ userId: req.userId, entity: 'project', entityId: project.id, label: projectLabel(project), leadId: project.leadId, action: 'updated', summary: `Milestone "${m.name}" removed` })
  broadcastProjectUpdate(project.id)
  res.json({ milestones: await listMilestones(project.id) })
})

// POST /projects/:projectId/milestones/:id/submit — the submission happened:
// raise this milestone's invoice (Draft, for the milestone's amount) and tell Accounts.
router.post('/:id/submit', async (req: AuthRequest, res: Response): Promise<void> => {
  const project = await loadProject(req, res, true)
  if (!project) return
  try {
    const { invoice, milestone } = await prisma.$transaction(async tx => {
      // Lock the milestone so a double click can't raise two invoices.
      await tx.$executeRaw`SELECT id FROM project_milestones WHERE id = ${String(req.params.id)} FOR UPDATE`
      const m = await tx.projectMilestone.findFirst({ where: { id: String(req.params.id), projectId: project.id, deletedAt: null } })
      if (!m) throw new ValidationError('Milestone not found.')
      if (m.submittedAt) throw new ValidationError('This milestone was already submitted.')
      const amount = Number(m.amount)
      await assertWithinOrderValue(tx, project.id, amount)
      const invoiceNumber = await nextSequenceNumber(tx, 'invoice', 'INV')
      const inv = await tx.invoice.create({
        data: { invoiceNumber, projectId: project.id, amount, invoiceDate: new Date(), dueDate: m.expectedDate ?? null, createdByUserId: req.userId! },
        include: { project: { select: { id: true, workOrderNo: true, projectName: true, lead: { select: { id: true } } } } },
      })
      await tx.projectMilestone.update({ where: { id: m.id }, data: { submittedAt: new Date(), submittedByUserId: req.userId!, invoiceId: inv.id } })
      return { invoice: inv, milestone: m }
    }, TX_OPTS)
    await syncTrackerBestEffort(() => syncInvoiceToTracker(prisma, invoice.id))
    await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, project.leadId))
    await notifyMilestoneSubmitted(project, milestone.name, invoice.invoiceNumber, Number(invoice.amount))
    broadcastInvoiceUpdate(invoice.id)
    broadcastProjectUpdate(project.id)
    await logActivity({ userId: req.userId, entity: 'invoice', entityId: invoice.id, label: invoiceLabel(invoice), leadId: project.leadId, action: 'created', summary: `Raised on submitting milestone "${milestone.name}"`, after: invoiceSnapshot(invoice) })
    res.status(201).json({ milestones: await listMilestones(project.id), invoice })
  } catch (e) {
    sendError(res, 400, e instanceof ValidationError ? e.message : 'Could not submit the milestone.')
  }
})

export default router
