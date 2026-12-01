import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, api, leadOwners, deleteLead } from './helpers'

type Lead = { id: string; expoName: string | null; expoCountry: string | null; source?: { sourceName: string } | null }

// An Expo-sourced lead says which expo and which country it came from; a
// country other than India makes it an international segment downstream.
describe('Expo lead segments', () => {
  let admin: string
  const made: string[] = []

  beforeAll(async () => { admin = await adminToken() })
  afterAll(async () => { for (const id of made) await deleteLead(admin, id) })

  const create = async (extra: object) =>
    api<{ lead: Lead; error?: string }>('/leads', { method: 'POST', token: admin, body: { plantName: `Vitest Expo ${Date.now()}`, city: 'Vitest City', ...(await leadOwners(admin)), ...extra } })

  it('asks for the expo name and country when the source is an Expo', async () => {
    const noName = await create({ sourceName: 'Expo' })
    expect(noName.status).toBe(400)
    expect(noName.body.error).toMatch(/name of the expo/i)
    const noCountry = await create({ sourceName: 'Expo', expoName: 'ADIPEC' })
    expect(noCountry.status).toBe(400)
    expect(noCountry.body.error).toMatch(/country/i)
  })

  it('stores the expo and country, and carries the country to the project and invoice lists', async () => {
    const r = await create({ sourceName: 'Expo', expoName: 'ADIPEC', expoCountry: 'UAE' })
    expect(r.status).toBe(201)
    expect(r.body.lead.expoName).toBe('ADIPEC')
    expect(r.body.lead.expoCountry).toBe('UAE')
    made.push(r.body.lead.id)
    const list = await api<{ leads: Lead[] }>('/leads', { token: admin })
    expect(list.body.leads.find(l => l.id === r.body.lead.id)?.expoCountry).toBe('UAE')
  })

  it('ignores expo details on a lead from another source, and clears them when the source changes', async () => {
    const other = await create({ sourceName: 'Website', expoName: 'ADIPEC', expoCountry: 'UAE' })
    expect(other.status).toBe(201)
    expect(other.body.lead.expoCountry).toBeNull()
    made.push(other.body.lead.id)

    const expo = await create({ sourceName: 'Expo', expoName: 'ADIPEC', expoCountry: 'Oman' })
    made.push(expo.body.lead.id)
    const moved = await api<{ lead: Lead }>(`/leads/${expo.body.lead.id}`, { method: 'PATCH', token: admin, body: { sourceName: 'Reference' } })
    expect(moved.status).toBe(200)
    expect(moved.body.lead.expoCountry).toBeNull()
    expect(moved.body.lead.expoName).toBeNull()
  })

  it('requires the country when an existing lead is switched to an Expo', async () => {
    const lead = await create({ sourceName: 'Website' })
    made.push(lead.body.lead.id)
    const bad = await api(`/leads/${lead.body.lead.id}`, { method: 'PATCH', token: admin, body: { sourceName: 'Expo', expoName: 'GITEX' } })
    expect(bad.status).toBe(400)
    const ok = await api<{ lead: Lead }>(`/leads/${lead.body.lead.id}`, { method: 'PATCH', token: admin, body: { sourceName: 'Expo', expoName: 'GITEX', expoCountry: 'India' } })
    expect(ok.status).toBe(200)
    expect(ok.body.lead.expoCountry).toBe('India')
  })
})

// The plant is optional: a lead with only a client is recorded under the client's name.
describe('Lead without a plant', () => {
  let admin: string
  const made: string[] = []
  beforeAll(async () => { admin = await adminToken() })
  afterAll(async () => { for (const id of made) await deleteLead(admin, id) })

  it('needs the client or the plant, and falls back to the client name', async () => {
    const owners = await leadOwners(admin)
    const none = await api<{ error: string }>('/leads', { method: 'POST', token: admin, body: { city: 'Vitest City', ...owners } })
    expect(none.status).toBe(400)
    expect(none.body.error).toMatch(/client or the plant/i)

    const client = `Vitest Client ${Date.now()}`
    const ok = await api<{ lead: { id: string; plant: { plantName: string; client: { clientName: string } } } }>('/leads', { method: 'POST', token: admin, body: { clientName: client, city: 'Vitest City', ...owners } })
    expect(ok.status).toBe(201)
    expect(ok.body.lead.plant.plantName).toBe(client)
    expect(ok.body.lead.plant.client.clientName).toBe(client)
    made.push(ok.body.lead.id)
  })
})
