import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { normalizeWebsite } from '../src/utils/website'
import { adminToken, api, leadOwners, deleteLead, dbRows } from './helpers'

// A client's website, typed on the lead form and saved on the client.

describe('normalizeWebsite', () => {
  it('adds https:// and tidies what people type', () => {
    expect(normalizeWebsite('www.sail.co.in')).toBe('https://www.sail.co.in')
    expect(normalizeWebsite('  sail.co.in/  ')).toBe('https://sail.co.in')
    expect(normalizeWebsite('http://www.sail.co.in')).toBe('http://www.sail.co.in')
    expect(normalizeWebsite('https://sail.co.in/about')).toBe('https://sail.co.in/about')
  })
  it('treats blank as blank and rejects anything that is not a web address', () => {
    expect(normalizeWebsite('')).toBe('')
    expect(normalizeWebsite('   ')).toBe('')
    expect(normalizeWebsite(undefined)).toBe('')
    for (const bad of ['sail', 'not a site', 'javascript:alert(1)', 'ftp://sail.co.in', 'http://', 'a'.repeat(250) + '.com']) {
      expect(normalizeWebsite(bad), bad).toBeNull()
    }
  })
})

describe('Lead website', () => {
  let admin: string
  const leads: string[] = []
  const clientName = `Vitest Website Co ${Date.now()}`
  type Lead = { id: string; plant: { client: { website: string | null } | null } }

  beforeAll(async () => { admin = await adminToken() })
  afterAll(async () => {
    for (const id of leads) await deleteLead(admin, id)
    await dbRows('UPDATE clients SET website = NULL WHERE client_name = $1', [clientName])
  })

  const create = async (body: Record<string, unknown>) =>
    api<{ lead: Lead }>('/leads', { method: 'POST', token: admin, body: { clientName, city: 'Vitest City', ...(await leadOwners(admin)), ...body } })

  it('saves the website on the client, and shows it on the lead', async () => {
    const { status, body } = await create({ website: 'www.vitest-website.example.com' })
    expect(status).toBe(201)
    leads.push(body.lead.id)
    expect(body.lead.plant.client?.website).toBe('https://www.vitest-website.example.com')
  })

  it('keeps the saved website when a later lead leaves it blank, and shares it', async () => {
    const { status, body } = await create({ plantName: `Second plant ${clientName}`, website: '' })
    expect(status).toBe(201)
    leads.push(body.lead.id)
    expect(body.lead.plant.client?.website).toBe('https://www.vitest-website.example.com')
  })

  it('updates and clears it from an edit', async () => {
    const id = leads[0]
    const changed = await api<{ lead: Lead }>(`/leads/${id}`, { method: 'PATCH', token: admin, body: { website: 'https://new.vitest-website.example.com/' } })
    expect(changed.status).toBe(200)
    expect(changed.body.lead.plant.client?.website).toBe('https://new.vitest-website.example.com')
    const cleared = await api<{ lead: Lead }>(`/leads/${id}`, { method: 'PATCH', token: admin, body: { website: '' } })
    expect(cleared.body.lead.plant.client?.website).toBeNull()
  })

  it('refuses something that is not a website, or a website with no client', async () => {
    const bad = await create({ website: 'not a site' })
    expect(bad.status).toBe(400)
    const noClient = await api('/leads', { method: 'POST', token: admin, body: { plantName: `Vitest plant ${Date.now()}`, website: 'example.com', ...(await leadOwners(admin)) } })
    expect(noClient.status).toBe(400)
  })
})
