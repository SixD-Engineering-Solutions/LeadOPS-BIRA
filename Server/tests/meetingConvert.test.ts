import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminToken, employeeToken, api, createTestLead, deleteLead, dbQuery } from './helpers'

// A meeting can be converted into a lead. "Converted" can only be reached that
// way — never by choosing the status — and from then on the meeting is closed:
// the lead carries the lifecycle.

type Meeting = { id: string; status: string; leadId: string | null }

describe('Converting a meeting into a lead', () => {
  let admin: string
  let employee: string
  let leadId: string
  const meetingIds: string[] = []

  const newMeeting = async (token: string) => {
    const r = await api<{ meeting: Meeting }>('/meetings', { method: 'POST', token, body: { personName: 'Vitest Convert', company: `Vitest Convert Co ${Date.now()}` } })
    expect(r.status).toBe(201)
    meetingIds.push(r.body.meeting.id)
    return r.body.meeting
  }

  beforeAll(async () => {
    admin = await adminToken()
    employee = await employeeToken()
    leadId = await createTestLead(admin, `Vitest Convert Plant ${Date.now()}`)
  })
  afterAll(async () => {
    for (const id of meetingIds) await dbQuery('DELETE FROM meetings WHERE id = $1', [id])
    if (leadId) await deleteLead(admin, leadId)
  })

  it('cannot be reached by choosing the status', async () => {
    const m = await newMeeting(admin)
    const create = await api('/meetings', { method: 'POST', token: admin, body: { personName: 'x', company: 'y', status: 'Converted' } })
    expect(create.status).toBe(400)
    const patch = await api(`/meetings/${m.id}`, { method: 'PATCH', token: admin, body: { status: 'Converted' } })
    expect(patch.status).toBe(400)
  })

  it('links the lead and marks the meeting Converted', async () => {
    const m = await newMeeting(admin)
    const r = await api<{ meeting: Meeting }>(`/meetings/${m.id}`, { method: 'PATCH', token: admin, body: { leadId } })
    expect(r.status).toBe(200)
    expect(r.body.meeting.status).toBe('Converted')
    expect(r.body.meeting.leadId).toBe(leadId)
  })

  it('cannot be converted twice, and a converted meeting cannot be moved back', async () => {
    const m = await newMeeting(admin)
    await api(`/meetings/${m.id}`, { method: 'PATCH', token: admin, body: { leadId } })
    const again = await api(`/meetings/${m.id}`, { method: 'PATCH', token: admin, body: { leadId } })
    expect(again.status).toBe(409)
    const back = await api(`/meetings/${m.id}`, { method: 'PATCH', token: admin, body: { status: 'Scheduled' } })
    expect(back.status).toBe(400)
    // Saving other details (status unchanged) still works.
    const edit = await api(`/meetings/${m.id}`, { method: 'PATCH', token: admin, body: { status: 'Converted', notes: 'kept' } })
    expect(edit.status).toBe(200)
  })

  it('refuses a lead that does not exist', async () => {
    const m = await newMeeting(employee)
    const missing = await api(`/meetings/${m.id}`, { method: 'PATCH', token: employee, body: { leadId: 'no-such-lead' } })
    expect(missing.status).toBe(404)
  })
})
