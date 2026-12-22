import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, api, leadOwners, deleteLead } from './helpers'

// Client and plant names are matched on their exact spelling, capitals included,
// so a mistyped name can be corrected by entering the right one.

describe('Client / plant names are case-sensitive', () => {
  let admin: string
  const leads: string[] = []
  const tag = `${Date.now()}`
  const typo = `VitestCase Frijns ${tag}`
  const fixed = typo.replace('Frijns', 'FrIJNS')
  type Lead = { id: string; plant: { id: string; client: { id: string } | null } }

  beforeAll(async () => { admin = await adminToken() })
  afterAll(async () => { for (const id of leads) await deleteLead(admin, id) })

  const create = async (name: string) => {
    const { status, body } = await api<{ lead: Lead }>('/leads', {
      method: 'POST', token: admin,
      body: { clientName: name, plantName: name, city: 'Vitest City', ...(await leadOwners(admin)) },
    })
    expect(status).toBe(201)
    leads.push(body.lead.id)
    return body.lead
  }

  it('makes a separate client and plant when only the capitals differ', async () => {
    const first = await create(typo)
    const second = await create(fixed)
    expect(second.plant.id).not.toBe(first.plant.id)
    expect(second.plant.client?.id).not.toBe(first.plant.client?.id)
  })

  it('still reuses the entry when the spelling is exactly the same', async () => {
    const again = await create(fixed)
    const first = await create(fixed)
    expect(again.plant.id).toBe(first.plant.id)
    expect(again.plant.client?.id).toBe(first.plant.client?.id)
  })
})
