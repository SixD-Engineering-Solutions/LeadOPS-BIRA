import { useEffect, useState } from 'react'
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LabelList } from 'recharts'
import { api } from '../../lib/api'
import type { PipelineTrackerItem, InvoiceRegisterItem, InvoiceSectorSummary, LeadStatus } from '../../lib/api'
import { useTheme } from '../../lib/theme'
import { ErrorBanner } from '../ErrorBanner'
import WeeklyLineChart from '../WeeklyLineChart'
import { ChartDetailModal } from './ChartDetail'
import type { ChartDetail } from './ChartDetail'
import { SkeletonCards } from '../Skeleton'
import ComparisonView from './ComparisonView'
import Segmented from '../Segmented'
import {
  FY_MONTHS, STATUS_GROUPS, STATUS_COLORS, DSO_COLORS, PAYMENT_COLORS,
  outcomeOfStatus, groupOfStatus, outcomeColor, round2, dsoLabel, paymentLabel,
  trackerFyStart, fyLabel, monthlyInvoiced, sectorMonthly, fyMonthOf, sectorResolver, unplacedInvoices, candidateInvoices, summaryGapNote,
} from '../../lib/trackerReports'

function countBy<T>(items: T[], keyOf: (item: T) => string): { name: string; value: number }[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    const k = keyOf(item)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [...counts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
}

function ChartCard({ title, subtitle, action, children }: { title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">{title}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  )
}

function PieBreakdown({ data, colors, height = 240, onSelect }: {
  data: { name: string; value: number }[]
  colors: Record<string, string>
  height?: number
  onSelect?: (name: string) => void
}) {
  const isDark = useTheme() === 'dark'
  const tickColor = isDark ? '#9ca3af' : '#4b5563'
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie
          data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}
          onClick={onSelect ? d => { if (d?.name != null) onSelect(String(d.name)) } : undefined}
          style={onSelect ? { cursor: 'pointer' } : undefined}
        >
          {data.map(d => <Cell key={d.name} fill={colors[d.name] ?? '#94a3b8'} />)}
        </Pie>
        <Tooltip contentStyle={{ background: isDark ? '#1f2937' : '#fff', border: 'none', borderRadius: 8, fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12, color: tickColor }} />
      </PieChart>
    </ResponsiveContainer>
  )
}

const BAR_LABEL_WIDTH = 200
const BAR_LABEL_MAX_CHARS = 28
const BAR_ROW_HEIGHT = 40

// Category labels are the sheet's freehand status text — often long, and
// Recharts' default tick wraps it onto two lines, which knocks the leading
// emoji out of line with its bar. One line, ellipsized, full text on hover.
function BarCategoryTick({ x, y, payload, fill }: { x?: number; y?: number; payload?: { value: string }; fill: string }) {
  const full = payload?.value ?? ''
  const text = full.length > BAR_LABEL_MAX_CHARS ? `${full.slice(0, BAR_LABEL_MAX_CHARS - 1).trimEnd()}…` : full
  return (
    <text x={x} y={y} dx={-10} textAnchor="end" dominantBaseline="central" fontSize={12} fill={fill}>
      <title>{full}</title>
      {text}
    </text>
  )
}

function BarBreakdown({ data, color = '#f97316', colorOf, height, onSelect }: {
  data: { name: string; value: number }[]
  color?: string
  colorOf?: (name: string) => string // per-bar color; falls back to `color`
  height?: number
  onSelect?: (name: string) => void
}) {
  const isDark = useTheme() === 'dark'
  const gridColor = isDark ? '#1f2937' : '#f1f5f9'
  const tickColor = isDark ? '#9ca3af' : '#4b5563'
  const chartHeight = height ?? Math.max(240, data.length * BAR_ROW_HEIGHT + 40)
  return (
    <ResponsiveContainer width="100%" height={chartHeight}>
      {/* Clicking anywhere on a row selects it, not just the bar — a count-of-1
          bar is only a few pixels wide. */}
      <BarChart
        data={data} layout="vertical" margin={{ top: 8, right: 40, left: 8, bottom: 8 }} barCategoryGap="30%"
        onClick={onSelect ? (state: { activeLabel?: string | number }) => { if (state?.activeLabel != null) onSelect(String(state.activeLabel)) } : undefined}
        style={onSelect ? { cursor: 'pointer' } : undefined}
      >
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={gridColor} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" width={BAR_LABEL_WIDTH} interval={0} tick={<BarCategoryTick fill={tickColor} />} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' }} contentStyle={{ background: isDark ? '#1f2937' : '#fff', border: 'none', borderRadius: 8, fontSize: 12 }} />
        <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={22}>
          {colorOf && data.map(d => <Cell key={d.name} fill={colorOf(d.name)} />)}
          <LabelList dataKey="value" position="right" fontSize={11} fill={tickColor} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

function SectorBarChart({ data, onSelect }: { data: { sector: string; fyTotal: number; fyTarget: number }[]; onSelect?: (sector: string) => void }) {
  const isDark = useTheme() === 'dark'
  const gridColor = isDark ? '#1f2937' : '#f1f5f9'
  const tickColor = isDark ? '#6b7280' : '#9ca3af'
  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart
        data={data} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}
        onClick={onSelect ? state => { if (state?.activeLabel != null) onSelect(String(state.activeLabel)) } : undefined}
        style={onSelect ? { cursor: 'pointer' } : undefined}
      >
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
        <XAxis dataKey="sector" tick={{ fontSize: 10, fill: tickColor }} axisLine={false} tickLine={false} angle={-20} textAnchor="end" interval={0} height={50} />
        <YAxis tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} tickFormatter={v => `₹${v}L`} />
        <Tooltip formatter={v => `₹${Number(v)}L`} contentStyle={{ background: isDark ? '#1f2937' : '#fff', border: 'none', borderRadius: 8, fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="fyTotal" name="Achieved" fill="#10b981" radius={[4, 4, 0, 0]} />
        <Bar dataKey="fyTarget" name="Target" fill="#94a3b8" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

// Monthly and status-driven charts covering both the Pipeline and Invoice
// tracker data — fetches both independently of the other two tabs, same
// per-tab-owns-its-data pattern PipelineTab/InvoicesTab already use.
// On the Reports page, `view` picks Overview or Comparisons from the page's
// own tabs, and the switch here is hidden.
export default function ReportsTab({ leadStatuses, view: chosenView }: { leadStatuses: LeadStatus[]; view?: 'overview' | 'compare' }) {
  const [pipeline, setPipeline] = useState<PipelineTrackerItem[]>([])
  const [summary, setSummary] = useState<InvoiceSectorSummary[]>([])
  const [register, setRegister] = useState<InvoiceRegisterItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<ChartDetail | null>(null)
  const [statusView, setStatusView] = useState<'grouped' | 'exact'>('grouped')
  const [ownView, setView] = useState<'overview' | 'compare'>('overview')
  const view = chosenView ?? ownView

  function load() {
    Promise.all([
      api<{ items: PipelineTrackerItem[] }>('/tracker/pipeline', { auth: true }),
      api<{ summary: InvoiceSectorSummary[]; register: InvoiceRegisterItem[] }>('/tracker/invoices', { auth: true }),
    ])
      .then(([pipelineRes, invoiceRes]) => {
        // Imported sheet rows and rows synced from app leads / invoices
        // together — the app's data is what keeps these charts current.
        setPipeline(pipelineRes.items)
        setSummary(invoiceRes.summary)
        setRegister(invoiceRes.register)
        setError(null)
      })
      .catch(e => setError(e instanceof Error ? e.message : 'Failed to load report data.'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])
  const reload = () => { setLoading(true); load() }

  if (loading) return <SkeletonCards count={4} />
  if (error) return <ErrorBanner message={error} onRetry={reload} />

  const viewSwitch = chosenView ? null : (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {view === 'overview' ? 'The whole financial year at a glance.' : 'Every chart split by period and laid side by side on the same scale.'}
      </p>
      <Segmented
        label="Reports view"
        size="md"
        value={view}
        onChange={setView}
        options={[{ value: 'overview', label: 'Overview' }, { value: 'compare', label: 'Comparisons' }]}
      />
    </div>
  )

  if (view === 'compare') {
    return (
      <div className="flex flex-col gap-6">
        {viewSwitch}
        <ComparisonView pipeline={pipeline} summary={summary} register={register} leadStatuses={leadStatuses} />
      </div>
    )
  }

  const statusCounts = countBy(pipeline, p => outcomeOfStatus(p.status, leadStatuses))
  const rawStatusOf = (p: PipelineTrackerItem) => p.status?.trim() || 'Unspecified'
  const statusKeyOf = statusView === 'grouped' ? (p: PipelineTrackerItem) => groupOfStatus(p.status, leadStatuses) : rawStatusOf
  const statusBars = statusView === 'grouped'
    ? STATUS_GROUPS.map(name => ({ name, value: pipeline.filter(p => groupOfStatus(p.status, leadStatuses) === name).length })).filter(g => g.value > 0)
    : countBy(pipeline, rawStatusOf)
  // Same green/red/blue as the Pipeline health pie beside it.
  const statusBarColor = (name: string) => outcomeColor(statusView === 'grouped' ? name : outcomeOfStatus(name, leadStatuses))
  // The financial year comes from the data (see trackerFyStart). The sector
  // summary is for that year, and already includes every invoice generated
  // in the app, by invoice month.
  const fyStart = trackerFyStart(register)
  const invoicedByMonth = monthlyInvoiced(summary)
  const monthlyTrend = FY_MONTHS.map(({ key, label }) => ({ month: label, invoiced: invoicedByMonth[key] }))
  const sectorPerformance = sectorMonthly(summary).map(s => ({
    sector: s.sector,
    fyTotal: round2(FY_MONTHS.reduce((sum, m) => sum + s.months[m.key], 0)),
    fyTarget: s.fyTarget,
  }))
  const sectorNames = sectorPerformance.map(s => s.sector)
  const resolver = sectorResolver(register, sectorNames)
  const unplaced = unplacedInvoices(register, resolver)
  const dsoBreakdown = countBy(register, dsoLabel)
  const paymentBreakdown = countBy(register, paymentLabel)

  // What each chart opens when a value is clicked.
  const showPipeline = (title: string, rows: PipelineTrackerItem[], showRowStatus = true) =>
    setDetail({ kind: 'pipeline', title, rows, showRowStatus })
  const selectStatus = (name: string) => showPipeline(name, pipeline.filter(p => statusKeyOf(p) === name), statusView === 'grouped')
  const selectOutcome = (name: string) => showPipeline(`${name} leads`, pipeline.filter(p => outcomeOfStatus(p.status, leadStatuses) === name))
  const selectMonth = (index: number) => {
    const m = FY_MONTHS[index]
    if (!m) return
    const rows = register.filter(r => r.invoiceDate && fyMonthOf(r.invoiceDate, fyStart) === m.key)
    setDetail({ kind: 'invoices', title: `Invoiced in ${m.label} · ${fyLabel(fyStart)}`, rows, note: summaryGapNote(invoicedByMonth[m.key], rows, unplaced) })
  }
  const selectSector = (sector: string) => {
    const rows = register.filter(r => resolver.isIn(r, sector) && r.invoiceDate && fyMonthOf(r.invoiceDate, fyStart))
    const total = sectorPerformance.find(s => s.sector === sector)?.fyTotal ?? 0
    setDetail({ kind: 'invoices', title: `${sector} · ${fyLabel(fyStart)}`, rows, note: summaryGapNote(total, rows, unplaced), candidates: candidateInvoices(register, resolver, fyStart, null, sector) })
  }
  const selectDso = (name: string) => setDetail({ kind: 'invoices', title: `Collection status: ${name}`, rows: register.filter(r => dsoLabel(r) === name) })
  const selectPayment = (name: string) => setDetail({ kind: 'invoices', title: `Payment received: ${name}`, rows: register.filter(r => paymentLabel(r) === name) })

  return (
    <div className="flex flex-col gap-6">
      {viewSwitch}
      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400">Pipeline</h3>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard title="Pipeline health" subtitle="Every open lead classified as Won, Lost, or still Active · click a slice to see its leads">
            <PieBreakdown data={statusCounts} colors={STATUS_COLORS} onSelect={selectOutcome} />
          </ChartCard>
          <ChartCard
            title="Pipeline by status"
            subtitle={statusView === 'grouped'
              ? 'Similar statuses grouped into sales stages · click a row to see its leads'
              : 'Every exact status, from the imported sheet and the app · click a row to see its leads'}
            action={
              <Segmented
                label="Status view"
                value={statusView}
                onChange={setStatusView}
                options={[{ value: 'grouped', label: 'Grouped' }, { value: 'exact', label: 'Exact' }]}
              />
            }
          >
            <BarBreakdown data={statusBars} colorOf={statusBarColor} onSelect={selectStatus} />
          </ChartCard>
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-400">Invoices</h3>
        <div className="flex flex-col gap-4">
          <WeeklyLineChart
            title="Monthly invoicing"
            subtitle={`Total invoice value raised each month across all sectors, ${fyLabel(fyStart)} · click a month to see its invoices`}
            data={monthlyTrend}
            xKey="month"
            periodLabel="Month of"
            series={[{ key: 'invoiced', name: 'Invoiced (₹L)', color: '#10b981' }]}
            formatValue={v => `₹${v}L`}
            onSelect={selectMonth}
          />
          <ChartCard title="Sector performance" subtitle="Amount invoiced vs FY target, by sector · click a sector to see its invoices">
            <SectorBarChart data={sectorPerformance} onSelect={selectSector} />
          </ChartCard>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Collection status (DSO)" subtitle="Every raised invoice, by collection status · click a slice to see its invoices">
              <PieBreakdown data={dsoBreakdown} colors={DSO_COLORS} onSelect={selectDso} />
            </ChartCard>
            <ChartCard title="Payment received" subtitle="Whether payment has been marked received · click a slice to see its invoices">
              <PieBreakdown data={paymentBreakdown} colors={PAYMENT_COLORS} onSelect={selectPayment} />
            </ChartCard>
          </div>
        </div>
      </div>

      {detail && <ChartDetailModal detail={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}
