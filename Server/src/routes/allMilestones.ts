import { Router, Response } from 'express'
import { prisma } from '../prisma'
import { authenticate, AuthRequest } from '../middleware/authenticate'
import { getAccess, projectScope } from '../utils/access'

// GET /milestones — every milestone across the projects this person can see
// (BD their own, Accounts the ones handed over, admins all), with its project
// and invoice so the Milestones page can show what is due, achieved and paid.
// Planning and submitting live on the project itself (routes/milestones.ts).
const router = Router()
router.use(authenticate)

router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const access = await getAccess(req.userId)
  const milestones = await prisma.projectMilestone.findMany({
    where: { deletedAt: null, project: { deletedAt: null, ...projectScope(access, req.userId) } },
    orderBy: [{ expectedDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    select: {
      id: true, name: true, amount: true, expectedDate: true, sortOrder: true, submittedAt: true, projectId: true,
      project: { select: { id: true, workOrderNo: true, projectName: true, leadId: true, lead: { select: { id: true, expoCountry: true, expoName: true, plant: { select: { plantName: true, client: { select: { clientName: true } } } } } } } },
      invoice: {
        select: {
          id: true, invoiceNumber: true, status: true, amount: true, dueDate: true, nextPaymentDate: true, deletedAt: true,
          payments: { where: { deletedAt: null }, select: { amountReceived: true, paymentDate: true } },
        },
      },
    },
  })
  res.json({ milestones: milestones.map(m => ({ ...m, invoice: m.invoice && !m.invoice.deletedAt ? m.invoice : null })) })
})

export default router
