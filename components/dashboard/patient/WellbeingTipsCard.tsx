'use client'

import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ArrowRight, MessageCircle } from '@/components/icons'
import { IconChip, Panel } from '@/components/patient/ui'
import { joyWhatsAppUrl } from '@/lib/joyWhatsApp'

// Referenced by name: the generated `api` type is at TypeScript's depth limit
const myTipsCard = makeFunctionReference<'query', Record<string, never>, { state: 'offer' | 'on' | 'stopped' } | null>('wellbeing:myTipsCard')

/** Joy says this when it sees these words (joy/backend wellbeing keywords). */
const START_TEXT = 'Hi Joy, send me daily health tips'

/**
 * Joy Wellbeing (11 Dec 2026): free everyday health tips on WhatsApp for people who came to
 * Rehabify directly. Renders nothing for clinic or independent-physio patients, or while the
 * feature isn't Live.
 */
export function WellbeingTipsCard() {
  const card = useQuery(myTipsCard, {})
  if (!card) return null
  const on = card.state === 'on'
  return (
    <Panel
      title="Everyday health tips on WhatsApp"
      description={
        on
          ? 'Joy sends your tips on WhatsApp. Reply SETTINGS there to change topics or times, or STOP to end them.'
          : 'Short, free tips from Joy: moving more, water, sleep, and heat or weather alerts for your area, at times you choose.'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconChip icon={MessageCircle} tone="green" />
          <p className="text-sm text-pt-muted">
            General information, not medical advice. If something hurts, Joy can help you see a physio.
          </p>
        </div>
        <a
          href={joyWhatsAppUrl(on ? 'Settings' : START_TEXT)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-pt-primary px-4 py-2 text-sm font-semibold text-pt-on-primary transition hover:bg-pt-primary-hover active:scale-[0.98]"
        >
          {on ? 'Change my tips' : card.state === 'stopped' ? 'Start tips again' : 'Get tips on WhatsApp'}
          <ArrowRight className="h-4 w-4" />
        </a>
      </div>
    </Panel>
  )
}
