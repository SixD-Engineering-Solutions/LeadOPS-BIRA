// Copies the card-reader (Tesseract) engine and English language data into
// public/ocr so the browser loads them from this site — nothing is fetched
// from a CDN, and a card photo never leaves the device.
import { cpSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'ocr')
const nm = join(root, 'node_modules')
mkdirSync(out, { recursive: true })

const files = [
  [join(nm, 'tesseract.js', 'dist', 'worker.min.js'), 'worker.min.js'],
  [join(nm, '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'), 'eng.traineddata.gz'],
  // The self-contained builds Tesseract picks from by CPU features (wasm is embedded in the .js).
  ...['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm'].map(n => [join(nm, 'tesseract.js-core', n + '.wasm.js'), n + '.wasm.js']),
]
for (const [from, name] of files) {
  if (!existsSync(from)) { console.error(`copy-ocr: missing ${from} — run npm install`); process.exit(1) }
  cpSync(from, join(out, name))
}
console.log(`copy-ocr: ${files.length} files → public/ocr`)
