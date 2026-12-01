import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, api, leadOwners, deleteLead, createAccountsUser, removeAccountsUser } from './helpers'

type User = { id: string; email: string; role: string; isActive: boolean }

// Admins can own leads like BD team members; accounts still can't.
describe('Assigning leads to admins', () => {
  let admin: string
  let adminUser: User
  let accountsUser: { id: string; email: string; token: string }
  let leadId = ''

  beforeAll(async () => {
    admin = await adminToken()
    const { body } = await api<{ users: User[] }>('/users', { token: admin })
    adminUser = body.users.find(u => u.role === 'admin' && u.isActive)!
    accountsUser = await createAccountsUser()
  })
  afterAll(async () => {
    if (leadId) await deleteLead(admin, leadId)
    await removeAccountsUser(accountsUser.id)
  })

  it('creates a lead assigned to an admin, and reassigns it', async () => {
    const owners = await leadOwners(admin)
    const made = await api<{ lead: { id: string; assignedToUserId: string } }>('/leads', { method: 'POST', token: admin, body: { clientName: `Vitest AdminOwned ${Date.now()}`, city: 'Vitest City', ...owners, assignedToName: adminUser.email } })
    expect(made.status).toBe(201)
    expect(made.body.lead.assignedToUserId).toBe(adminUser.id)
    leadId = made.body.lead.id

    const bd = await api<{ users: User[] }>('/users', { token: admin }).then(r => r.body.users.find(u => u.role === 'bd' && u.isActive)!)
    expect((await api(`/leads/${leadId}`, { method: 'PATCH', token: admin, body: { assignedToUserId: bd.id } })).status).toBe(200)
    expect((await api(`/leads/${leadId}`, { method: 'PATCH', token: admin, body: { assignedToUserId: adminUser.id } })).status).toBe(200)
  })

  it('still refuses an accounts user as the assignee', async () => {
    const r = await api<{ error: string }>(`/leads/${leadId}`, { method: 'PATCH', token: admin, body: { assignedToUserId: accountsUser.id } })
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/BD team members or admins/)
  })
})
