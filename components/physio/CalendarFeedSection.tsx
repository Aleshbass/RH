'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Copy, Loader2 } from '@/components/icons'
import { SettingsSection } from '@/components/physio/SettingsUI'

type Feed = { url: string | null; showNames: boolean; createdAt: number | null } | null

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const feedRef = makeFunctionReference<'query', Record<string, never>, Feed>('calendarFeeds:getMyFeed')
const resetRef = makeFunctionReference<'mutation', { showNames?: boolean }, { url: string }>('calendarFeeds:resetMyFeed')
const namesRef = makeFunctionReference<'mutation', { showNames: boolean }, { success: boolean }>('calendarFeeds:setFeedNames')
const offRef = makeFunctionReference<'mutation', Record<string, never>, { success: boolean }>('calendarFeeds:turnOffMyFeed')

/**
 * Settings › Calendar sync: a private link that puts every visit (in person and online) into
 * Outlook, Apple Calendar or Google Calendar (convex/calendarFeeds.ts). Read-only.
 */
export function CalendarFeedSection() {
  const feed = useQuery(feedRef, {})
  const reset = useMutation(resetRef)
  const setNames = useMutation(namesRef)
  const turnOff = useMutation(offRef)
  const [busy, setBusy] = useState(false)
  if (!feed) return null

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(done)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Could not change that.')
    } finally {
      setBusy(false)
    }
  }
  const webcal = feed.url?.replace(/^https?:/, 'webcal:')

  return (
    <SettingsSection
      title="Calendar link (Outlook, Apple, Google)"
      description="All your visits, in person and online, in the calendar you already use. It updates by itself every hour or so; make changes in Rehabify."
    >
      {feed.url ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-700">
            <p className="min-w-0 flex-1 truncate font-mono text-xs text-neutral-600 dark:text-neutral-300">{feed.url}</p>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await navigator.clipboard.writeText(feed.url!)
                toast.success('Link copied')
              }}
            >
              <Copy className="mr-1 h-3.5 w-3.5" />
              Copy
            </Button>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-300">
            <li>
              <span className="font-medium">Outlook:</span> Add calendar › Subscribe from web, and paste the link.
            </li>
            <li>
              <span className="font-medium">Apple (iPhone, Mac):</span>{' '}
              <a href={webcal} className="underline underline-offset-2">
                open this link
              </a>{' '}
              and choose Subscribe.
            </li>
            <li>
              <span className="font-medium">Google Calendar (computer):</span> Other calendars › + › From URL, and paste the link.
            </li>
          </ul>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Show patients’ full names
              <span className="block text-xs text-neutral-500">Off: initials only, safer on shared or locked screens.</span>
            </span>
            <Switch checked={feed.showNames} disabled={busy} onCheckedChange={(v) => void run(() => setNames({ showNames: v }), v ? 'Full names on' : 'Initials only')} />
          </label>
          <p className="text-xs text-neutral-500">Anyone with this link can see your visit times. If it was shared by mistake, make a new one.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => reset({}), 'New link made. Subscribe again with it.')}>
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Make a new link
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => turnOff({}), 'Calendar link turned off')}>
              Turn off
            </Button>
          </div>
        </div>
      ) : (
        <Button disabled={busy} onClick={() => void run(() => reset({}), 'Calendar link ready')}>
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          Get my calendar link
        </Button>
      )}
    </SettingsSection>
  )
}
