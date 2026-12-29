import { Router, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma'
import { authenticate, denyRoles, AuthRequest } from '../middleware/authenticate'
import { ROLES } from '../utils/roles'
import { broadcastActivityUpdate } from '../services/notify'
import { isAdmin, canAccessLead } from '../utils/access'
import { sendError } from '../utils/errors'
import { syncLeadToPipeline, syncTrackerBestEffort } from '../utils/pipelineSync'

const router = Router()
router.use(authenticate, denyRoles(ROLES.accounts))

const ACTIVITY_TYPES = ['Call', 'Visit', 'Meeting', 'Mail', 'Proposal'] as const

const activityInclude = {
  user: { select: { id: true, userName: true, email: true } },
  contact: { select: { id: true, contactPersonName: true, designation: true, department: true } },
  lead: { select: { id: true, expoCountry: true, expoName: true, plant: { select: { id: true, plantName: true, client: { select: { id: true, clientName: true } } } } } },
} as const

// Same visibility rule as leads.ts: employees only see their own leads, admins see all.

// GET /activities?leadId=xxx — timeline for one lead
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const leadId = req.query.leadId ? String(req.query.leadId) : undefined
  if (!leadId) {
    sendError(res, 400, 'leadId is required.')
    return
  }
  const admin = await isAdmin(req.userId)
  const lead = await canAccessLead(leadId, req.userId, admin)
  if (!lead) {
    sendError(res, 404, 'Lead not found.')
    return
  }
  const activities = await prisma.activity.findMany({ where: { leadId }, include: activityInclude, orderBy: { activityDate: 'desc' } })
  res.json({ activities })
})

// GET /activities/follow-ups — today / overdue / upcoming (next 7 days) buckets.
// Uses only each lead's most recent activity that has a next action date, so a
// lead that's already been followed up on doesn't keep showing a stale reminder.
router.get('/follow-ups', async (req: AuthRequest, res: Response): Promise<void> => {
  const admin = await isAdmin(req.userId)
  const activities = await prisma.activity.findMany({
    where: {
      nextActionDate: { not: null },
      lead: { deletedAt: null, ...(admin ? {} : { assignedToUserId: req.userId }) },
    },
    include: activityInclude,
    orderBy: [{ leadId: 'asc' }, { activityDate: 'desc' }],
  })

  const latestByLead = new Map<string, (typeof activities)[number]>()
  for (const a of activities) if (!latestByLead.has(a.leadId)) latestByLead.set(a.leadId, a)

  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000)
  const in7Days = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000)

  const today: (typeof activities)[number][] = []
  const overdue: (typeof activities)[number][] = []
  const upcoming: (typeof activities)[number][] = []
  for (const a of latestByLead.values()) {
    const d = new Date(a.nextActionDate!)
    if (d < startOfToday) overdue.push(a)
    else if (d < endOfToday) today.push(a)
    else if (d < in7Days) upcoming.push(a)
  }
  res.json({ today, overdue, upcoming })
})

// POST /activities — log a call/visit/meeting/mail/proposal against a lead.
const createSchema = z.object({
  leadId: z.string().min(1),
  activityType: z.enum(ACTIVITY_TYPES),
  activityDate: z.coerce.date().optional(),
  notes: z.string().optional(),
  nextActionDate: z.coerce.date().nullable().optional(),
  // Who it was with — must be one of the lead's own contacts.
  contactId: z.string().min(1).nullable().optional(),
})

router.post('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = createSchema.safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid activity data.')
    return
  }
  const d = parse.data
  const admin = await isAdmin(req.userId)
  const lead = await canAccessLead(d.leadId, req.userId, admin)
  if (!lead) {
    sendError(res, 404, 'Lead not found.')
    return
  }
  if (d.contactId) {
    const onLead = await prisma.lead.findFirst({
      where: { id: d.leadId, OR: [{ contactId: d.contactId }, { extraContacts: { some: { contactId: d.contactId } } }] },
      select: { id: true },
    })
    if (!onLead) {
      sendError(res, 400, 'That person isn’t a contact on this lead.')
      return
    }
  }
  try {
    const activity = await prisma.activity.create({
      data: {
        leadId: d.leadId,
        userId: req.userId!,
        activityType: d.activityType,
        activityDate: d.activityDate ?? new Date(),
        notes: d.notes?.trim() || null,
        nextActionDate: d.nextActionDate ?? null,
        contactId: d.contactId ?? null,
      },
      include: activityInclude,
    })
    // Refreshes the lead's Pipeline row (last action, next follow-up date).
    await syncTrackerBestEffort(() => syncLeadToPipeline(prisma, activity.leadId))
    broadcastActivityUpdate(activity.leadId)
    res.status(201).json({ activity })
  } catch {
    sendError(res, 400, 'Could not create activity.')
  }
})

export default router
