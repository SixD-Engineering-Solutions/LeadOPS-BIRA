// A client's website as typed by a person: "www.sail.co.in", "sail.co.in/about",
// "https://www.sail.co.in". Stored with its scheme so it can be opened as a link.
//
// Returns '' for a blank entry, the cleaned address, or null when it isn't one
// we can accept (no dot in the host, spaces, or a scheme other than http/https —
// "javascript:" and the like never get stored).
export function normalizeWebsite(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim()
  if (!text) return ''
  if (text.length > 200 || /\s/.test(text)) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return null
  // Drop a lone trailing slash ("https://sail.co.in/" → "https://sail.co.in"), keep real paths.
  return url.pathname === '/' && !url.search && !url.hash ? `${url.protocol}//${url.host}` : url.toString()
}

export const WEBSITE_INVALID = 'Enter a website like www.example.com.'
