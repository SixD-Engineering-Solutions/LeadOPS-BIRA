import { SegmentBadge } from '../components/SegmentBadge'
import { DOMESTIC, isInternational, segmentOf } from '../lib/segment'
import { ROLES } from '../lib/roles'
import type { Role } from '../lib/roles'
import { useEffect, useState } from 'react'
import { api, INVOICE_SYNC_EVENT, INVOICE_STATUSES } from '../lib/api'
import type { Invoice, InvoiceStatus, Project } from '../lib/api'
import { ErrorBanner } from '../components/ErrorBanner'
import { INVOICE_STATUS_STYLES, DEFAULT_STATUS_STYLE } from '../lib/statusStyles'
import { formatINR } from '../lib/format'
import { EmptyState } from '../components/EmptyState'
import { PageHeader, NewButton } from '../components/PageHeader'
import { CreatePanel } from '../components/CreatePanel'
import { PAGE_CLASS } from '../lib/pageChrome'
import { Field } from '../components/form/Field'
import { SearchSelect } from '../components/form/SearchSelect'
import { inputCls as fieldCls, focusFirstInvalid } from '../lib/formStyles'
import type { FieldErrors } from '../lib/formStyles'
import { toast } from '../lib/toast'
import { SkeletonRows } from '../components/Skeleton'
import { LeadDetailById } from '../components/LeadDetailModal'
import { useTableView } from '../lib/useTableView'
import { useConfirm } from '../lib/useConfirm'
import { DataGrid } from '../components/table/DataGrid'
import type { Column } from '../components/table/DataGrid'
import { TableToolbar, TableFooter, NoMatches, RefreshButton } from '../components/table/TableToolbar'
import { MenuSelect } from '../components/table/MenuSelect'
import { RowMenu } from '../components/table/RowMenu'
import { DueDate } from '../components/table/RelTime'
import { formatDate, formatRelative } from '../lib/relativeTime'
import { btn } from '../lib/ui'
import { DatePicker } from '../components/form/DatePicker'
import { InvoiceDocuments } from '../components/InvoiceDocuments'

const statusStyle = (name: string) => INVOICE_STATUS_STYLES[name] ?? DEFAULT_STATUS_STYLE
const fmtMoney = formatINR
const paidOf = (inv: Invoice) => inv.payments.reduce((sum, p) => sum + p.amountReceived, 0)
const outstandingOf = (inv: Invoice) => Math.max(0, inv.amount - paidOf(inv))
const clientOf = (inv: Invoice) => inv.project?.lead?.plant?.client?.clientName ?? null
const plantOf = (inv: Invoice) => inv.project?.lead?.plant?.plantName ?? null
const isOverdue = (inv: Invoice) => inv.status === 'Overdue' || (outstandingOf(inv) > 0 && !!inv.dueDate && new Date(inv.dueDate).getTime() < Date.now())

const inputCls = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-orange-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'
const emptyForm = { projectId: '', amount: '', invoiceDate: '', dueDate: '' }
const emptyPaymentForm = { amountReceived: '', paymentDate: new Date().toISOString().slice(0, 10), notes: '', nextPaymentDate: '' }

// Accounts (and admins) raise invoices and record payments; BD can see the
// invoices on their own projects but not change them.
export default function Invoices({ isAdmin, role }: { isAdmin: boolean; role: Role }) {
  const canManage = role === ROLES.admin || role === ROLES.accounts
  const canOpenLead = role !== ROLES.accounts
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [form, setForm] = useState({ ...emptyForm })
  const [creating, setCreating] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'projectId' | 'amount'>>({})

  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [paymentForm, setPaymentForm] = useState({ ...emptyPaymentForm })
  const [payingId, setPayingId] = useState<string | null>(null)
  const [payError, setPayError] = useState<string | null>(null)
  const [voidingId, setVoidingId] = useState<string | null>(null)

  function load() {
    api<{ invoices: Invoice[] }>('/invoices', { auth: true })
      .then(({ invoices }) => { setInvoices(invoices); setError(null) })
      .catch(e => setError(e instanceof Error ? e.message : 'Failed to load invoices.'))
      .finally(() => setLoading(false))
  }
  // First load: `loading` starts true. Refreshes show the spinner again.
  const reload = () => { setLoading(true); load() }
  useEffect(() => { load() }, [])
  useEffect(() => {
    api<{ projects: Project[] }>('/projects', { auth: true }).then(({ projects }) => setProjects(projects)).catch(() => {})
  }, [])

  // Live updates — an invoice created/updated (including a payment logged by
  // anyone) resyncs this list.
  useEffect(() => {
    function onInvoiceSync() { load() }
    window.addEventListener(INVOICE_SYNC_EVENT, onInvoiceSync)
    return () => window.removeEventListener(INVOICE_SYNC_EVENT, onInvoiceSync)
  }, [])


  // What's left to invoice on a project: its order (the won proposal's value)
  // minus what's already invoiced. null when there's no order value to check
  // against (a project raised by hand). The server enforces the same rule.
  const headroom = (projectId: string) => {
    const order = projects.find(p => p.id === projectId)?.proposal?.value
    if (!order) return null
    const invoiced = invoices.filter(i => i.projectId === projectId).reduce((s, i) => s + Number(i.amount), 0)
    return { order, invoiced, left: Math.max(0, Math.round((order - invoiced) * 100) / 100) }
  }
  const room = form.projectId ? headroom(form.projectId) : null

  async function createInvoice(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    const errs: typeof fieldErrors = {}
    if (!form.projectId) errs.projectId = 'Choose the project to bill.'
    else if (projects.find(p => p.id === form.projectId)?.billingMode === 'milestones') errs.projectId = 'This project is billed by milestone — its invoices are raised when a milestone is submitted (Projects → Billing & milestones).'
    if (!form.amount || Number(form.amount) <= 0) errs.amount = 'Enter an amount greater than 0.'
    else if (room && Number(form.amount) > room.left) errs.amount = room.left === 0 ? `This project is fully invoiced (${fmtMoney(room.order)} order). Raise the proposal's value first if the order grew.` : `Only ${fmtMoney(room.left)} is left to invoice on this ${fmtMoney(room.order)} order.`
    setFieldErrors(errs)
    if (Object.keys(errs).length) { focusFirstInvalid(); return }
    setCreating(true)
    try {
      const { invoice } = await api<{ invoice: Invoice }>('/invoices', {
        method: 'POST',
        auth: true,
        body: {
          projectId: form.projectId,
          amount: Number(form.amount),
          invoiceDate: form.invoiceDate || undefined,
          dueDate: form.dueDate || undefined,
        },
      })
      setInvoices(prev => [invoice, ...prev])
      setForm({ ...emptyForm })
      setShowCreate(false)
      toast(`Invoice ${invoice.invoiceNumber} raised · ${fmtMoney(invoice.amount)}`)
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not create invoice.')
    } finally {
      setCreating(false)
    }
  }

  async function changeStatus(id: string, status: InvoiceStatus) {
    try {
      const { invoice } = await api<{ invoice: Invoice }>(`/invoices/${id}`, { method: 'PATCH', auth: true, body: { status } })
      setInvoices(prev => prev.map(i => (i.id === id ? invoice : i)))
      toast(`${invoice.invoiceNumber} marked ${invoice.status}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update status.')
    }
  }

  function toggleExpanded(id: string) {
    setExpandedId(prev => (prev === id ? null : id))
    setPaymentForm({ ...emptyPaymentForm })
    setPayError(null)
  }

  async function logPayment(e: React.FormEvent, invoiceId: string) {
    e.preventDefault()
    setPayError(null)
    if (!paymentForm.amountReceived || Number(paymentForm.amountReceived) <= 0) { setPayError('Amount must be greater than 0.'); return }
    const target = invoices.find(i => i.id === invoiceId)
    if (target && Number(paymentForm.amountReceived) < outstandingOf(target) && !paymentForm.nextPaymentDate) {
      setPayError('This is a part payment — enter when the next payment is due.')
      return
    }
    setPayingId(invoiceId)
    try {
      const { invoice } = await api<{ invoice: Invoice }>(`/invoices/${invoiceId}/payments`, {
        method: 'POST',
        auth: true,
        body: {
          amountReceived: Number(paymentForm.amountReceived),
          paymentDate: paymentForm.paymentDate || undefined,
          notes: paymentForm.notes || undefined,
          nextPaymentDate: paymentForm.nextPaymentDate || undefined,
        },
      })
      setInvoices(prev => prev.map(i => (i.id === invoiceId ? invoice : i)))
      setPaymentForm({ ...emptyPaymentForm })
      toast(`Payment of ${fmtMoney(Number(paymentForm.amountReceived))} logged on ${invoice.invoiceNumber}`)
    } catch (e) {
      setPayError(e instanceof Error ? e.message : 'Could not record payment.')
    } finally {
      setPayingId(null)
    }
  }

  const [confirmDialog, confirm] = useConfirm()
  async function voidPayment(invoiceId: string, paymentId: string) {
    const ok = await confirm({
      title: 'Void this payment?',
      message: 'It stops counting toward what’s been paid. Record a corrected one afterwards if needed.',
      confirmLabel: 'Void payment',
      danger: true,
    })
    if (!ok) return
    setVoidingId(paymentId)
    try {
      const { invoice } = await api<{ invoice: Invoice }>(`/invoices/${invoiceId}/payments/${paymentId}`, { method: 'DELETE', auth: true })
      setInvoices(prev => prev.map(i => (i.id === invoiceId ? invoice : i)))
    } catch (e) {
      setPayError(e instanceof Error ? e.message : 'Could not void payment.')
    } finally {
      setVoidingId(null)
    }
  }

  const [openLeadId, setOpenLeadId] = useState<string | null>(null)

  const view = useTableView<Invoice>({
    id: 'invoices',
    rows: invoices,
    search: inv => [inv.invoiceNumber, inv.project?.workOrderNo, inv.project?.projectName, clientOf(inv), plantOf(inv), inv.status].join(' '),
    views: [
      { id: 'all', label: 'All' },
      { id: 'outstanding', label: 'Outstanding', match: inv => outstandingOf(inv) > 0 },
      { id: 'overdue', label: 'Overdue', match: isOverdue },
      { id: 'paid', label: 'Paid', match: inv => outstandingOf(inv) <= 0 },
      { id: 'international', label: 'International', match: inv => isInternational(inv.project?.lead) },
    ],
    filters: [
      { id: 'status', label: 'Status', value: inv => inv.status, order: INVOICE_STATUSES },
      { id: 'client', label: 'Client', value: clientOf },
      { id: 'segment', label: 'Segment', value: inv => segmentOf(inv.project?.lead), order: [DOMESTIC] },
    ],
    sorts: {
      invoice: { value: inv => inv.invoiceNumber, firstDir: 'desc' },
      client: { value: clientOf },
      date: { value: inv => (inv.invoiceDate ? new Date(inv.invoiceDate).getTime() : null), firstDir: 'desc' },
      due: { value: inv => (inv.dueDate ? new Date(inv.dueDate).getTime() : null) },
      amount: { value: inv => inv.amount, firstDir: 'desc' },
      outstanding: { value: outstandingOf, firstDir: 'desc' },
      status: { value: inv => INVOICE_STATUSES.indexOf(inv.status as InvoiceStatus) },
    },
    defaultSort: { id: 'invoice', dir: 'desc' },
  })

  const columns: Column<Invoice>[] = [
    {
      id: 'invoice', header: 'Invoice', sticky: true, className: 'min-w-[230px] max-w-[300px]',
      cell: inv => (
        <div className="flex min-w-0 items-center gap-2">
          <svg className={`h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform ${expandedId === inv.id ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d="M7.2 14.8a1 1 0 010-1.4l3.4-3.4-3.4-3.4a1 1 0 011.4-1.4l4.1 4.1a1 1 0 010 1.4l-4.1 4.1a1 1 0 01-1.4 0z" clipRule="evenodd" />
          </svg>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{inv.invoiceNumber}</p>
            <p className="truncate text-xs text-gray-500 dark:text-gray-400">{inv.project?.workOrderNo} · {inv.project?.projectName}</p>
            {inv.milestone && <p className="truncate text-[11px] font-medium text-violet-600 dark:text-violet-400">Milestone: {inv.milestone.name}</p>}
          </div>
        </div>
      ),
    },
    { id: 'client', header: 'Client', className: 'max-w-[180px]', cell: inv => <span className="flex items-center gap-1.5 text-gray-700 dark:text-gray-200"><span className="truncate">{clientOf(inv) ?? plantOf(inv) ?? '—'}</span><SegmentBadge lead={inv.project?.lead} /></span> },
    { id: 'date', header: 'Invoice date', cell: inv => (inv.invoiceDate ? <span className="whitespace-nowrap text-gray-600 dark:text-gray-300" title={formatRelative(inv.invoiceDate)}>{formatDate(inv.invoiceDate)}</span> : <span className="text-gray-300 dark:text-gray-600">—</span>) },
    { id: 'due', header: 'Due', cell: inv => <DueDate ts={inv.dueDate} done={outstandingOf(inv) <= 0} /> },
    { id: 'amount', header: 'Amount', align: 'right', cell: inv => <span className="text-sm font-medium text-gray-800 dark:text-gray-100">{fmtMoney(inv.amount)}</span> },
    {
      id: 'outstanding', header: 'Outstanding', align: 'right',
      cell: inv => outstandingOf(inv) > 0
        ? <span className="font-semibold text-rose-600 dark:text-rose-400">{fmtMoney(outstandingOf(inv))}</span>
        : <span className="text-emerald-600 dark:text-emerald-400">Paid in full</span>,
    },
    {
      id: 'status', header: 'Status',
      cell: inv => <MenuSelect variant="pill" label={`Status of ${inv.invoiceNumber}`} value={inv.status} options={INVOICE_STATUSES.map(s => ({ value: s, label: s }))} toneOf={statusStyle} disabled={!canManage} onChange={v => changeStatus(inv.id, v as InvoiceStatus)} />,
    },
  ]

  // The payments panel under an opened invoice: log one, see and void them.
  const renderPayments = (inv: Invoice) => (
    <div className="max-w-3xl">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <span>Invoiced <strong className="font-semibold tabular-nums text-gray-800 dark:text-gray-100">{fmtMoney(inv.amount)}</strong></span>
        <span>Received <strong className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{fmtMoney(paidOf(inv))}</strong></span>
        <span>Outstanding <strong className={`font-semibold tabular-nums ${outstandingOf(inv) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-gray-800 dark:text-gray-100'}`}>{fmtMoney(outstandingOf(inv))}</strong></span>
      </div>

      {canManage && <form onSubmit={e => logPayment(e, inv.id)} onClick={e => e.stopPropagation()} className="mb-3 grid grid-cols-2 gap-2 items-end sm:grid-cols-5">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Amount received (₹)</span>
          <input type="number" value={paymentForm.amountReceived} onChange={e => setPaymentForm({ ...paymentForm, amountReceived: e.target.value })} placeholder="Amount" aria-label="Amount received" className={inputCls} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Payment received on</span>
          <DatePicker value={paymentForm.paymentDate} onChange={v => setPaymentForm({ ...paymentForm, paymentDate: v })} label="Payment date" />
        </div>
        {Number(paymentForm.amountReceived) > 0 && Number(paymentForm.amountReceived) < outstandingOf(inv) ? (
          <div className="flex flex-col gap-1" title="Accounts is reminded on this date to collect the balance.">
            <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Next payment due <span className="text-rose-500">*</span></span>
            <DatePicker value={paymentForm.nextPaymentDate} onChange={v => setPaymentForm({ ...paymentForm, nextPaymentDate: v })} label="Next payment due" />
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Next payment due</span>
            <p className="flex h-9 items-center text-xs text-gray-400">{Number(paymentForm.amountReceived) > 0 ? 'Not needed — fully paid' : 'Shown for part payments'}</p>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Notes</span>
          <input value={paymentForm.notes} onChange={e => setPaymentForm({ ...paymentForm, notes: e.target.value })} placeholder="Notes" aria-label="Notes" className={inputCls} />
        </div>
        <button disabled={payingId === inv.id} className={btn('primary', 'sm')}>
          {payingId === inv.id ? 'Saving…' : 'Log payment'}
        </button>
      </form>}
      {payError && <p className="mb-2 text-xs text-red-500 dark:text-red-400">{payError}</p>}

      <InvoiceDocuments invoiceId={inv.id} invoiceNumber={inv.invoiceNumber} />

      {inv.payments.length === 0 ? (
        <p className="text-xs text-gray-400 dark:text-gray-500">No payments recorded yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100 bg-white dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-900">
          {inv.payments.map(p => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3.5 py-2 text-xs">
              <span className="min-w-0">
                <span className="font-semibold tabular-nums text-gray-800 dark:text-gray-100">{fmtMoney(p.amountReceived)}</span>
                <span className="text-gray-500 dark:text-gray-400"> · {formatDate(p.paymentDate)}</span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="text-gray-400 dark:text-gray-500">{p.recordedByUser ? (p.recordedByUser.userName || p.recordedByUser.email) : ''}</span>
                {isAdmin && (
                  <button type="button" onClick={e => { e.stopPropagation(); voidPayment(inv.id, p.id) }} disabled={voidingId === p.id} className="font-medium text-rose-500 hover:text-rose-700 disabled:opacity-50 dark:text-rose-400 dark:hover:text-rose-300">
                    {voidingId === p.id ? 'Voiding…' : 'Void'}
                  </button>
                )}
              </span>
              {p.notes && <p className="basis-full rounded-lg border-l-4 border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-500 dark:bg-amber-500/10 dark:text-amber-200"><span className="font-semibold">Note:</span> {p.notes}</p>}
            </li>
          ))}
        </ul>
      )}

      {inv.delays && inv.delays.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-500">Missed payments</p>
          <ul className="flex flex-col gap-1.5">
            {inv.delays.map(d => (
              <li key={d.id} className="rounded-lg border-l-4 border-rose-400 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-900 dark:border-rose-500 dark:bg-rose-500/10 dark:text-rose-200">
                <p className="font-medium"><span className="font-semibold">Due {formatDate(d.missedDate)} — not received:</span> {d.reason}</p>
                <p className="mt-0.5 text-[11px] opacity-75">Now expected {formatDate(d.newDate)}{d.recordedByUser ? ` · ${d.recordedByUser.userName || d.recordedByUser.email}` : ''}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )

  return (
    <div className={PAGE_CLASS}>
      <PageHeader title="Invoices" subtitle={canManage ? 'Bill a completed project and track payments received against it.' : 'Invoices and payments on your projects — managed by the Accounts team.'}>
        {canManage && <NewButton label="New invoice" onClick={() => setShowCreate(true)} />}
      </PageHeader>

      {/* list */}
      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <TableToolbar view={view} noun="invoices" exportCsv={{ filename: 'invoices', columns: columns }} placeholder="Search invoice, work order, client…">
          <RefreshButton onClick={reload} busy={loading} />
        </TableToolbar>

        {error && <ErrorBanner message={error} onRetry={reload} />}

        {loading && invoices.length === 0 ? (
          <SkeletonRows />
        ) : invoices.length === 0 && !error ? (
          <EmptyState icon="receipt" title="No invoices yet" message={canManage ? 'Bill a project, then log payments against it as they come in.' : 'Once a project is completed, the Accounts team raises its invoice here.'} action={canManage ? { label: 'Create invoice', onClick: () => setShowCreate(true) } : undefined} />
        ) : (
          <>
            <DataGrid
              columns={columns}
              rows={view.rows}
              getKey={inv => inv.id}
              view={view}
              onRowClick={inv => toggleExpanded(inv.id)}
              rowLabel={inv => `${expandedId === inv.id ? 'Hide' : 'Show'} payments for ${inv.invoiceNumber}`}
              expandedKey={expandedId}
              renderExpanded={renderPayments}
              actions={inv => (
                <RowMenu
                  label={inv.invoiceNumber}
                  actions={[
                    { label: expandedId === inv.id ? 'Hide payments' : canManage ? 'Payments & log a payment' : 'Payments', onSelect: () => toggleExpanded(inv.id) },
                    canOpenLead && !!inv.project?.lead?.id && { label: 'Open lead', onSelect: () => setOpenLeadId(inv.project!.lead!.id) },
                  ]}
                />
              )}
              empty={<NoMatches noun="invoices" onClear={view.clearFilters} />}
              minWidth={980}
            />
            <TableFooter view={view} />
          </>
        )}
      </div>

      {openLeadId && <LeadDetailById leadId={openLeadId} onClose={() => setOpenLeadId(null)} />}
      {confirmDialog}
      {showCreate && (
        <CreatePanel
          title="New invoice"
          subtitle="Bill one of your projects. Log payments against it from its row as they come in."
          onClose={() => setShowCreate(false)}
          onSubmit={createInvoice}
          saving={creating}
          submitLabel="Add invoice"
          savingLabel="Saving…"
          error={formError}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Project" required error={fieldErrors.projectId} className="sm:col-span-2">
              <SearchSelect
                value={form.projectId}
                onChange={v => { setForm({ ...form, projectId: v }); setFieldErrors(p => ({ ...p, projectId: undefined })) }}
                options={projects.map(p => {
                  const h = headroom(p.id)
                  return { value: p.id, label: `${p.workOrderNo} — ${p.projectName}`, hint: p.billingMode === 'milestones' ? 'Billed by milestone — submit one from Projects' : h?.left === 0 ? 'Fully invoiced' : !invoices.some(i => i.projectId === p.id) && p.billingHandoffAt ? 'Ready to invoice' : p.lead?.plant?.client?.clientName ?? undefined }
                })}
                emptyLabel="Select a project…"
                invalid={!!fieldErrors.projectId}
                label="Project"
              />
            </Field>
            <Field label="Amount (₹)" required error={fieldErrors.amount} hint={room ? (room.left === 0 ? `Fully invoiced — ${fmtMoney(room.order)} order` : `${fmtMoney(room.left)} left to invoice of the ${fmtMoney(room.order)} order`) : undefined}>
              <input type="number" value={form.amount} onChange={e => { setForm({ ...form, amount: e.target.value }); setFieldErrors(p => ({ ...p, amount: undefined })) }} placeholder="e.g. 500000" aria-invalid={!!fieldErrors.amount || undefined} className={fieldCls(!!fieldErrors.amount)} />
            </Field>
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
              Invoice date
              <DatePicker value={form.invoiceDate} onChange={v => setForm({ ...form, invoiceDate: v })} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
              Due date
              <DatePicker value={form.dueDate} onChange={v => setForm({ ...form, dueDate: v })} />
            </label>
          </div>
        </CreatePanel>
      )}
    </div>
  )
}
