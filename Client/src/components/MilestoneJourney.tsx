import { useMemo } from 'react'
import type { MilestoneRow } from '../lib/api'
import { Modal } from './Modal'
import { formatINR } from '../lib/format'
import { formatDate, daysFromToday } from '../lib/relativeTime'
import { STAGE_TONES, achieved, clientOf, outstandingOf, paidOf, stageOf } from '../lib/milestoneStages'
import { btn } from '../lib/ui'

// A project's milestones as a journey: a track that fills up to what has been
// achieved, a node per milestone (a tick once submitted, a pulsing ring on the
// one that is next) and a card beside each with its amount, due date, invoice
// and how much of it has been paid. Everything eases in one after another;
// with reduced motion on it just appears. Click any card to focus it.
export function MilestoneJourney({ rows, selectedId, canSubmit, busy, onSelect, onSubmit, onClose }: {
  rows: MilestoneRow[]
  selectedId: string
  canSubmit: boolean
  busy: boolean
  onSelect: (id: string) => void
  onSubmit: (m: MilestoneRow) => void
  onClose: () => void
}) {
  const selected = rows.find(r => r.id === selectedId)!
  const steps = useMemo(
    () => rows.filter(r => r.projectId === selected.projectId).sort((a, b) => a.sortOrder - b.sortOrder),
    [rows, selected.projectId],
  )
  const total = steps.reduce((s, m) => s + m.amount, 0)
  const done = steps.filter(achieved)
  const doneValue = done.reduce((s, m) => s + m.amount, 0)
  const collected = steps.reduce((s, m) => s + paidOf(m), 0)
  const nextId = steps.find(m => !m.submittedAt)?.id
  const pct = total > 0 ? Math.round((doneValue / total) * 100) : 0
  const client = clientOf(selected)

  return (
    <Modal
      width="lg"
      title={selected.project.projectName}
      subtitle={[selected.project.workOrderNo, client].filter(Boolean).join(' · ')}
      onClose={onClose}
      bodyClassName="px-5 py-5"
    >
      {/* overall progress */}
      <div className="mb-6 rounded-2xl bg-gradient-to-br from-orange-50 to-rose-50 p-4 dark:from-orange-500/10 dark:to-rose-500/10">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
            {done.length} of {steps.length} milestone{steps.length === 1 ? '' : 's'} achieved
          </p>
          <p className="text-xs tabular-nums text-gray-600 dark:text-gray-300">{formatINR(doneValue)} of {formatINR(total)} · {pct}%</p>
        </div>
        <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-white/80 dark:bg-gray-800">
          <div className="ms-fill-x h-full rounded-full bg-gradient-to-r from-rose-400 to-orange-400" style={{ width: `${pct}%`, animationDelay: '120ms' }} />
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Collected <strong className="tabular-nums text-emerald-600 dark:text-emerald-400">{formatINR(collected)}</strong> of the {formatINR(doneValue)} invoiced so far
        </p>
      </div>

      {/* the journey */}
      <ol className="relative">
        {steps.map((m, i) => {
          const stage = stageOf(m)
          const isDone = achieved(m)
          const isNext = m.id === nextId
          const isSel = m.id === selectedId
          const last = i === steps.length - 1
          const paid = paidOf(m)
          const payPct = m.invoice && m.invoice.amount > 0 ? Math.min(100, Math.round((paid / m.invoice.amount) * 100)) : 0
          const days = m.expectedDate ? daysFromToday(m.expectedDate) : null
          const delay = `${i * 110}ms`
          return (
            <li key={m.id} className="relative flex gap-4 pb-5 last:pb-0">
              {/* node + the track down to the next one */}
              <div className="relative flex w-9 shrink-0 flex-col items-center">
                <span
                  className={`ms-pop z-10 flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${isDone
                    ? 'bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-sm'
                    : isNext
                      ? 'ms-pulse border-2 border-orange-400 bg-white text-orange-500 dark:bg-gray-900'
                      : 'border-2 border-gray-200 bg-white text-gray-400 dark:border-gray-700 dark:bg-gray-900'}`}
                  style={{ animationDelay: delay }}
                  aria-hidden="true"
                >
                  {isDone ? (
                    <svg className="h-4.5 w-4.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 111.4-1.4l3.8 3.8 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" /></svg>
                  ) : i + 1}
                </span>
                {!last && (
                  <span className="relative mt-1 w-0.5 flex-1 rounded-full bg-gray-200 dark:bg-gray-700">
                    {isDone && <span className="ms-fill-y absolute inset-0 rounded-full bg-gradient-to-b from-emerald-400 to-teal-400" style={{ animationDelay: `${i * 110 + 200}ms` }} />}
                  </span>
                )}
              </div>

              {/* the card (the submit button sits under it, not inside it) */}
              <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onSelect(m.id)}
                aria-pressed={isSel}
                className={`ms-rise block w-full rounded-2xl border bg-white p-3.5 text-left shadow-sm outline-none transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-orange-300 dark:bg-gray-900 ${isSel
                  ? 'border-orange-300 ring-2 ring-orange-200 dark:border-orange-500/60 dark:ring-orange-500/20'
                  : 'border-gray-100 dark:border-gray-800'}`}
                style={{ animationDelay: delay }}
              >
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{m.name}</p>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      {m.expectedDate ? <>Due {formatDate(m.expectedDate)}{!isDone && days !== null ? ` · ${days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}` : ''}</> : 'No due date'}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">{formatINR(m.amount)}</span>
                    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STAGE_TONES[stage]}`}>{stage}</span>
                  </div>
                </div>

                {m.invoice ? (
                  <div className="mt-3">
                    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-[11px] text-gray-500 dark:text-gray-400">
                      <span>{m.invoice.invoiceNumber} · {m.invoice.status}</span>
                      <span className="tabular-nums">{formatINR(paid)} paid{outstandingOf(m) > 0 ? <> · <span className="font-semibold text-rose-600 dark:text-rose-400">{formatINR(outstandingOf(m))} to collect</span></> : ''}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                      <div className="ms-fill-x h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400" style={{ width: `${payPct}%`, animationDelay: `${i * 110 + 300}ms` }} />
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">{isNext ? 'Next up — not submitted yet' : 'Not submitted yet'}</p>
                )}

              </button>
              {isSel && canSubmit && !m.submittedAt && (
                <div className="mt-2 flex justify-end">
                  <button type="button" disabled={busy} onClick={() => onSubmit(m)} className={btn('primary', 'sm')}>Submit & raise invoice</button>
                </div>
              )}
              </div>
            </li>
          )
        })}
      </ol>
    </Modal>
  )
}
