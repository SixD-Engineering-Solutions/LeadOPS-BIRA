// Segments: a lead that came from an Expo outside India is its own segment —
// named by the country — and is shown apart from the rest all the way through
// its life (leads, proposals, projects, invoices, milestones). Everything else
// is "Domestic". The country is captured on the lead (when its source is an
// Expo); proposals, projects and invoices follow their lead.

export const DOMESTIC = 'Domestic'
type HasCountry = { expoCountry?: string | null } | null | undefined

export const isExpoSource = (sourceName?: string | null) => /expo/i.test(sourceName ?? '')
export const isInternational = (l: HasCountry) => {
  const c = l?.expoCountry?.trim().toLowerCase()
  return !!c && c !== 'india'
}
/** "Domestic", or the country the lead came from. */
export const segmentOf = (l: HasCountry): string => (isInternational(l) ? l!.expoCountry!.trim() : DOMESTIC)

export const INDIAN_STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry']

export const COUNTRIES = [
  'India', 'United Arab Emirates', 'Saudi Arabia', 'Oman', 'Qatar', 'Kuwait', 'Bahrain', 'Iraq', 'Iran', 'Israel', 'Jordan', 'Turkey', 'Egypt',
  'Nigeria', 'South Africa', 'Kenya', 'Ghana', 'Algeria', 'Morocco', 'Libya', 'Tanzania',
  'Bangladesh', 'Sri Lanka', 'Nepal', 'Bhutan', 'Pakistan', 'Indonesia', 'Malaysia', 'Singapore', 'Thailand', 'Vietnam', 'Philippines', 'Myanmar', 'Cambodia',
  'China', 'Japan', 'South Korea', 'Taiwan', 'Australia', 'New Zealand',
  'United Kingdom', 'Germany', 'France', 'Italy', 'Spain', 'Netherlands', 'Belgium', 'Switzerland', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Poland', 'Russia', 'Kazakhstan',
  'United States', 'Canada', 'Mexico', 'Brazil', 'Argentina', 'Chile', 'Peru', 'Colombia',
]

// "uae" / "UAE" / "u.a.e" → the listed spelling, so one country isn't split into several segments.
const ALIASES: Record<string, string> = { uae: 'United Arab Emirates', 'u.a.e': 'United Arab Emirates', 'u.a.e.': 'United Arab Emirates', ksa: 'Saudi Arabia', uk: 'United Kingdom', 'u.k.': 'United Kingdom', usa: 'United States', 'u.s.a': 'United States', us: 'United States', 'u.s.': 'United States' }
export function normalizeCountry(input: string): string {
  const t = input.trim()
  if (!t) return ''
  const key = t.toLowerCase()
  return ALIASES[key] ?? COUNTRIES.find(c => c.toLowerCase() === key) ?? t
}
