import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, INVOICE_SYNC_EVENT, NOTIFICATION_EVENT } from '../lib/api'
import type { Invoice } from '../lib/api'
import { DatePicker } from './form/DatePicker'
import { btn } from '../lib/ui'
import { INPUT_CLS } from '../lib/formStyles'
import { formatINR } from '../lib/format'

const REFRESH_MS = 5 * 60_000
const pad = (n: number) => String(n).padStart(2, '0')
const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dayOf = (iso: string) => iso.slice(0, 10)
const show = (iso: string) => { const [y, m, d] = dayOf(iso).split('-'); return `${d}-${m}-${y}` }

// The date an unpaid invoice was expected to be paid: the agreed next payment
// if one was set, otherwise the invoice's own due date.
const expectedOn = (i: Invoice) => i.nextPaymentDate ?? i.dueDate
const outstanding = (i: Invoice) => i.amount - i.payments.reduce((s, p) => s + p.amountReceived, 0)

// An invoice still owing money whose expected date has gone by.
function isMissed(i: Invoice, today: string): boolean {
  const on = expectedOn(i)
  return !!on && i.status !== 'Paid' && i.status !== 'Draft' && outstanding(i) > 0 && dayOf(on) < today
}

// Compulsory: the moment an invoice's due / next-payment date passes without
// the money in, Accounts has to say why and when it's now expected. There is
// no close button, Esc or click-outside — the invoice is unblocked only by
// answering. The answer (reason + new date) is kept on the invoice, and the
// new date is what the reminders then follow. Mounted once for the roles that
// manage invoices; shows one invoice at a time.
export function MissedPaymentPrompt() {
  const [missed, setMissed] = useState<Invoice[]>([])
  const [reason, setReason] = useState('')
  const [nextDate, setNextDate] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api<{ invoices: Invoice[] }>('/invoices', { auth: true })
      .then(({ invoices }) => {
        const today = toIso(new Date())
        setMissed(invoices.filter(i => isMissed(i, today)).sort((a, b) => dayOf(expectedOn(a)!).localeCompare(dayOf(expectedOn(b)!))))
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(load, REFRESH_MS)
    window.addEventListener(INVOICE_SYNC_EVENT, load)
    window.addEventListener(NOTIFICATION_EVENT, load)
    return () => {
      clearInterval(timer)
      window.removeEventListener(INVOICE_SYNC_EVENT, load)
      window.removeEventListener(NOTIFICATION_EVENT, load)
    }
  }, [load])

  const invoice = missed[0]
  // A fresh form for each invoice asked about.
  useEffect(() => { setReason(''); setNextDate(''); setError(null) }, [invoice?.id])
  if (!invoice) return null

  const missedOn = dayOf(expectedOn(invoice)!)
  const today = toIso(new Date())
  const earliest = missedOn > today ? missedOn : today
  const who = invoice.project?.lead?.plant?.client?.clientName ?? invoice.project?.lead?.plant?.plantName

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (reason.trim().length < 3) { setError('Please tell us why the payment was not received (at least 3 characters).'); return }
    if (!nextDate) { setError('Enter when the payment is now expected.'); return }
    if (nextDate <= missedOn || nextDate < today) { setError('The new date must be after the missed date and not in the past.'); return }
    setSaving(true)
    setError(null)
    try {
      await api(`/invoices/${invoice.id}/missed-payment`, { method: 'POST', auth: true, body: { reason: reason.trim(), nextPaymentDate: nextDate } })
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm">
      <form
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="missed-payment-title"
        onSubmit={submit}
        className="flex max-h-[90vh] w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-2xl border border-gray-100 bg-white p-5 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
      >
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-500">
            Payment not received{missed.length > 1 ? ` · 1 of ${missed.length}` : ''}
          </p>
          <h3 id="missed-payment-title" className="mt-1 text-base font-bold text-gray-900 dark:text-gray-100">
            Why was {invoice.invoiceNumber} not paid on {show(missedOn)}?
          </h3>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            {who ? `${who} · ` : ''}{formatINR(outstanding(invoice))} still outstanding. You need to answer before carrying on.
          </p>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
          Reason payment was not received *
          <textarea
            value={reason}
            onChange={e => setReason(e.target.value)}
            autoFocus
            rows={3}
            placeholder="e.g. Client's finance team asked for a revised invoice / payment approval pending / client requested more time"
            className={INPUT_CLS}
          />
        </label>

        <div className="flex flex-col gap-1 text-xs font-medium text-gray-600 dark:text-gray-400">
          Payment is now expected on *
          <DatePicker value={nextDate} onChange={setNextDate} min={earliest} label="New expected payment date" />
        </div>

        {invoice.delays && invoice.delays.length > 0 && (
          <p className="text-[11px] text-gray-400">Delayed {invoice.delays.length} time{invoice.delays.length === 1 ? '' : 's'} before.</p>
        )}
        {error && <p className="text-xs text-red-500 dark:text-red-400">{error}</p>}
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={btn('primary', 'md')}>{saving ? 'Saving…' : 'Save and continue'}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
