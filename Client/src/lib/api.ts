
export type { Role } from './roles'
import type { Role } from './roles'
export type AuthUser = { id: string; email: string; role?: Role }
export type AuthResponse = { accessToken: string; user: AuthUser }

// ─── Reference / lookup entities ─────────────────────────────────────────────
export type Location = { id: string; city: string; state: string | null; country: string | null; address: string | null; createdAt: string; updatedAt: string }
export type ClientCategory = { id: string; categoryName: string; description: string | null; isActive: boolean }
export type Client = { id: string; clientName: string; industryType: string | null; website: string | null; linkedIn: string | null; categoryId: string | null; category?: { id: string; categoryName: string } | null; country: string | null; region: string | null; isActive: boolean }
export type Plant = { id: string; plantName: string; companyName: string | null; clientId: string | null; client?: { id: string; clientName: string } | null; locationId: string; plantCode: string | null; isActive: boolean; location?: { id: string; city: string; state: string | null }; createdAt: string; updatedAt: string }
export type Contact = { id: string; plantId: string; contactPersonName: string; designation: string | null; department?: string | null; contactPersonNumber: string | null; alternateNumber: string | null; mailId: string | null; linkedinUrl?: string | null; isPrimaryContact: boolean; createdAt: string; updatedAt: string }
export type Vertical = { id: string; verticalName: string; description: string | null; isActive: boolean }
export type Sector = { id: string; sectorName: string; description: string | null; isActive: boolean }
export type LeadSource = { id: string; sourceName: string; description: string | null; isActive: boolean }
export type ServiceType = { id: string; serviceTypeName: string; description: string | null; isActive: boolean }
export type LeadStatus = { id: string; statusName: string; statusCategory: string | null; displayOrder: number; isActive: boolean }
export const EVENT_TYPES = ['Expo', 'Visit'] as const
export type EventType = (typeof EVENT_TYPES)[number]
export type Event = { id: string; eventName: string; eventType: string; eventDate: string | null; leadsGenerated: number; createdAt: string }
export type EmployeeUser = { id: string; userName: string | null; email: string; role: string; department: string | null; phoneNumber: string | null; isActive: boolean }

// ─── Lead (main entity, with joined display data) ────────────────────────────
export type Lead = {
  id: string
  plantId: string
  plant?: { id: string; plantName: string; companyName: string | null; plantCode: string | null; client?: { id: string; clientName: string; website?: string | null } | null; location?: { id: string; city: string; state: string | null; country: string | null; address: string | null } }
  verticalId: string | null
  vertical?: { id: string; verticalName: string } | null
  sectorId: string | null
  sector?: { id: string; sectorName: string } | null
  sourceId: string | null
  source?: { id: string; sourceName: string } | null
  serviceTypeId: string | null
  serviceType?: { id: string; serviceTypeName: string } | null
  eventId: string | null
  event?: { id: string; eventName: string } | null
  contactId: string | null
  contact?: { id: string; contactPersonName: string; designation: string | null; department?: string | null; contactPersonNumber: string | null; alternateNumber: string | null; mailId: string | null; linkedinUrl?: string | null; isPrimaryContact: boolean } | null
  /** Further people contacted, beyond the primary contact above. */
  extraContacts?: { contact: { id: string; contactPersonName: string; designation: string | null; department?: string | null; contactPersonNumber: string | null; alternateNumber: string | null; mailId: string | null; linkedinUrl?: string | null } }[]
  assignedToUserId: string | null
  assignedToUser?: { id: string; userName: string | null; email: string } | null
  assignedByUserId: string | null
  assignedByUser?: { id: string; userName: string | null; email: string } | null
  bmUserId: string | null // branch manager — one of our own users
  bmUser?: { id: string; userName: string | null; email: string } | null
  statusId: string | null
  status?: { id: string; statusName: string; statusCategory: string | null } | null
  remark: string | null
  /** Expo leads only: which expo, and the country the lead came from (not India = an international segment). */
  expoName?: string | null
  expoCountry?: string | null
  lostReason: string | null // required while status is Lost
  createdByUserId: string
  createdByUser?: { id: string; userName: string | null; email: string }
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

// ─── Activity (call/visit/meeting/mail logged against a lead) ───────────────
export const ACTIVITY_TYPES = ['Call', 'Visit', 'Meeting', 'Mail', 'Proposal'] as const
export type ActivityType = (typeof ACTIVITY_TYPES)[number]
export type Activity = {
  id: string
  leadId: string
  lead?: { id: string; expoCountry?: string | null; expoName?: string | null; plant?: { id: string; plantName: string; client?: { id: string; clientName: string } | null } }
  userId: string
  user?: { id: string; userName: string | null; email: string }
  activityType: string
  activityDate: string
  notes: string | null
  nextActionDate: string | null
  /** Which of the lead's contacts it was with, if chosen. */
  contactId?: string | null
  contact?: { id: string; contactPersonName: string; designation: string | null; department: string | null } | null
  createdAt: string
  updatedAt: string
}

// ─── Proposal (a quoted opportunity raised against a lead) ──────────────────
export const PROPOSAL_STATUSES = ['Draft', 'Submitted', 'Proposal submitted', 'Tender submitted', 'Follow-up', 'Negotiation', 'Won', 'Lost', 'Hold'] as const
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]
export type Proposal = {
  id: string
  proposalNumber: string
  leadId: string
  lead?: { id: string; expoCountry?: string | null; expoName?: string | null; plant?: { id: string; plantName: string; client?: { id: string; clientName: string } | null } }
  projectName: string | null
  value: number | null
  submissionDate: string | null
  status: string
  probabilityPct: number | null
  expectedOrderDate: string | null
  lostReason: string | null // required while status is Lost
  /** When the status became Won or Lost; null while undecided. */
  decidedAt: string | null
  createdByUserId: string
  createdByUser?: { id: string; userName: string | null; email: string }
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

// ─── Project / Work Order (post-order execution tracking) ───────────────────
export const PROJECT_STATUSES = ['Not Started', 'In Progress', 'On Hold', 'Completed'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]
export const BILLING_STAGES = ['Not Started', 'Advance Received', 'Partial Billing', 'Final Billing', 'Fully Billed'] as const
export type BillingStage = (typeof BILLING_STAGES)[number]
/** One submission of a milestone-billed project; submitting it raises its invoice. */
export type ProjectMilestone = {
  id: string
  name: string
  amount: number
  expectedDate: string | null
  sortOrder: number
  submittedAt: string | null
  invoiceId: string | null
  invoice?: { id: string; invoiceNumber: string; status: string } | null
}
export type Project = {
  id: string
  /** 'single' = billed once when completed; 'milestones' = an invoice per submitted milestone. */
  billingMode?: 'single' | 'milestones'
  milestones?: ProjectMilestone[]
  workOrderNo: string
  proposalId: string | null
  /** The proposal it was won from; its value is the order value invoices can't exceed. */
  proposal?: { id: string; proposalNumber: string; value?: number | null } | null
  leadId: string
  lead?: { id: string; expoCountry?: string | null; expoName?: string | null; plant?: { id: string; plantName: string; client?: { id: string; clientName: string } | null } }
  projectName: string
  locationId: string | null
  location?: { id: string; city: string; state: string | null } | null
  startDate: string | null
  completionDate: string | null
  responsibleUserId: string | null
  responsibleUser?: { id: string; userName: string | null; email: string } | null
  status: string
  billingStage: string
  /** Set when the project was completed and handed to the Accounts team for invoicing. */
  billingHandoffAt?: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

// ─── Document (a PDF uploaded against a lead, stored on the server's local disk) ──
export type LeadDocument = {
  id: string
  leadId: string
  invoiceId?: string | null
  proposalId?: string | null
  fileName: string
  fileSize: number
  createdAt: string
  uploadedByUser?: { id: string; userName: string | null; email: string }
  /** Set by the list endpoint: admins, and the person who uploaded it. */
  canDelete?: boolean
}

// ─── Invoice / Payment (billing against a project) ───────────────────────────
export const INVOICE_STATUSES = ['Draft', 'Sent', 'Partially Paid', 'Paid', 'Overdue'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]
export type Payment = {
  id: string
  invoiceId: string
  amountReceived: number
  paymentDate: string
  notes: string | null
  recordedByUser?: { id: string; userName: string | null; email: string }
  createdAt: string
}
export type Invoice = {
  id: string
  invoiceNumber: string
  projectId: string
  project?: { id: string; workOrderNo: string; projectName: string; lead?: { id: string; expoCountry?: string | null; expoName?: string | null; plant?: { id: string; plantName: string; client?: { id: string; clientName: string } | null } } }
  amount: number
  invoiceDate: string | null
  dueDate: string | null
  nextPaymentDate: string | null
  status: string
  /** Set when this invoice was raised by submitting a project milestone. */
  milestone?: { id: string; name: string; sortOrder: number } | null
  payments: Payment[]
  /** Why earlier due dates were missed — one entry each time Accounts explained a late payment. */
  delays?: { id: string; missedDate: string; reason: string; newDate: string; createdAt: string; recordedByUser?: { id: string; userName: string | null; email: string } }[]
  createdAt: string
  updatedAt: string
}

// ─── Task (admin-assigned to-do, independent of any lead) ───────────────────
export type Task = {
  id: string
  title: string
  description: string | null
  deadline: string
  status: string
  assignedToUserId: string
  assignedToUser?: { id: string; userName: string | null; email: string }
  assignedByUserId: string
  assignedByUser?: { id: string; userName: string | null; email: string }
  createdAt: string
  updatedAt: string
}

// ─── Tracker (the imported Pipeline/Invoice sheet, plus rows synced from the app) ─
// These mirror the sheet's own columns rather than the app's normal
// relational entities — see Server/prisma/importTracker.ts. Read-only: there
// are no create/update calls for these yet.
export type PipelineTrackerItem = {
  id: string
  // Set only on a row synced live from a real, non-deleted Lead — null for
  // every row from the original Excel import. See Tracker's PipelineTab.
  sourceLeadId: string | null
  vertical: string | null
  client: string | null
  location: string | null
  service: string | null
  description: string | null
  valueLakhs: number | null
  currency: string | null
  status: string | null
  probabilityPct: number | null
  expectedClose: string | null
  owner: string | null
  bmContact: string | null
  followUpDate: string | null
  lastAction: string | null
  flagAction: string | null
  priority: string | null
  notes: string | null
}

export type InvoiceRegisterItem = {
  id: string
  // Set only on a row synced live from a real, fully-paid Invoice — null for
  // every row from the original Excel import. See Tracker's InvoicesTab.
  sourceInvoiceId: string | null
  sector: string | null
  client: string | null
  location: string | null
  poNumber: string | null
  orderValueLakhs: number | null
  serviceType: string | null
  bmOwner: string | null
  workCompletionDate: string | null
  invoiceRaised: string | null
  invoiceNumber: string | null
  invoiceDate: string | null
  invoiceAmountLakhs: number | null
  tdsDeduction: number | null
  invoiceMonth: string | null
  dueDate: string | null
  paymentReceived: string | null
  currentManager: string | null
  paymentDate: string | null
  amountCollectedLakhs: number | null
  balanceOutstandingLakhs: number | null
  daysToCollect: number | null
  dsoStatus: string | null
  remarks: string | null
  nextActionDate: string | null
}

export type InvoiceSectorSummary = {
  id: string
  sector: string | null
  bmOwner: string | null
  apr: number | null
  may: number | null
  jun: number | null
  q1Total: number | null
  jul: number | null
  aug: number | null
  sep: number | null
  q2Total: number | null
  oct: number | null
  nov: number | null
  dec: number | null
  q3Total: number | null
  jan: number | null
  feb: number | null
  mar: number | null
  q4Total: number | null
  fyTotal: number | null
  fyTarget: number | null
  achievementPct: number | null
  remarks: string | null
}

// Base URL of the backend. In development that's the local API server; in a
// production build it's `/api` on the same origin, which the web container's
// nginx forwards to the API (see DEPLOYMENT_CHECKLIST.md) — never localhost,
// which would point at each user's own machine. VITE_API_URL overrides both
// (an empty value counts as unset — a Docker build arg left blank arrives as "").
export const BASE_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:3000' : '/api')

export type Notification = { id: string; userId: string; leadId: string | null; message: string; isRead: boolean; createdAt: string }

// Fired on `window` whenever a lead is created/updated/deleted by anyone —
// either because this user got a personal notification about it, or because
// the backend broadcast a public "lead changed" ping over the same SSE
// stream (see NotificationBell) — so any open leads list can resync that one
// lead without the viewer refreshing. detail: { leadId: string }
export const LEAD_SYNC_EVENT = 'leadops:lead-sync'

// Fired on `window` whenever this user receives any personal notification.
// Every tracker change request event (sent, approved, declined) notifies the
// person it concerns, so the request panels refetch on this. No detail.
export const NOTIFICATION_EVENT = 'leadops:notification'

// ─── Tracker change requests ─────────────────────────────────────────────────
export type TrackerTable = 'pipeline' | 'invoiceRegister' | 'sectorSummary'
export type TrackerValue = string | number | null
export type TrackerFieldChange = { from: TrackerValue; to: TrackerValue }
type Person = { id: string; userName: string | null; email: string }
export type TrackerChangeRequest = {
  id: string
  tableName: TrackerTable
  rowId: string
  rowLabel: string
  changes: Record<string, TrackerFieldChange>
  note: string | null
  status: 'pending' | 'approved' | 'declined'
  createdAt: string
  requester?: Person
  admin?: Person
}
// An admin's inbox entry: also the row's current value of every field the
// request would change (null if the row is gone).
export type IncomingTrackerRequest = TrackerChangeRequest & { rowExists: boolean; current: Record<string, TrackerValue> | null }

// Same idea as LEAD_SYNC_EVENT, for tasks. detail: { taskId: string }
export const TASK_SYNC_EVENT = 'leadops:task-sync'

// Same idea as LEAD_SYNC_EVENT, for activities. detail: { leadId: string }
export const ACTIVITY_SYNC_EVENT = 'leadops:activity-sync'

// Same idea as LEAD_SYNC_EVENT, for proposals. detail: { proposalId: string }
export const PROPOSAL_SYNC_EVENT = 'leadops:proposal-sync'

// Same idea as LEAD_SYNC_EVENT, for projects. detail: { projectId: string }
export const PROJECT_SYNC_EVENT = 'leadops:project-sync'

// Same idea as LEAD_SYNC_EVENT, for invoices. detail: { invoiceId: string }
export const INVOICE_SYNC_EVENT = 'leadops:invoice-sync'

const TOKEN_KEY = 'leadops_token'

// sessionStorage (not localStorage) — scoped to this one tab, so opening the
// app in a new tab always starts logged out instead of silently inheriting
// whatever's already signed in elsewhere. Still survives a refresh of the tab.
export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY)
}

/**
 * Thin fetch wrapper. Sends/receives JSON, attaches the bearer token when present,
 * and throws an Error carrying the backend's `error` message on any non-2xx response.
 */
export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const { method = 'GET', body, auth = false } = options

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (auth) {
    const token = getToken()
    if (token) headers['Authorization'] = `Bearer ${token}`
  }

  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    // Network error / server not running
    throw new Error('Cannot reach the server. Please try again.')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? 'Something went wrong. Please try again.')
  }
  return data as T
}

// Multipart upload — bypasses `api()`'s JSON body since the browser needs to
// set its own multipart boundary in Content-Type.
export async function uploadDocument(target: string | { invoiceId: string } | { proposalId: string }, file: File): Promise<LeadDocument> {
  const token = getToken()
  const formData = new FormData()
  // A string is a lead id; { invoiceId } / { proposalId } attach the file to that invoice / proposal.
  if (typeof target === 'string') formData.append('leadId', target)
  else if ('proposalId' in target) formData.append('proposalId', target.proposalId)
  else formData.append('invoiceId', target.invoiceId)
  formData.append('file', file)
  const res = await fetch(`${BASE_URL}/documents`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Could not upload document.')
  return (data as { document: LeadDocument }).document
}

// Fetches the file as a blob (auth header required) and triggers a browser
// download with the document's original filename.
export async function downloadDocument(id: string, fileName: string): Promise<void> {
  const token = getToken()
  const res = await fetch(`${BASE_URL}/documents/${id}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  })
  if (!res.ok) throw new Error('Could not download document.')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = window.document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}

/** A milestone as listed on the Milestones page, with its project and invoice. */
export type MilestoneRow = {
  id: string
  name: string
  amount: number
  expectedDate: string | null
  sortOrder: number
  submittedAt: string | null
  projectId: string
  project: { id: string; workOrderNo: string; projectName: string; leadId: string; lead?: { id: string; expoCountry?: string | null; expoName?: string | null; plant?: { plantName: string; client?: { clientName: string } | null } } | null }
  invoice: { id: string; invoiceNumber: string; status: string; amount: number; dueDate: string | null; nextPaymentDate: string | null; payments: { amountReceived: number; paymentDate: string }[] } | null
}

// ─── Meeting (a person we want to meet — its own lifecycle, separate from a lead) ─
export type Meeting = {
  id: string
  personName: string
  company: string
  designation: string | null
  email: string | null
  phone: string | null
  city: string | null
  country: string | null
  eventName: string | null
  meetingType: string | null
  status: string
  scheduledAt: string | null
  venue: string | null
  notes: string | null
  nextAction: string | null
  nextActionDate: string | null
  ownerUserId: string | null
  owner?: { id: string; userName: string | null; email: string } | null
  // Set once the meeting has been converted into a lead.
  leadId: string | null
  createdByUserId: string
  createdAt: string
  updatedAt: string
}
