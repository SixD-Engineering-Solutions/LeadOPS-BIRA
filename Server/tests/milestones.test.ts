import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, api, createTestLead, createTestProject, deleteLead, deleteProject, createAccountsUser, removeAccountsUser } from './helpers'

type Milestone = { id: string; name: string; amount: number; submittedAt: string | null; invoiceId: string | null; invoice: { id: string; invoiceNumber: string } | null }
type Invoice = { id: string; amount: number; status: string; milestone?: { id: string; name: string } | null; payments: { id: string }[] }

// Milestone billing: a project marked 'milestones' raises one invoice per
// submitted milestone; a project left on 'single' keeps the original flow.
describe('Milestone billing', () => {
  let admin: string
  let leadId: string
  let projectId: string
  let accounts: { id: string; token: string }
  const created: string[] = []

  beforeAll(async () => {
    admin = await adminToken()
    accounts = await createAccountsUser()
    leadId = await createTestLead(admin, `Vitest Milestone ${Date.now()}`)
    projectId = await createTestProject(admin, leadId, 'Vitest Milestone Project')
  })

  afterAll(async () => {
    for (const id of created) await api(`/invoices/${id}`, { method: 'DELETE', token: admin })
    await deleteProject(admin, projectId)
    await deleteLead(admin, leadId)
    await removeAccountsUser(accounts.id)
  })

  const add = (body: object, token = admin) => api<{ milestones: Milestone[]; error?: string }>(`/projects/${projectId}/milestones`, { method: 'POST', token, body })
  const mode = (billingMode: string) => api<{ project: { billingMode: string }; error?: string }>(`/projects/${projectId}`, { method: 'PATCH', token: admin, body: { billingMode } })

  it('defaults to a single submission and refuses milestones until switched on', async () => {
    const r = await add({ name: 'Early', amount: 1000 })
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/milestone billing/i)
  })

  it('raises one Draft invoice per submitted milestone, and only once each', async () => {
    expect((await mode('milestones')).body.project.billingMode).toBe('milestones')
    await add({ name: 'Survey', amount: 1000.5 })
    const list = await add({ name: 'Final report', amount: 2000 })
    expect(list.status).toBe(201)
    expect(list.body.milestones).toHaveLength(2)

    // Accounts can't submit — the project team does.
    const denied = await api(`/projects/${projectId}/milestones/${list.body.milestones[0].id}/submit`, { method: 'POST', token: accounts.token })
    expect([403, 404]).toContain(denied.status)

    const first = list.body.milestones[0]
    const sub = await api<{ milestones: Milestone[]; invoice: Invoice }>(`/projects/${projectId}/milestones/${first.id}/submit`, { method: 'POST', token: admin })
    expect(sub.status).toBe(201)
    expect(sub.body.invoice.amount).toBe(1000.5)
    expect(sub.body.invoice.status).toBe('Draft')
    created.push(sub.body.invoice.id)
    expect(sub.body.milestones[0].invoice?.id).toBe(sub.body.invoice.id)

    const again = await api<{ error: string }>(`/projects/${projectId}/milestones/${first.id}/submit`, { method: 'POST', token: admin })
    expect(again.status).toBe(400)

    // The invoice shows which milestone it belongs to.
    const inv = await api<{ invoice: Invoice }>(`/invoices/${sub.body.invoice.id}`, { token: admin })
    expect(inv.body.invoice.milestone?.name).toBe('Survey')

    // A submitted milestone is locked.
    expect((await api(`/projects/${projectId}/milestones/${first.id}`, { method: 'DELETE', token: admin })).status).toBe(400)
    expect((await mode('single')).status).toBe(400)
  })

  it('blocks manual invoices on a milestone project', async () => {
    const r = await api<{ error: string }>('/invoices', { method: 'POST', token: admin, body: { projectId, amount: 10 } })
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/milestone/i)
  })

  it('frees the milestone again when its invoice is deleted', async () => {
    const before = await api<{ milestones: Milestone[] }>(`/projects/${projectId}/milestones`, { token: admin })
    const second = before.body.milestones.find(m => m.name === 'Final report')!
    const sub = await api<{ invoice: Invoice }>(`/projects/${projectId}/milestones/${second.id}/submit`, { method: 'POST', token: admin })
    expect(sub.status).toBe(201)
    expect((await api(`/invoices/${sub.body.invoice.id}`, { method: 'DELETE', token: admin })).status).toBe(200)
    const after = await api<{ milestones: Milestone[] }>(`/projects/${projectId}/milestones`, { token: admin })
    const m = after.body.milestones.find(x => x.id === second.id)!
    expect(m.submittedAt).toBeNull()
    expect(m.invoiceId).toBeNull()
  })
})
