// Scheduled pull of the meetings sheets (the ADIPEC and Germany / GTC
// workbooks on SharePoint / OneDrive) into the Meetings section.
//
// Uses the same Microsoft credentials as the Tracker sync (see sheetSync.ts).
// Environment (see PORTAINER_DEPLOYMENT.md):
//   SHEET_SYNC_MEETINGS_URLS  — one or more sharing links, comma-separated;
//   SHEET_SYNC_MEETINGS_FILES — or workbook paths on the server (testing).
// Neither set → the Meetings sync is off and Meetings only change by hand.
//
// Rules: a person is identified by event + company + name, so a re-sync
// updates the same meeting instead of adding another. A meeting is only
// rewritten when its sheet row changed since the last sync, so an edit made in
// the app survives until the sheet itself changes that row. Rows removed from
// the sheet are left alone, and meetings added by hand are never touched.
import crypto from 'crypto'
import { prisma } from '../prisma'
import { fetchWorkbook, FetchError, sheetSyncEveryMinutes } from './sheetSync'
import type { Source } from './sheetSync'
import { SheetError } from './trackerSheet'
import { parseMeetingsWorkbook } from './meetingsSheet'
import type { MeetingRow } from './meetingsSheet'
import { isAssignableRole, ROLES } from '../utils/roles'

const CHECK_EVERY_MS = 5 * 60 * 1000
const STALE_RUN_MS = 30 * 60 * 1000
const env = (k: string) => process.env[k]?.trim() || undefined
const list = (v: string | undefined) => (v ?? '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean)

export function meetingsSyncSources(): Source[] {
  const files: Source[] = list(env('SHEET_SYNC_MEETINGS_FILES')).map(path => ({ kind: 'file', path }))
  const urls: Source[] = list(env('SHEET_SYNC_MEETINGS_URLS')).map(shareUrl => ({
    kind: 'graph',
    tenantId: env('SHEET_SYNC_TENANT_ID') ?? env('MS_TENANT_ID') ?? '',
    clientId: env('SHEET_SYNC_CLIENT_ID') ?? env('MS_CLIENT_ID') ?? '',
    clientSecret: env('SHEET_SYNC_CLIENT_SECRET') ?? '',
    shareUrl,
  }))
  return [...files, ...urls]
}

const hashOf = (m: MeetingRow) => crypto.createHash('sha256').update(JSON.stringify(m)).digest('hex')

// The sheet's "Account" names are first names: match one to exactly one active employee.
async function ownerIdsByFirstName(): Promise<Map<string, string | null>> {
  const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, userName: true, email: true, role: true } })
  const byFirst = new Map<string, string | null>()
  for (const u of users.filter(x => isAssignableRole(x.role))) {
    const first = (u.userName || u.email.split('@')[0]).trim().split(/[\s._-]+/)[0]?.toLowerCase()
    if (!first) continue
    byFirst.set(first, byFirst.has(first) ? null : u.id) // two people with the same first name → no guess
  }
  return byFirst
}

export type MeetingsApplied = { rows: number; created: number; updated: number; unchanged: number; unassigned: number }

export async function applyMeetingRows(rows: MeetingRow[]): Promise<MeetingsApplied> {
  const owners = await ownerIdsByFirstName()
  const admin = await prisma.user.findFirst({ where: { role: ROLES.admin, isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } })
  if (!admin) throw new SheetError('No active admin to attribute the synced meetings to.')
  const existing = new Map((await prisma.meeting.findMany({ where: { sheetKey: { in: rows.map(r => r.key) } }, select: { id: true, sheetKey: true, sheetHash: true, deletedAt: true, status: true } })).map(m => [m.sheetKey!, m]))
  const out: MeetingsApplied = { rows: rows.length, created: 0, updated: 0, unchanged: 0, unassigned: 0 }
  for (const r of rows) {
    const sheetHash = hashOf(r)
    const ownerUserId = r.ownerName ? owners.get(r.ownerName.trim().split(/\s+/)[0].toLowerCase()) ?? null : null
    if (r.ownerName && !ownerUserId) out.unassigned++
    const fields = {
      personName: r.personName, company: r.company, designation: r.designation, email: r.email, phone: r.phone, city: r.city,
      eventName: r.eventName, meetingType: r.meetingType, status: r.status, venue: r.venue, notes: r.notes, nextAction: r.nextAction,
    }
    const prev = existing.get(r.key)
    if (!prev) {
      await prisma.meeting.create({ data: { ...fields, sheetKey: r.key, sheetHash, ownerUserId, createdByUserId: admin.id } })
      out.created++
    } else if (prev.deletedAt || prev.status === 'Converted' || prev.sheetHash === sheetHash) {
      out.unchanged++ // unchanged in the sheet, deleted in the app on purpose, or already a lead
    } else {
      await prisma.meeting.update({ where: { id: prev.id }, data: { ...fields, sheetHash, ...(ownerUserId ? { ownerUserId } : {}) } })
      out.updated++
    }
  }
  return out
}

let running: Promise<unknown> | null = null
export type MeetingsRunResult = { id: string; status: 'success' | 'failed'; message: string }

export async function runMeetingsSync(trigger: 'schedule' | 'manual', opts: { userName?: string | null } = {}): Promise<MeetingsRunResult> {
  if (running) throw new SheetError('A meetings sync is already running — try again in a minute.')
  const sources = meetingsSyncSources()
  if (!sources.length) throw new SheetError('The meetings sync isn’t configured on this server (set SHEET_SYNC_MEETINGS_URLS).')
  const run = await prisma.meetingSyncRun.create({ data: { trigger, userName: opts.userName ?? null } })
  const work = (async (): Promise<MeetingsRunResult> => {
    const parts: string[] = []
    let failed = false
    const all: MeetingRow[] = []
    for (const s of sources) {
      try {
        const { buf, info } = await fetchWorkbook(s)
        const rows = parseMeetingsWorkbook(buf, info.name)
        if (!rows.length) throw new SheetError('no meetings found (no tab with Name and Company columns).')
        parts.push(`${info.name}: ${rows.length} people`)
        all.push(...rows)
      } catch (e) {
        failed = true
        const label = s.kind === 'file' ? s.path : 'a sheet link'
        parts.push(`${label} FAILED — ${e instanceof SheetError || e instanceof FetchError ? e.message : e instanceof Error ? e.message : String(e)}`)
      }
    }
    try {
      if (all.length) {
        const a = await applyMeetingRows(all)
        parts.push(`${a.created} new, ${a.updated} updated, ${a.unchanged} unchanged${a.unassigned ? `, ${a.unassigned} with no matching owner` : ''}`)
      }
    } catch (e) {
      failed = true
      parts.push(`Not applied — ${e instanceof Error ? e.message : String(e)}`)
    }
    const message = parts.join(' · ')
    const status = failed ? 'failed' : 'success'
    await prisma.meetingSyncRun.update({ where: { id: run.id }, data: { status, message, finishedAt: new Date() } }).catch(() => {})
    console.log(`[meetings sync] ${trigger} ${status}: ${message}`)
    return { id: run.id, status, message }
  })()
  running = work
  try { return await work } finally { running = null }
}

export async function meetingsSyncStatus() {
  const runs = await prisma.meetingSyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: 20 })
  return { enabled: meetingsSyncSources().length > 0, everyMinutes: sheetSyncEveryMinutes(), runs, lastSuccess: runs.find(r => r.status === 'success') ?? null }
}

async function syncDue(now: Date): Promise<boolean> {
  await prisma.meetingSyncRun.updateMany({
    where: { status: 'running', startedAt: { lt: new Date(now.getTime() - STALE_RUN_MS) } },
    data: { status: 'failed', finishedAt: now, message: 'Interrupted (the server restarted mid-sync).' },
  })
  return !(await prisma.meetingSyncRun.findFirst({ where: { startedAt: { gte: new Date(now.getTime() - sheetSyncEveryMinutes() * 60000) } } }))
}

export function startMeetingsSyncJob(): void {
  if (!meetingsSyncSources().length) { console.log('[meetings sync] off (no SHEET_SYNC_MEETINGS_URLS / _FILES set)'); return }
  console.log(`[meetings sync] on — every ${sheetSyncEveryMinutes()} minutes, ${meetingsSyncSources().length} sheet(s)`)
  const tick = () => {
    syncDue(new Date())
      .then(due => (due && !running ? runMeetingsSync('schedule') : null))
      .catch(err => console.error('[meetings sync] scheduler error:', err instanceof Error ? err.message : err))
  }
  setTimeout(tick, 75 * 1000)
  setInterval(tick, CHECK_EVERY_MS)
}

