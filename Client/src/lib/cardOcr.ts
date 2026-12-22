// Reads the text off a photo of a business card, entirely in the browser
// (Tesseract OCR). The engine and language data are served from this site
// (public/ocr, copied by scripts/copy-ocr.mjs), so nothing is downloaded from
// a CDN and the photo never leaves the device. It's loaded only when someone
// scans a card — the ~10 MB isn't part of the normal page.

const OCR_DIR = `${import.meta.env.BASE_URL}ocr`.replace(/\/{2,}/g, '/')
const MAX_SIDE = 2000

// Phone photos are huge and slow to read. Shrink to a size that keeps small
// print legible, honour the camera's rotation, and boost contrast in grey —
// cards printed on coloured stock read far better that way.
async function prepare(file: File): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser can’t process images.')
  // Light text on a dark card (navy, black…) reads badly: flip it to dark on light.
  const probe = document.createElement('canvas'); probe.width = probe.height = 32
  const pctx = probe.getContext('2d', { willReadFrequently: true })
  let dark = false
  if (pctx) {
    pctx.drawImage(bmp, 0, 0, 32, 32)
    const px = pctx.getImageData(0, 0, 32, 32).data
    let sum = 0
    for (let i = 0; i < px.length; i += 4) sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
    dark = sum / (px.length / 4) < 105
  }
  ctx.filter = `grayscale(1) ${dark ? 'invert(1) ' : ''}contrast(1.35)`
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas
}

/** The text on the card, line by line. `onProgress` gets 0–1. */
export async function readCardText(file: File, onProgress?: (fraction: number) => void): Promise<string> {
  const canvas = await prepare(file)
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, {
    workerPath: `${OCR_DIR}/worker.min.js`,
    corePath: OCR_DIR,
    langPath: OCR_DIR,
    gzip: true,
    logger: m => { if (m.status === 'recognizing text') onProgress?.(m.progress) },
  })
  try {
    const { data } = await worker.recognize(canvas)
    return data.text
  } finally {
    await worker.terminate()
  }
}
