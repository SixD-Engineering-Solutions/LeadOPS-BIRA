import { Router, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma'
import { authenticate, requireAdmin, AuthRequest } from '../middleware/authenticate'
import { runMeetingsSync, meetingsSyncStatus } from '../services/sheetMeetings'
import { SheetError } from '../services/trackerSheet'
import { isAdmin } from '../utils/access'
import { sendError } from '../utils/errors'

// Meetings are their own lifecycle, separate from leads: a person we want to
// meet (expo, trip, online call) → scheduled → done → follow-up. Employees see
// the meetings they own or created; admins see everything.
const router = Router()
router.use(authenticate)

export const MEETING_STATUSES = ['Identified', 'Intro sent', 'Scheduled', 'Done', 'Follow-up', 'Closed', 'Not available', 'Cancelled', 'Converted'] as const

// 'Converted' is set only by converting the meeting into a lead (PATCH with a leadId); from then on the lead carries the lifecycle.
export const CONVERTED = 'Converted'
export const MEETING_TYPES = ['Booth visit', 'In-person', 'Call / message', 'Virtual call'] as const

const meetingInclude = {
  owner: { select: { id: true, userName: true, email: true } },
  createdByUser: { select: { id: true, userName: true, email: true } },
} as const

// Optional text: blank → null.
const opt = z.string().trim().nullable().transform(v => v || null).optional()
const optDate = z.union([z.coerce.date(), z.literal(''), z.null()]).transform(v => (v instanceof Date && !isNaN(v.getTime()) ? v : null)).optional()

const fieldsSchema = z.object({
  personName: z.string().trim().min(1, 'Person name is required.'),
  company: z.string().trim().min(1, 'Company is required.'),
  designation: opt,
  email: z.union([z.string().trim().email('Enter a valid email address.'), z.literal(''), z.null()]).transform(v => v || null).optional(),
  phone: opt,
  city: opt,
  country: opt,
  eventName: opt,
  meetingType: z.enum(MEETING_TYPES).optional().nullable().or(z.literal('').transform(() => null)),
  status: z.enum(MEETING_STATUSES).optional(),
  scheduledAt: optDate,
  venue: opt,
  notes: opt,
  nextAction: opt,
  nextActionDate: optDate,
  ownerUserId: z.string().nullable().transform(v => v || null).optional(),
})

function visibleWhere(admin: boolean, userId?: string) {
  return admin ? { deletedAt: null } : { deletedAt: null, OR: [{ ownerUserId: userId }, { createdByUserId: userId }] }
}

// GET /meetings/sync — admins: is the sheet sync on, and its recent runs.
router.get('/sync', requireAdmin, async (_req: AuthRequest, res: Response): Promise<void> => {
  res.json(await meetingsSyncStatus())
})

// POST /meetings/sync/run — admins: pull the meetings sheets now.
router.post('/sync/run', requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  const user = await prisma.user.findUnique({ where: { id: req.userId! }, select: { userName: true, email: true } })
  try {
    const result = await runMeetingsSync('manual', { userName: user ? user.userName || user.email : null })
    res.status(result.status === 'success' ? 200 : 502).json(result.status === 'success' ? result : { ...result, error: result.message, code: 'UPSTREAM_ERROR' })
  } catch (e) {
    if (e instanceof SheetError) { sendError(res, 409, e.message); return }
    throw e
  }
})

// GET /meetings
router.get('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const admin = await isAdmin(req.userId)
  const meetings = await prisma.meeting.findMany({
    where: visibleWhere(admin, req.userId),
    include: meetingInclude,
    orderBy: [{ scheduledAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
  })
  res.json({ meetings })
})

// POST /meetings
router.post('/', async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = fieldsSchema.safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid meeting data.')
    return
  }
  const d = parse.data
  if (d.status === CONVERTED) {
    sendError(res, 400, 'A meeting becomes Converted by converting it into a lead.')
    return
  }
  const admin = await isAdmin(req.userId)
  // Employees own what they create; only an admin can hand one to someone else.
  const ownerUserId = admin ? (d.ownerUserId ?? req.userId!) : req.userId!
  if (ownerUserId !== req.userId) {
    const owner = await prisma.user.findUnique({ where: { id: ownerUserId }, select: { isActive: true } })
    if (!owner?.isActive) {
      sendError(res, 400, 'Owner not found.')
      return
    }
  }
  const meeting = await prisma.meeting.create({
    data: {
      personName: d.personName,
      company: d.company,
      designation: d.designation,
      email: d.email,
      phone: d.phone,
      city: d.city,
      country: d.country,
      eventName: d.eventName,
      meetingType: d.meetingType ?? null,
      status: d.status ?? (d.scheduledAt ? 'Scheduled' : 'Identified'),
      scheduledAt: d.scheduledAt ?? null,
      venue: d.venue,
      notes: d.notes,
      nextAction: d.nextAction,
      nextActionDate: d.nextActionDate ?? null,
      ownerUserId,
      createdByUserId: req.userId!,
    },
    include: meetingInclude,
  })
  res.status(201).json({ meeting })
})

// PATCH /meetings/:id
router.patch('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const parse = fieldsSchema.partial().safeParse(req.body)
  if (!parse.success) {
    sendError(res, 400, parse.error.issues[0]?.message ?? 'Invalid meeting data.')
    return
  }
  const admin = await isAdmin(req.userId)
  const existing = await prisma.meeting.findFirst({ where: { id: String(req.params.id), ...visibleWhere(admin, req.userId) } })
  if (!existing) {
    sendError(res, 404, 'Meeting not found.')
    return
  }
  // Converting: the lead was just raised from this meeting — link it and close the meeting's own lifecycle.
  const leadId = typeof req.body?.leadId === 'string' ? req.body.leadId : null
  if (leadId) {
    if (existing.status === CONVERTED) { sendError(res, 409, 'This meeting has already been converted into a lead.'); return }
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, deletedAt: null, ...(admin ? {} : { OR: [{ createdByUserId: req.userId }, { assignedToUserId: req.userId }, { assignedByUserId: req.userId }] }) },
      select: { id: true },
    })
    if (!lead) { sendError(res, 404, 'Lead not found.'); return }
    const converted = await prisma.meeting.update({ where: { id: existing.id }, data: { leadId: lead.id, status: CONVERTED }, include: meetingInclude })
    res.json({ meeting: converted })
    return
  }
  // A converted meeting is finished as a meeting, and nothing else can mark one converted.
  if (parse.data.status !== undefined && parse.data.status !== existing.status && (parse.data.status === CONVERTED || existing.status === CONVERTED)) {
    sendError(res, 400, existing.status === CONVERTED ? 'This meeting is now a lead — follow it up there.' : 'A meeting becomes Converted by converting it into a lead.')
    return
  }
  const { ownerUserId, ...rest } = parse.data
  // Drop keys the request didn't send (the transforms turn missing optionals into undefined).
  const data = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
  const meeting = await prisma.meeting.update({
    where: { id: existing.id },
    data: { ...data, ...(admin && ownerUserId !== undefined ? { ownerUserId } : {}) },
    include: meetingInclude,
  })
  res.json({ meeting })
})

// DELETE /meetings/:id — soft delete.
router.delete('/:id', async (req: AuthRequest, res: Response): Promise<void> => {
  const admin = await isAdmin(req.userId)
  const existing = await prisma.meeting.findFirst({ where: { id: String(req.params.id), ...visibleWhere(admin, req.userId) } })
  if (!existing) {
    sendError(res, 404, 'Meeting not found.')
    return
  }
  await prisma.meeting.update({ where: { id: existing.id }, data: { deletedAt: new Date() } })
  res.json({ ok: true })
})

export default router
