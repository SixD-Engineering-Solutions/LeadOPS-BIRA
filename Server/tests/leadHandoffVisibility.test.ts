import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, employeeToken, api, deleteLead } from './helpers'

// An employee who creates a lead and assigns it to someone else keeps a
// read-only view of it — but cannot change it, and other employees still
// cannot see it.

describe('Leads an employee handed off', () => {
  let admin: string
  let employee: string
  let leadId: string

  beforeAll(async () => {
    admin = await adminToken()
    employee = await employeeToken()
    const { body } = await api<{ users: { id: string; email: string; role: string; isActive: boolean }[] }>('/users', { token: admin })
    const target = body.users.find(u => u.role === 'admin' && u.isActive)
    const bm = body.users.find(u => u.isActive)
    if (!target || !bm) throw new Error('Need an active admin to hand the lead to.')
    const created = await api<{ lead: { id: string } }>('/leads', {
      method: 'POST',
      token: employee,
      body: { plantName: `Vitest Handoff ${Date.now()}`, city: 'Vitest City', bmUserId: bm.id, assignedToName: target.email },
    })
    expect(created.status).toBe(201)
    leadId = created.body.lead.id
  })
  afterAll(async () => { if (leadId) await deleteLead(admin, leadId) })

  it('is still in the creator\'s list and can be opened', async () => {
    const list = await api<{ leads: { id: string }[] }>('/leads', { token: employee })
    expect(list.body.leads.some(l => l.id === leadId)).toBe(true)
    const one = await api(`/leads/${leadId}`, { token: employee })
    expect(one.status).toBe(200)
  })

  it('cannot be changed by the creator once it belongs to someone else', async () => {
    const edit = await api(`/leads/${leadId}`, { method: 'PATCH', token: employee, body: { remark: 'sneaky' } })
    expect(edit.status).toBe(404)
    const log = await api('/activities', { method: 'POST', token: employee, body: { leadId, activityType: 'Call', activityDate: '2026-12-22' } })
    expect(log.status).toBe(404)
  })
})
