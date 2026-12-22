import { COUNTRIES, INDIAN_STATES, normalizeCountry } from './segment'

// Turns the text read off a business card into the New lead form's fields.
// Cards have no fixed layout, so this is a set of careful guesses — the form
// shows the result for checking before anything is saved, and only ever fills
// fields that are still empty.

export type CardFields = {
  clientName: string
  contactName: string
  contactDesignation: string
  contactDepartment: string
  contactEmail: string
  contactNumber: string
  website: string
  city: string
  state: string
  country: string
}

const EMPTY: CardFields = { clientName: '', contactName: '', contactDesignation: '', contactDepartment: '', contactEmail: '', contactNumber: '', website: '', city: '', state: '', country: '' }

const COMPANY_WORDS = /\b(ltd|limited|pvt|private|inc|incorporated|llp|llc|corp|corporation|gmbh|co|company|industries|industrial|group|steel|steels|power|energy|metals|engineering|engineers|technologies|technology|solutions|systems|enterprises|authority|works|plant|refinery|cement|mining|mines|petroleum|chemicals|fertilizers|infra|infrastructure|international|global|services|projects|automation)\b\.?/i
// Only suffixes that can't be part of a job title — used to tell a title line from a company line.
const STRONG_COMPANY = /\b(ltd|limited|pvt|private|inc|incorporated|llp|llc|corp|corporation|gmbh|authority)\b\.?/i
const DESIGNATION_WORDS = /\b(manager|director|engineer|head|ceo|cto|cfo|coo|vp|vice president|president|officer|executive|lead|dgm|agm|gm|sr|senior|jr|junior|associate|consultant|partner|founder|co-founder|proprietor|chief|supervisor|specialist|analyst|architect|general manager|chairman|owner|incharge|in-charge|superintendent|coordinator|advisor|surveyor|designer)\b/i
const DEPARTMENT_WORDS = /\b(department|dept|maintenance|procurement|purchase|purchasing|projects?|operations?|sales|marketing|finance|accounts|hr|human resources|quality|production|stores|logistics|planning|mechanical|electrical|civil|instrumentation|automation|it|r&d|business development|supply chain|safety|technical)\b/i
const ADDRESS_WORDS = /\b(road|rd|street|st|nagar|sector|plot|floor|block|building|tower|park|colony|avenue|lane|marg|phase|industrial area|estate|po box|p\.o\.|near|opp|opposite|dist|district|pin|pincode)\b/i
const LABEL_PREFIX = /^\s*(email|e-mail|mail|e|tel|telephone|phone|ph|mob|mobile|cell|m|t|p|fax|f|web|website|www|url|w|direct|ofc|off|office|whatsapp)\s*[:.\-–|)]\s*/i

const clean = (s: string) => s.replace(/[|¦•·►▶◆■□]/g, ' ').replace(/\s+/g, ' ').trim()
const letters = (s: string) => (s.match(/[A-Za-z]/g) ?? []).length

const US_STATES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming']
const TLD = 'com|in|net|org|ae|de|uk|co|io|sa|us|biz|info|edu|gov'

// Everything the reader gets wrong about contact details is spacing: it writes
// "priya. nair@hindalco com". Find them tolerantly, tidy them, and cut them out
// of the line so what's left can be classified as name / title / company.
type Peeled = { email: string; website: string; phone: string; rest: string[] }

function peel(lines: string[]): Peeled {
  let email = ''
  let website = ''
  const phones: { number: string; mobile: boolean }[] = []
  const rest: string[] = []

  for (let line of lines) {
    const isFax = /^\s*(fax|f)\s*[:.\-–]/i.test(line) || /\bfax\b/i.test(line)

    const em = line.match(new RegExp(`([A-Za-z0-9][A-Za-z0-9_%+-]*(?:\\s*\\.\\s*[A-Za-z0-9_%+-]+)*)\\s*@\\s*([A-Za-z0-9-]+(?:\\s*\\.\\s*[A-Za-z0-9-]+)*)(?:\\s+(${TLD})\\b)?`, 'i'))
    if (em) {
      const domain = em[2].replace(/\s+/g, '')
      const full = `${em[1].replace(/\s+/g, '')}@${!domain.includes('.') && em[3] ? `${domain}.${em[3]}` : domain}`.toLowerCase()
      if (!email && /@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(full)) email = full
      line = line.replace(em[0], '\n')
    }

    const web = line.match(new RegExp(`(?:https?:\\/\\/)?www\\s*\\.\\s*[A-Za-z0-9-]+(?:\\s*\\.\\s*[A-Za-z0-9-]+)*(?:\\s+(${TLD})\\b)?(?:\\/\\S*)?`, 'i')) ?? line.match(/https?:\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\/\S*)?/i)
    if (web) {
      let w = web[0].replace(/\s+/g, '').toLowerCase().replace(/[.,;:]+$/, '')
      if (web[1]) w = `${w.slice(0, -web[1].length)}.${web[1].toLowerCase()}`
      if (!website) website = w
      line = line.replace(web[0], '\n')
    }

    if (!isFax) {
      const mobile = /\b(mob(ile)?|cell|whatsapp)\b/i.test(line) || /(^|\s)m\s*[:.\-–]/i.test(line)
      for (const m of line.matchAll(/(\+?\d[\d\s().-]{7,}\d)/g)) {
        const digits = m[1].replace(/\D/g, '')
        if (digits.length >= 8 && digits.length <= 15) phones.push({ number: m[1].replace(/\s+/g, ' ').trim(), mobile })
      }
      line = line.replace(/\+?\d[\d\s().-]{7,}\d/g, '\n')
    } else {
      line = ''
    }

    // Two columns read as one line: "Amit Verma   Mobile: …" → separate lines.
    for (const part of line.replace(/\s+(?=(?:mob(?:ile)?|tel|ph|cell|fax|email|e-mail)\s*[:.])/gi, '\n').split('\n')) {
      const t = clean(part).replace(/^[^A-Za-z0-9(+]+/, '').replace(/[^A-Za-z0-9).]+$/, '')
      if (t) rest.push(t)
    }
  }
  return { email, website, phone: (phones.find(p => p.mobile) ?? phones[0])?.number ?? '', rest }
}

function findLocation(lines: string[]): Pick<CardFields, 'city' | 'state' | 'country'> {
  const out = { city: '', state: '', country: '' }
  const text = lines.join(', ')
  const lower = text.toLowerCase()
  const usCandidate = US_STATES.find(s => new RegExp(`\\b${s.toLowerCase().replace(/ /g, '\\s+')}\\b`).test(lower))
  // A US state only counts when nothing else says the card is from elsewhere ("Washington Road, Leeds").
  const state = INDIAN_STATES.find(s => new RegExp(`\\b${s.toLowerCase().replace(/ /g, '\\s+')}\\b`).test(lower))
  const country = COUNTRIES.find(c => new RegExp(`\\b${c.toLowerCase()}\\b`).test(lower))
    ?? (/\b(uae|u\.a\.e)\b/i.test(text) ? 'United Arab Emirates' : /\bksa\b/i.test(text) ? 'Saudi Arabia' : '')
  const usState = !state && usCandidate && (!country || country === 'United States') ? usCandidate : undefined
  const st = state ?? usState
  if (state) { out.state = state; out.country = 'India' }
  else if (usState) { out.state = usState; out.country = 'United States' }
  if (country) out.country = normalizeCountry(country)

  const segs = text.split(/[,\n]|\s-\s|–/).map(s => clean(s)).filter(Boolean)
  const stateIdx = st ? segs.findIndex(s => s.toLowerCase().includes(st.toLowerCase())) : -1
  const pinIdx = segs.findIndex(s => /\b\d{6}\b/.test(s))
  const postalIdx = segs.findIndex(s => /\b\d{4,5}\b/.test(s) && /[A-Za-z]{3}/.test(s.replace(/\d+/g, '')))
  const countryIdx = country ? segs.findIndex(s => s.toLowerCase().includes(country.toLowerCase())) : -1
  const strip = (s: string) => clean(s.replace(/\b\d{4,6}\b/g, '').replace(new RegExp(st ?? '$^', 'i'), '').replace(country ? new RegExp(country, 'i') : /$^/, '').replace(/[-–:]/g, ' '))
  const looksLikeCity = (s: string) => !!s && letters(s) >= 3 && !ADDRESS_WORDS.test(s) && !/\d/.test(s) && s.split(' ').length <= 3
  // "Bhilai, Chhattisgarh 490001" → the segment before the state; "Bhilai - 490001" → the text before the pin.
  const candidates = [
    stateIdx >= 0 ? strip(segs[stateIdx]) : '',
    stateIdx > 0 ? strip(segs[stateIdx - 1]) : '',
    pinIdx >= 0 ? strip(segs[pinIdx]) : '',
    pinIdx > 0 ? strip(segs[pinIdx - 1]) : '',
    postalIdx >= 0 ? strip(segs[postalIdx]) : '',
    countryIdx > 0 ? strip(segs[countryIdx - 1]) : '',
  ]
  out.city = candidates.find(looksLikeCity) ?? ''
  return out
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())

export function parseCard(raw: string): CardFields {
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => letters(l) + (l.match(/\d/g) ?? []).length >= 3)
  if (!lines.length) return { ...EMPTY }

  // Contact details come out first; what's left is name, title, company and address.
  const { email: contactEmail, website, phone: contactNumber, rest } = peel(lines)
  const location = findLocation(rest)

  const used = (l: string) => /\b\d{5,6}\b/.test(l) || ADDRESS_WORDS.test(l)
  const body = rest.map(l => clean(l.replace(LABEL_PREFIX, ''))).filter(l => l && !used(l) && letters(l) >= 3)

  const designationLine = body.find(l => DESIGNATION_WORDS.test(l) && !STRONG_COMPANY.test(l) && l.split(' ').length <= 8) ?? ''
  const [designationRaw, ...rest2] = designationLine.split(/\s*(?:[-–|,/]|\((?=[^)]*\)))\s*/i).map(clean).filter(Boolean)
  const contactDesignation = designationLine ? (rest2.length && !DESIGNATION_WORDS.test(rest2[0]) ? designationRaw : designationLine.replace(/[()]/g, '')) : ''
  const deptFromTitle = rest2.find(r => DEPARTMENT_WORDS.test(r) || !DESIGNATION_WORDS.test(r)) ?? ''
  const deptLine = body.find(l => l !== designationLine && /\b(department|dept)\b/i.test(l)) ?? ''
  const contactDepartment = clean((deptFromTitle || deptLine).replace(/\b(department|dept)\b\.?/i, '').replace(/[()]/g, ''))

  const company = body.find(l => l !== designationLine && COMPANY_WORDS.test(l)) ?? ''
  const isNameShaped = (l: string) => {
    const words = l.split(' ')
    return words.length >= 2 && words.length <= 4 && words.every(w => /^[A-Za-z][A-Za-z.'-]*$/.test(w)) && !COMPANY_WORDS.test(l) && !DESIGNATION_WORDS.test(l) && !DEPARTMENT_WORDS.test(l) && l !== company
  }
  const contactName = titleCase(body.find(isNameShaped) ?? '')
  // No obvious suffix (Ltd, Steel…): the first leftover line is the likeliest company.
  const clientName = company || body.find(l => l !== designationLine && l !== contactName && !isNameShaped(l) && !DEPARTMENT_WORDS.test(l)) || ''

  return { ...EMPTY, clientName: clean(clientName), contactName, contactDesignation, contactDepartment, contactEmail, contactNumber, website, ...location }
}

/** How many fields the card filled — for "Filled 6 fields from the card". */
export const filledCount = (c: CardFields) => Object.values(c).filter(Boolean).length
