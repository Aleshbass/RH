'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { AlertTriangle, Building2, CheckCircle2, Circle, ExternalLink, FileText, Search, XCircle } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  AdminPage,
  ConfirmDialog,
  EmptyState,
  FilterChips,
  PageHeader,
  Panel,
  StatusBadge,
  checkboxClass,
  fieldClass,
  tableWrapClass,
  textareaFieldClass,
} from '@/components/admin/ui'
import { careAdminRefs, type AppStatus, type ApplicationDetail, type Commercial } from '@/components/admin/care/refs'
import type { Id } from '@/convex/_generated/dataModel'
import { ENROLEE_BANDS, NIGERIAN_STATES, REVIEW_BUSINESS_DAYS } from '@/lib/care/hmoApplication'
import { reviewSla } from '@/lib/care/businessDays'

const when = (t: number) => format(t, 'd MMM yyyy')
const whenTime = (t: number) => format(t, 'd MMM yyyy, HH:mm')
const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}

const STATUS: Record<AppStatus, { label: string; tone: 'green' | 'teal' | 'red' | 'neutral' | 'amber' }> = {
  submitted: { label: 'New', tone: 'teal' },
  in_review: { label: 'In review', tone: 'amber' },
  info_requested: { label: 'Waiting on HMO', tone: 'neutral' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
}

const DOC_LABEL: Record<string, string> = {
  nhia_licence: 'NHIA operating licence',
  cac_certificate: 'CAC certificate',
  company_profile: 'Company profile',
  provider_network: 'Provider network list',
}

type Filter = 'all' | AppStatus

/**
 * Admin › Partners › HMO partners (Rehabify Care, P3): review HMO partnership applications, open
 * their documents (5-minute links, every open logged), tick the verification checklist, then ask
 * for more information, reject, or approve into an organisation with an invite for the contact.
 */
export default function HmoPartnersPage() {
  const [filter, setFilter] = useState<Filter>('all')
  const [state, setState] = useState('')
  const [band, setBand] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [openId, setOpenId] = useState<Id<'orgApplications'> | null>(null)
  // A deadline alert links here with ?app=<id>: open that application
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('app')
    if (id) setOpenId(id as Id<'orgApplications'>)
  }, [])

  const list = useQuery(careAdminRefs.listApplications, {
    status: filter === 'all' ? undefined : filter,
    state: state || undefined,
    enroleeBand: band || undefined,
    search: search.trim() || undefined,
    page,
    pageSize: 25,
  })
  const now = Date.now()

  const chips = useMemo(() => {
    const c = list?.counts
    const opts: { value: Filter; label: string; count?: number }[] = [{ value: 'all', label: 'All' }]
    for (const s of Object.keys(STATUS) as AppStatus[]) opts.push({ value: s, label: STATUS[s].label, count: c ? c[s] : undefined })
    return opts
  }, [list?.counts])

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Partners"
        title="HMO partners"
        description={`HMO applications for Rehabify Care. We promise a review within ${REVIEW_BUSINESS_DAYS} business days.`}
      />

      <Panel>
        <div className="space-y-3 p-4">
          <FilterChips
            value={filter}
            onChange={(v) => {
              setFilter(v)
              setPage(0)
            }}
            options={chips}
          />
          <div className="grid gap-2 sm:grid-cols-[1fr_180px_180px]">
            <label className="relative block">
              <span className="sr-only">Search</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                className={`${fieldClass} pl-9`}
                placeholder="Search by HMO name, RH-APP reference, CAC or NHIA number"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(0)
                }}
              />
            </label>
            <select className={fieldClass} value={state} onChange={(e) => (setState(e.target.value), setPage(0))} aria-label="State">
              <option value="">All states</option>
              {NIGERIAN_STATES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select className={fieldClass} value={band} onChange={(e) => (setBand(e.target.value), setPage(0))} aria-label="Enrolees">
              <option value="">Any size</option>
              {ENROLEE_BANDS.map((b) => (
                <option key={b} value={b}>{b} enrolees</option>
              ))}
            </select>
          </div>
        </div>

        {list === undefined ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : list.rows.length === 0 ? (
          <EmptyState icon={<Building2 />} title="No applications here" description="New HMO applications from /organisations/hmos appear here." />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-4 py-2">Reference</th>
                  <th className="px-4 py-2">HMO</th>
                  <th className="px-4 py-2">State</th>
                  <th className="px-4 py-2">Enrolees</th>
                  <th className="px-4 py-2">Applied</th>
                  <th className="px-4 py-2">Waiting</th>
                  <th className="px-4 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((row) => {
                  const open = row.status !== 'approved' && row.status !== 'rejected'
                  const sla = reviewSla(row.createdAt, now, REVIEW_BUSINESS_DAYS)
                  return (
                    <tr key={row.id} className="cursor-pointer border-b" onClick={() => setOpenId(row.id)}>
                      <td className="px-4 py-3 font-mono text-xs">
                        <button type="button" className="underline-offset-2 hover:underline" onClick={() => setOpenId(row.id)}>
                          {row.appRef}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-medium">
                        {row.name}
                        {row.spamSuspected && (
                          <StatusBadge tone="amber" className="ml-2">
                            Possible spam
                          </StatusBadge>
                        )}
                      </td>
                      <td className="px-4 py-3">{row.state}</td>
                      <td className="px-4 py-3">{row.enroleeBand}</td>
                      <td className="px-4 py-3">{when(row.createdAt)}</td>
                      <td className="px-4 py-3">
                        {open ? (
                          <StatusBadge tone={sla.state === 'overdue' ? 'red' : sla.state === 'due_soon' ? 'amber' : 'neutral'}>
                            {sla.age} business day{sla.age === 1 ? '' : 's'}
                            {sla.state === 'overdue' ? ' · overdue' : ''}
                          </StatusBadge>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</StatusBadge>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {list && list.total > list.pageSize && (
          <div className="flex items-center justify-between p-4 text-sm">
            <span className="text-neutral-500">
              {list.page * list.pageSize + 1}–{Math.min(list.total, (list.page + 1) * list.pageSize)} of {list.total}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={(page + 1) * list.pageSize >= list.total} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Panel>

      <Sheet open={openId !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
          {openId && <ApplicationPanel id={openId} />}
        </SheetContent>
      </Sheet>
    </AdminPage>
  )
}

function ApplicationPanel({ id }: { id: Id<'orgApplications'> }) {
  const app = useQuery(careAdminRefs.getApplication, { applicationId: id })
  const reviewers = useQuery(careAdminRefs.listReviewers, {})
  const openDocument = useMutation(careAdminRefs.openApplicationDocument)
  const setChecklist = useMutation(careAdminRefs.setChecklistItem)
  const addNote = useMutation(careAdminRefs.addNote)
  const assign = useMutation(careAdminRefs.assignApplication)
  const requestInfo = useMutation(careAdminRefs.requestInformation)
  const reject = useMutation(careAdminRefs.rejectApplication)
  const approve = useAction(careAdminRefs.approveApplication)
  const resend = useAction(careAdminRefs.resendInvite)
  const revoke = useMutation(careAdminRefs.revokeInvite)
  const approveGoLive = useMutation(careAdminRefs.approveGoLive)
  const setCareEnabled = useMutation(careAdminRefs.setOrgCareEnabled)

  const [note, setNote] = useState('')
  const [dialog, setDialog] = useState<null | 'info' | 'reject' | 'approve'>(null)
  const [text, setText] = useState('')
  const [commercial, setCommercial] = useState<Commercial>({ pricingModel: '' })

  if (app === undefined) {
    return (
      <div className="space-y-3 p-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  const decided = app.status === 'approved' || app.status === 'rejected'
  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn()
      toast.success(success)
      return true
    } catch (e) {
      toast.error(errorText(e))
      return false
    }
  }

  return (
    <div className="space-y-5 pb-10">
      <SheetHeader className="space-y-1 text-left">
        <SheetTitle className="flex flex-wrap items-center gap-2">
          {app.organisation.name}
          <StatusBadge tone={STATUS[app.status].tone}>{STATUS[app.status].label}</StatusBadge>
          {app.spamSuspected && <StatusBadge tone="amber">Possible spam: the hidden anti-bot field was filled. Check it&apos;s real; no emails were sent.</StatusBadge>}
        </SheetTitle>
        <SheetDescription>
          {app.appRef} · applied {whenTime(app.createdAt)}
        </SheetDescription>
      </SheetHeader>

      {app.duplicates.length > 0 && (
        <div className="flex gap-3 rounded-xl bg-rh-peach p-3 text-sm text-[#7a4508]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Other applications with the same CAC or NHIA number</p>
            <ul className="mt-1 space-y-0.5">
              {app.duplicates.map((d) => (
                <li key={d.id}>
                  {d.appRef} · {d.name} · {STATUS[d.status].label} · {when(d.createdAt)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <Detail app={app} />

      <Panel title="Documents" description="Links work for five minutes. Every open is logged.">
        <ul className="divide-y px-5 pb-3">
          {app.documents.map((d) => (
            <li key={d.storageId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-neutral-500" />
                <span className="min-w-0">
                  <span className="font-medium">{DOC_LABEL[d.kind] ?? d.kind}</span>
                  <span className="block truncate text-xs text-neutral-500">
                    {d.filename} · {(d.size / 1024 / 1024).toFixed(1)} MB
                  </span>
                </span>
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    const url = await openDocument({ applicationId: app.id, storageId: d.storageId })
                    window.open(url, '_blank', 'noopener,noreferrer')
                  } catch (e) {
                    toast.error(errorText(e))
                  }
                }}
              >
                Open <ExternalLink className="ml-1 h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Verification checklist">
        <ul className="space-y-2 px-5 pb-4">
          {app.checklist.map((item) => (
            <li key={item.key}>
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className={`${checkboxClass} mt-0.5`}
                  checked={item.done}
                  disabled={decided}
                  onChange={(e) => run(() => setChecklist({ applicationId: app.id, key: item.key, done: e.target.checked }), 'Checklist updated')}
                />
                <span>
                  {item.label}
                  {item.done && item.by && item.at && (
                    <span className="block text-xs text-neutral-500">
                      {item.by}, {whenTime(item.at)}
                    </span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Assigned to">
        <div className="px-5 pb-4">
          <select
            className={fieldClass}
            value={app.assignedTo ?? ''}
            disabled={decided}
            onChange={(e) =>
              run(() => assign({ applicationId: app.id, assigneeId: (e.target.value || undefined) as Id<'users'> | undefined }), 'Assignment saved')
            }
          >
            <option value="">Nobody yet</option>
            {(reviewers ?? []).map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
      </Panel>

      <Panel title="Notes">
        <div className="space-y-3 px-5 pb-4">
          {app.notes.length === 0 && <p className="text-sm text-neutral-500">No notes yet.</p>}
          {app.notes.map((n, i) => (
            <div key={i} className="rounded-xl bg-rh-canvas p-3 text-sm dark:bg-white/[0.04]">
              <p className="whitespace-pre-wrap">{n.text}</p>
              <p className="mt-1 text-xs text-neutral-500">
                {n.by}, {whenTime(n.at)}
              </p>
            </div>
          ))}
          <textarea className={textareaFieldClass} rows={2} placeholder="Add an internal note" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button
            size="sm"
            disabled={!note.trim()}
            onClick={async () => {
              if (await run(() => addNote({ applicationId: app.id, text: note }), 'Note added')) setNote('')
            }}
          >
            Add note
          </Button>
        </div>
      </Panel>

      {app.org && (
        <Panel title={`Organisation ${app.org.orgNumber}`} description={`Status: ${app.org.status}`}>
          <div className="space-y-3 px-5 pb-4 text-sm">
            {app.org.commercial && (
              <p>
                {app.org.commercial.pricingModel}
                {app.org.commercial.pilotMemberCap ? ` · pilot cap ${app.org.commercial.pilotMemberCap.toLocaleString('en-NG')} members` : ''}
                {app.org.commercial.startDate ? ` · ${app.org.commercial.startDate} to ${app.org.commercial.endDate ?? 'open'}` : ''}
              </p>
            )}
            <div className="rounded-xl bg-rh-canvas p-3 dark:bg-white/[0.04]">
              <p className="font-medium">
                Onboarding: {app.org.onboardingDone.length} of 7 steps · agreement {app.org.dpaAccepted ? 'accepted' : 'not yet accepted'} ·{' '}
                {app.org.pathwaysEnabled} pathway{app.org.pathwaysEnabled === 1 ? '' : 's'} on
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                {app.org.goLiveApprovedAt
                  ? `Live since ${when(app.org.goLiveApprovedAt)} · member links ${app.org.careEnabled ? 'on' : 'off'}`
                  : app.org.goLiveRequestedAt
                    ? `Asked to go live on ${when(app.org.goLiveRequestedAt)}`
                    : 'Has not asked to go live yet'}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {!app.org.goLiveApprovedAt && (
                  <GoLiveReadiness
                    orgId={app.org.id}
                    onApprove={() => run(() => approveGoLive({ orgId: app.org!.id }), 'Live: member links are open, and the HMO has been emailed')}
                  />
                )}
                {app.org.goLiveApprovedAt && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      run(() => setCareEnabled({ orgId: app.org!.id, enabled: !app.org!.careEnabled }), app.org!.careEnabled ? 'Member links switched off' : 'Member links switched on')
                    }
                  >
                    {app.org.careEnabled ? 'Switch member links off' : 'Switch member links on'}
                  </Button>
                )}
              </div>
            </div>
            <ul className="divide-y">
              {app.invites.map((inv) => {
                const expired = !inv.acceptedAt && !inv.revokedAt && inv.expiresAt < Date.now()
                const label = inv.acceptedAt ? 'Accepted' : inv.revokedAt ? 'Revoked' : expired ? 'Expired' : 'Waiting'
                return (
                  <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {inv.email} · {inv.role}
                      <span className="block text-xs text-neutral-500">
                        {label}
                        {!inv.acceptedAt && !inv.revokedAt ? ` · link valid until ${whenTime(inv.expiresAt)}` : ''}
                      </span>
                    </span>
                    {!inv.acceptedAt && (
                      <span className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => run(() => resend({ inviteId: inv.id }), 'A new link was sent')}>
                          Resend
                        </Button>
                        {!inv.revokedAt && (
                          <Button variant="outline" size="sm" onClick={() => run(() => revoke({ inviteId: inv.id }), 'Invite revoked')}>
                            Revoke
                          </Button>
                        )}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </Panel>
      )}

      {app.status === 'rejected' && app.rejectionReason && (
        <p className="rounded-xl bg-rh-blush p-3 text-sm text-[#9f1239]">
          Rejected by {app.decidedBy ?? 'an admin'}
          {app.decidedAt ? ` on ${when(app.decidedAt)}` : ''}: {app.rejectionReason}
        </p>
      )}

      {!decided && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog('approve')} className="bg-rh-lime text-rh-ink hover:bg-rh-lime-deep">
            Approve…
          </Button>
          <Button variant="outline" onClick={() => (setText(''), setDialog('info'))}>
            Request information…
          </Button>
          <Button variant="outline" onClick={() => (setText(''), setDialog('reject'))}>
            Reject…
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={dialog === 'info'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Ask the HMO for more information"
        description="We'll email the contact with your message and mark the application as waiting on them."
        confirmLabel="Send request"
        confirmDisabled={!text.trim()}
        onConfirm={async () => {
          if (await run(() => requestInfo({ applicationId: app.id, message: text }), 'Request sent')) setDialog(null)
        }}
      >
        <textarea className={textareaFieldClass} rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What do you need from them?" />
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Reject this application?"
        description="We'll email the contact with your reason. This can't be undone; they can apply again later."
        confirmLabel="Reject"
        destructive
        confirmDisabled={!text.trim()}
        onConfirm={async () => {
          if (await run(() => reject({ applicationId: app.id, reason: text }), 'Application rejected')) setDialog(null)
        }}
      >
        <textarea className={textareaFieldClass} rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Reason (sent to the HMO)" />
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Approve ${app.organisation.name}?`}
        description={`Creates the organisation and emails ${app.contact.email} an invitation (valid 7 days) to set up their portal.`}
        confirmLabel="Approve and send invite"
        confirmDisabled={!commercial.pricingModel.trim()}
        onConfirm={async () => {
          const ok = await run(
            () =>
              approve({
                applicationId: app.id,
                commercial: {
                  pricingModel: commercial.pricingModel,
                  pilotMemberCap: commercial.pilotMemberCap,
                  startDate: commercial.startDate || undefined,
                  endDate: commercial.endDate || undefined,
                  notes: commercial.notes || undefined,
                },
              }),
            'Approved. The invite is on its way.'
          )
          if (ok) setDialog(null)
        }}
      >
        <div className="grid gap-3 text-sm">
          <label className="block">
            Pricing model agreed
            <input
              className={`${fieldClass} mt-1`}
              placeholder="e.g. Pilot free, then per activated member"
              value={commercial.pricingModel}
              onChange={(e) => setCommercial((c) => ({ ...c, pricingModel: e.target.value }))}
            />
          </label>
          <label className="block">
            Pilot member cap
            <input
              className={`${fieldClass} mt-1`}
              type="number"
              min={1}
              inputMode="numeric"
              value={commercial.pilotMemberCap ?? ''}
              onChange={(e) => setCommercial((c) => ({ ...c, pilotMemberCap: e.target.value ? Number(e.target.value) : undefined }))}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              Pilot starts
              <input className={`${fieldClass} mt-1`} type="date" value={commercial.startDate ?? ''} onChange={(e) => setCommercial((c) => ({ ...c, startDate: e.target.value }))} />
            </label>
            <label className="block">
              Pilot ends
              <input className={`${fieldClass} mt-1`} type="date" value={commercial.endDate ?? ''} onChange={(e) => setCommercial((c) => ({ ...c, endDate: e.target.value }))} />
            </label>
          </div>
          <label className="block">
            Notes (internal)
            <textarea className={`${textareaFieldClass} mt-1`} rows={2} value={commercial.notes ?? ''} onChange={(e) => setCommercial((c) => ({ ...c, notes: e.target.value }))} />
          </label>
        </div>
      </ConfirmDialog>
    </div>
  )
}

function Detail({ app }: { app: ApplicationDetail }) {
  const o = app.organisation
  const c = app.contact
  const rows: [string, string][] = [
    ['NHIA licence', o.nhiaLicenceNo],
    ['CAC number', o.cacNo],
    ['Enrolees', o.enroleeBand],
    ['In operation', o.yearsBand],
    ['Head office', `${o.address}, ${o.state}`],
    ['Website', o.website ?? '–'],
    ['Contact', `${c.firstName} ${c.lastName}, ${c.role}`],
    ['Email', c.email],
    ['Phone', c.phoneE164],
    ['WhatsApp', c.whatsappE164 ?? '–'],
    ['Accepted', `Terms ${app.consent.termsVersion}, Privacy ${app.consent.privacyVersion} on ${when(app.consent.acceptedAt)}`],
  ]
  return (
    <Panel title="Application">
      <dl className="grid gap-x-4 gap-y-2 px-5 pb-4 text-sm sm:grid-cols-[140px_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-neutral-500">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

/**
 * The go-live checklist (lib/care/goLive.ts): what must be true before this HMO's member links open.
 * The server checks the same list; Approve go-live only works once every required item is done.
 */
function GoLiveReadiness({ orgId, onApprove }: { orgId: Id<'organisations'>; onApprove: () => void }) {
  const check = useQuery(careAdminRefs.goLiveChecklist, { orgId })
  if (check === undefined) return <Skeleton className="h-24 w-full" />
  return (
    <div className="w-full space-y-3">
      <ul className="space-y-2">
        {check.items.map((item) => {
          const Icon = item.done ? CheckCircle2 : item.required ? XCircle : Circle
          return (
            <li key={item.key} className="flex items-start gap-2.5">
              <Icon
                className={`mt-0.5 h-4 w-4 shrink-0 ${item.done ? 'text-rh-success-ink' : item.required ? 'text-red-600' : 'text-neutral-400'}`}
                aria-hidden
              />
              <span className="min-w-0">
                <span className="font-medium">
                  {item.label}
                  {!item.required && <span className="font-normal text-neutral-500"> (recommended)</span>}
                </span>
                <span className="block text-xs text-neutral-500">{item.detail}</span>
                <span className="sr-only">{item.done ? 'Done' : 'Not done'}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" className="bg-rh-lime text-rh-ink hover:bg-rh-lime-deep" disabled={!check.ready} onClick={onApprove}>
          Approve go-live
        </Button>
        {!check.ready && <span className="text-xs text-neutral-500">Finish the items marked in red first.</span>}
      </div>
    </div>
  )
}
