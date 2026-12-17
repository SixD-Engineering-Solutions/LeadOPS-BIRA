import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { parseMeetingsWorkbook, eventFromFileName } from '../src/services/meetingsSheet'

// The meetings sheet reader (services/meetingsSheet.ts), run on the two
// workbooks kept in Client/public. Pure parsing — no server or database.
const dir = path.resolve(__dirname, '../../Client/public')
const adipec = path.join(dir, 'ADIPEC Event- Meeting Sheet.xlsx')
const germany = path.join(dir, 'Germany NVDIA GTC Sheet.xlsx')

describe('eventFromFileName', () => {
  it('turns a sheet file name into the event', () => {
    expect(eventFromFileName('ADIPEC Event- Meeting Sheet.xlsx')).toBe('ADIPEC')
    expect(eventFromFileName('Germany NVDIA GTC Sheet.xlsx')).toBe('Germany NVDIA GTC')
  })
})

describe.skipIf(!fs.existsSync(adipec) || !fs.existsSync(germany))('Meetings sheet reader', () => {
  const a = () => parseMeetingsWorkbook(fs.readFileSync(adipec), 'ADIPEC Event- Meeting Sheet.xlsx')
  const g = () => parseMeetingsWorkbook(fs.readFileSync(germany), 'Germany NVDIA GTC Sheet.xlsx')

  it('reads every person once, with unique keys', () => {
    for (const rows of [a(), g()]) {
      expect(rows.length).toBeGreaterThan(20)
      expect(new Set(rows.map(r => r.key)).size).toBe(rows.length)
      expect(rows.every(r => r.personName && r.company)).toBe(true)
    }
  })

  it('maps the ADIPEC columns', () => {
    const khaled = a().find(r => r.personName === 'Khaled Alia')!
    expect(khaled).toMatchObject({ company: 'Gulf Cryo', designation: 'Regional Sales Manager', email: 'khaled_alia@hotmail.com', eventName: 'ADIPEC', meetingType: 'Booth visit' })
    expect(khaled.venue).toContain('Hall 12')
    // "Mo" holds a phone number here, so it is the phone, not a note.
    expect(a().find(r => r.personName === 'Hadi Abbasi')!.phone).toBe('501663203')
  })

  it('works out statuses from the tab and the wording', () => {
    const rows = g()
    expect(rows.find(r => r.personName === 'Andrew Salib')!.status).toBe('Done') // "Done Virtual Call"
    expect(rows.find(r => r.personName === 'Andrew Salib')!.meetingType).toBe('Virtual call')
    expect(rows.find(r => r.personName === 'Daniel Langos')!.status).toBe('Intro sent') // "Intro" tab
    expect(rows.find(r => r.personName === 'Angela Schwinn')!.status).toBe('Not available') // "won't be possible"
    expect(rows.find(r => r.personName === 'Henrik Schepler')!.status).toBe('Scheduled')
  })

  it('merges a person on several tabs into the furthest-along status, keeping the phone', () => {
    const ibrahim = g().filter(r => r.personName === 'Ibrahim Ismail')
    expect(ibrahim).toHaveLength(1)
    expect(ibrahim[0].status).toBe('Done')
    expect(ibrahim[0].phone).toBe('+49 15510253480')
  })

  it('keeps the sheet owner name for matching to a user', () => {
    expect(new Set(g().map(r => r.ownerName).filter(Boolean))).toEqual(new Set(['Mihir', 'Yash', 'Moumita']))
  })
})
