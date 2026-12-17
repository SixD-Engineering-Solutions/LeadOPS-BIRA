import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { AuthUser, Lead } from '../lib/api'
import { SkeletonRows } from '../components/Skeleton'
import NotificationBell from '../components/NotificationBell'
import ThemeToggle from '../components/ThemeToggle'
import LeadDetailModal from '../components/LeadDetailModal'
import { Icon } from '../components/dashboard/icons'
import { icons } from '../lib/iconPaths'
import { DashboardSidebar, type NavItem, type NavGroup } from '../components/dashboard/DashboardSidebar'
import { displayName } from '../lib/people'
import { GlobalSearch } from '../components/GlobalSearch'
import { PageHeader } from '../components/PageHeader'
import { PageChromeContext, PAGE_CLASS } from '../lib/pageChrome'
import { useNavBadges } from '../hooks/useNavBadges'
import { Toaster } from '../components/Toaster'
import { KeyboardShortcuts } from '../components/KeyboardShortcuts'
import { MissedPaymentPrompt } from '../components/MissedPaymentPrompt'
import { StatTiles } from '../components/dashboard/StatTiles'
import { FollowUpsPanel } from '../components/dashboard/FollowUpsPanel'
import { PendingPaymentsPanel } from '../components/dashboard/PendingPaymentsPanel'
import { TrackerRequestsPanel } from '../components/dashboard/TrackerRequestsPanel'
import { TasksPanel } from '../components/dashboard/TasksPanel'
import { LeadAssignmentsModal } from '../components/dashboard/LeadAssignmentsModal'
import { useLeadStats } from '../hooks/useLeadStats'
import { useProposalStats } from '../hooks/useProposalStats'
import { useProjectStats } from '../hooks/useProjectStats'
import { usePendingInvoices } from '../hooks/usePendingInvoices'
import { useMyTasks } from '../hooks/useMyTasks'
import { useFollowUps } from '../hooks/useFollowUps'
import { useDashboardInsights } from '../hooks/useDashboardInsights'
import { TargetCard, FunnelCard, AttentionCard } from '../components/dashboard/InsightCards'
import type { AttentionItem } from '../components/dashboard/InsightCards'
import { presetTableView } from '../lib/useTableView'
import { OPEN_NEW_MEETING_KEY } from '../lib/meetingKeys'
import { api } from '../lib/api'
import { ROLES, DEFAULT_ROLE } from '../lib/roles'
import type { Role } from '../lib/roles'
import { useBillingStats } from '../hooks/useBillingStats'
import { AccountsDashboard } from '../components/dashboard/AccountsDashboard'

// Each page downloads the first time it's opened (the Tracker and Reports
// carry the chart library), and all of them are fetched in the background
// once the dashboard is idle, so switching pages stays instant.
const PAGES = {
  leads: () => import('./leads'),
  reports: () => import('./reports'),
  team: () => import('./team'),
  tasks: () => import('./tasks'),
  meetings: () => import('./meetings'),
  proposals: () => import('./proposals'),
  projects: () => import('./projects'),
  invoices: () => import('./invoices'),
  milestones: () => import('./milestones'),
  tracker: () => import('./tracker'),
  cleanup: () => import('./cleanup'),
  activity: () => import('./activity'),
}
const Leads = lazy(PAGES.leads)
const Reports = lazy(PAGES.reports)
const Team = lazy(PAGES.team)
const Tasks = lazy(PAGES.tasks)
const Meetings = lazy(PAGES.meetings)
const Proposals = lazy(PAGES.proposals)
const Projects = lazy(PAGES.projects)
const Invoices = lazy(PAGES.invoices)
const Milestones = lazy(PAGES.milestones)
const Tracker = lazy(PAGES.tracker)
const Cleanup = lazy(PAGES.cleanup)
const ActivityLog = lazy(PAGES.activity)

const PageLoading = () => (
  <div className={PAGE_CLASS} aria-busy="true" aria-label="Loading">
    <div className="mb-5 h-5 w-40 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
    <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white dark:border-gray-800 dark:bg-gray-900"><SkeletonRows /></div>
  </div>
)

// ─── module cards shown in the main area ────────────────────────────────────────

// `action` = the clear call-to-action label. `glow` = the hover border/shadow tint.
type Module = { key: string; title: string; desc: string; icon: string; action: string; accent: string; glow: string }

const CORE_MODULES: Module[] = [
  { key: 'lead-gen', title: 'Leads', desc: 'Capture new leads and track the ones assigned to you.', icon: icons.leadGen, action: 'Open', accent: 'from-rose-400 to-orange-400', glow: 'rgba(251,146,60,0.45)' },
  { key: 'meetings', title: 'Meetings', desc: 'People to meet at expos and on trips, from first intro to follow-up.', icon: icons.meetings, action: 'Open', accent: 'from-sky-400 to-indigo-400', glow: 'rgba(56,189,248,0.45)' },
  { key: 'proposals', title: 'Proposals', desc: 'Quote value and probability, track to Won or Lost.', icon: icons.proposals, action: 'Open', accent: 'from-violet-400 to-fuchsia-400', glow: 'rgba(167,139,250,0.45)' },
  { key: 'projects', title: 'Projects', desc: 'Work orders and execution tracking after order.', icon: icons.projects, action: 'Open', accent: 'from-teal-400 to-emerald-400', glow: 'rgba(45,212,191,0.45)' },
  { key: 'milestones', title: 'Milestones', desc: 'Projects billed in parts: due, achieved and paid.', icon: icons.milestones, action: 'Open', accent: 'from-fuchsia-400 to-violet-400', glow: 'rgba(192,132,252,0.45)' },
  { key: 'invoices', title: 'Invoices', desc: 'Bill a project and track payments received.', icon: icons.invoices, action: 'Open', accent: 'from-indigo-400 to-blue-400', glow: 'rgba(129,140,248,0.45)' },
  { key: 'tasks', title: 'Tasks', desc: 'Your follow-ups and to-dos in one place.', icon: icons.tasks, action: 'Open', accent: 'from-amber-400 to-orange-400', glow: 'rgba(251,191,36,0.45)' },
  { key: 'tracker', title: 'Tracker', desc: 'Imported pipeline and invoice data, at a glance.', icon: icons.tracker, action: 'Open', accent: 'from-lime-400 to-emerald-400', glow: 'rgba(163,230,53,0.45)' },
  { key: 'reports', title: 'Reports', desc: 'Sales, pipeline and invoicing charts, monthly and quarterly.', icon: icons.reports, action: 'View', accent: 'from-emerald-400 to-teal-400', glow: 'rgba(52,211,153,0.45)' },
]

// The cards Accounts see (CORE_MODULES keys) — projects to pick up, invoices to raise.
const ACCOUNTS_MODULE_KEYS = ['projects', 'milestones', 'invoices']

const ADMIN_MODULES: Module[] = [
  { key: 'team', title: 'Team Management', desc: 'Manage members, roles and permissions.', icon: icons.team, action: 'Manage', accent: 'from-rose-400 to-pink-400', glow: 'rgba(251,113,133,0.45)' },
]

// ─── component ──────────────────────────────────────────────────────────────────

export default function Dashboard({ user, onSignOut }: { user: AuthUser; onSignOut: () => void }) {
  const role: Role = user.role ?? DEFAULT_ROLE
  const name = displayName(user.email)
  const isAdmin = role === ROLES.admin
  // Accounts pick the work up once a project is completed: they have no sales side.
  const isAccounts = role === ROLES.accounts

  const modules = isAccounts
    ? CORE_MODULES.filter(m => ACCOUNTS_MODULE_KEYS.includes(m.key))
    : isAdmin ? [...CORE_MODULES, ...ADMIN_MODULES] : CORE_MODULES

  // The menu, grouped by what the work is: winning it, delivering it, and
  // looking back at it. Team and Data clean-up are admin-only (Reports shows
  // its Sales tab to admins only). Accounts see only the billing side.
  const navGroups: NavGroup[] = isAccounts ? [
    { items: [{ key: 'dashboard', label: 'Dashboard', icon: icons.dashboard }] },
    { label: 'Billing', items: [{ key: 'projects', label: 'Projects', icon: icons.projects }, { key: 'milestones', label: 'Milestones', icon: icons.milestones }, { key: 'invoices', label: 'Invoices', icon: icons.invoices }] },
  ] : [
    { items: [{ key: 'dashboard', label: 'Dashboard', icon: icons.dashboard }] },
    { label: 'Sales', items: [{ key: 'lead-gen', label: 'Leads', icon: icons.leadGen }, { key: 'meetings', label: 'Meetings', icon: icons.meetings }, { key: 'proposals', label: 'Proposals', icon: icons.proposals }] },
    { label: 'Delivery', items: [{ key: 'projects', label: 'Projects', icon: icons.projects }, { key: 'milestones', label: 'Milestones', icon: icons.milestones }, { key: 'invoices', label: 'Invoices', icon: icons.invoices }, { key: 'tasks', label: 'Tasks', icon: icons.tasks }] },
    { label: 'Insights', items: [{ key: 'tracker', label: 'Tracker', icon: icons.tracker }, { key: 'reports', label: 'Reports', icon: icons.reports }] },
    ...(isAdmin ? [{ label: 'Admin', items: [{ key: 'team', label: 'Team', icon: icons.team }, { key: 'cleanup', label: 'Data clean-up', icon: icons.setup }, { key: 'activity', label: 'Activity log', icon: icons.history }] }] : []),
  ]
  const navItems: NavItem[] = navGroups.flatMap(g => g.items)
  const badges = useNavBadges(isAdmin)

  // Remember the current tab across page refreshes — sessionStorage, scoped to
  // this tab, so a new tab's fresh session doesn't jump to wherever another
  // already-open tab happens to be.
  const [storedTab, setActive] = useState(() => sessionStorage.getItem('leadops_tab') ?? 'dashboard')
  // A remembered tab the role can't open (another role's menu) falls back to the dashboard.
  const active = storedTab === 'leads' || navItems.some(i => i.key === storedTab) ? storedTab : 'dashboard'
  useEffect(() => { sessionStorage.setItem('leadops_tab', active) }, [active])
  useEffect(() => {
    const t = window.setTimeout(() => Object.values(PAGES).forEach(load => load().catch(() => {})), 2500)
    return () => window.clearTimeout(t)
  }, [])
  const onDashboard = active === 'dashboard'

  // The sidebar is open on a desktop unless the person folds it to icons
  // (remembered in this browser). On narrow screens it's off-canvas instead —
  // opened by the top bar's menu button — and always shows full labels.
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('leadops.sidebar') === 'collapsed' } catch { return false } })
  const toggleCollapsed = () => setCollapsed(c => {
    try { localStorage.setItem('leadops.sidebar', c ? 'open' : 'collapsed') } catch { /* not remembered */ }
    return !c
  })
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [demoNote, setDemoNote] = useState<string | null>(null)

  // The top bar's two slots, filled by whichever page is showing (PageHeader).
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null)
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null)
  const chrome = useMemo(() => ({ titleSlot, actionSlot }), [titleSlot, actionSlot])

  const [showAssignments, setShowAssignments] = useState(false)
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null)

  const { stats, allLeads, employees, error: leadStatsError, reload: reloadLeadStats } = useLeadStats(onDashboard && !isAccounts, isAdmin)
  const { proposalStats, proposals, error: proposalStatsError, reload: reloadProposalStats } = useProposalStats(onDashboard && !isAccounts)
  const { projectStats } = useProjectStats(onDashboard && !isAccounts)
  const { pendingInvoices, error: pendingInvoicesError, reload: reloadPendingInvoices } = usePendingInvoices(onDashboard)
  const { myTasks, loaded: myTasksLoaded, error: myTasksError, reload: reloadMyTasks } = useMyTasks(onDashboard, isAdmin || isAccounts)
  const { followUps, error: followUpsError, reload: reloadFollowUps } = useFollowUps(onDashboard && !isAccounts)
  const insights = useDashboardInsights(onDashboard && !isAccounts, allLeads, proposals, stats.loaded && proposalStats.loaded)
  const { stats: billingStats, error: billingError, reload: reloadBilling } = useBillingStats(onDashboard && isAccounts)

  // The sidebar's counts, plus proposals gone quiet — each opens its list.
  const attention: AttentionItem[] = [
    { key: 'tasks', label: badges.tasks?.title ?? '', count: badges.tasks?.count ?? 0, tone: 'rose', onOpen: () => { presetTableView('tasks', 'overdue'); openModule({ key: 'tasks', label: 'Tasks' }) } },
    { key: 'invoices', label: badges.invoices?.title ?? '', count: badges.invoices?.count ?? 0, tone: 'rose', onOpen: () => { presetTableView('invoices', 'overdue'); openModule({ key: 'invoices', label: 'Invoices' }) } },
    { key: 'quiet', label: `proposal${insights.quietProposals === 1 ? '' : 's'} with no update in 14+ days`, count: insights.quietProposals, tone: 'amber', onOpen: () => openModule({ key: 'proposals', label: 'Proposals' }) },
    { key: 'leads', label: badges['lead-gen']?.title ?? '', count: badges['lead-gen']?.count ?? 0, tone: 'amber', onOpen: () => { presetTableView('leads', 'unassigned'); openModule({ key: 'lead-gen', label: 'Leads' }) } },
    { key: 'tracker', label: badges.tracker?.title ?? '', count: badges.tracker?.count ?? 0, tone: 'amber', onOpen: () => openModule({ key: 'tracker', label: 'Tracker' }) },
  ]

  // Opens the full lead detail modal from a follow-up entry (which only carries
  // a slim lead summary) by fetching the complete Lead record.
  function openLeadById(leadId: string) {
    api<{ lead: Lead }>(`/leads/${leadId}`, { auth: true }).then(({ lead }) => setSelectedLead(lead)).catch(() => {})
  }

  // Assigned leads grouped by whoever they're currently assigned to, for the
  // "Total Leads" tile's breakdown modal. Only groups with leads are kept —
  // employees with nothing assigned aren't relevant to "who has what".
  const assignmentGroups = useMemo(() => {
    const byUser = new Map<string, Lead[]>()
    for (const lead of allLeads) {
      if (!lead.assignedToUserId) continue
      const bucket = byUser.get(lead.assignedToUserId)
      if (bucket) bucket.push(lead)
      else byUser.set(lead.assignedToUserId, [lead])
    }
    return employees
      .map(u => ({ user: u, leads: byUser.get(u.id) ?? [] }))
      .filter(g => g.leads.length > 0)
      .sort((a, b) => b.leads.length - a.leads.length)
  }, [allLeads, employees])
  const unassignedLeads = useMemo(() => allLeads.filter(l => !l.assignedToUserId), [allLeads])

  // These keys render real views; everything else is a demo placeholder.
  const REAL_VIEWS = new Set(['dashboard', 'lead-gen', 'meetings', 'leads', 'reports', 'team', 'tasks', 'proposals', 'projects', 'milestones', 'invoices', 'tracker', 'cleanup', 'activity'])

  function openModule(m: { key: string; label?: string; title?: string }) {
    setActive(m.key)
    setDemoNote(REAL_VIEWS.has(m.key) ? null : `“${m.label ?? m.title}” is a demo module — coming soon.`)
    setMobileNavOpen(false) // picking a section closes the off-canvas nav on mobile
  }

  return (
    <div className="flex h-screen bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      {/* keyboard users skip the sidebar: first Tab stop, visible only when focused */}
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-gray-900 focus:shadow-lg focus:ring-2 focus:ring-orange-400 dark:focus:bg-gray-800 dark:focus:text-gray-100">Skip to main content</a>

      <DashboardSidebar
        name={name}
        email={user.email}
        role={role}
        groups={navGroups}
        badges={badges}
        active={active === 'leads' ? 'lead-gen' : active}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileNavOpen={mobileNavOpen}
        onCloseMobileNav={() => setMobileNavOpen(false)}
        onSelect={openModule}
        onSignOut={onSignOut}
      />

      {/* ── Main ────────────────────────────────────────────────────────────── */}
      <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 scroll-pt-20 overflow-y-auto outline-none">
        {/* top bar: where you are (filled by the page) · search · the page's action, theme, notifications */}
        <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-gray-200 bg-white/95 px-4 backdrop-blur dark:border-gray-800 dark:bg-gray-900/95 sm:px-6">
          {/* menu button — opens the off-canvas nav on mobile, where the sidebar is hidden */}
          <button onClick={() => setMobileNavOpen(true)} className="shrink-0 rounded-xl border border-gray-200 bg-white p-2 text-gray-500 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 md:hidden" aria-label="Open menu">
            <Icon d={icons.menu} className="h-5 w-5" />
          </button>
          <div ref={setTitleSlot} className="flex min-w-0 flex-1 items-center md:flex-none md:basis-1/3" />
          <div className="flex flex-1 justify-center">
            <GlobalSearch pages={navItems} onNavigate={openModule} canOpenLeads={!isAccounts} />
          </div>
          <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-3 md:basis-1/3">
            <div ref={setActionSlot} className="flex items-center" />
            {/* On a phone the light/dark switch lives in the account menu instead, to leave the page name room. */}
            <div className="hidden sm:block"><ThemeToggle /></div>
            <NotificationBell />
          </div>
        </header>

        <PageChromeContext.Provider value={chrome}>
        <Suspense fallback={<PageLoading />}>

        {active === 'lead-gen' || active === 'leads' ? (
          <Leads isAdmin={isAdmin} currentUserId={user.id} onNewMeeting={() => { sessionStorage.setItem(OPEN_NEW_MEETING_KEY, '1'); openModule({ key: 'meetings', label: 'Meetings' }) }} />
        ) : active === 'meetings' ? (
          <Meetings isAdmin={isAdmin} currentUserId={user.id} />
        ) : active === 'reports' ? (
          <Reports isAdmin={isAdmin} />
        ) : active === 'activity' && isAdmin ? (
          <ActivityLog />
        ) : active === 'cleanup' && isAdmin ? (
          <Cleanup />
        ) : active === 'team' ? (
          <Team currentUserId={user.id} />
        ) : active === 'tasks' ? (
          <Tasks isAdmin={isAdmin} />
        ) : active === 'proposals' ? (
          <Proposals />
        ) : active === 'projects' ? (
          <Projects role={role} />
        ) : active === 'milestones' ? (
          <Milestones role={role} />
        ) : active === 'invoices' ? (
          <Invoices isAdmin={isAdmin} role={role} />
        ) : active === 'tracker' ? (
          <Tracker isAdmin={isAdmin} currentUserId={user.id} />
        ) : (
        <div className={PAGE_CLASS}>
          <PageHeader title={`Welcome back, ${name.split(' ')[0]}`} phoneTitle={`Hi, ${name.split(' ')[0]}`} subtitle={isAccounts ? 'Projects ready to invoice, and the payments still to come in.' : 'Here’s what’s happening in your workspace today.'} />
          {demoNote && (
            <div className="mb-5 flex items-center justify-between rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm text-orange-700 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-300">
              <span>{demoNote}</span>
              <button onClick={() => setDemoNote(null)} className="text-orange-400 hover:text-orange-600 dark:text-orange-500 dark:hover:text-orange-300">✕</button>
            </div>
          )}

          {isAccounts ? (
            <AccountsDashboard
              stats={billingStats}
              error={billingError}
              onRetry={reloadBilling}
              onOpenProjects={() => openModule({ key: 'projects', label: 'Projects' })}
              onOpenInvoices={() => openModule({ key: 'invoices', label: 'Invoices' })}
            />
          ) : (
          <>
          <StatTiles
            stats={stats}
            proposalStats={proposalStats}
            projectStats={projectStats}
            insights={insights}
            leadStatsError={leadStatsError}
            proposalStatsError={proposalStatsError}
            onRetryLeadStats={reloadLeadStats}
            onRetryProposalStats={reloadProposalStats}
            onOpenAssignments={() => setShowAssignments(true)}
            onOpenProposals={() => openModule({ key: 'proposals', label: 'Proposals' })}
            onOpenPipeline={() => openModule({ key: 'tracker', label: 'Tracker' })}
            onOpenProjects={() => openModule({ key: 'projects', label: 'Projects' })}
          />

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <TargetCard target={insights.target} loaded={insights.loaded} onOpen={() => openModule({ key: 'tracker', label: 'Tracker' })} />
            <FunnelCard
              funnel={insights.funnel}
              loaded={insights.loaded}
              onOpenLeads={() => openModule({ key: 'lead-gen', label: 'Leads' })}
              onOpenProposals={() => openModule({ key: 'proposals', label: 'Proposals' })}
            />
            <AttentionCard items={attention} />
          </div>

          <TrackerRequestsPanel isAdmin={isAdmin} onOpenTracker={() => openModule({ key: 'tracker', label: 'Tracker' })} />

          <div className="mt-6 grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
            <FollowUpsPanel
              followUps={followUps}
              error={followUpsError}
              onRetry={reloadFollowUps}
              onOpenLead={openLeadById}
            />
            <PendingPaymentsPanel
              pendingInvoices={pendingInvoices}
              error={pendingInvoicesError}
              onRetry={reloadPendingInvoices}
              onOpenInvoices={() => openModule({ key: 'invoices', label: 'Invoices' })}
            />
          </div>

          <TasksPanel
            isAdmin={isAdmin}
            myTasks={myTasks}
            loaded={myTasksLoaded}
            error={myTasksError}
            onRetry={reloadMyTasks}
            onViewAll={() => openModule({ key: 'tasks', label: 'Tasks' })}
          />
          </>
          )}

          {/* modules */}
          <div className="mt-8 mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">Modules</h2>
            <span className="text-xs text-gray-400 dark:text-gray-400">Demo — select any card</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map(m => (
              <button
                key={m.key}
                onClick={() => openModule(m)}
                style={{ '--glow': m.glow } as React.CSSProperties}
                className="group flex flex-col items-start rounded-2xl border border-gray-100 bg-white p-5 text-left shadow-sm transition-all duration-200
                  hover:-translate-y-1 hover:border-[color:var(--glow)] hover:shadow-[0_16px_36px_-12px_var(--glow)] dark:border-gray-800 dark:bg-gray-900"
              >
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${m.accent} text-white`}>
                  <Icon d={m.icon} className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-sm font-bold text-gray-900 dark:text-gray-100">{m.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{m.desc}</p>
                {/* clear action label */}
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-orange-500">
                  {m.action}
                  <svg className="h-3.5 w-3.5 transition group-hover:translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </span>
              </button>
            ))}
          </div>
        </div>
        )}
        </Suspense>
        </PageChromeContext.Provider>
      </main>

      {/* ── Lead assignment breakdown modal (admin), or "my leads" list (employee) ── */}
      {showAssignments && (
        <LeadAssignmentsModal
          isAdmin={isAdmin}
          allLeads={allLeads}
          assignmentGroups={assignmentGroups}
          unassignedLeads={unassignedLeads}
          onClose={() => setShowAssignments(false)}
          onSelectLead={lead => { setSelectedLead(lead) }}
        />
      )}

      {selectedLead && <LeadDetailModal lead={selectedLead} onClose={() => setSelectedLead(null)} />}

      {(isAdmin || isAccounts) && <MissedPaymentPrompt />}
      <Toaster />
      <KeyboardShortcuts />
    </div>
  )
}
