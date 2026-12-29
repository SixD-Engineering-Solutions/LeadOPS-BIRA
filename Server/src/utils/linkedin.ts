// A LinkedIn profile can be typed as a full link, "linkedin.com/in/name", or
// just the username. Stored as a full https link so it opens with one click.
// Returns '' for blank input, the link, or null when it isn't recognisable.
export function normalizeLinkedin(raw: string | undefined | null): string | null {
  const v = (raw ?? '').trim()
  if (!v) return ''
  if (v.length > 300) return null
  if (/^(https?:\/\/)?([a-z0-9-]+\.)?linkedin\.com\/\S+$/i.test(v)) return /^https?:\/\//i.test(v) ? v : `https://${v}`
  const handle = v.replace(/^@/, '')
  if (/^[A-Za-z0-9._%-]{3,100}$/.test(handle)) return `https://www.linkedin.com/in/${handle}`
  return null
}

export const LINKEDIN_HELP = 'Enter a LinkedIn profile link (linkedin.com/in/name) or just the username.'
