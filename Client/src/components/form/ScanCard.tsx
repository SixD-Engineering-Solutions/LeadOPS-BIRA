import { useRef, useState } from 'react'
import { readCardText } from '../../lib/cardOcr'
import { parseCard, filledCount } from '../../lib/cardParser'
import type { CardFields } from '../../lib/cardParser'
import { btn } from '../../lib/ui'
import { CameraCapture } from './CameraCapture'

// "Scan a business card": a photo of the card fills the form's contact fields.
// On a phone "Take photo" opens its camera app; on a computer it opens a live
// webcam window (https or localhost only — otherwise it falls back to the file
// picker). "Upload" always picks an existing photo. The reading happens in the browser — the photo is not uploaded.
// `onFields` applies the result to the form and returns how many fields it
// actually filled (it never overwrites what's already typed).
export function ScanCard({ onFields }: { onFields: (fields: CardFields) => number }) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [live, setLive] = useState(false)
  const [note, setNote] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)

  // Phones: the native camera app, via the file input. Computers: a webcam window,
  // which browsers only allow on https or localhost.
  function takePhoto() {
    const phone = window.matchMedia('(pointer: coarse)').matches
    if (phone) { cameraRef.current?.click(); return }
    if (window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function') { setNote(null); setLive(true); return }
    setNote({ tone: 'warn', text: 'The camera only works on a secure (https) address. Choose a photo from your computer instead.' })
    uploadRef.current?.click()
  }

  async function scan(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) { setNote({ tone: 'warn', text: 'Choose a photo (JPG or PNG) of the card.' }); return }
    setBusy(true); setProgress(0); setNote(null)
    try {
      const fields = parseCard(await readCardText(file, setProgress))
      if (filledCount(fields) < 2) {
        setNote({ tone: 'warn', text: 'Couldn’t read much from that photo. Try again with the card flat, in good light, filling the frame.' })
      } else {
        const n = onFields(fields)
        setNote({ tone: 'ok', text: n ? `Filled ${n} field${n === 1 ? '' : 's'} from the card — please check them before saving.` : 'Read the card, but every field it found was already filled in.' })
      }
    } catch {
      setNote({ tone: 'warn', text: 'Couldn’t read that photo. Try another one, or type the details in.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-4 rounded-xl border border-dashed border-gray-300 bg-gray-50/60 p-3 dark:border-gray-700 dark:bg-gray-800/40">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300" aria-hidden="true">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8a2 2 0 012-2h2l1.5-2h7L17 6h2a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" /><circle cx="12" cy="13" r="3.5" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Scan a business card</p>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Fills in the contact details below. Read on this device — the photo isn’t uploaded.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" disabled={busy} onClick={takePhoto} className={btn('primary', 'md')}>
            {busy ? `Reading… ${Math.round(progress * 100)}%` : 'Take photo'}
          </button>
          <button type="button" disabled={busy} onClick={() => uploadRef.current?.click()} className={btn('secondary', 'md')}>Upload</button>
        </div>
      </div>
      {live && <CameraCapture onClose={() => setLive(false)} onCapture={file => { setLive(false); void scan(file) }} />}
      {note && (
        <p role="status" className={`mt-2 text-xs ${note.tone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{note.text}</p>
      )}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { void scan(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={uploadRef} type="file" accept="image/*" className="hidden" onChange={e => { void scan(e.target.files?.[0]); e.target.value = '' }} />
    </div>
  )
}
