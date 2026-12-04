import { makeFunctionReference } from 'convex/server'
import { getConvexClient } from '@/lib/convex-client'

/**
 * A physio's visits as an iCalendar feed (convex/calendarFeeds.ts): the secret link Outlook,
 * Apple Calendar and Google Calendar subscribe to. Read-only; no sign-in (the link is the key).
 */
export const dynamic = 'force-dynamic'

type FeedEvent = { id: string; start: number; end: number; title: string; location: string; status: string; updatedAt: number }
const feedRef = makeFunctionReference<'query', { token: string }, { name: string; events: FeedEvent[] } | null>('calendarFeeds:feedEvents')

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
// RFC 5545 text: escape backslash, semicolon, comma and newlines
const text = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
// Lines are folded at 75 octets
function fold(line: string) {
  const out: string[] = []
  let rest = line
  while (Buffer.byteLength(rest, 'utf8') > 75) {
    let cut = 75
    while (Buffer.byteLength(rest.slice(0, cut), 'utf8') > 75) cut--
    out.push(rest.slice(0, cut))
    rest = ' ' + rest.slice(cut)
  }
  out.push(rest)
  return out.join('\r\n')
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token: raw } = await params
  const token = raw.replace(/\.ics$/i, '')
  let feed: { name: string; events: FeedEvent[] } | null = null
  try {
    feed = await getConvexClient().query(feedRef, { token })
  } catch {
    return new Response('Calendar unavailable, try again later.', { status: 503 })
  }
  if (!feed) return new Response('This calendar link was turned off or replaced.', { status: 404 })

  const now = stamp(Date.now())
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rehabify Health//Visits//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${text(`Rehabify visits (${feed.name})`)}`,
    'X-WR-TIMEZONE:Africa/Lagos',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ]
  for (const e of feed.events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@rehabify`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(e.end)}`,
      `SUMMARY:${text(e.title)}`,
      ...(e.location ? [`LOCATION:${text(e.location)}`] : []),
      `DESCRIPTION:${text('Open Rehabify to see the patient and their notes.')}`,
      `STATUS:${e.status === 'scheduled' ? 'TENTATIVE' : 'CONFIRMED'}`,
      'TRANSP:OPAQUE',
      'END:VEVENT'
    )
  }
  lines.push('END:VCALENDAR')
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="rehabify.ics"',
      'Cache-Control': 'private, max-age=300',
      'X-Robots-Tag': 'noindex',
    },
  })
}
