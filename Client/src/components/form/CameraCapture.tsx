import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEscapeStack } from '../../lib/useEscapeStack'
import { btn } from '../../lib/ui'

// A live camera window for computers: shows the webcam, "Take photo" grabs the
// frame and hands it back as an image file. (Phones skip this and use their own
// camera app through the file button.) Needs https or localhost — browsers
// refuse camera access on a plain http address.
export function CameraCapture({ onCapture, onClose }: { onCapture: (file: File) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  useEscapeStack(onClose)

  useEffect(() => {
    let cancelled = false
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(stream => {
        if (cancelled) { stream.getTracks().forEach(t => t.stop()); return }
        streamRef.current = stream
        const v = videoRef.current
        if (v) { v.srcObject = stream; void v.play().then(() => setReady(true)).catch(() => setReady(true)) }
      })
      .catch((e: unknown) => {
        const name = e instanceof DOMException ? e.name : ''
        setError(name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Camera access is blocked. Allow it from the lock icon in the address bar, then try again — or close this and use Upload.'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'No camera was found on this device. Close this and use Upload instead.'
            : 'The camera couldn’t be started — another app may be using it. Close this and use Upload instead.')
      })
    return () => { cancelled = true; streamRef.current?.getTracks().forEach(t => t.stop()) }
  }, [])

  function snap() {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')?.drawImage(v, 0, 0)
    canvas.toBlob(blob => {
      if (!blob) return
      streamRef.current?.getTracks().forEach(t => t.stop())
      onCapture(new File([blob], 'business-card.jpg', { type: 'image/jpeg' }))
    }, 'image/jpeg', 0.92)
  }

  return createPortal(
    <div className="fade-in fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/70 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Take a photo of the card">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-900">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3 dark:border-gray-800">
          <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">Take a photo of the card</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200">
            <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" d="M4.3 4.3a1 1 0 011.4 0L10 8.6l4.3-4.3a1 1 0 111.4 1.4L11.4 10l4.3 4.3a1 1 0 01-1.4 1.4L10 11.4l-4.3 4.3a1 1 0 01-1.4-1.4L8.6 10 4.3 5.7a1 1 0 010-1.4z" clipRule="evenodd" /></svg>
          </button>
        </div>
        {error ? (
          <p role="alert" className="px-5 py-8 text-sm text-amber-700 dark:text-amber-400">{error}</p>
        ) : (
          <div className="relative overflow-hidden bg-black">
            <video ref={videoRef} muted playsInline className="aspect-video w-full object-contain" />
            {!ready && <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-300">Starting camera…</p>}
            {/* a guide for framing a card (85 × 55 mm) */}
            {ready && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="aspect-[85/55] h-[72%] rounded-lg border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" /></div>}
          </div>
        )}
        <div className="flex items-center justify-between gap-3 px-5 py-3">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Hold the card flat inside the frame, in good light.</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={btn('secondary', 'md')}>Cancel</button>
            {!error && <button type="button" disabled={!ready} onClick={snap} className={btn('primary', 'md')}>Take photo</button>}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
