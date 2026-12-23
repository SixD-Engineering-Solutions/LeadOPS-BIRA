import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { Meeting, EmployeeUser, Lead } from '../lib/api'
import { isAssignableRole } from '../lib/roles'
import { MEETING_STATUSES, MEETING_TYPES, CONVERT_ACTION, meetingStatusStyle, isMeetingOpen, isMeetingUpcoming } from '../lib/meetingDisplay'
import LeadDetailModal from '../components/LeadDetailModal'
import { ErrorBanner } from '../components/ErrorBanner'
import { EmptyState } from '../components/EmptyState'
import { PageHeader, NewButton } from '../components/PageHeader'
import { CreatePanel } from '../components/CreatePanel'
import { PAGE_CLASS } from '../lib/pageChrome'
import { Field } from '../components/form/Field'
import { SearchSelect } from '../components/form/SearchSelect'
import { DatePicker } from '../components/form/DatePicker'
import { inputCls, focusFirstInvalid } from '../lib/formStyles'
import type { FieldErrors } from '../lib/formStyles'
import { toast } from '../lib/toast'
import { SkeletonRows } from '../components/Skeleton'
import { useTableView } from '../lib/useTableView'
import { useConfirm } from '../lib/useConfirm'
import { DataGrid } from '../components/table/DataGrid'
import type { Column } from '../components/table/DataGrid'
import { TableToolbar, TableFooter, NoMatches, RefreshButton } from '../components/table/TableToolbar'
import { MenuSelect, PersonChip, StatusBadge } from '../components/table/MenuSelect'
import { RowMenu } from '../components/table/RowMenu'
import { DueDate } from '../components/table/RelTime'
import Segmented from '../components/Segmented'
import { OPEN_NEW_MEETING_KEY, CONVERT_MEETING_KEY } from '../lib/meetingKeys'
import type { MeetingConversion } from '../lib/meetingKeys'
import { btn } from '../lib/ui'

type SyncStatus = { enabled: boolean; everyMinutes: number; lastSuccess: { finishedAt: string | null; message: string | null } | null }


const person = (u?: { userName: string | null; email: string } | null) => (u ? u.userName || u.email : null)
const pad = (n: number) => String(n).padStart(2, '0')
const dateOf = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const timeOf = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}` }
// Date (+ optional time) from the form → an ISO instant, or '' when there is no date.
const whenOf = (date: string, time: string) => (date ? new Date(`${date}T${time || '09:00'}`).toISOString() : '')

const emptyForm = {
  personName: '', company: '', designation: '', email: '', phone: '', city: '', country: '',
  eventName: '', meetingType: '', status: 'Identified', date: '', time: '', venue: '',
  notes: '', nextAction: '', nextActionDate: '', ownerUserId: '',
}
type FormKey = 'personName' | 'company' | 'email'

export default function Meetings({ isAdmin = false, currentUserId, onConvert }: { isAdmin?: boolean; currentUserId?: string; onConvert?: () => void }) {
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [employees, setEmployees] = useState<EmployeeUser[]>([])
  const [savingId, setSavingId] = useState<string | null>(null)

  const [form, setForm] = useState({ ...emptyForm })
  const [editing, setEditing] = useState<Meeting | null>(null)
  const [showForm, setShowForm] = useState(() => sessionStorage.getItem(OPEN_NEW_MEETING_KEY) === '1')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<FormKey>>({})
  const [confirmDialog, confirm] = useConfirm()
  const [openLead, setOpenLead] = useState<Lead | null>(null)

  useEffect(() => { sessionStorage.removeItem(OPEN_NEW_MEETING_KEY) }, [])

  // Admins: the sheet sync (see Server/src/services/sheetMeetings.ts), when it's switched on.
  const [sync, setSync] = useState<SyncStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const loadSync = () => api<SyncStatus>('/meetings/sync', { auth: true }).then(setSync).catch(() => {})
  useEffect(() => { if (isAdmin) loadSync() }, [isAdmin])
  async function syncNow() {
    setSyncing(true)
    try {
      const r = await api<{ message: string }>('/meetings/sync/run', { method: 'POST', auth: true })
      toast(`Meetings synced · ${r.message.split(' · ').pop()}`)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The sync failed.')
    } finally {
      setSyncing(false)
      loadSync()
    }
  }

  function load() {
    return api<{ meetings: Meeting[] }>('/meetings', { auth: true })
      .then(({ meetings }) => { setMeetings(meetings); setError(null) })
      .catch(e => setError(e instanceof Error ? e.message : 'Failed to load meetings.'))
      .finally(() => setLoading(false))
  }
  const reload = () => { setLoading(true); load() }
  useEffect(() => { load() }, [])

  useEffect(() => {
    if (!isAdmin) return
    api<{ users: EmployeeUser[] }>('/users', { auth: true })
      .then(({ users }) => setEmployees(users.filter(u => isAssignableRole(u.role))))
      .catch(() => {})
  }, [isAdmin])

  const set = (k: keyof typeof emptyForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm(p => ({ ...p, [k]: e.target.value }))
    if (k in fieldErrors) setFieldErrors(p => ({ ...p, [k]: undefined }))
  }

  function openNew() { setEditing(null); setForm({ ...emptyForm }); setFormError(null); setFieldErrors({}); setShowForm(true) }
  function openEdit(m: Meeting) {
    setEditing(m)
    setForm({
      personName: m.personName, company: m.company, designation: m.designation ?? '', email: m.email ?? '', phone: m.phone ?? '',
      city: m.city ?? '', country: m.country ?? '', eventName: m.eventName ?? '', meetingType: m.meetingType ?? '', status: m.status,
      date: dateOf(m.scheduledAt), time: timeOf(m.scheduledAt), venue: m.venue ?? '', notes: m.notes ?? '',
      nextAction: m.nextAction ?? '', nextActionDate: dateOf(m.nextActionDate), ownerUserId: m.ownerUserId ?? '',
    })
    setFormError(null); setFieldErrors({}); setShowForm(true)
  }
  const closeForm = () => { setShowForm(false); setEditing(null) }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    const errs: typeof fieldErrors = {}
    if (!form.personName.trim()) errs.personName = 'Person name is required.'
    if (!form.company.trim()) errs.company = 'Company is required.'
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) errs.email = 'Enter a valid email address.'
    setFieldErrors(errs)
    if (Object.keys(errs).length) { focusFirstInvalid(); return }
    const { date, time, ...rest } = form
    const body = {
      ...rest,
      scheduledAt: whenOf(date, time),
      // A new meeting that already has a date starts as Scheduled (the server does the same).
      ...(!editing && date && form.status === 'Identified' ? { status: 'Scheduled' } : {}),
      ...(isAdmin ? {} : { ownerUserId: undefined }),
    }
    setSaving(true)
    try {
      if (editing) {
        const { meeting } = await api<{ meeting: Meeting }>(`/meetings/${editing.id}`, { method: 'PATCH', auth: true, body })
        setMeetings(prev => prev.map(m => (m.id === meeting.id ? meeting : m)))
        toast('Meeting updated')
      } else {
        const { meeting } = await api<{ meeting: Meeting }>('/meetings', { method: 'POST', auth: true, body })
        setMeetings(prev => [meeting, ...prev])
        toast(`Meeting added · ${meeting.personName}`)
      }
      closeForm()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not save the meeting.')
    } finally {
      setSaving(false)
    }
  }

  async function changeStatus(id: string, status: string, undoable = true) {
    const before = meetings.find(m => m.id === id)?.status
    setSavingId(id)
    try {
      const { meeting } = await api<{ meeting: Meeting }>(`/meetings/${id}`, { method: 'PATCH', auth: true, body: { status } })
      setMeetings(prev => prev.map(m => (m.id === id ? meeting : m)))
      setError(null)
      toast(`${meeting.personName} · ${status}`, undoable && before && before !== status ? { action: { label: 'Undo', onClick: () => changeStatus(id, before, false) } } : {})
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the meeting.')
    } finally {
      setSavingId(null)
    }
  }

  // Turning a meeting into a lead: the New lead form opens filled from the meeting, and the
  // meeting is marked Converted once that lead is saved (see Leads). From then on the lead
  // follows the normal lead lifecycle.
  function convert(m: Meeting) {
    if (!onConvert) return
    const remark = [m.eventName && `Met at ${m.eventName}`, m.notes].filter(Boolean).join(' — ')
    const job: MeetingConversion = {
      meetingId: m.id,
      label: `${m.personName} · ${m.company}`,
      fields: { clientName: m.company, city: m.city ?? '', country: m.country ?? '', contactName: m.personName, contactDesignation: m.designation ?? '', contactEmail: m.email ?? '', contactNumber: m.phone ?? '', remark },
    }
    sessionStorage.setItem(CONVERT_MEETING_KEY, JSON.stringify(job))
    onConvert()
  }
  function viewLead(m: Meeting) {
    if (!m.leadId) return
    api<{ lead: Lead }>(`/leads/${m.leadId}`, { auth: true })
      .then(({ lead }) => setOpenLead(lead))
      .catch(() => toast('That lead is no longer available to you.', { tone: 'error' }))
  }

  async function remove(m: Meeting) {
    const ok = await confirm({ title: 'Delete this meeting?', message: <>“{m.personName} · {m.company}” is removed. This can’t be undone.</>, confirmLabel: 'Delete meeting', danger: true })
    if (!ok) return
    setSavingId(m.id)
    try {
      await api(`/meetings/${m.id}`, { method: 'DELETE', auth: true })
      setMeetings(prev => prev.filter(x => x.id !== m.id))
      toast('Meeting deleted')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the meeting.')
    } finally {
      setSavingId(null)
    }
  }

  const view = useTableView<Meeting>({
    id: 'meetings',
    rows: meetings,
    search: m => [m.personName, m.company, m.designation, m.email, m.phone, m.city, m.country, m.eventName, m.venue, m.notes, m.nextAction, person(m.owner), m.status].join(' '),
    views: [
      { id: 'open', label: 'Open', match: isMeetingOpen },
      { id: 'upcoming', label: 'Upcoming', match: isMeetingUpcoming },
      { id: 'followup', label: 'Follow-up', match: m => m.status === 'Follow-up' },
      { id: 'done', label: 'Done', match: m => m.status === 'Done' },
      { id: 'converted', label: 'Converted', match: m => m.status === 'Converted' },
      { id: 'all', label: 'All' },
    ],
    filters: [
      { id: 'status', label: 'Status', value: m => m.status, order: MEETING_STATUSES },
      { id: 'event', label: 'Event', value: m => m.eventName },
      { id: 'type', label: 'Type', value: m => m.meetingType },
      ...(isAdmin ? [{ id: 'owner', label: 'Owner', value: (m: Meeting) => person(m.owner) }] : []),
    ],
    sorts: {
      person: { value: m => m.personName },
      company: { value: m => m.company },
      event: { value: m => m.eventName },
      when: { value: m => (m.scheduledAt ? new Date(m.scheduledAt).getTime() : null) },
      status: { value: m => MEETING_STATUSES.indexOf(m.status as (typeof MEETING_STATUSES)[number]) },
      next: { value: m => (m.nextActionDate ? new Date(m.nextActionDate).getTime() : null) },
    },
    defaultSort: { id: 'when', dir: 'asc' },
  })

  // The status menu: the lifecycle, with the way into a lead right after Follow-up where it's easy to see.
  const statusMenu: string[] = MEETING_STATUSES.filter(s => s !== 'Converted').flatMap(s => (s === 'Follow-up' && onConvert ? [s, CONVERT_ACTION] : [s]))

  const columns: Column<Meeting>[] = [
    {
      id: 'person', header: 'Person', sticky: true, className: 'min-w-[220px] max-w-[320px]',
      cell: m => (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{m.personName}</p>
          <p className="truncate text-xs text-gray-500 dark:text-gray-400">{[m.designation, m.company].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    { id: 'event', header: 'Event', cell: m => <span className="text-sm text-gray-600 dark:text-gray-300">{m.eventName ?? '—'}</span> },
    { id: 'type', header: 'Type', cell: m => <span className="text-sm text-gray-600 dark:text-gray-300">{m.meetingType ?? '—'}</span> },
    { id: 'when', header: 'When', cell: m => <DueDate ts={m.scheduledAt} done={!isMeetingOpen(m) || m.status === 'Done'} /> },
    {
      id: 'status', header: 'Status',
      cell: m => m.status === 'Converted' ? (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label="Converted to lead" tone={meetingStatusStyle('Converted')} />
          {m.leadId && <button type="button" onClick={e => { e.stopPropagation(); viewLead(m) }} className="text-xs font-semibold text-orange-600 underline-offset-2 hover:underline dark:text-orange-300">Open lead</button>}
        </div>
      ) : (
        <MenuSelect variant="pill" label={`Status of ${m.personName}`} value={m.status} options={statusMenu.map(s => ({ value: s, label: s }))} toneOf={meetingStatusStyle} busy={savingId === m.id} onChange={v => (v === CONVERT_ACTION ? convert(m) : changeStatus(m.id, v))} />
      ),
    },
    { id: 'next', header: 'Next step', className: 'min-w-[200px] max-w-[300px]', cell: m => (m.nextAction || m.nextActionDate) ? (
        <div className="min-w-0">
          {m.nextAction && <p className="truncate text-sm text-gray-700 dark:text-gray-200" title={m.nextAction}>{m.nextAction}</p>}
          {m.nextActionDate && <p className="text-xs"><DueDate ts={m.nextActionDate} done={!isMeetingOpen(m)} /></p>}
        </div>
      ) : <span className="text-gray-400">—</span> },
    ...(isAdmin ? [{ id: 'owner', header: 'Owner', cell: (m: Meeting) => <PersonChip name={person(m.owner)} empty="—" /> }] : []),
  ]

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title="Meetings" subtitle="People to meet at expos, on trips and online — scheduled, done and followed up, separate from leads.">
        {isAdmin && sync?.enabled && (
          <button type="button" onClick={syncNow} disabled={syncing} title={sync.lastSuccess?.finishedAt ? `Last synced ${new Date(sync.lastSuccess.finishedAt).toLocaleString()}` : 'Pull the meetings sheets now'} className={`${btn('secondary', 'md')} shrink-0 px-3`}>{syncing ? 'Syncing…' : 'Sync sheets'}</button>
        )}
        <NewButton label="New meeting" onClick={openNew} />
      </PageHeader>

      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <TableToolbar view={view} noun="meetings" exportCsv={{ filename: 'meetings', columns }} placeholder="Search meetings…">
          <RefreshButton onClick={reload} busy={loading} />
        </TableToolbar>

        {error && <ErrorBanner message={error} onRetry={reload} />}

        {loading && meetings.length === 0 ? (
          <SkeletonRows />
        ) : meetings.length === 0 && !error ? (
          <EmptyState icon="users" title="No meetings yet" message="Add the people you plan to meet — each moves from Identified to Scheduled, Done and Follow-up." action={{ label: 'New meeting', onClick: openNew }} />
        ) : (
          <>
            <DataGrid
              columns={columns}
              rows={view.rows}
              getKey={m => m.id}
              view={view}
              onRowClick={openEdit}
              actions={m => <RowMenu label={m.personName} actions={[
                { label: 'Edit meeting', onSelect: () => openEdit(m) },
                ...(m.status === 'Converted' ? (m.leadId ? [{ label: 'Open lead', onSelect: () => viewLead(m) }] : []) : onConvert ? [{ label: 'Convert to lead', onSelect: () => convert(m) }] : []),
                { label: 'Delete meeting', danger: true, disabled: savingId === m.id, onSelect: () => remove(m) },
              ]} />}
              empty={<NoMatches noun="meetings" onClear={view.clearFilters} />}
              minWidth={900}
            />
            <TableFooter view={view} />
          </>
        )}
      </div>
      {confirmDialog}
      {openLead && <LeadDetailModal lead={openLead} onClose={() => setOpenLead(null)} />}

      {showForm && (
        <CreatePanel
          title={editing ? editing.personName : 'New meeting'}
          subtitle={editing ? undefined : 'Only the person and company are needed — add the rest now or as the meeting moves along.'}
          onClose={closeForm}
          onSubmit={submit}
          saving={saving}
          submitLabel={editing ? 'Save changes' : 'Add meeting'}
          savingLabel="Saving…"
          error={formError}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Person name" required error={fieldErrors.personName}>
              <input value={form.personName} onChange={set('personName')} placeholder="e.g. Khaled Alia" aria-invalid={!!fieldErrors.personName || undefined} className={inputCls(!!fieldErrors.personName)} />
            </Field>
            <Field label="Company" required error={fieldErrors.company}>
              <input value={form.company} onChange={set('company')} placeholder="e.g. Gulf Cryo" aria-invalid={!!fieldErrors.company || undefined} className={inputCls(!!fieldErrors.company)} />
            </Field>
            <Field label="Designation">
              <input value={form.designation} onChange={set('designation')} placeholder="e.g. Regional Sales Manager" className={inputCls()} />
            </Field>
            <Field label="Email" error={fieldErrors.email}>
              <input type="email" value={form.email} onChange={set('email')} placeholder="name@company.com" aria-invalid={!!fieldErrors.email || undefined} className={inputCls(!!fieldErrors.email)} />
            </Field>
            <Field label="Phone">
              <input value={form.phone} onChange={set('phone')} placeholder="+971 …" className={inputCls()} />
            </Field>
            <Field label="Event / trip" hint="e.g. ADIPEC 2026, NVIDIA GTC Germany">
              <input value={form.eventName} onChange={set('eventName')} list="meeting-events" className={inputCls()} />
              <datalist id="meeting-events">{[...new Set(meetings.map(m => m.eventName).filter(Boolean))].map(n => <option key={n} value={n!} />)}</datalist>
            </Field>
            <Field label="City">
              <input value={form.city} onChange={set('city')} placeholder="e.g. Frankfurt" className={inputCls()} />
            </Field>
            <Field label="Country">
              <input value={form.country} onChange={set('country')} placeholder="e.g. Germany" className={inputCls()} />
            </Field>

            <div className="sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">Meeting type</span>
              <Segmented label="Meeting type" options={[{ value: '', label: 'Not set' }, ...MEETING_TYPES.map(t => ({ value: t, label: t }))]} value={form.meetingType} onChange={v => setForm(p => ({ ...p, meetingType: v }))} />
            </div>
            <Field label="Date">
              <DatePicker value={form.date} onChange={v => setForm(p => ({ ...p, date: v }))} />
            </Field>
            <Field label="Time" hint="Optional">
              <input type="time" value={form.time} onChange={set('time')} className={inputCls()} />
            </Field>
            <Field label="Venue / link" hint="Hall, booth, address or call link" className="sm:col-span-2">
              <input value={form.venue} onChange={set('venue')} placeholder="e.g. Hall 12, booth 12335" className={inputCls()} />
            </Field>

            <Field label="Status">
              <SearchSelect value={form.status} onChange={v => setForm(p => ({ ...p, status: v }))} options={MEETING_STATUSES.filter(s => s !== 'Converted' || editing?.status === 'Converted').map(s => ({ value: s, label: s }))} label="Status" />
            </Field>
            {isAdmin ? (
              <Field label="Owner">
                <SearchSelect value={form.ownerUserId} onChange={v => setForm(p => ({ ...p, ownerUserId: v }))} options={employees.map(u => ({ value: u.id, label: u.userName || u.email, hint: u.email }))} emptyLabel={currentUserId ? 'Me' : 'Select…'} allowEmpty label="Owner" />
              </Field>
            ) : <div className="hidden sm:block" />}
            <Field label="Next step" hint="e.g. Send deck, remind by email">
              <input value={form.nextAction} onChange={set('nextAction')} className={inputCls()} />
            </Field>
            <Field label="Next step date">
              <DatePicker value={form.nextActionDate} onChange={v => setForm(p => ({ ...p, nextActionDate: v }))} />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <textarea value={form.notes} onChange={set('notes')} rows={3} placeholder="Status, what was discussed, remarks" className={inputCls()} />
            </Field>
          </div>
        </CreatePanel>
      )}
    </div>
  )
}
