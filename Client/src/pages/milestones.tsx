import { SegmentBadge } from '../components/SegmentBadge'
import { DOMESTIC, isInternational, segmentOf } from '../lib/segment'
import { ROLES } from '../lib/roles'
import type { Role } from '../lib/roles'
import { useEffect, useMemo, useState } from 'react'
import { api, INVOICE_SYNC_EVENT, PROJECT_SYNC_EVENT } from '../lib/api'
import type { MilestoneRow } from '../lib/api'
import { ErrorBanner } from '../components/ErrorBanner'
import { EmptyState } from '../components/EmptyState'
import { PageHeader } from '../components/PageHeader'
import { PAGE_CLASS } from '../lib/pageChrome'
import { SkeletonRows } from '../components/Skeleton'
import { LeadDetailById } from '../components/LeadDetailModal'
import { useTableView } from '../lib/useTableView'
import { useConfirm } from '../lib/useConfirm'
import { DataGrid } from '../components/table/DataGrid'
import type { Column } from '../components/table/DataGrid'
import { TableToolbar, TableFooter, NoMatches, RefreshButton } from '../components/table/TableToolbar'
import { RowMenu } from '../components/table/RowMenu'
import { DueDate } from '../components/table/RelTime'
import { STAGES, STAGE_TONES, DUE_SOON_DAYS, outstandingOf, achieved, clientOf, stageOf } from '../lib/milestoneStages'
import type { Stage } from '../lib/milestoneStages'
import { MilestoneJourney } from '../components/MilestoneJourney'
import { formatINR } from '../lib/format'
import { toast } from '../lib/toast'

// Every milestone across the projects billed in parts: what is coming due,
// what has been submitted (achieved) and where its payment stands. Planning a
// project's milestones happens on Projects → Billing & milestones; submitting
// one can also be done here, by BD / admins.
export default function Milestones({ role }: { role: Role }) {
  const canSubmit = role !== ROLES.accounts
  const [rows, setRows] = useState<MilestoneRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [openLeadId, setOpenLeadId] = useState<string | null>(null)
  const [confirmDialog, confirm] = useConfirm()

  function load() {
    api<{ milestones: MilestoneRow[] }>('/milestones', { auth: true })
      .then(({ milestones }) => { setRows(milestones); setError(null) })
      .catch(e => setError(e instanceof Error ? e.message : 'Failed to load milestones.'))
      .finally(() => setLoading(false))
  }
  const reload = () => { setLoading(true); load() }
  useEffect(() => { load() }, [])
  useEffect(() => {
    const onSync = () => load()
    window.addEventListener(INVOICE_SYNC_EVENT, onSync)
    window.addEventListener(PROJECT_SYNC_EVENT, onSync)
    return () => { window.removeEventListener(INVOICE_SYNC_EVENT, onSync); window.removeEventListener(PROJECT_SYNC_EVENT, onSync) }
  }, [])

  async function submit(m: MilestoneRow) {
    const ok = await confirm({
      title: `Submit “${m.name}”?`,
      message: <>This raises an invoice for <strong>{formatINR(m.amount)}</strong> on {m.project.workOrderNo} and tells the Accounts team to collect the payment.</>,
      confirmLabel: 'Submit & raise invoice',
    })
    if (!ok) return
    setBusyId(m.id)
    try {
      const { invoice } = await api<{ invoice: { invoiceNumber: string } }>(`/projects/${m.projectId}/milestones/${m.id}/submit`, { method: 'POST', auth: true })
      toast(`${m.name} submitted — invoice ${invoice.invoiceNumber} raised`)
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit the milestone.')
    } finally {
      setBusyId(null)
    }
  }

  const stats = useMemo(() => {
    const by = (s: Stage) => rows.filter(m => stageOf(m) === s)
    const done = rows.filter(achieved)
    return {
      overdue: by('Overdue'),
      soon: by('Due soon'),
      done,
      doneValue: done.reduce((s, m) => s + m.amount, 0),
      toCollect: rows.filter(m => m.submittedAt).reduce((s, m) => s + outstandingOf(m), 0),
      lateCollect: by('Payment overdue').length,
    }
  }, [rows])

  const view = useTableView<MilestoneRow>({
    id: 'milestones',
    rows,
    search: m => [m.name, m.project.workOrderNo, m.project.projectName, clientOf(m), m.invoice?.invoiceNumber, stageOf(m)].join(' '),
    views: [
      { id: 'all', label: 'All' },
      { id: 'attention', label: 'Needs attention', match: m => ['Overdue', 'Due soon', 'Payment overdue'].includes(stageOf(m)) },
      { id: 'upcoming', label: 'Upcoming', match: m => !m.submittedAt },
      { id: 'achieved', label: 'Achieved', match: achieved },
      { id: 'awaiting', label: 'Awaiting payment', match: m => !!m.submittedAt && outstandingOf(m) > 0 },
      { id: 'paid', label: 'Paid', match: m => stageOf(m) === 'Paid' },
      { id: 'international', label: 'International', match: m => isInternational(m.project.lead) },
    ],
    filters: [
      { id: 'stage', label: 'Stage', value: stageOf, order: STAGES },
      { id: 'client', label: 'Client', value: clientOf },
      { id: 'segment', label: 'Segment', value: m => segmentOf(m.project.lead), order: [DOMESTIC] },
      { id: 'project', label: 'Project', value: m => `${m.project.workOrderNo} — ${m.project.projectName}` },
    ],
    sorts: {
      milestone: { value: m => m.name },
      client: { value: clientOf },
      due: { value: m => (m.expectedDate ? new Date(m.expectedDate).getTime() : null) },
      amount: { value: m => m.amount, firstDir: 'desc' },
      stage: { value: m => STAGES.indexOf(stageOf(m)) },
      outstanding: { value: outstandingOf, firstDir: 'desc' },
    },
    defaultSort: { id: 'due', dir: 'asc' },
  })

  const columns: Column<MilestoneRow>[] = [
    {
      id: 'milestone', header: 'Milestone', sticky: true, className: 'min-w-[230px] max-w-[300px]',
      cell: m => (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{m.name}</p>
          <p className="truncate text-xs text-gray-500 dark:text-gray-400">{m.project.workOrderNo} · {m.project.projectName}</p>
        </div>
      ),
    },
    { id: 'client', header: 'Client', className: 'max-w-[180px]', cell: m => <span className="flex items-center gap-1.5 text-gray-700 dark:text-gray-200"><span className="truncate">{clientOf(m) ?? '—'}</span><SegmentBadge lead={m.project.lead} /></span> },
    { id: 'due', header: 'Due', cell: m => <DueDate ts={m.expectedDate} done={!!m.submittedAt} /> },
    { id: 'amount', header: 'Amount', align: 'right', cell: m => <span className="text-sm font-medium text-gray-800 dark:text-gray-100">{formatINR(m.amount)}</span> },
    {
      id: 'stage', header: 'Stage',
      cell: m => { const s = stageOf(m); return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STAGE_TONES[s]}`}>{s}</span> },
    },
    {
      id: 'invoice', header: 'Invoice',
      cell: m => m.invoice
        ? <div><p className="text-sm text-gray-800 dark:text-gray-100">{m.invoice.invoiceNumber}</p><p className="text-[11px] text-gray-400 dark:text-gray-500">{m.invoice.status}</p></div>
        : <span className="text-gray-300 dark:text-gray-600">Not raised</span>,
    },
    {
      id: 'outstanding', header: 'Outstanding', align: 'right',
      cell: m => !m.invoice ? <span className="text-gray-300 dark:text-gray-600">—</span>
        : outstandingOf(m) > 0 ? <span className="font-semibold text-rose-600 dark:text-rose-400">{formatINR(outstandingOf(m))}</span>
        : <span className="text-emerald-600 dark:text-emerald-400">Paid in full</span>,
    },
  ]

  const tile = (label: string, value: string, sub: string, tone: string) => (
    <div className="rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{label}</p>
      <p className={`mt-0.5 text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400">{sub}</p>
    </div>
  )
  const sum = (ms: MilestoneRow[]) => formatINR(ms.reduce((s, m) => s + m.amount, 0))

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title="Milestones" subtitle="Projects billed in parts — what is due, what has been achieved and where each payment stands." />

      {rows.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tile('Overdue', String(stats.overdue.length), stats.overdue.length ? `${sum(stats.overdue)} not yet submitted` : 'Nothing late', stats.overdue.length ? 'text-rose-600 dark:text-rose-400' : 'text-gray-800 dark:text-gray-100')}
          {tile(`Due in ${DUE_SOON_DAYS} days`, String(stats.soon.length), stats.soon.length ? sum(stats.soon) : 'Nothing coming up', stats.soon.length ? 'text-amber-600 dark:text-amber-400' : 'text-gray-800 dark:text-gray-100')}
          {tile('Achieved', String(stats.done.length), `${formatINR(stats.doneValue)} submitted`, 'text-emerald-600 dark:text-emerald-400')}
          {tile('Payment to collect', formatINR(stats.toCollect), stats.lateCollect ? `${stats.lateCollect} past due` : 'On submitted milestones', stats.toCollect > 0 ? 'text-sky-600 dark:text-sky-400' : 'text-gray-800 dark:text-gray-100')}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <TableToolbar view={view} noun="milestones" exportCsv={{ filename: 'milestones', columns }} placeholder="Search milestone, work order, client, invoice…">
          <RefreshButton onClick={reload} busy={loading} />
        </TableToolbar>

        {error && <ErrorBanner message={error} onRetry={reload} />}

        {loading && rows.length === 0 ? (
          <SkeletonRows />
        ) : rows.length === 0 && !error ? (
          <EmptyState icon="briefcase" title="No milestones yet" message="Open a project’s ⋯ menu → Billing & milestones, switch it to Milestones and plan its submissions. They will be tracked here." />
        ) : (
          <>
            <DataGrid
              columns={columns}
              rows={view.rows}
              getKey={m => m.id}
              view={view}
              onRowClick={m => setOpenId(m.id)}
              rowLabel={m => `Open the milestone journey for ${m.project.workOrderNo}`}
              actions={m => (
                <RowMenu
                  label={m.name}
                  actions={[
                    canSubmit && !m.submittedAt && { label: busyId === m.id ? 'Submitting…' : 'Submit milestone', onSelect: () => submit(m) },
                    role !== ROLES.accounts && !!m.project.leadId && { label: 'Open lead', onSelect: () => setOpenLeadId(m.project.leadId) },
                  ]}
                />
              )}
              empty={<NoMatches noun="milestones" onClear={view.clearFilters} />}
              minWidth={980}
            />
            <TableFooter view={view} />
          </>
        )}
      </div>

      {openId && rows.some(r => r.id === openId) && (
        <MilestoneJourney
          rows={rows}
          selectedId={openId}
          canSubmit={canSubmit}
          busy={busyId !== null}
          onSelect={setOpenId}
          onSubmit={submit}
          onClose={() => setOpenId(null)}
        />
      )}
      {openLeadId && <LeadDetailById leadId={openLeadId} onClose={() => setOpenLeadId(null)} />}
      {confirmDialog}
    </div>
  )
}
