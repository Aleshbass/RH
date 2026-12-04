import { NextResponse } from 'next/server'

/**
 * Receives browsers' Content-Security-Policy reports (the report-only policy in next.config.mjs)
 * and writes a short line to the server log, so the policy can be tightened from real use before
 * it's enforced. Only the directive and the blocked origin are logged: never page URLs with query
 * strings (they can hold tokens) or anything personal.
 */
export const dynamic = 'force-dynamic'

const originOf = (value: unknown) => {
  if (typeof value !== 'string' || !value) return 'none'
  if (!/^https?:/i.test(value)) return value.slice(0, 40) // "inline", "eval", "data"…
  try {
    return new URL(value).origin
  } catch {
    return 'unparseable'
  }
}

export async function POST(request: Request) {
  try {
    const text = (await request.text()).slice(0, 20_000)
    const body = JSON.parse(text) as Record<string, unknown> | Record<string, unknown>[]
    const reports = Array.isArray(body) ? body : [body]
    for (const raw of reports.slice(0, 10)) {
      const r = ((raw as Record<string, unknown>)['csp-report'] ?? (raw as Record<string, unknown>).body ?? raw) as Record<string, unknown>
      const directive = String(r['effective-directive'] ?? r['violated-directive'] ?? r.effectiveDirective ?? 'unknown').slice(0, 60)
      const blocked = originOf(r['blocked-uri'] ?? r.blockedURL)
      const page = originOf(r['document-uri'] ?? r.documentURL)
      console.warn(`[csp-report] ${directive} blocked=${blocked} page=${page}`)
    }
  } catch {
    // A malformed report is ignored
  }
  return new NextResponse(null, { status: 204 })
}
