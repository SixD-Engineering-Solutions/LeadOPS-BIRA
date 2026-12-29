import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, api, createTestLead, deleteLead, dbQuery, leadOwners } from './helpers'

// A call/visit/meeting/mail can say which of the lead's contacts it was with —
// only people who are actually on that lead.

type Lead = { id: string; contactId: string | null; extraContacts: { contact: { id: string } }[] }
type Activity = { id: string; contactId: string | null; contact: { contactPersonName: string } | null }

describe('Logging an activity with a contact', () => {
  let admin: string
  let leadId: string
  let otherLeadId: string
  let primaryId: string
  let extraId: string
  let strangerId: string
  const stamp = Date.now()

  const log = (body: Record<string, unknown>) => api<{ activity: Activity }>('/activities', { method: 'POST', token: admin, body: { leadId, activityType: 'Call', ...body } })

  beforeAll(async () => {
    admin = await adminToken()
    const mk = async (plantName: string, contactName: string, extra?: string) => {
      const r = await api<{ lead: Lead }>('/leads', {
        method: 'POST', token: admin,
        body: { plantName, city: 'Vitest City', contactName, ...(extra ? { extraContacts: [{ name: extra }] } : {}), ...(await leadOwners(admin)) },
      })
      expect(r.status).toBe(201)
      return r.body.lead.id
    }
    leadId = await mk(`Vitest ActContact ${stamp}`, 'Vitest Primary', 'Vitest Extra')
    otherLeadId = await mk(`Vitest ActContact Other ${stamp}`, 'Vitest Stranger')
    const detail = await api<{ lead: Lead }>(`/leads/${leadId}`, { token: admin })
    primaryId = detail.body.lead.contactId!
    extraId = detail.body.lead.extraContacts[0].contact.id
    strangerId = (await api<{ lead: Lead }>(`/leads/${otherLeadId}`, { token: admin })).body.lead.contactId!
  })
  afterAll(async () => {
    await dbQuery('DELETE FROM activities WHERE lead_id = ANY($1)', [[leadId, otherLeadId]])
    if (leadId) await deleteLead(admin, leadId)
    if (otherLeadId) await deleteLead(admin, otherLeadId)
  })

  it('records the primary contact and an additional contact', async () => {
    const a = await log({ contactId: primaryId })
    expect(a.status).toBe(201)
    expect(a.body.activity.contact?.contactPersonName).toBe('Vitest Primary')
    const b = await log({ contactId: extraId })
    expect(b.status).toBe(201)
    expect(b.body.activity.contact?.contactPersonName).toBe('Vitest Extra')
  })

  it('still works with no contact chosen', async () => {
    const r = await log({})
    expect(r.status).toBe(201)
    expect(r.body.activity.contactId).toBeNull()
  })

  it('refuses a person who is not a contact on this lead', async () => {
    const r = await log({ contactId: strangerId })
    expect(r.status).toBe(400)
  })

  it('returns the contact with the lead’s timeline', async () => {
    const r = await api<{ activities: Activity[] }>(`/activities?leadId=${leadId}`, { token: admin })
    const names = r.body.activities.map(a => a.contact?.contactPersonName ?? null)
    expect(names).toContain('Vitest Primary')
    expect(names).toContain('Vitest Extra')
    expect(names).toContain(null)
  })
})
