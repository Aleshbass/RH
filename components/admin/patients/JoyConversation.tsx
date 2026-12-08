'use client'

import { useState } from 'react'
import { useAction } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Loader2, WhatsApp } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { Id } from '@/convex/_generated/dataModel'

type Message = { role: string; text: string; created_at: string | null }
// A plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const readRef = makeFunctionReference<'action', { patientId: Id<'users'>; reason: string }, { found: boolean; stage: string | null; messages: Message[] }>(
  'joyChats:readConversation'
)

/**
 * The patient's WhatsApp conversation with Joy (convex/joyChats.ts). Health information: the admin
 * says why they need it, and each read is logged.
 */
export function JoyConversation({ patientId }: { patientId: string }) {
  const read = useAction(readRef)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [chat, setChat] = useState<{ found: boolean; messages: Message[] } | null>(null)

  if (chat) {
    if (!chat.found || chat.messages.length === 0) return <p className="text-sm text-neutral-500">No WhatsApp conversation with Joy for this patient.</p>
    return (
      <div className="space-y-2">
        <ol className="max-h-96 space-y-2 overflow-y-auto rounded-xl bg-neutral-50 p-3 dark:bg-white/[0.04]">
          {chat.messages.map((m, i) => (
            <li key={i} className={cn('flex', m.role === 'user' ? 'justify-start' : 'justify-end')}>
              <div
                className={cn(
                  'max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm',
                  m.role === 'user' ? 'bg-white text-rh-ink dark:bg-white/10 dark:text-white' : m.role === 'joy' ? 'bg-rh-lime/30 text-rh-ink dark:text-white' : 'bg-neutral-200 text-xs text-neutral-600'
                )}
              >
                {m.text}
                {m.created_at && <span className="mt-1 block text-[10px] text-neutral-500">{format(new Date(m.created_at), 'd MMM, HH:mm')}</span>}
              </div>
            </li>
          ))}
        </ol>
        <p className="text-xs text-neutral-500">Patient on the left, Joy on the right. Your read is logged.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input className="h-9 min-w-[14rem] flex-1" placeholder="Why do you need to read it? (logged)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      <Button
        size="sm"
        className="h-9 gap-1.5"
        disabled={busy || reason.trim().length < 5}
        onClick={async () => {
          setBusy(true)
          try {
            setChat(await read({ patientId: patientId as Id<'users'>, reason }))
          } catch (err) {
            toast.error((err as { data?: string })?.data ?? 'Couldn’t load the conversation.')
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <WhatsApp className="h-3.5 w-3.5" />} Read the conversation
      </Button>
    </div>
  )
}
