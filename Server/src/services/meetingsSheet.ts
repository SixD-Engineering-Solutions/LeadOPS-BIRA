// Reads a meetings workbook (.xlsx) into meeting rows — pure parsing, no
// database. Built for the ADIPEC and Germany / NVIDIA GTC sheets, whose tabs
// have different columns, so every column is found by its heading text:
//   • a tab is a meetings tab if a heading row has a name column ("Name" /
//     "Person Name") and a "Company" column; other tabs are skipped;
//   • known headings fill known fields; every other column's text goes into
//     the notes, labelled with its heading, so nothing in the sheet is lost;
//   • the status is worked out from the tab and the wording (see statusOf).
import { readWorkbookTabs } from './trackerSheet'
import type { Sheet, SheetRow } from './trackerSheet'

export type MeetingRow = {
  key: string
  personName: string
  company: string
  designation: string | null
  email: string | null
  phone: string | null
  city: string | null
  eventName: string | null
  meetingType: string | null
  status: string
  venue: string | null
  notes: string | null
  nextAction: string | null
  ownerName: string | null
}

const norm = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const PHONE = /^\+?[\d\s().-]{7,}$/

// Furthest-along status wins when the same person is on several tabs.
const RANK = ['Identified', 'Intro sent', 'Not available', 'Scheduled', 'Follow-up', 'Done']

// "ADIPEC Event- Meeting Sheet.xlsx" → "ADIPEC", "Germany NVDIA GTC Sheet.xlsx" → "Germany NVDIA GTC".
export function eventFromFileName(name: string): string | null {
  const n = name.replace(/\.[a-z0-9]+$/i, '').replace(/\b(event|meeting|meetings|sheet)\b/gi, ' ').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return n || null
}

function statusOf(tab: string, meetingStatus: string, text: string): string {
  const ms = norm(meetingStatus)
  const t = norm(text)
  if (/\b(not possible|won t be possible|won t be available|can t meet|unavailable|declined)\b/.test(t)) return 'Not available'
  if (/^done\b/.test(ms)) return 'Done'
  if (/\bmeeting done\b/.test(t)) return 'Done'
  if (/\bscheduled\b|\bplan to\b|\bplanned call\b|\bmeet \d|\bmeeting is fixed\b/.test(ms + ' ' + t)) return 'Scheduled'
  if (/\bfollow up\b|\bfollowup\b/.test(t)) return 'Follow-up'
  if (/^(intro|sent email)/.test(norm(tab)) || /\bintro mail\b|\bemail sent\b|\bsent .*\bemail\b|\breminder email\b/.test(t)) return 'Intro sent'
  return 'Identified'
}

const typeOf = (confirmed: string, tab: string): string | null => {
  const c = norm(confirmed)
  if (/booth|visit/.test(c)) return 'Booth visit'
  if (/call|msg|message/.test(c)) return 'Call / message'
  if (/online|virtual/.test(norm(tab))) return 'Virtual call'
  return null
}

function parseTab(tab: string, sheet: Sheet, eventName: string | null): MeetingRow[] {
  // Header row: has a name column and a company column.
  let headerRow = -1
  for (const r of [...sheet.keys()].sort((a, b) => a - b).slice(0, 12)) {
    const hs = Object.values(sheet.get(r)!).map(norm)
    if (hs.some(h => h === 'name' || h === 'person name') && hs.includes('company')) { headerRow = r; break }
  }
  if (headerRow < 0) return []
  const header = sheet.get(headerRow)!
  const colOf: Record<string, string[]> = {}
  for (const [col, text] of Object.entries(header)) (colOf[norm(text)] ??= []).push(col)
  const first = (...names: string[]) => names.map(n => colOf[n]?.[0]).find(Boolean)
  const cols = {
    name: first('person name', 'name')!,
    company: first('company')!,
    designation: first('role', 'designation'),
    email: first('email', 'email address'),
    city: first('city'),
    owner: first('account'),
    meetingStatus: first('meting status', 'meeting status'),
    confirmed: first('confirmed'),
    mo: first('mo', 'mobile', 'phone'),
    action: Object.keys(colOf).map(h => (h.startsWith('remarks by') ? colOf[h][0] : undefined)).find(Boolean),
    venue: Object.keys(colOf).map(h => (h.startsWith('status note') ? colOf[h][0] : undefined)).find(Boolean),
  }
  const used = new Set(Object.values(cols).filter(Boolean) as string[])
  const phoneCol = first('phone', 'mobile', 'contact no', 'contact number')
  if (phoneCol) used.add(phoneCol)
  // Every other column with a heading (except the running number) becomes a labelled note.
  const noteCols = Object.entries(header)
    .filter(([col, text]) => !used.has(col) && norm(text) && !/^no$/.test(norm(text)))
    .map(([col, text]) => ({ col, label: clean(text) }))

  const out: MeetingRow[] = []
  for (const r of [...sheet.keys()].filter(n => n > headerRow).sort((a, b) => a - b)) {
    const row: SheetRow = sheet.get(r)!
    const personName = clean(row[cols.name])
    const company = clean(row[cols.company])
    if (!personName || !company) continue
    const moText = clean(cols.mo ? row[cols.mo] : undefined)
    const notes: string[] = []
    const noteText: string[] = []
    for (const { col, label } of noteCols) {
      const v = clean(row[col])
      if (v) { notes.push(`${label}: ${v}`); noteText.push(v) }
    }
    const confirmed = clean(cols.confirmed ? row[cols.confirmed] : undefined)
    if (confirmed) notes.unshift(`Confirmed: ${confirmed}`)
    // "Mo" is a phone number in some rows and a remark in others.
    let phone: string | null = clean(phoneCol ? row[phoneCol] : undefined) || null
    if (moText) {
      if (PHONE.test(moText)) phone = phone ?? moText
      else { notes.push(`Remark: ${moText}`); noteText.push(moText) }
    }
    const meetingStatus = clean(cols.meetingStatus ? row[cols.meetingStatus] : undefined)
    const venue = clean(cols.venue ? row[cols.venue] : undefined)
    const action = clean(cols.action ? row[cols.action] : undefined)
    if (action && /^(task )?(meeting )?done\b/i.test(action)) notes.push(`Action: ${action}`)
    out.push({
      key: [norm(eventName ?? ''), norm(company), norm(personName)].join('|'),
      personName,
      company,
      designation: clean(cols.designation ? row[cols.designation] : undefined) || null,
      email: (clean(cols.email ? row[cols.email] : undefined).toLowerCase() || null),
      phone,
      city: clean(cols.city ? row[cols.city] : undefined) || null,
      eventName,
      meetingType: typeOf(confirmed, tab) ?? (norm(tab).includes('online') ? 'Virtual call' : null),
      status: statusOf(tab, meetingStatus, [venue, action, ...noteText].join(' . ')),
      venue: venue || null,
      notes: notes.join('\n') || null,
      // A remark that only says the action is done is history, not a next step.
      nextAction: action && !/^(task )?(meeting )?done\b/i.test(action) ? action : null,
      ownerName: clean(cols.owner ? row[cols.owner] : undefined) || null,
    })
  }
  return out
}

/** All meetings in a workbook; a person on several tabs becomes one row with the furthest-along status. */
export function parseMeetingsWorkbook(buf: Buffer, fileName: string, eventOverride?: string | null): MeetingRow[] {
  const eventName = eventOverride || eventFromFileName(fileName)
  const merged = new Map<string, MeetingRow>()
  for (const [tab, sheet] of readWorkbookTabs(buf)) {
    for (const m of parseTab(tab, sheet, eventName)) {
      const prev = merged.get(m.key)
      if (!prev) { merged.set(m.key, m); continue }
      const status = RANK.indexOf(m.status) > RANK.indexOf(prev.status) ? m.status : prev.status
      const joinNotes = [prev.notes, m.notes].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n')
      merged.set(m.key, {
        ...prev,
        status,
        designation: prev.designation ?? m.designation,
        email: prev.email ?? m.email,
        phone: prev.phone ?? m.phone,
        city: prev.city ?? m.city,
        meetingType: m.meetingType ?? prev.meetingType,
        venue: prev.venue ?? m.venue,
        notes: joinNotes || null,
        nextAction: prev.nextAction ?? m.nextAction,
        ownerName: prev.ownerName ?? m.ownerName,
      })
    }
  }
  return [...merged.values()]
}
