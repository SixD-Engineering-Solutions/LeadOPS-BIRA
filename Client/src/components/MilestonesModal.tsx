import { useState } from 'react'
import { api } from '../lib/api'
import type { Project, ProjectMilestone } from '../lib/api'
import { Modal } from './Modal'
import Segmented from './Segmented'
import { DatePicker } from './form/DatePicker'
import { formatINR } from '../lib/format'
import { formatDate } from '../lib/relativeTime'
import { toast } from '../lib/toast'
import { useConfirm } from '../lib/useConfirm'
import { btn } from '../lib/ui'

const inputCls = 'w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:border-transparent focus:ring-2 focus:ring-orange-300 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'

// How a project is billed. "One submission" is the original flow: Accounts
// invoice it once it is completed. "Milestones" is for work submitted in
// several parts: plan each part with its amount, and submitting one raises that
// part's invoice and tells Accounts to collect it. BD / admins plan and submit;
// Accounts only see the list.
export function MilestonesModal({ project, canEdit, onClose, onChanged }: {
  project: Project
  canEdit: boolean
  onClose: () => void
  /** Called after anything changed, so the page can reload the project list. */
  onChanged: () => void
}) {
  const [mode, setMode] = useState<'single' | 'milestones'>(project.billingMode ?? 'single')
  const [milestones, setMilestones] = useState<ProjectMilestone[]>(project.milestones ?? [])
  const [form, setForm] = useState({ name: '', amount: '', expectedDate: '' })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dialog, confirm] = useConfirm()

  const order = project.proposal?.value ?? null
  const planned = milestones.reduce((s, m) => s + m.amount, 0)
  const invoiced = milestones.filter(m => m.submittedAt).reduce((s, m) => s + m.amount, 0)
  const anySubmitted = milestones.some(m => m.submittedAt)

  async function run<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(key)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
      return undefined
    } finally {
      setBusy(null)
    }
  }

  async function changeMode(next: 'single' | 'milestones') {
    if (next === mode) return
    if (next === 'single' && milestones.length > 0) {
      const ok = await confirm({ title: 'Back to one submission?', message: 'The planned milestones will be removed. This project will be billed once, when it is completed.', confirmLabel: 'Switch', danger: true })
      if (!ok) return
    }
    const done = await run('mode', () => api(`/projects/${project.id}`, { method: 'PATCH', auth: true, body: { billingMode: next } }))
    if (done === undefined) return
    setMode(next)
    if (next === 'single') setMilestones([])
    onChanged()
  }

  async function addMilestone(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { setError('Give the milestone a name.'); return }
    if (!form.amount || Number(form.amount) <= 0) { setError('Enter an amount greater than 0.'); return }
    const res = await run('add', () => api<{ milestones: ProjectMilestone[] }>(`/projects/${project.id}/milestones`, {
      method: 'POST', auth: true,
      body: { name: form.name.trim(), amount: Number(form.amount), expectedDate: form.expectedDate || null },
    }))
    if (!res) return
    setMilestones(res.milestones)
    setForm({ name: '', amount: '', expectedDate: '' })
    onChanged()
  }

  async function remove(m: ProjectMilestone) {
    const res = await run(m.id, () => api<{ milestones: ProjectMilestone[] }>(`/projects/${project.id}/milestones/${m.id}`, { method: 'DELETE', auth: true }))
    if (!res) return
    setMilestones(res.milestones)
    onChanged()
  }

  async function submit(m: ProjectMilestone) {
    const ok = await confirm({
      title: `Submit “${m.name}”?`,
      message: <>This raises an invoice for <strong>{formatINR(m.amount)}</strong> and tells the Accounts team to collect the payment.</>,
      confirmLabel: 'Submit & raise invoice',
    })
    if (!ok) return
    const res = await run(m.id, () => api<{ milestones: ProjectMilestone[]; invoice: { invoiceNumber: string } }>(`/projects/${project.id}/milestones/${m.id}/submit`, { method: 'POST', auth: true }))
    if (!res) return
    setMilestones(res.milestones)
    toast(`${m.name} submitted — invoice ${res.invoice.invoiceNumber} raised`)
    onChanged()
  }

  return (
    <Modal title="Billing" subtitle={`${project.workOrderNo} · ${project.projectName}`} onClose={onClose} width="lg">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {canEdit ? (
            <Segmented
              label="How this project is billed"
              size="md"
              value={mode}
              onChange={changeMode}
              options={[{ value: 'single', label: 'One submission' }, { value: 'milestones', label: 'Milestones' }]}
            />
          ) : (
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">{mode === 'milestones' ? 'Billed by milestone' : 'One submission'}</span>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {mode === 'milestones'
              ? 'Each submission raises its own invoice and payment.'
              : 'Billed once, when the project is completed.'}
          </p>
        </div>
        {mode === 'single' && canEdit && anySubmitted === false && (
          <p className="rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-500 dark:bg-gray-800 dark:text-gray-400">
            Does this work go in several submissions? Switch to <strong>Milestones</strong> to plan each one with its own amount.
          </p>
        )}

        {mode === 'milestones' && (
          <>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
              <span>Planned <strong className="tabular-nums text-gray-800 dark:text-gray-100">{formatINR(planned)}</strong>{order ? <> of {formatINR(order)} order</> : null}</span>
              <span>Invoiced <strong className="tabular-nums text-gray-800 dark:text-gray-100">{formatINR(invoiced)}</strong></span>
            </div>

            {milestones.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-400 dark:border-gray-700">No milestones yet{canEdit ? ' — add the first below.' : '.'}</p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100 dark:divide-gray-800 dark:border-gray-800">
                {milestones.map((m, i) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{i + 1}. {m.name}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {formatINR(m.amount)}{m.expectedDate ? ` · due ${formatDate(m.expectedDate)}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {m.submittedAt ? (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                          Invoiced{m.invoice ? ` · ${m.invoice.invoiceNumber}` : ''}
                        </span>
                      ) : (
                        <>
                          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-semibold text-gray-500 dark:bg-gray-800 dark:text-gray-400">Planned</span>
                          {canEdit && (
                            <>
                              <button type="button" disabled={busy === m.id} onClick={() => submit(m)} className={btn('primary', 'sm')}>{busy === m.id ? 'Working…' : 'Submit'}</button>
                              <button type="button" disabled={busy === m.id} onClick={() => remove(m)} className="text-xs font-medium text-rose-500 hover:text-rose-700 disabled:opacity-50 dark:text-rose-400">Remove</button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {canEdit && (
              <form onSubmit={addMilestone} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_130px_150px_auto]">
                <label className="col-span-2 flex flex-col gap-1 text-[11px] font-medium text-gray-500 dark:text-gray-400 sm:col-span-1">
                  Milestone
                  <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Scan data delivery" className={inputCls} />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-gray-500 dark:text-gray-400">
                  Amount (₹)
                  <input type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} placeholder="Amount" className={inputCls} />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-medium text-gray-500 dark:text-gray-400">
                  Payment due
                  <DatePicker value={form.expectedDate} onChange={v => setForm({ ...form, expectedDate: v })} label="Payment due" />
                </label>
                <button disabled={busy === 'add'} className={btn('secondary', 'md')}>{busy === 'add' ? 'Adding…' : 'Add'}</button>
              </form>
            )}
          </>
        )}

        {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={btn('secondary', 'md')}>Close</button>
        </div>
      </div>
      {dialog}
    </Modal>
  )
}
