import { isInternational } from '../lib/segment'

// The mark on anything that belongs to an international (non-India) lead: a
// globe and the country, so it stands out from the domestic ones in every list.
// Renders nothing for a domestic lead.
export function SegmentBadge({ lead, className = '' }: { lead: { expoCountry?: string | null; expoName?: string | null } | null | undefined; className?: string }) {
  if (!isInternational(lead)) return null
  const country = lead!.expoCountry!.trim()
  return (
    <span
      title={lead!.expoName ? `${lead!.expoName} · ${country}` : country}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30 ${className}`}
    >
      <svg className="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="10" cy="10" r="7.5" /><path d="M2.5 10h15M10 2.5c2.2 2.2 3.3 4.7 3.3 7.5S12.2 15.3 10 17.5C7.8 15.3 6.7 12.8 6.7 10S7.8 4.7 10 2.5z" />
      </svg>
      {country}
    </span>
  )
}
