'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const settingsRef = makeFunctionReference<'query', Record<string, never>, { autoInvite: boolean; canEdit: boolean } | null>(
  'joyAutoInvite:clinicJoySettings'
)
const setRef = makeFunctionReference<'mutation', { on: boolean }, { autoInvite: boolean }>('joyAutoInvite:setClinicJoyAutoInvite')

/** Clinic Settings: Joy messages new patients on WhatsApp by itself (convex/joyAutoInvite.ts). */
export function JoyAutoInviteSetting() {
  const settings = useQuery(settingsRef, {})
  const save = useMutation(setRef)
  const [saving, setSaving] = useState(false)
  if (!settings) return null

  const toggle = async (on: boolean) => {
    setSaving(true)
    try {
      await save({ on })
      toast.success(on ? 'Joy will say hello to new patients' : 'Joy won’t message new patients', {
        description: on ? undefined : 'You can still send a Connect to Joy link from a patient’s record.',
      })
    } catch (error) {
      toast.error(error instanceof ConvexError && typeof error.data === 'string' ? error.data : 'Couldn’t save. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        <p className="text-sm font-semibold text-pt-ink">Say hello to new patients on WhatsApp</p>
        <p className="text-sm text-pt-muted">
          About 10 minutes after you add a patient, Joy messages them from Rehabify’s WhatsApp number. They reply YES to get
          their exercises, reminders and visit times there. Never at night, and never twice.
        </p>
        <p className="text-xs text-pt-muted">
          If someone replies that it’s the wrong number, you get an alert to check it.
        </p>
      </div>
      <Switch
        checked={settings.autoInvite}
        disabled={!settings.canEdit || saving}
        onCheckedChange={(on) => void toggle(on)}
        aria-label="Joy says hello to new patients on WhatsApp"
      />
    </div>
  )
}
