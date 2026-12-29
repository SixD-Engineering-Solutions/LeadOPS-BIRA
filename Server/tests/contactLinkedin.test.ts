import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, api, deleteLead, leadOwners } from './helpers'
import { normalizeLinkedin } from '../src/utils/linkedin'

// A contact person can carry a LinkedIn profile: typed as a link, a bare
// "linkedin.com/in/…" or just the username, and stored as one https link.

type Lead = { id: string; contact: { linkedinUrl: string | null } | null; extraContacts: { contact: { contactPersonName: string; linkedinUrl: string | null } }[] }

describe('normalizeLinkedin', () => {
  it('accepts links, bare linkedin.com addresses and usernames', () => {
    expect(normalizeLinkedin('')).toBe('')
    expect(normalizeLinkedin('  ')).toBe('')
    expect(normalizeLinkedin('https://www.linkedin.com/in/jane-doe-123/')).toBe('https://www.linkedin.com/in/jane-doe-123/')
    expect(normalizeLinkedin('linkedin.com/in/jane')).toBe('https://linkedin.com/in/jane')
    expect(normalizeLinkedin('in.linkedin.com/in/jane')).toBe('https://in.linkedin.com/in/jane')
    expect(normalizeLinkedin('jane-doe')).toBe('https://www.linkedin.com/in/jane-doe')
    expect(normalizeLinkedin('@jane.doe')).toBe('https://www.linkedin.com/in/jane.doe')
  })
  it('rejects anything else', () => {
    expect(normalizeLinkedin('not a link!')).toBeNull()
    expect(normalizeLinkedin('https://example.com/in/jane')).toBeNull()
    expect(normalizeLinkedin('ab')).toBeNull()
  })
})

describe('Saving a contact’s LinkedIn on a lead', () => {
  let admin: string
  const leadIds: string[] = []
  const stamp = Date.now()

  const create = async (extra: Record<string, unknown>) =>
    api<{ lead: Lead }>('/leads', { method: 'POST', token: admin, body: { plantName: `Vitest LinkedIn ${stamp}-${leadIds.length}`, city: 'Vitest City', contactName: 'Vitest Person', ...(await leadOwners(admin)), ...extra } })

  beforeAll(async () => { admin = await adminToken() })
  afterAll(async () => { for (const id of leadIds) await deleteLead(admin, id) })

  it('stores the primary and an additional contact’s profile as full links', async () => {
    const r = await create({ contactLinkedin: 'vitest-person', extraContacts: [{ name: 'Vitest Second', linkedin: 'linkedin.com/in/vitest-second' }] })
    expect(r.status).toBe(201)
    leadIds.push(r.body.lead.id)
    expect(r.body.lead.contact?.linkedinUrl).toBe('https://www.linkedin.com/in/vitest-person')
    expect(r.body.lead.extraContacts[0].contact.linkedinUrl).toBe('https://linkedin.com/in/vitest-second')
  })

  it('refuses text that is not a LinkedIn profile', async () => {
    const r = await create({ contactLinkedin: 'https://example.com/someone' })
    expect(r.status).toBe(400)
    const extra = await create({ extraContacts: [{ name: 'Vitest Second', linkedin: 'not a link!' }] })
    expect(extra.status).toBe(400)
  })

  it('can be changed and cleared from the edit form', async () => {
    const made = await create({})
    leadIds.push(made.body.lead.id)
    expect(made.body.lead.contact?.linkedinUrl).toBeNull()
    const set = await api<{ lead: Lead }>(`/leads/${made.body.lead.id}`, { method: 'PATCH', token: admin, body: { contactName: 'Vitest Person', contactLinkedin: 'vitest.person' } })
    expect(set.status).toBe(200)
    expect(set.body.lead.contact?.linkedinUrl).toBe('https://www.linkedin.com/in/vitest.person')
    const bad = await api(`/leads/${made.body.lead.id}`, { method: 'PATCH', token: admin, body: { contactName: 'Vitest Person', contactLinkedin: '???' } })
    expect(bad.status).toBe(400)
    const cleared = await api<{ lead: Lead }>(`/leads/${made.body.lead.id}`, { method: 'PATCH', token: admin, body: { contactName: 'Vitest Person', contactLinkedin: '' } })
    expect(cleared.body.lead.contact?.linkedinUrl).toBeNull()
  })
})
