// Set by the lead form's "Meeting" choice so the Meetings page opens on its own "New meeting" form.
export const OPEN_NEW_MEETING_KEY = 'leadops_new_meeting'

// A meeting being converted into a lead: Meetings stores the meeting's details
// here and opens Leads, whose New lead panel starts filled from them.
export const CONVERT_MEETING_KEY = 'leadops_convert_meeting'
export type MeetingConversion = {
  meetingId: string
  label: string
  fields: Partial<Record<'clientName' | 'city' | 'country' | 'contactName' | 'contactDesignation' | 'contactEmail' | 'contactNumber' | 'remark', string>>
}
